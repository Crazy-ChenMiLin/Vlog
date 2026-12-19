#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Swagger 注解静态检查：源码注解是否完整，以及是否与 openapi.json 同步。

AGENTS.md 要求：
  - 每个 Controller 类必须有 @Tag(name = "中文分组", description = "一句话职责")；
  - 每个映射方法必须有 @Operation(summary = "≤20 字", description = "鉴权要求 + 关键规则")；
  - 内部接口 / 评测接口的 summary 以「内部 · 」/「评测 · 」开头。

这个脚本不启动后端，只做两件事：
  1. 直接扫描 Controller 源码，检查 @Tag / @Operation 是否写全、summary 是否超长；
  2. 把源码里的 tag / summary / description 和 openapi.json 对比，抓出
     「源码改了注解，但文档快照没刷新」的漂移。

路径是否存在由 check_route_alignment.py 负责；这里不重复检查。
无法解析为字符串字面量的注解值会报错，避免检查悄悄失效。

用法：
  python test/contract/check_swagger_annotations.py
  python test/contract/check_swagger_annotations.py --code-root ... --spec ...
退出码：0 通过；1 有缺失或不一致；2 读不到文件。
"""

import argparse
import json
import os
import re
import sys

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DEFAULT_CODE = os.path.join(REPO, "zhiguang_be", "src", "main", "java")
DEFAULT_SPEC = os.path.join(REPO, "zhiguang_be", "docs", "API interface", "openapi.json")

METHOD_ANNOTATIONS = {
    "GetMapping": "GET",
    "PostMapping": "POST",
    "PutMapping": "PUT",
    "PatchMapping": "PATCH",
    "DeleteMapping": "DELETE",
}

SUMMARY_MAX_LEN = 20
INTERNAL_PREFIX = "内部 · "
EVAL_PREFIX = "评测 · "


def normalize(path):
    """把 {id} / {id:\\d+} / {id:.+} 统一成 {}，并去掉重复斜杠、尾斜杠。"""
    path = re.sub(r"\{[^}/]*\}", "{}", path)
    path = re.sub(r"/{2,}", "/", path)
    if len(path) > 1 and path.endswith("/"):
        path = path[:-1]
    return path


def join_path(prefix, path):
    full = (prefix.rstrip("/") + "/" + path.lstrip("/")) if path else prefix
    if not full.startswith("/"):
        full = "/" + full
    return normalize(full)


def display_path(path, code_root):
    try:
        return os.path.relpath(path, REPO).replace("\\", "/")
    except ValueError:
        return path


def skip_java_string(src, i):
    """从 src[i]（引号位置）跳到字符串字面量结束后的下标，兼容 Java 文本块。"""
    if src.startswith('"""', i):
        j = i + 3
        while j < len(src):
            if src[j] == "\\":
                j += 2
                continue
            if src.startswith('"""', j):
                return j + 3
            j += 1
        return len(src)

    j = i + 1
    while j < len(src):
        if src[j] == "\\":
            j += 2
            continue
        if src[j] == '"':
            return j + 1
        j += 1
    return len(src)


def annotation_span(src, at_pos):
    """解析 @Xxx(...) 注解，返回 (括号内参数, 注解结束下标)。

    at_pos 指向 '@'。没有括号（裸注解）时参数为空串。
    """
    i = at_pos + 1
    while i < len(src) and (src[i].isalnum() or src[i] in "_$"):
        i += 1
    j = i
    while j < len(src) and src[j] in " \t\r\n":
        j += 1
    if j >= len(src) or src[j] != "(":
        return "", i

    start = j + 1
    depth = 1
    k = start
    while k < len(src):
        ch = src[k]
        if ch == '"':
            k = skip_java_string(src, k)
            continue
        if ch == "(":
            depth += 1
        elif ch == ")":
            depth -= 1
            if depth == 0:
                return src[start:k], k + 1
        k += 1
    return src[start:], len(src)


