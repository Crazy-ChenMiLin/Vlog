#!/usr/bin/env node
// 检查 MCP / CLI 手写的接口依赖是否仍与 OpenAPI 快照一致。
// 由 CLI / MCP 的 CI 与自动发布 workflow 调用；不需要任何依赖。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const SPEC_PATH = path.join(ROOT, "zhiguang_be", "docs", "API interface", "openapi.json");

const spec = JSON.parse(fs.readFileSync(SPEC_PATH, "utf8"));

/**
 * consumer：谁在用
 * method/path：接口
 * bodyFields：该消费者会提交的 JSON 字段（后端新增必填字段时必须也在其中）
 * noBody：该消费者不发送请求体（接口的 requestBody 不能是必填）
 * queryParams：该消费者会提交的 query 参数名
 */
const requirements = [
  // ── zhiguang_cli ──
  { consumer: "CLI", method: "POST", path: "/api/v1/auth/login", bodyFields: ["identifier", "identifierType", "password", "code"] },
  { consumer: "CLI", method: "POST", path: "/api/v1/auth/send-code", bodyFields: ["identifier", "identifierType", "scene", "deliveryEmail"] },
  { consumer: "CLI", method: "POST", path: "/api/v1/auth/register", bodyFields: ["identifier", "identifierType", "code", "password", "agreeTerms"] },
  { consumer: "CLI", method: "POST", path: "/api/v1/auth/password/reset", bodyFields: ["identifier", "identifierType", "code", "newPassword"] },
  { consumer: "CLI", method: "POST", path: "/api/v1/auth/token/refresh", bodyFields: ["refreshToken"] },
  { consumer: "CLI", method: "POST", path: "/api/v1/auth/logout", bodyFields: ["refreshToken"] },
  { consumer: "CLI", method: "GET", path: "/api/v1/auth/me" },
  { consumer: "CLI", method: "POST", path: "/api/v1/knowposts/drafts", noBody: true },
  { consumer: "CLI", method: "POST", path: "/api/v1/storage/presign", bodyFields: ["scene", "postId", "contentType", "ext"] },
  { consumer: "CLI", method: "POST", path: "/api/v1/knowposts/{id}/content/confirm", bodyFields: ["objectKey", "etag", "size", "sha256"] },
  { consumer: "CLI", method: "PATCH", path: "/api/v1/knowposts/{id}", bodyFields: ["title", "tags", "imgUrls", "videoUrl", "visible", "isTop", "description"] },
  { consumer: "CLI", method: "POST", path: "/api/v1/knowposts/{id}/publish", noBody: true },
  { consumer: "CLI", method: "GET", path: "/api/v1/knowposts/mine" },
  { consumer: "CLI", method: "GET", path: "/api/v1/knowposts/detail/{id}" },
  { consumer: "CLI", method: "GET", path: "/api/v1/knowposts/feed", queryParams: ["page", "size", "priceType"] },
  { consumer: "CLI", method: "GET", path: "/api/v1/search", queryParams: ["q", "size", "tags", "after", "priceType"] },
  { consumer: "CLI", method: "GET", path: "/api/v1/search/suggest", queryParams: ["prefix", "size"] },
  { consumer: "CLI", method: "GET", path: "/api/v1/geo/posts/{id}.md" },
  { consumer: "CLI", method: "GET", path: "/api/v1/know-posts-bot/feed", queryParams: ["page", "size", "channel"] },
  { consumer: "CLI", method: "GET", path: "/api/v1/know-posts-bot/channels" },
  { consumer: "CLI", method: "GET", path: "/api/v1/sites", queryParams: ["q", "category"] },
  { consumer: "CLI", method: "GET", path: "/api/v1/geo/llms.txt" },
  { consumer: "CLI", method: "GET", path: "/api/v1/comments", queryParams: ["postId", "page", "size"] },
  { consumer: "CLI", method: "POST", path: "/api/v1/comments", bodyFields: ["postId", "content"] },
  { consumer: "CLI", method: "PATCH", path: "/api/v1/knowposts/{id}/visibility", bodyFields: ["visible"] },
  { consumer: "CLI", method: "PATCH", path: "/api/v1/knowposts/{id}/top", bodyFields: ["isTop"] },
  { consumer: "CLI", method: "DELETE", path: "/api/v1/knowposts/{id}" },

  // ── zhiguang_mcp 的 7 个精选工具（全量通用工具由 build.mjs 从 OpenAPI 生成，无需在此列举）──
  { consumer: "MCP", method: "GET", path: "/api/v1/search", queryParams: ["q", "size", "tags", "priceType"] },
  { consumer: "MCP", method: "GET", path: "/api/v1/knowposts/detail/{id}" },
  { consumer: "MCP", method: "GET", path: "/api/v1/geo/posts/{id}.md" },
  { consumer: "MCP", method: "GET", path: "/api/v1/knowposts/feed", queryParams: ["page", "size", "priceType"] },
  { consumer: "MCP", method: "GET", path: "/api/v1/know-posts-bot/feed", queryParams: ["page", "size", "channel"] },
  { consumer: "MCP", method: "GET", path: "/api/v1/know-posts-bot/channels" },
  { consumer: "MCP", method: "GET", path: "/api/v1/geo/llms.txt" },
];

