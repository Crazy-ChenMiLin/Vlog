#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""按 OpenAPI 契约对运行中的后端做「全接口冒烟」。

目的：抓「接口不可用」类问题——路由不存在、HTTP 方法不对、被安全链拦成 404、
以及明显的 5xx。它不校验业务语义，只回答一个问题：**文档里写着的每个操作，
是否真的存在且能被调用**。

判定口径（无令牌、请求体发空对象）：
  OK_ROUTE    2xx/3xx/400/401/403/404(业务体)/405?/415/422/429 —— 说明路由存在且按预期拒绝
  FAIL_ROUTE  404 且响应体是 Spring 默认错误结构（无 code 字段）、或 405/501 —— 路由或方法不存在
  FAIL_5XX    5xx —— 服务端在处理该请求时炸了（可能是参数缺失导致，需人工看）
  SKIP_STREAM produces=text/event-stream：短超时内没结束即视为路由可用
  TIMEOUT     其它超时 / 连接失败

用法：
  python api_smoke.py --base http://127.0.0.1:8080
  python api_smoke.py --base https://web.chenmilin.xyz --spec ../docs/API\\ interface/openapi.json
  python api_smoke.py --base ... --token "$ACCESS_TOKEN"      # 带上登录态再跑一遍
  python api_smoke.py --base ... --json out.json --verbose

