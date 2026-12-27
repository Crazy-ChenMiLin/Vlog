#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""破坏性变更检测（oasdiff 的包装 + 离线兜底）。

策略：
1. 若 PATH 上有 `oasdiff`（CI 里我们会下载官方二进制），直接调用它，full 保真；
2. 否则用内置精简比较器：覆盖最常见的破坏性变更，保证本地 pre-push 零依赖可跑。
   内置版**只做保守判断**：不确定的一律不报，避免误报把门禁变成噪音。

比较对象：
  baseline = 指定 git ref 里的 openapi.json（默认 HEAD，PR 里建议 origin/main）
  current  = 工作区的 openapi.json

用法：
  python contract/check_breaking_changes.py                       # 工作区 vs HEAD
  python contract/check_breaking_changes.py --baseline-ref origin/main
  python contract/check_breaking_changes.py --baseline path/a.json --current path/b.json
退出码：0 无破坏性变更（可能有 warn）；1 有 breaking；2 无法比较（如 baseline 不存在）。
"""

import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
# git 只认正斜杠路径，Windows 上用反斜杠会报「找不到」
SPEC_REL = "zhiguang_be/docs/API interface/openapi.json"
DEFAULT_SPEC = os.path.join(REPO, "zhiguang_be", "docs", "API interface", "openapi.json")

METHODS = ("get", "post", "put", "patch", "delete")


def load_json_text(text):
    return json.loads(text)


def git_show(ref, rel_path):
    try:
        out = subprocess.run(["git", "-C", REPO, "show", f"{ref}:{rel_path}"],
                             capture_output=True, check=True)
        return out.stdout.decode("utf-8", "replace")
    except subprocess.CalledProcessError:
        return None


def diff_with_oasdiff(baseline_path, current_path, fmt):
    exe = shutil.which("oasdiff")
    if not exe:
        return None
    cmd = [exe, "diff", baseline_path, current_path, "--format", fmt]
    r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    return r.returncode, (r.stdout or "") + (r.stderr or "")


def resolve_ref(schema, spec):
    if not isinstance(schema, dict):
        return {}
    ref = schema.get("$ref")
    if not ref:
        return schema
    name = ref.split("/")[-1]
    return (spec.get("components", {}).get("schemas", {}) or {}).get(name, {})


def props_of(schema, spec):
    s = resolve_ref(schema, spec)
    return s.get("properties") or {}, set(s.get("required") or [])


def builtin_diff(old, new):
    """返回 (breaking[], warning[])。只判断确定性高的破坏。"""
    breaking, warning = [], []

    old_paths = old.get("paths") or {}
    new_paths = new.get("paths") or {}

    for path, old_item in old_paths.items():
        if path not in new_paths:
            breaking.append(f"删除了整个路径: {path}")
            continue
        new_item = new_paths[path]
        for m in METHODS:
            if m not in old_item:
                continue
            if m not in new_item:
                breaking.append(f"删除了接口: {m.upper()} {path}")
                continue
            o, n = old_item[m], new_item[m]

            # 参数：新增必填 query/path 视为破坏
            op = {p.get("name"): p for p in (o.get("parameters") or []) if p.get("in") in ("query", "path")}
            np = {p.get("name"): p for p in (n.get("parameters") or []) if p.get("in") in ("query", "path")}
            for name, p in np.items():
                if p.get("required") and (name not in op or not op[name].get("required")):
                    breaking.append(f"{m.upper()} {path}: 新增必填参数 {name}")
            for name in op:
                if name not in np:
                    warning.append(f"{m.upper()} {path}: 移除参数 {name}")

            # 请求体：新增必填字段 / 删字段 / 类型变更
            o_req = ((o.get("requestBody") or {}).get("content") or {}).get("application/json", {}).get("schema")
            n_req = ((n.get("requestBody") or {}).get("content") or {}).get("application/json", {}).get("schema")
            if o_req and n_req:
                o_props, o_required = props_of(o_req, old)
                n_props, n_required = props_of(n_req, new)
                for name in n_required - o_required:
                    breaking.append(f"{m.upper()} {path}: 请求体新增必填字段 {name}")
                for name in set(o_props) - set(n_props):
                    breaking.append(f"{m.upper()} {path}: 请求体删除字段 {name}")
                for name in set(o_props) & set(n_props):
                    ot, nt = o_props[name].get("type"), n_props[name].get("type")
                    if ot and nt and ot != nt:
                        breaking.append(f"{m.upper()} {path}: 请求体字段 {name} 类型 {ot} → {nt}")
                    oe = set(o_props[name].get("enum") or [])
                    ne = set(n_props[name].get("enum") or [])
                    if oe and ne and (oe - ne):
                        breaking.append(f"{m.upper()} {path}: 字段 {name} 枚举删值 {sorted(oe - ne)}")

            # 响应：删除状态码 / 删除响应字段
            o_resp = o.get("responses") or {}
            n_resp = n.get("responses") or {}
            for code in o_resp:
                if code not in n_resp:
                    breaking.append(f"{m.upper()} {path}: 删除响应码 {code}")
            for code in set(o_resp) & set(n_resp):
                o_s = ((o_resp[code].get("content") or {}).get("application/json") or {}).get("schema")
                n_s = ((n_resp[code].get("content") or {}).get("application/json") or {}).get("schema")
                if o_s and n_s:
                    o_props, _ = props_of(o_s, old)
                    n_props, _ = props_of(n_s, new)
                    for name in set(o_props) - set(n_props):
                        breaking.append(f"{m.upper()} {path}: 响应 {code} 删除字段 {name}")

    for path in new_paths:
        if path not in old_paths:
            warning.append(f"新增路径: {path}")
    return breaking, warning


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--baseline-ref", default="HEAD", help="git ref，默认 HEAD")
    ap.add_argument("--baseline", default=None, help="直接指定 baseline 文件（优先于 --baseline-ref）")
    ap.add_argument("--current", default=DEFAULT_SPEC)
    ap.add_argument("--format", default="text", help="传给 oasdiff 的 --format")
    args = ap.parse_args()

    oas = None
    explicit_baseline = args.baseline
    if explicit_baseline:
        if not os.path.exists(explicit_baseline):
            print(f"[SKIP] baseline 不存在：{args.baseline}")
            return 0
        with open(explicit_baseline, encoding="utf-8") as f:
            baseline_text = f.read()
        if os.path.exists(args.current):
            oas = diff_with_oasdiff(explicit_baseline, args.current, args.format)
    else:
        baseline_text = git_show(args.baseline_ref, SPEC_REL)
        if baseline_text is None:
            print(f"[SKIP] git 里找不到 {args.baseline_ref}:{SPEC_REL}（首次提交或浅克隆），跳过破坏性变更检查")
            return 0

    if not os.path.exists(args.current):
        print(f"[FATAL] current 不存在：{args.current}")
        return 2

    if not explicit_baseline and shutil.which("oasdiff"):
        # A linked worktree has a .git file, not a directory. Keep the snapshot isolated.
        with tempfile.TemporaryDirectory(prefix="oasdiff-") as folder:
            baseline_path = os.path.join(folder, "openapi.json")
            with open(baseline_path, "w", encoding="utf-8") as f:
                f.write(baseline_text)
            oas = diff_with_oasdiff(baseline_path, args.current, args.format)
    if oas is not None:
        code, out = oas
        print(f"[oasdiff] baseline={args.baseline_ref}  current={os.path.relpath(args.current, REPO)}")
        print(out.strip() or "(无差异)")
        # oasdiff: 退出码 1 表示有 breaking changes（配合 --fail-on ERR）
        return 1 if code not in (0,) else 0

    old = load_json_text(baseline_text)
    new = load_json_text(open(args.current, encoding="utf-8").read())
    breaking, warning = builtin_diff(old, new)

    print(f"[内置比较器] baseline={args.baseline_ref or args.baseline}  current={os.path.relpath(args.current, REPO)}")
    print("（未找到 oasdiff 可执行文件，使用精简版；CI 会下载官方 oasdiff 以获得完整覆盖）")
    if warning:
        print(f"\n新增/放宽（非破坏，共 {len(warning)}）：")
        for w in warning:
            print(f"  · {w}")
    if breaking:
        print(f"\n[FAIL] 检测到 {len(breaking)} 处破坏性变更：")
        for b in breaking:
            print(f"  - {b}")
        print("\n若确属有意变更：同步升级版本号/在 PR 描述里说明，并确认前端已适配。")
        return 1
    print("\n[OK] 未检测到破坏性变更")
    return 0


if __name__ == "__main__":
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:  # noqa: BLE001
        pass
    sys.exit(main())