def read_string_literal(text, i):
    """读取一个 Java 字符串字面量，返回 (值, 结束下标)；读取失败返回 (None, i)。"""
    if text.startswith('"""', i):
        end = text.find('"""', i + 3)
        if end < 0:
            return None, i
        return text[i + 3:end], end + 3

    if i >= len(text) or text[i] != '"':
        return None, i

    j = i + 1
    buf = []
    escapes = {
        "n": "\n",
        "r": "\r",
        "t": "\t",
        "b": "\b",
        "f": "\f",
        '"': '"',
        "'": "'",
        "\\": "\\",
    }
    while j < len(text):
        ch = text[j]
        if ch == '"':
            return "".join(buf), j + 1
        if ch == "\\":
            if j + 1 >= len(text):
                return None, i
            nxt = text[j + 1]
            if nxt == "u":
                digits = text[j + 2:j + 6]
                if len(digits) != 4 or not all(c in "0123456789abcdefABCDEF" for c in digits):
                    return None, i
                buf.append(chr(int(digits, 16)))
                j += 6
                continue
            if nxt in escapes:
                buf.append(escapes[nxt])
                j += 2
                continue
            # 其他转义（如八进制）按字面处理，避免静默截断
            return None, i
        buf.append(ch)
        j += 1
    return None, i


def parse_string_expression(text, i):
    """解析 "a" + "b" 形式的字符串表达式；只接受字符串字面量拼接。"""
    parts = []
    while True:
        while i < len(text) and text[i] in " \t\r\n":
            i += 1
        value, nxt = read_string_literal(text, i)
        if value is None:
            return None
        parts.append(value)
        i = nxt
        while i < len(text) and text[i] in " \t\r\n":
            i += 1
        if i < len(text) and text[i] == "+":
            i += 1
            continue
        return "".join(parts)


def find_string_arg(args, key):
    """从注解参数里取 key = "..."；返回 (key 是否存在, 字符串值或 None)。"""
    match = re.search(r"(?<![A-Za-z0-9_$])" + re.escape(key) + r"\s*=\s*", args)
    if not match:
        return False, None
    return True, parse_string_expression(args, match.end())


def top_level_segment(text):
    """取注解参数最前面的顶层片段（遇到顶层逗号停止），避免把 name/produces 当路径。"""
    depth = 0
    i = 0
    while i < len(text):
        ch = text[i]
        if ch == '"':
            i = skip_java_string(text, i)
            continue
        if ch in "({[":
            depth += 1
        elif ch in ")}]":
            depth = max(0, depth - 1)
        elif ch == "," and depth == 0:
            return text[:i]
        i += 1
    return text


def extract_strings(text):
    out = []
    i = 0
    while i < len(text):
        if text[i] == '"':
            value, nxt = read_string_literal(text, i)
            if value is None:
                break
            out.append(value)
            i = nxt
        else:
            i += 1
    return out


def extract_paths(args):
    """从 @GetMapping/@RequestMapping 参数里取路径，兼容 value/path 与数组。"""
    if not args.strip():
        return [""]

    match = re.search(r"(?<![A-Za-z0-9_$])(value|path)\s*=\s*", args)
    if match:
        segment = top_level_segment(args[match.end():])
        return extract_strings(segment) or [""]

    segment = top_level_segment(args)
    return extract_strings(segment) or [""]


def line_of(src, pos):
    return src.count("\n", 0, pos) + 1