const failures = [];
const fail = (req, message) => failures.push(`[${req.consumer}] ${req.method} ${req.path}：${message}`);

function resolveSchema(schema, depth = 0) {
  if (!schema || typeof schema !== "object" || depth > 8) return schema ?? {};
  if (schema.$ref) {
    const prefix = "#/components/schemas/";
    if (!schema.$ref.startsWith(prefix)) return schema;
    const name = schema.$ref.slice(prefix.length);
    return resolveSchema(spec.components?.schemas?.[name], depth + 1);
  }
  if (Array.isArray(schema.allOf)) {
    const merged = { type: "object", properties: {}, required: [] };
    for (const part of schema.allOf) {
      const resolved = resolveSchema(part, depth + 1);
      Object.assign(merged.properties, resolved.properties ?? {});
      if (Array.isArray(resolved.required)) merged.required.push(...resolved.required);
    }
    return merged;
  }
  return schema;
}

function getOperation(req) {
  const item = spec.paths?.[req.path];
  const op = item?.[req.method.toLowerCase()];
  if (!item || !op) {
    fail(req, "OpenAPI 中找不到该路径/方法");
    return null;
  }
  return { item, op };
}

function checkPathParams(req, item, op) {
  const names = [...req.path.matchAll(/\{([^}]+)\}/g)].map((m) => m[1]);
  if (names.length === 0) return;
  const params = [...(item.parameters ?? []), ...(op.parameters ?? [])];
  for (const name of names) {
    const p = params.find((x) => x.in === "path" && x.name === name);
    if (!p) fail(req, `缺少路径参数 ${name}`);
    else if (p.required !== true) fail(req, `路径参数 ${name} 不是必填`);
  }
}

function checkQueryParams(req, item, op) {
  if (!req.queryParams?.length) return;
  const params = [...(item.parameters ?? []), ...(op.parameters ?? [])];
  for (const name of req.queryParams) {
    const p = params.find((x) => x.in === "query" && x.name === name);
    if (!p) fail(req, `缺少 query 参数 ${name}`);
  }
}

function checkBody(req, op) {
  const requestBody = op.requestBody;
  if (req.noBody) {
    if (requestBody?.required === true) fail(req, "requestBody 变成了必填，但该消费者不会发送 body");
    return;
  }
  if (!req.bodyFields?.length) return;

  const json = requestBody?.content?.["application/json"];
  if (!requestBody || !json?.schema) {
    fail(req, "缺少 application/json 请求体定义");
    return;
  }
  const schema = resolveSchema(json.schema);
  const props = schema.properties ?? {};
  const required = Array.isArray(schema.required) ? schema.required : [];

  for (const field of req.bodyFields) {
    if (!(field in props)) fail(req, `请求体字段 ${field} 已不存在`);
  }
  for (const field of required) {
    if (!req.bodyFields.includes(field)) {
      fail(req, `后端新增/保留了必填字段 ${field}，但该消费者不会提交它`);
    }
  }
}

for (const req of requirements) {
  const found = getOperation(req);
  if (!found) continue;
  checkPathParams(req, found.item, found.op);
  checkQueryParams(req, found.item, found.op);
  checkBody(req, found.op);
}

if (failures.length > 0) {
  console.error(`✗ 消费者契约检查失败（${failures.length} 项）：`);
  for (const message of failures) console.error(`  - ${message}`);
  console.error("\n修法：同步更新 zhiguang_cli / zhiguang_mcp 的调用，或确认后端改动是否兼容。");
  process.exit(1);
}

const counts = requirements.reduce((acc, req) => {
  acc[req.consumer] = (acc[req.consumer] ?? 0) + 1;
  return acc;
}, {});
console.log(`✓ 消费者契约检查通过：${Object.entries(counts).map(([k, v]) => `${k} ${v} 项`).join("，")}`);
