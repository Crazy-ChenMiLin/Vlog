/**
 * 契约一致性断言（编译期，无运行时开销）。
 *
 * 背景：前端 `src/types/*.ts` 是手写的，后端契约由注解生成到
 * `src/types/generated/openapi.d.ts`（openapi-typescript 生成，勿手改）。
 * 两边一旦漂移，`tsc` 会在这里直接报错——这就是「契约测试」落地的形式。
 *
 * 真实事故（2026-12）：`ProfileUpdateRequest` 曾多出一个 `phone?: string`，
 * 而后端 `ProfilePatchRequest` 根本没有该字段，导致「只改手机号」变成空请求、
 * 接口返回 400「未提交任何更新字段」，页面显示「保存失败」。本文件的
 * ExactKeys 断言可以在编译期拦住这类「多传字段」。
 *
 * 新增保护：为每个「前端会构造请求体」的接口加一行断言即可。
 */
import type { components, paths } from "./generated/openapi";
import type { AgentCreateRequest, AgentSendRequest } from "./agentWorkspace";
import type { AgentProjectCreateRequest, AgentTaskCreateRequest } from "./agentProject";
import type { ProfileUpdateRequest } from "./profile";

type Schemas = components["schemas"];

/** 断言 T 为 true；为 false 时编译报错 */
type Assert<T extends true> = T;

/**
 * 键集合必须完全相等：前端多一个字段（后端不认）或少一个字段都会判 false。
 * 只比字段名，不比字段类型（中文枚举等类型收窄是允许的）。
 */
type ExactKeys<A, B> = [Exclude<keyof A, keyof B>] extends [never]
  ? [Exclude<keyof B, keyof A>] extends [never]
    ? true
    : false
  : false;

/** 前端可赋值给后端契约（字段类型方向正确性） */
type Assignable<Frontend, Contract> = Frontend extends Contract ? true : false;

// ── 逐个接口的契约断言 ────────────────────────────────────────────────────
// PATCH /api/v1/profile
export type _ProfileKeys = Assert<ExactKeys<ProfileUpdateRequest, Schemas["ProfilePatchRequest"]>>;
export type _ProfileAssignable = Assert<Assignable<ProfileUpdateRequest, Schemas["ProfilePatchRequest"]>>;

// Agent Workspace: activate against the generated snapshot as soon as its new routes land.
// No shadow schema in generated files; an absent path is tracked by the route contract check.
type PostBody<P extends string> = P extends keyof paths
  ? paths[P] extends { post: { requestBody: { content: { "application/json": infer Body } } } }
    ? Body
    : never
  : never;
type RequestMatches<P extends string, Request> = P extends keyof paths
  ? ExactKeys<Request, PostBody<P>> extends true ? Assignable<Request, PostBody<P>> : false
  : true;
export type _AgentCreate = Assert<RequestMatches<"/api/v1/agent-workspace/conversations", AgentCreateRequest>>;
export type _AgentSend = Assert<RequestMatches<"/api/v1/agent-workspace/conversations/{id}/messages", AgentSendRequest>>;
export type _AgentProjectCreate = Assert<RequestMatches<"/api/v1/agent-workspace/projects", AgentProjectCreateRequest>>;
export type _AgentTaskCreate = Assert<RequestMatches<"/api/v1/agent-workspace/projects/{id}/tasks", AgentTaskCreateRequest>>;
