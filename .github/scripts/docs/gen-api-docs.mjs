#!/usr/bin/env node
// 把 /v3/api-docs 的 OpenAPI JSON 渲染成可读的 Markdown。
// 只做「事实渲染」：接口、参数、请求体、响应码，不做自由发挥。

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";

const input = process.argv[2] ?? "docs/api/openapi.json";
const output = process.argv[3] ?? "docs/api/README.md";

const spec = JSON.parse(readFileSync(input, "utf8"));
const info = spec.info ?? {};
const servers = spec.servers ?? [];

const lines = [];
lines.push(`# ${info.title ?? "API"} 接口文档`);
lines.push("");
lines.push("> 本文件由 `Docs · API` 流水线自动生成，请勿手工编辑。");
lines.push("");
if (info.version) lines.push(`- 版本：\`${info.version}\``);
if (info.description) lines.push(`- 说明：${info.description.replace(/\s+/g, " ").trim()}`);
if (servers.length) lines.push(`- 服务地址：${servers.map(s => s.url).join("、")}`);
lines.push(`- 生成时间：${new Date().toISOString().replace("T", " ").slice(0, 19)} UTC`);
lines.push("");
lines.push(`共 **${Object.keys(spec.paths ?? {}).length}** 个路径，**${Object.keys(spec.components?.schemas ?? {}).length}** 个数据模型。`);
lines.push("");

const paths = Object.entries(spec.paths ?? {}).sort(([a], [b]) => a.localeCompare(b));
const tags = new Map();

for (const [path, item] of paths) {
  for (const method of ["get", "post", "put", "patch", "delete", "head", "options"]) {
    const op = item?.[method];
    if (!op) continue;
    const tag = (op.tags?.[0]) ?? "未分类";
    if (!tags.has(tag)) tags.set(tag, []);
    tags.get(tag).push({ path, method: method.toUpperCase(), op });
  }
}

function schemaName(ref) {
  return ref?.split("/").pop() ?? "";
}

function describeParams(op) {
  const rows = [];
  for (const p of op.parameters ?? []) {
    rows.push(`| \`${p.name}\` | ${p.in} | ${p.required ? "是" : "否"} | ${(p.description ?? "").replace(/\|/g, "\\|").slice(0, 80)} |`);
  }
  return rows;
}

for (const [tag, items] of [...tags.entries()].sort(([a], [b]) => a.localeCompare(b))) {
  lines.push(`## ${tag}`);
  lines.push("");
  lines.push("| 方法 | 路径 | 说明 |");
  lines.push("| --- | --- | --- |");
  for (const { path, method, op } of items) {
    const desc = (op.summary ?? op.description ?? "").replace(/\|/g, "\\|").replace(/\s+/g, " ").slice(0, 60);
    lines.push(`| \`${method}\` | \`${path}\` | ${desc || "—"} |`);
  }
  lines.push("");

  for (const { path, method, op } of items) {
    lines.push(`### ${method} ${path}`);
    if (op.summary) lines.push("", op.summary);
    if (op.description && op.description !== op.summary) lines.push("", op.description.replace(/\s+/g, " ").trim().slice(0, 400));

    const paramRows = describeParams(op);
    if (paramRows.length) {
      lines.push("", "**参数**", "", "| 名称 | 位置 | 必填 | 说明 |", "| --- | --- | --- | --- |", ...paramRows);
    }

    const body = op.requestBody?.content?.["application/json"]?.schema;
    if (body) {
      const name = schemaName(body.$ref);
      lines.push("", `**请求体**：${name ? `\`${name}\`` : "内联对象"}`);
    }

    const responses = Object.entries(op.responses ?? {});
    if (responses.length) {
      lines.push("", "**响应**", "", "| 状态码 | 说明 | 类型 |", "| --- | --- | --- |");
      for (const [code, res] of responses) {
        const content = res.content?.["application/json"]?.schema;
        const type = content ? (schemaName(content.$ref) || content.type || "object") : "—";
        lines.push(`| ${code} | ${(res.description ?? "").replace(/\|/g, "\\|").slice(0, 60)} | ${type} |`);
      }
    }
    lines.push("");
  }
}

const schemas = Object.entries(spec.components?.schemas ?? {}).sort(([a], [b]) => a.localeCompare(b));
if (schemas.length) {
  lines.push("## 数据模型");
  lines.push("");
  for (const [name, schema] of schemas) {
    lines.push(`### ${name}`);
    const props = Object.entries(schema.properties ?? {});
    if (!props.length) {
      lines.push("", "（无字段）", "");
      continue;
    }
    lines.push("", "| 字段 | 类型 | 必填 | 说明 |", "| --- | --- | --- | --- |");
    for (const [prop, def] of props) {
      const type = def.type ?? (schemaName(def.$ref) || (def.items?.type ? `array<${def.items.type}>` : "—"));
      const required = (schema.required ?? []).includes(prop) ? "是" : "否";
      lines.push(`| \`${prop}\` | ${type} | ${required} | ${(def.description ?? "").replace(/\|/g, "\\|").slice(0, 60)} |`);
    }
    lines.push("");
  }
}

mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, lines.join("\n") + "\n");
console.log(`wrote ${output} (${lines.length} lines)`);
