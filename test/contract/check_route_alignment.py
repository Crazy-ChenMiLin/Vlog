#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""路由静态对齐：Controller 源码里的 @XxxMapping ↔ openapi.json 里的 paths。

为什么不用启动 Spring 来对比：启动需要 Nacos/MySQL/Redis/ES，PR 门禁里跑不动。
这里直接正则解析 Java 注解，离线、毫秒级，能在 pre-push 和 PR 门禁里跑。

能抓到：
  - 代码里新增/改了路由，但 openapi.json 快照没刷新（文档缺接口）
  - 文档里写着某个接口，但代码里已经删了/改路径（文档过期，正是「接口不可用」的前兆）
抓不到：
  - 字段级漂移（那是 openapi-typescript + 类型断言的事）
  - 运行时才装配出来的路径（本项目没有，全部是注解声明）

用法：
  python contract/check_route_alignment.py
  python contract/check_route_alignment.py --code-root ... --spec ...
退出码：0 一致；1 有差异；2 读不到文件。
"""

import argparse
import json
import os
import re
import sys

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DEFAULT_CODE = os.path.join(REPO, "zhiguang_be", "src", "main", "java")
DEFAULT_SPEC = os.path.join(REPO, "zhiguang_be", "docs", "API interface", "openapi.json")
DEFAULT_ALLOWLIST = os.path.join(REPO, "test", "contract", "route-allowlist.json")

METHOD_ANNOTATIONS = {
    "GetMapping": "GET",
    "PostMapping": "POST",
    "PutMapping": "PUT",
    "PatchMapping": "PATCH",
    "DeleteMapping": "DELETE",
}

# 允许「只在代码里、不在文档里」的路径（框架/运维端点，无需进契约）
IGNORE_CODE_ONLY = {
    ("GET", "/actuator/health"),
    ("GET", "/actuator/info"),
    ("GET", "/error"),
}

# 允许「只在文档里、不在代码里」的路径（历史兼容，可在这里显式豁免后逐步清理）
IGNORE_SPEC_ONLY = set()


def normalize(path):
    """把 {id} / {id:\\d+} / {id:.+} 统一成 {}，并去掉重复斜杠、尾斜杠。"""
    path = re.sub(r"\{[^}/]*\}", "{}", path)
    path = re.sub(r"/{2,}", "/", path)
    if len(path) > 1 and path.endswith("/"):
        path = path[:-1]
    return path


def extract_strings(arg_text):
    """从注解参数里取出所有字符串字面量，例如 {@"/a", "/b"} -> ['/a', '/b']。"""
    return re.findall(r'"([^"]*)"', arg_text or "")


def read_annotation_arg(text, anno_match):
    """取得注解的括号文本；无括号（如裸 @GetMapping）返回空串。"""
    i = anno_match.end()
    # 跳过空白，看紧跟的是不是 "("
    while i < len(text) and text[i] in " \t\r\n":
        i += 1
    if i >= len(text) or text[i] != "(":
        return ""
    depth = 0
    for j in range(i, len(text)):
        ch = text[j]
        if ch == "(":
            depth += 1
        elif ch == ")":
            depth -= 1
            if depth == 0:
                return text[i + 1:j]
    return text[i + 1:]


def parse_controller(path):
    """返回该 Controller 声明的 [(METHOD, path), ...]。"""
    with open(path, encoding="utf-8", errors="replace") as f:
        src = f.read()

    # 类级前缀（可能多个值，取全部；裸 @RequestMapping 视为空前缀）
    class_prefixes = [""]
    m = re.search(r"@RequestMapping\b", src)
    if m:
        vals = extract_strings(read_annotation_arg(src, m))
        if vals:
            class_prefixes = vals

    routes = []
    for anno, method in METHOD_ANNOTATIONS.items():
        for m in re.finditer(r"@" + anno + r"\b", src):
            arg = read_annotation_arg(src, m)
            paths = extract_strings(arg) or [""]
            for prefix in class_prefixes:
                for p in paths:
                    full = (prefix.rstrip("/") + "/" + p.lstrip("/")) if p else prefix
                    routes.append((method, normalize(full)))
    return routes


def load_allowlist(path):
    """读取豁免清单；返回 (code_only 集合, spec_only 集合)。"""
    if not os.path.exists(path):
        return set(), set()
    with open(path, encoding="utf-8") as f:
        data = json.load(f)
    co = {(m.upper(), normalize(p)) for m, p in (data.get("code_only") or [])}
    so = {(m.upper(), normalize(p)) for m, p in (data.get("spec_only") or [])}
    return co, so


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--code-root", default=DEFAULT_CODE)
    ap.add_argument("--spec", default=DEFAULT_SPEC)
    ap.add_argument("--allowlist", default=DEFAULT_ALLOWLIST)
    ap.add_argument("--verbose", action="store_true")
    args = ap.parse_args()

    if not os.path.isdir(args.code_root):
        print(f"[FATAL] 找不到代码目录：{args.code_root}")
        return 2
    try:
        with open(args.spec, encoding="utf-8") as f:
            spec = json.load(f)
    except Exception as e:  # noqa: BLE001
        print(f"[FATAL] 读不到契约：{args.spec} -> {e}")
        return 2

    code = set()
    files = 0
    for root, _, names in os.walk(args.code_root):
        for name in names:
            if name.endswith("Controller.java"):
                files += 1
                for route in parse_controller(os.path.join(root, name)):
                    code.add(route)

    documented = set()
    for path, item in (spec.get("paths") or {}).items():
        for method in ("get", "post", "put", "patch", "delete"):
            if method in item:
                documented.add((method.upper(), normalize(path)))

    code_only = sorted(code - documented - IGNORE_CODE_ONLY)
    spec_only = sorted(documented - code - IGNORE_SPEC_ONLY)

    allow_co, allow_so = load_allowlist(args.allowlist)
    missed_co = [r for r in code_only if r not in allow_co]
    missed_so = [r for r in spec_only if r not in allow_so]
    # 豁免了但实际已一致 → 提示清理，避免清单腐烂
    stale_co = [r for r in allow_co if r not in code_only]
    stale_so = [r for r in allow_so if r not in spec_only]

    print(f"Controller 文件: {files}    代码路由: {len(code)}    契约操作: {len(documented)}"
          + (f"    豁免: code_only={len(allow_co)} spec_only={len(allow_so)}" if (allow_co or allow_so) else ""))

    bad = False
    if missed_co:
        bad = True
        print(f"\n[FAIL] {len(missed_co)} 条路由只存在于代码，契约快照里没有（文档没刷新？）：")
        for m, p in missed_co:
            print(f"  - {m:<7} {p}")
        print("  修法：部署后端后跑一次 Docs · API 流水线；确属暂不可刷新，再加进 test/contract/route-allowlist.json 并写明原因")
    if missed_so:
        bad = True
        print(f"\n[FAIL] {len(missed_so)} 条路由只存在于契约，代码里找不到（文档过期 / 接口被删）：")
        for m, p in missed_so:
            print(f"  - {m:<7} {p}")
        print("  修法：确认代码是否误删；若已下线，刷新快照；若需历史兼容，加进 route-allowlist.json 并注明原因")

    if stale_co or stale_so:
        print(f"\n[WARN] 豁免清单有 {len(stale_co) + len(stale_so)} 条已失效（代码与契约已一致），请删除：")
        for m, p in stale_co:
            print(f"  - code_only  {m:<7} {p}")
        for m, p in stale_so:
            print(f"  - spec_only  {m:<7} {p}")

    if allow_co or allow_so:
        print(f"\n已豁免（视为已知技术债）：")
        for m, p in sorted(allow_co):
            print(f"  - code_only  {m:<7} {p}")
        for m, p in sorted(allow_so):
            print(f"  - spec_only  {m:<7} {p}")

    if not bad:
        print("\n[OK] 路由与契约一致" + ("（含豁免）" if (allow_co or allow_so) else ""))
    return 1 if bad else 0


if __name__ == "__main__":
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:  # noqa: BLE001
        pass
    sys.exit(main())