def parse_controller(path, code_root):
    """解析一个 Controller，返回路由列表、问题与提醒。"""
    with open(path, encoding="utf-8", errors="replace") as f:
        src = f.read()

    shown = display_path(path, code_root)
    issues = []
    warnings = []

    # ── 类级 @Tag ──────────────────────────────────────────────────────────
    tags = list(re.finditer(r"@Tag\b", src))
    tag_name = None
    tag_description = None
    if not tags:
        issues.append((shown, 1, "缺少类级 @Tag(name = \"中文分组\", description = \"一句话职责\")"))
    else:
        tag_pos = tags[0].start()
        tag_args, _ = annotation_span(src, tag_pos)
        found, tag_name = find_string_arg(tag_args, "name")
        if not found or not tag_name or not tag_name.strip():
            issues.append((shown, line_of(src, tag_pos), "@Tag 缺少非空 name"))
            tag_name = None
        elif tag_name.strip().lower().endswith("-controller"):
            issues.append((shown, line_of(src, tag_pos), f"@Tag.name 仍是自动分组名：{tag_name!r}"))

        found, tag_description = find_string_arg(tag_args, "description")
        if not found or not tag_description or not tag_description.strip():
            issues.append((shown, line_of(src, tag_pos), "@Tag 缺少非空 description"))

    # ── 类级路径前缀 ────────────────────────────────────────────────────────
    class_prefixes = [""]
    request_mapping = re.search(r"@RequestMapping\b", src)
    if request_mapping:
        args, _ = annotation_span(src, request_mapping.start())
        class_prefixes = extract_paths(args) or [""]

    # ── 映射方法 @Operation ────────────────────────────────────────────────
    routes = []
    method_count = 0
    operation_count = 0
    for mapping in re.finditer(r"@(GetMapping|PostMapping|PutMapping|DeleteMapping|PatchMapping)\b", src):
        method_count += 1
        line = line_of(src, mapping.start())
        mapping_args, mapping_end = annotation_span(src, mapping.start())
        paths = extract_paths(mapping_args) or [""]
        http_method = METHOD_ANNOTATIONS[mapping.group(1)]

        # 取成员注释块（上一个 } / ; 之后到方法签名之前），兼容 @Operation 写在映射注解前或后
        i = mapping_end
        while True:
            while i < len(src) and src[i] in " \t\r\n":
                i += 1
            if i < len(src) and src[i] == "@":
                _, nxt = annotation_span(src, i)
                if nxt <= i:
                    break
                i = nxt
                continue
            break
        boundary = max(src.rfind("}", 0, mapping.start()), src.rfind(";", 0, mapping.start()))
        block = src[boundary + 1:i]
        operations = list(re.finditer(r"@Operation\b", block))
        if not operations:
            issues.append((shown, line, f"{http_method} 映射方法缺少 @Operation(summary = \"…\", description = \"…\")"))
            summary = None
            description = None
        else:
            operation_pos = operations[-1].start()
            op_args, _ = annotation_span(block, operation_pos)
            operation_count += 1

            found, summary = find_string_arg(op_args, "summary")
            if not found:
                issues.append((shown, line, "@Operation 缺少 summary"))
                summary = None
            elif summary is None:
                issues.append((shown, line, "@Operation.summary 必须由字符串字面量组成，无法静态校验"))
            elif not summary.strip():
                issues.append((shown, line, "@Operation.summary 不能为空"))
                summary = None
            elif len(summary) > SUMMARY_MAX_LEN:
                issues.append((shown, line, f"@Operation.summary 超过 {SUMMARY_MAX_LEN} 字：{summary!r}"))

            found, description = find_string_arg(op_args, "description")
            if not found:
                issues.append((shown, line, "@Operation 缺少 description"))
                description = None
            elif description is None:
                issues.append((shown, line, "@Operation.description 必须由字符串字面量组成，无法静态校验"))
            elif not description.strip():
                issues.append((shown, line, "@Operation.description 不能为空"))
                description = None

        if summary and tag_name:
            if tag_name.startswith(INTERNAL_PREFIX) and not summary.startswith(INTERNAL_PREFIX):
                warnings.append((shown, line, f"内部接口 summary 建议以「{INTERNAL_PREFIX}」开头：{summary!r}"))
            elif tag_name.startswith(EVAL_PREFIX) and not summary.startswith(EVAL_PREFIX):
                warnings.append((shown, line, f"评测接口 summary 建议以「{EVAL_PREFIX}」开头：{summary!r}"))

        for prefix in class_prefixes:
            for raw_path in paths:
                routes.append({
                    "file": shown,
                    "line": line,
                    "method": http_method,
                    "path": join_path(prefix, raw_path),
                    "tag": tag_name,
                    "summary": summary,
                    "description": description,
                })

    return {
        "routes": routes,
        "issues": issues,
        "warnings": warnings,
        "method_count": method_count,
        "operation_count": operation_count,
    }


