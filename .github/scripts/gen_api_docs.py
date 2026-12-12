#!/usr/bin/env python3
"""把 OpenAPI JSON 渲染成可读 Markdown（不依赖 git / node）。"""
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

METHODS = ["get", "post", "put", "patch", "delete", "head", "options"]


def schema_name(ref):
    return (ref or "").split("/")[-1]


def esc(text, limit=80):
    return (text or "").replace("|", "\\|").replace("\n", " ").strip()[:limit]


def main() -> None:
    src = Path(sys.argv[1] if len(sys.argv) > 1 else "/tmp/openapi.json")
    dst = Path(sys.argv[2] if len(sys.argv) > 2 else "/tmp/api.md")
    spec = json.loads(src.read_text(encoding="utf-8"))

    info = spec.get("info", {})
    servers = spec.get("servers", [])
    paths = spec.get("paths", {})
    schemas = (spec.get("components") or {}).get("schemas", {})

    out = []
    out.append(f"# {info.get('title') or 'API'} 接口文档")
    out.append("")
    out.append("> 本文件由 `Docs · API` 流水线自动生成，请勿手工编辑。")
    out.append("")
    if info.get("version"):
        out.append(f"- 版本：`{info['version']}`")
    if info.get("description"):
        out.append(f"- 说明：{esc(info['description'], 200)}")
    if servers:
        out.append(f"- 服务地址：{'、'.join(s.get('url', '') for s in servers)}")
    out.append(f"- 生成时间：{datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M:%S')} UTC")
    out.append("")
    out.append(f"共 **{len(paths)}** 个路径，**{len(schemas)}** 个数据模型。")
    out.append("")

    grouped = {}
    for path, item in sorted(paths.items()):
        for method in METHODS:
            op = (item or {}).get(method)
            if not op:
                continue
            tag = (op.get("tags") or ["未分类"])[0]
            grouped.setdefault(tag, []).append((path, method.upper(), op))

    for tag in sorted(grouped):
        items = grouped[tag]
        out.append(f"## {tag}")
        out.append("")
        out.append("| 方法 | 路径 | 说明 |")
        out.append("| --- | --- | --- |")
        for path, method, op in items:
            desc = esc(op.get("summary") or op.get("description"), 60)
            out.append(f"| `{method}` | `{path}` | {desc or '—'} |")
        out.append("")

        for path, method, op in items:
            out.append(f"### {method} {path}")
            if op.get("summary"):
                out.append("")
                out.append(op["summary"])
            if op.get("description") and op["description"] != op.get("summary"):
                out.append("")
                out.append(esc(op["description"], 400))

            params = op.get("parameters") or []
            if params:
                out.append("")
                out.append("**参数**")
                out.append("")
                out.append("| 名称 | 位置 | 必填 | 说明 |")
                out.append("| --- | --- | --- | --- |")
                for p in params:
                    out.append(
                        f"| `{p.get('name')}` | {p.get('in')} | "
                        f"{'是' if p.get('required') else '否'} | {esc(p.get('description'), 60)} |"
                    )

            body = ((op.get("requestBody") or {}).get("content") or {}).get("application/json", {}).get("schema")
            if body:
                name = schema_name(body.get("$ref"))
                out.append("")
                out.append(f"**请求体**：{f'`{name}`' if name else '内联对象'}")

            responses = op.get("responses") or {}
            if responses:
                out.append("")
                out.append("**响应**")
                out.append("")
                out.append("| 状态码 | 说明 | 类型 |")
                out.append("| --- | --- | --- |")
                for code, res in responses.items():
                    content = ((res.get("content") or {}).get("application/json") or {}).get("schema")
                    if content:
                        rtype = schema_name(content.get("$ref")) or content.get("type") or "object"
                    else:
                        rtype = "—"
                    out.append(f"| {code} | {esc(res.get('description'), 60)} | {rtype} |")
            out.append("")

    if schemas:
        out.append("## 数据模型")
        out.append("")
        for name, schema in sorted(schemas.items()):
            out.append(f"### {name}")
            props = schema.get("properties") or {}
            if not props:
                out.append("")
                out.append("（无字段）")
                out.append("")
                continue
            required = schema.get("required") or []
            out.append("")
            out.append("| 字段 | 类型 | 必填 | 说明 |")
            out.append("| --- | --- | --- | --- |")
            for prop, definition in props.items():
                dtype = definition.get("type") or schema_name(definition.get("$ref"))
                if not dtype and definition.get("items"):
                    dtype = f"array<{definition['items'].get('type', 'object')}>"
                out.append(
                    f"| `{prop}` | {dtype or '—'} | "
                    f"{'是' if prop in required else '否'} | {esc(definition.get('description'), 60)} |"
                )
            out.append("")

    dst.parent.mkdir(parents=True, exist_ok=True)
    dst.write_text("\n".join(out) + "\n", encoding="utf-8")
    print(f"wrote {dst} ({len(out)} lines)")


if __name__ == "__main__":
    main()