退出码：0 全部 OK；1 有 FAIL_ROUTE / FAIL_5XX；2 契约文件读不到。
"""

import argparse
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

DEFAULT_SPEC = os.path.join(
    os.path.dirname(os.path.abspath(__file__)),
    "..", "..", "docs", "API interface", "openapi.json",
)

# 必填 query 参数的默认值：名字对不上时按类型兜底
QUERY_DEFAULTS = {
    "q": "test",
    "prefix": "测",
    "question": "什么是操作系统",
    "keyword": "",
    "tags": "",
    "after": "",
    "cursor": "",
    "status": "",
    "toUserId": 1,
    "userId": 1,
    "postId": 1,
    "commentId": 1,
    "entityId": "1",
    "entityType": "knowpost",
    "scene": "LOGIN",
    "identifier": "smoke@example.com",
    "identifierType": "EMAIL",
    "approvalStatus": "",
    "listingStatus": "",
    "evalRunId": "",
}

METHOD_ORDER = ["get", "post", "put", "patch", "delete", "head", "options"]


def default_for_query(name, schema):
    if name in QUERY_DEFAULTS:
        return QUERY_DEFAULTS[name]
    t = (schema or {}).get("type")
    if t == "integer" or t == "number":
        return 1
    if t == "boolean":
        return "true"
    return "1"


def build_url(base, path, parameters):
    url = path
    query = []
    for p in parameters or []:
        loc = p.get("in")
        if loc == "path":
            url = url.replace("{" + p["name"] + "}", "1")
        elif loc == "query" and p.get("required"):
            val = default_for_query(p["name"], p.get("schema"))
            query.append(f"{p['name']}={urllib.parse.quote(str(val))}")
    if query:
        url = url + "?" + "&".join(query)
    return base.rstrip("/") + url


def default_headers(op, token):
    headers = {"Accept": "application/json, text/event-stream, */*"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    body = op.get("requestBody")
    if body:
        headers["Content-Type"] = "application/json"
    return headers


def is_spring_default_404(raw):
    """Spring Boot 默认错误体带 timestamp/path/error 且没有 code 字段。"""
    try:
        data = json.loads(raw)
    except Exception:
        return False
    if not isinstance(data, dict):
        return False
    return "path" in data and "error" in data and "code" not in data


def classify(status, raw, error, elapsed, is_stream):
    if error:
        if isinstance(error, TimeoutError) or "timed out" in str(error).lower():
            return ("SKIP_STREAM" if is_stream else "TIMEOUT"), "超时"
        return "TIMEOUT", str(error)[:80]
    if is_stream and status == 200:
        return "SKIP_STREAM", "SSE 已建立"
    if status == 404:
        if is_spring_default_404(raw):
            return "FAIL_ROUTE", "路由不存在（Spring 默认 404）"
        return "OK_ROUTE", "业务 404"
    if status in (405, 501):
        return "FAIL_ROUTE", f"方法/资源不可用（{status}）"
    if status >= 500:
        return "FAIL_5XX", raw[:120].replace("\n", " ")
    return "OK_ROUTE", f"{status}"


def resolve_required(spec, schema):
    """拿到请求体 schema 的 required 字段（支持 $ref 一层解析）。"""
    if not schema:
        return []
    if "$ref" in schema:
        name = schema["$ref"].split("/")[-1]
        schema = (spec.get("components", {}).get("schemas", {}) or {}).get(name, {})
    return schema.get("required") or []


def classify_negative(status, raw, error, is_stream):
    """负例断言：缺必填参数 / 空请求体时，服务端必须给 4xx，不能 5xx、不能 2xx。"""
    if error:
        return ("SKIP_STREAM" if is_stream else "TIMEOUT"), "超时"
    if status is None:
        return "TIMEOUT", ""
    if status >= 500:
        return "FAIL_NEG", f"缺参/空体时返回 {status}，应回 4xx：{raw[:100].replace(chr(10), ' ')}"
    if status == 404 and is_spring_default_404(raw):
        return "FAIL_ROUTE", "路由不存在"
    if status in (405, 501):
        return "FAIL_ROUTE", f"{status}"
    if 200 <= status < 300:
        return "FAIL_NEG", f"缺参/空体仍返回 {status}（校验没生效）"
    return "OK_NEG", f"{status}"


def preflight(base, path, method, origin, timeout):
    """发一次浏览器式的 CORS 预检，返回 (verdict, note)。

    判定：200/204 + Access-Control-Allow-Origin 回显了该 origin + Allow-Methods 含该方法 → OK_CORS。
    否则 FAIL_CORS——这类问题在接口能直连时完全看不出来，但浏览器里点一次就报
    "Invalid CORS request"（Spring CorsFilter 的原文）。
    """
    url = base.rstrip("/") + path
    req = urllib.request.Request(url, method="OPTIONS")
    req.add_header("Origin", origin)
    req.add_header("Access-Control-Request-Method", method.upper())
    req.add_header("Access-Control-Request-Headers", "authorization,content-type")
    req.add_header("Accept", "*/*")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            status = resp.status
            headers = resp.headers
    except urllib.error.HTTPError as e:
        status = e.code
        headers = e.headers
    except Exception as e:  # noqa: BLE001
        return None, "TIMEOUT", str(e)[:80]

    acao = headers.get("Access-Control-Allow-Origin")
    acam = headers.get("Access-Control-Allow-Methods") or ""
    if status in (200, 204) and acao and method.upper() in acam.replace(" ", "").upper():
        return status, "OK_CORS", f"{status}"
    if status == 403 and not acao:
        return status, "FAIL_CORS", f"预检被拒（{status}）：Origin 不在白名单"
    if status in (200, 204) and not acao:
        return status, "FAIL_CORS", f"{status} 但缺少 Access-Control-Allow-Origin"
    if status in (200, 204) and method.upper() not in acam.replace(" ", "").upper():
        return status, "FAIL_CORS", f"Allow-Methods 不含 {method.upper()}：{acam}"
    return status, "FAIL_CORS", f"{status}"


def call(method, url, headers, body, timeout):
    req = urllib.request.Request(url, headers=headers, method=method.upper())
    if body is not None:
        req.data = body
    started = time.time()
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read(2048).decode("utf-8", "replace")
            return resp.status, raw, None, time.time() - started
    except urllib.error.HTTPError as e:
        raw = e.read(2048).decode("utf-8", "replace")
        return e.code, raw, None, time.time() - started
    except Exception as e:  # noqa: BLE001 - 网络层任何异常都按连接问题处理
        return None, "", e, time.time() - started


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", required=True, help="后端 base url，例如 http://127.0.0.1:8080")
    ap.add_argument("--spec", default=DEFAULT_SPEC, help="openapi.json 路径")
    ap.add_argument("--token", default=os.environ.get("SMOKE_TOKEN", ""), help="可选 Bearer accessToken")
    ap.add_argument("--timeout", type=float, default=8.0)
    ap.add_argument("--json", dest="json_out", default=None, help="把明细写到 JSON")
    ap.add_argument(
        "--cors-origin",
        default="",
        help="逗号分隔的前端来源，给了就额外对每个操作做一次 CORS 预检（抓 'Invalid CORS request'）",
    )
    ap.add_argument(
        "--fail-on",
        choices=["route", "cors", "neg", "route,cors", "route,cors,neg", "any"],
        default="route",
        help="route=路由/方法缺失；cors=CORS 预检失败；neg=缺参/空体没回 4xx；any=再加 5xx",
    )
    ap.add_argument(
        "--negative",
        action="store_true",
        help="额外做负例断言：缺必填 query / 空请求体时必须是 4xx（抓「校验没生效」）",
    )
    ap.add_argument("--verbose", action="store_true")
    args = ap.parse_args()

    try:
        with open(args.spec, encoding="utf-8") as f:
            spec = json.load(f)
    except Exception as e:  # noqa: BLE001
        print(f"[FATAL] 读不到契约：{args.spec} -> {e}")
        return 2

    origins = [o.strip() for o in (args.cors_origin or "").split(",") if o.strip()]
    rows = []
    for path, item in (spec.get("paths") or {}).items():
        for method in METHOD_ORDER:
            op = item.get(method)
            if not op:
                continue
            is_stream = "text/event-stream" in json.dumps(op.get("responses", {}))
            url = build_url(args.base, path, op.get("parameters"))
            headers = default_headers(op, args.token)
            body = b"{}" if op.get("requestBody") else None
            status, raw, err, elapsed = call(method, url, headers, body, args.timeout)
            verdict, note = classify(status, raw, err, elapsed, is_stream)
            rows.append(
                {
                    "kind": "call",
                    "method": method.upper(),
                    "path": path,
                    "status": status,
                    "verdict": verdict,
                    "note": note,
                    "ms": int(elapsed * 1000),
                    "tag": (op.get("tags") or ["-"])[0],
                }
            )
            pre_path = re.sub(r"\{[^}]+\}", "1", path)
            if origins:
                for origin in origins:
                    pf_status, pf_verdict, pf_note = preflight(
                        args.base, pre_path, method, origin, args.timeout)
                    rows.append(
                        {
                            "kind": "cors",
                            "method": method.upper(),
                            "path": path,
                            "origin": origin,
                            "status": pf_status,
                            "verdict": pf_verdict,
                            "note": pf_note,
                            "ms": 0,
                            "tag": (op.get("tags") or ["-"])[0],
                        }
                    )

            if args.negative:
                required_query = [p["name"] for p in (op.get("parameters") or [])
                                  if p.get("in") == "query" and p.get("required")]
                body_schema = (((op.get("requestBody") or {}).get("content") or {})
                               .get("application/json") or {}).get("schema") or {}
                probes = []
                if required_query:
                    probes.append(("缺必填 query", args.base.rstrip("/") + pre_path))
                if resolve_required(spec, body_schema):
                    probes.append(("缺必填字段", build_url(args.base, path, op.get("parameters"))))
                for label, probe_url in probes:
                    neg_headers = {"Accept": "application/json"}
                    if op.get("requestBody"):
                        neg_headers["Content-Type"] = "application/json"
                    if args.token:
                        neg_headers["Authorization"] = f"Bearer {args.token}"
                    neg_body = b"{}" if op.get("requestBody") else None
                    n_status, n_raw, n_err, n_elapsed = call(
                        method, probe_url, neg_headers, neg_body, args.timeout)
                    n_verdict, n_note = classify_negative(n_status, n_raw, n_err, is_stream)
                    rows.append(
                        {
                            "kind": "neg",
                            "method": method.upper(),
                            "path": path,
                            "probe": label,
                            "status": n_status,
                            "verdict": n_verdict,
                            "note": n_note,
                            "ms": int(n_elapsed * 1000),
                            "tag": (op.get("tags") or ["-"])[0],
                        }
                    )

    order = {"FAIL_ROUTE": 0, "FAIL_CORS": 1, "FAIL_NEG": 2, "FAIL_5XX": 3, "TIMEOUT": 4,
             "SKIP_STREAM": 5, "OK_ROUTE": 6, "OK_CORS": 6, "OK_NEG": 6}
    rows.sort(key=lambda r: (order.get(r["verdict"], 9), r["path"], r["method"], r.get("origin", "")))

    print(f"\n契约: {os.path.normpath(args.spec)}")
    print(f"目标: {args.base}    鉴权: {'Bearer' if args.token else '匿名'}"
          + (f"    CORS 预检 Origin: {', '.join(origins)}" if origins else "")
          + ("    负例断言: 开" if args.negative else ""))
    print("-" * 100)
    print(f"{'判定':<11} {'方法':<7} {'状态':<6} {'耗时':>6}  路径 / 备注")
    print("-" * 100)
    for r in rows:
        if r["verdict"] in ("OK_ROUTE", "OK_CORS", "OK_NEG") and not args.verbose:
            continue
        extra = ""
        if r["kind"] == "cors":
            extra = f"  Origin={r['origin']}"
        elif r["kind"] == "neg":
            extra = f"  [{r['probe']}]"
        print(f"{r['verdict']:<11} {r['method']:<7} {str(r['status']):<6} {r['ms']:>5}ms  "
              f"{r['path']}{extra}  # {r['note']}")

    counts = {}
    for r in rows:
        counts[r["verdict"]] = counts.get(r["verdict"], 0) + 1
    print("-" * 100)
    print("汇总: " + "  ".join(f"{k}={v}" for k, v in sorted(counts.items())))
    calls = [r for r in rows if r["kind"] == "call"]
    print(f"操作数: {len(calls)}    CORS 预检: {sum(1 for r in rows if r['kind'] == 'cors')}"
          f"    负例: {sum(1 for r in rows if r['kind'] == 'neg')}"
          f"    总耗时: {sum(r['ms'] for r in rows)} ms")

    route_fails = [r for r in calls if r["verdict"] == "FAIL_ROUTE"]
    server_fails = [r for r in calls if r["verdict"] == "FAIL_5XX"]
    cors_fails = [r for r in rows if r["verdict"] == "FAIL_CORS"]
    neg_fails = [r for r in rows if r["verdict"] == "FAIL_NEG"]

    if route_fails:
        print(f"\n[FAIL] {len(route_fails)} 个操作在契约里存在但路由/方法不可用：")
        for r in route_fails:
            print(f"  - {r['method']} {r['path']} -> {r['status']} ({r['note']})")
    if cors_fails:
        by_origin = {}
        for r in cors_fails:
            by_origin.setdefault(r["origin"], []).append(r)
        print(f"\n[FAIL] {len(cors_fails)} 个操作的 CORS 预检失败（浏览器里会报 Invalid CORS request）：")
        for origin, items in by_origin.items():
            methods = sorted({i["method"] for i in items})
            sample = items[0]
            print(f"  - Origin={origin}: {len(items)} 个操作失败，涉及方法 {', '.join(methods)}"
                  f"（示例 {sample['method']} {sample['path']} -> {sample['status']} {sample['note']}）")
            print("    修法：把该 Origin 加进 zhiguang.cors.allowed-origins，并确认 allowedMethods 含上述方法")
    if neg_fails:
        print(f"\n[FAIL] {len(neg_fails)} 个负例没按契约拒绝（缺参/空体应回 4xx）：")
        for r in neg_fails:
            print(f"  - {r['method']} {r['path']} [{r['probe']}] -> {r['status']} ({r['note']})")
    if server_fails:
        title = "[FAIL]" if args.fail_on == "any" else "[WARN]"
        print(f"\n{title} {len(server_fails)} 个操作返回 5xx（需人工确认是否真故障）：")
        for r in server_fails:
            print(f"  - {r['method']} {r['path']} -> {r['status']} ({r['note']})")

    if args.json_out:
        with open(args.json_out, "w", encoding="utf-8") as f:
            json.dump(rows, f, ensure_ascii=False, indent=2)
        print(f"\n明细已写入 {args.json_out}")

    tokens = set(args.fail_on.split(","))
    blocking = []
    if "route" in tokens:
        blocking += route_fails
    if "cors" in tokens:
        blocking += cors_fails
    if "neg" in tokens:
        blocking += neg_fails
    if "any" in tokens:
        blocking += server_fails
    return 1 if blocking else 0


if __name__ == "__main__":
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:  # noqa: BLE001
        pass
    sys.exit(main())