def load_spec_operations(spec):
    operations = {}
    for path, item in (spec.get("paths") or {}).items():
        for method in ("get", "post", "put", "patch", "delete"):
            if method in item:
                operations[(method.upper(), normalize(path))] = item[method]
    return operations


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--code-root", default=DEFAULT_CODE)
    parser.add_argument("--spec", default=DEFAULT_SPEC)
    args = parser.parse_args()

    if not os.path.isdir(args.code_root):
        print(f"[FATAL] 找不到代码目录：{args.code_root}")
        return 2
    try:
        with open(args.spec, encoding="utf-8") as f:
            spec = json.load(f)
    except Exception as e:  # noqa: BLE001
        print(f"[FATAL] 读不到契约：{args.spec} -> {e}")
        return 2

    spec_operations = load_spec_operations(spec)

    controllers = 0
    method_count = 0
    operation_count = 0
    routes = []
    issues = []
    warnings = []

    for root, _, names in os.walk(args.code_root):
        for name in sorted(names):
            if not name.endswith("Controller.java"):
                continue
            controllers += 1
            result = parse_controller(os.path.join(root, name), args.code_root)
            method_count += result["method_count"]
            operation_count += result["operation_count"]
            routes.extend(result["routes"])
            issues.extend(result["issues"])
            warnings.extend(result["warnings"])

    matched = 0
    for route in routes:
        operation = spec_operations.get((route["method"], route["path"]))
        if operation is None:
            # 路由缺失由 check_route_alignment.py 报；这里只管已有路由的注解元数据
            continue
        matched += 1

        if route["tag"] is not None:
            spec_tags = operation.get("tags") or []
            if route["tag"] not in spec_tags:
                issues.append(
                    (route["file"], route["line"],
                     f"{route['method']} {route['path']} 的 @Tag「{route['tag']}」与契约快照不一致：{spec_tags}")
                )

        if route["summary"] is not None and operation.get("summary") != route["summary"]:
            issues.append(
                (route["file"], route["line"],
                 f"{route['method']} {route['path']} 的 summary 与契约快照不一致，"
                 f"源码={route['summary']!r} 快照={operation.get('summary')!r}")
            )

        if route["description"] is not None and operation.get("description") != route["description"]:
            issues.append(
                (route["file"], route["line"],
                 f"{route['method']} {route['path']} 的 description 与契约快照不一致，"
                 "请等 Docs · API 流水线刷新 openapi.json")
            )

    print(
        f"Controller 文件: {controllers}    映射方法: {method_count}    "
        f"@Operation: {operation_count}    源码↔契约元数据一致: {matched}/{len(routes)}"
    )

    if warnings:
        print(f"\n[WARN] {len(warnings)} 条非阻断提醒：")
        for file, line, message in warnings:
            print(f"  - {file}:{line} {message}")

    if issues:
        print(f"\n[FAIL] {len(issues)} 个 Swagger 注解问题：")
        for file, line, message in issues:
            print(f"  - {file}:{line} {message}")
        print(
            "  修法：每个 Controller 加 @Tag(name=\"中文分组\", description=\"…\")；"
            "每个映射方法加 @Operation(summary=\"≤20 字\", description=\"…\")。"
            "若只是改了注解内容，等 Docs · API 流水线刷新 openapi.json 后再跑一次。"
        )
        return 1

    print("\n[OK] Swagger 注解完整，且与 openapi.json 的分组/摘要/描述一致")
    return 0


if __name__ == "__main__":
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:  # noqa: BLE001
        pass
    sys.exit(main())
