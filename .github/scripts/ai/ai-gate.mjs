// AI 部署审批 gate：从 Nacos 读配置 → diff 本次提交 → 调大模型 → REJECT 时退出 1（阻止部署）。
// 依赖 Node 20+ 内置 fetch，无需 npm install。
import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, mkdtempSync, readFileSync, rmSync, rmdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const summaryPath = process.env.GITHUB_STEP_SUMMARY;
let summaryWritten = false;
const fence = (text) =>
  "```text\n" + String(text).replace(/```/g, "` ` `") + "\n```";
const writeSummary = (markdown) => {
  if (!markdown || summaryWritten) return;
  summaryWritten = true;
  if (!summaryPath) return;
  try {
    appendFileSync(summaryPath, markdown.endsWith("\n") ? markdown : `${markdown}\n`);
  } catch {
    // 摘要写失败不应掩盖真正的审批结果
  }
};
const defaultErrorSummary = (msg) =>
  `## AI 审批：失败（阻止部署）\n\n${fence(msg)}\n`;
const fail = (msg, summaryMarkdown) => {
  writeSummary(summaryMarkdown ?? defaultErrorSummary(msg));
  console.error(`::error::${msg}`);
  process.exit(1);
};
// 任何外部请求都必须有超时，否则网络不通时会把整条流水线拖到 job 超时
// 配置读取走内网 Nacos，15s 足够；模型生成给更长的预算，free 模型排队/长 diff 时 20s 很容易超时
const CONFIG_TIMEOUT_MS = 15_000;
const configuredTimeout = Number(process.env.AI_GATE_TIMEOUT_MS);
const LLM_TIMEOUT_MS =
  Number.isFinite(configuredTimeout) && configuredTimeout > 0 ? configuredTimeout : 240_000;
const fetchWithTimeout = (url, opts = {}, timeoutMs = CONFIG_TIMEOUT_MS) =>
  fetch(url, { ...opts, signal: AbortSignal.timeout(timeoutMs) });
const log = (msg) => console.log(msg);

// ---------- 0. 显式跳过（可审计） ----------
// 提交信息带 [skip-ai-gate] 时直接放行，用于门禁误判时的紧急修复。
// 优先用 workflow 传入的 COMMIT_MESSAGE；未传时直接读当前提交 message，
// 这样给门禁本身加这个能力的提交也能靠自身标记通过，避免“门禁改不了自己”的死锁。
let commitMessage = process.env.COMMIT_MESSAGE || "";
if (!commitMessage) {
  try {
    commitMessage = execFileSync("git", ["log", "-1", "--pretty=%B", process.env.HEAD_SHA || "HEAD"], {
      encoding: "utf8"
    });
  } catch {
    commitMessage = "";
  }
}
if (commitMessage.includes("[skip-ai-gate]")) {
  log("提交信息包含 [skip-ai-gate]，跳过 AI 审批（已留痕，可审计）。");
  writeSummary(
    "## AI 审批：跳过（提交含 `[skip-ai-gate]`）\n\n" +
      "提交信息显式声明跳过门禁，请人工复核该改动是否安全。\n"
  );
  process.exit(0);
}

// ---------- 1. 读取配置 ----------
const loadConfig = async () => {
  // 本地调试可用 AI_GATE_CONFIG_FILE 指向一个 JSON 文件，绕过 Nacos
  const file = process.env.AI_GATE_CONFIG_FILE;
  if (file) {
    return JSON.parse(readFileSync(file, "utf8"));
  }

  const address = (process.env.NACOS_SERVER_ADDR || "").replace(/\/+$/, "");
  const namespace = process.env.NACOS_NAMESPACE || "zhiguang-prod";
  const group = process.env.NACOS_GROUP || "ZHIGUANG_GROUP";
  const dataId = process.env.NACOS_DATA_ID || "zhiguang-ai-review.json";
  const user = process.env.NACOS_USERNAME;
  const pass = process.env.NACOS_PASSWORD;
  if (!address || !user || !pass) {
    fail("缺少 NACOS_SERVER_ADDR / NACOS_USERNAME / NACOS_PASSWORD");
  }
  const base = address.startsWith("http") ? address : `http://${address}`;

  const loginRes = await fetchWithTimeout(`${base}/nacos/v3/auth/user/login`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ username: user, password: pass })
  });
  const login = await loginRes.json();
  const token = login.accessToken;
  if (!token) fail(`Nacos 登录失败：${JSON.stringify(login).slice(0, 300)}`);

  // 依次尝试的命名空间：优先生产命名空间，再兼容 public（截图里配置就放这里）
  const candidates = [namespace, "public", ""].filter((v, i, a) => a.indexOf(v) === i);
  for (const ns of candidates) {
    const cfgRes = await fetchWithTimeout(
      `${base}/nacos/v3/client/cs/config?` +
        new URLSearchParams({ namespaceId: ns, groupName: group, dataId }),
      { headers: { accessToken: token } }
    );
    const cfg = await cfgRes.json();
    const content = cfg.code === 0 ? cfg.data?.content : null;
    if (content) {
      log(`从 Nacos 命名空间 ${ns || "public"} 读取到审批配置`);
      return JSON.parse(content);
    }
  }
  fail(`在所有候选命名空间（${candidates.join(", ")}）都读不到 ${group}/${dataId}`);
};

let cfg;
try {
  cfg = await loadConfig();
} catch (error) {
  const message = String(error?.message ?? error).slice(0, 300);
  fail(
    `AI 审批配置读取失败（${message}），强制门禁阻止部署`,
    `## AI 审批：配置读取失败（阻止部署）\n\n${fence(message)}\n`
  );
}
const baseUrl = String(cfg["base-url"] || cfg.baseUrl || "").replace(/\/+$/, "");
const apiKey = cfg["api-key"] || cfg.apiKey;
const model = cfg.model;
if (!baseUrl || !apiKey || !model) fail("配置缺少 base-url / api-key / model");

// ---------- 2. 拿本次提交的 diff ----------
let before = process.env.BASE_SHA || "";
const head = process.env.HEAD_SHA || "HEAD";
if (!before || /^0+$/.test(before)) before = "HEAD~1";
// checkout 只拉最近两个提交；多提交推送时基准提交可能不在本地，单独拉一次，避免 fetch-depth: 0 全量拉取拖死 job。
try {
  execFileSync("git", ["cat-file", "-e", `${before}^{commit}`], { stdio: "ignore" });
} catch {
  if (!/^[0-9a-f]{7,40}$/i.test(before)) {
    fail(`找不到基准提交 ${before}，无法生成审批 diff`);
  }
  log(`本地缺少基准提交 ${before}，单独拉取该提交`);
  try {
    execFileSync("git", ["fetch", "--no-tags", "--depth=1", "origin", before], { stdio: "inherit" });
  } catch (error) {
    fail(`拉取基准提交 ${before} 失败：${String(error?.message ?? error).slice(0, 300)}`);
  }
}
const gitOptions = { encoding: "utf8", maxBuffer: 20 * 1024 * 1024 };
const openApiSnapshots = ["zhiguang_be/docs/API interface/openapi.json", "zhiguang_fe/public/openapi.json"];
const readFormattedSnapshot = (ref, path) => {
  if (!execFileSync("git", ["ls-tree", ref, "--", path], gitOptions).trim()) return "";
  const source = execFileSync("git", ["show", `${ref}:${path}`], gitOptions);
  return JSON.stringify(JSON.parse(source.replace(/^\uFEFF/, "")), null, 2) + "\n";
};
const getOpenApiDiff = (path, directory) => {
  const previousFile = join(directory, "before.json");
  const nextFile = join(directory, "after.json");
  writeFileSync(previousFile, readFormattedSnapshot(before, path));
  writeFileSync(nextFile, readFormattedSnapshot(head, path));
  const result = spawnSync("git", ["diff", "--no-index", "--no-color", "--", previousFile, nextFile], gitOptions);
  if (result.error) throw result.error;
  if (result.status === 0) return `### ${path}\n仅格式变化，OpenAPI 内容一致。\n`;
  if (result.status !== 1) throw new Error(`OpenAPI diff 失败：${path}\n${result.stderr}`);
  const firstHunk = result.stdout.indexOf("\n@@");
  if (firstHunk < 0) throw new Error(`OpenAPI diff 缺少变更内容：${path}`);
  return `### ${path}（格式化后的 OpenAPI 差异）${result.stdout.slice(firstHunk)}`;
};

let diff;
try {
  const range = `${before}..${head}`;
  const changedSnapshots = execFileSync("git", ["diff", "--name-only", "--no-renames", "-z", range, "--", ...openApiSnapshots], gitOptions)
    .split("\0").filter(Boolean);
  diff = execFileSync("git", ["diff", range, "--", ".", ...openApiSnapshots.map(path => `:(exclude)${path}`)], gitOptions);
  if (changedSnapshots.length > 0) {
    const directory = mkdtempSync(join(tmpdir(), "zhiguang-ai-gate-"));
    try {
      diff += "\n" + changedSnapshots.map(path => getOpenApiDiff(path, directory)).join("\n");
    } finally {
      rmSync(join(directory, "before.json"), { force: true });
      rmSync(join(directory, "after.json"), { force: true });
      rmdirSync(directory);
    }
  }
} catch (e) {
  fail(`git diff 失败：${String(e.message).slice(0, 300)}`);
}
if (!diff.trim()) {
  writeSummary("## AI 审批：跳过（无代码改动）\n\n本次提交没有代码改动。\n");
  log("本次提交没有代码改动，放行。");
  process.exit(0);
}

const MAX_DIFF = 160_000;
if (diff.length > MAX_DIFF) {
  const manifest = execFileSync("git", ["diff", "--stat=160", `${before}..${head}`], gitOptions);
  const prefix = `变更文件清单（以下 diff 已截断）：\n${manifest}\n`;
  diff = prefix + diff.slice(0, Math.max(0, MAX_DIFF - prefix.length)) + "\n...[diff 过长已截断]";
}

// ---------- 3. 调大模型 ----------
const startedAt = Date.now();
log(`调用 ${model} @ ${baseUrl} 审批 ${diff.length} 字符的 diff（超时 ${Math.round(LLM_TIMEOUT_MS / 1000)}s）`);
let llmRes;
const ATTEMPTS = 3;
for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
try {
  llmRes = await fetchWithTimeout(`${baseUrl}/chat/completions`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
  body: JSON.stringify({
    model,
    temperature: 0.1,
    // 结论只需首行 APPROVE/REJECT + 简述；输出预算过大时推理模型会拖长生成，
    // 12k+ 字符的 diff 约 60–90s 后被上游以 502 中断（fail-closed 会误拦部署）。
    // 1024 足够输出完整结论，并把大 diff 的审批耗时压到 10s 内。
    max_tokens: 1024,
    messages: [
      {
        role: "system",
        content:
          "你是资深代码审批员。审查下面的 git diff，只关注真正的 bug、安全漏洞、性能问题、" +
          "破坏性改动和数据丢失风险。第一行必须单独输出 APPROVE 或 REJECT，随后用中文简述理由，" +
          "若输入标记 diff 已截断，不要仅凭未显示的片段判定实现未提交。" +
          "不要复述 diff。即使模型习惯用其他语言，第一行也必须是 APPROVE 或 REJECT。"
      },
      { role: "user", content: `请审批以下改动：\n\n${diff}` }
    ]
  })
  }, LLM_TIMEOUT_MS);
  // 5xx/429 是上游偶发错误（Magpie 上游 502 常见），退避后重试，避免一次抖动就拦部署
  if ((llmRes.status >= 500 || llmRes.status === 429) && attempt < ATTEMPTS) {
    log(`第 ${attempt} 次审批调用返回 HTTP ${llmRes.status}，退避重试`);
    await new Promise((resolve) => setTimeout(resolve, 3000 * attempt));
    continue;
  }
  break;
} catch (error) {
  const messageText = String(error?.message ?? error).slice(0, 300);
  if (attempt < ATTEMPTS) {
    log(`第 ${attempt} 次审批调用失败（${messageText}），重试一次`);
    continue;
  }
  const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1);
  fail(
    `AI 审批调用失败（${messageText}），强制门禁阻止部署`,
    [
      "## AI 审批：调用失败（阻止部署）",
      "",
      `- 模型：\`${model}\``,
      `- 接口：\`${baseUrl}\``,
      `- diff：${diff.length} 字符`,
      `- 耗时：${elapsed}s`,
      "",
      fence(messageText),
      ""
    ].join("\n")
  );
}
}
if (!llmRes.ok) {
  const errorBody = await llmRes.text().catch(() => "");
  fail(
    `LLM 返回 HTTP ${llmRes.status}，强制门禁阻止部署`,
    [
      `## AI 审批：HTTP ${llmRes.status}（阻止部署）`,
      "",
      `- 模型：\`${model}\``,
      `- 接口：\`${baseUrl}\``,
      `- diff：${diff.length} 字符`,
      "",
      "### 响应体",
      "",
      fence(errorBody.slice(0, 2000)),
      ""
    ].join("\n")
  );
}
const rawBody = await llmRes.text().catch(() => "");
let data;
try {
  data = JSON.parse(rawBody);
} catch (error) {
  const messageText = String(error?.message ?? error).slice(0, 300);
  fail(
    `LLM 返回内容不是 JSON（${messageText}），强制门禁阻止部署`,
    [
      "## AI 审批：响应不是 JSON（阻止部署）",
      "",
      `- 模型：\`${model}\``,
      `- 接口：\`${baseUrl}\``,
      "",
      "### 原始响应",
      "",
      fence(rawBody.slice(0, 2000)),
      ""
    ].join("\n")
  );
}
const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1);
const choice = data.choices?.[0];
const message = choice?.message;
const rawContent = message?.content;
const verdict = typeof rawContent === "string" ? rawContent.trim() : "";
const metaLines = [
  `- 模型：\`${model}\``,
  `- 接口：\`${baseUrl}\``,
  `- diff：${diff.length} 字符`,
  `- 耗时：${elapsed}s`,
  `- 超时：${Math.round(LLM_TIMEOUT_MS / 1000)}s`,
  `- finish_reason：${choice?.finish_reason ?? "—"}`,
  `- usage：\`${JSON.stringify(data.usage ?? {})}\``
].join("\n");

if (!verdict) {
  const diagnostic = {
    finish_reason: choice?.finish_reason ?? null,
    message_keys: message && typeof message === "object" ? Object.keys(message) : null,
    content_type: typeof rawContent,
    content_length: typeof rawContent === "string" ? rawContent.length : null,
    reasoning_length:
      typeof message?.reasoning_content === "string" ? message.reasoning_content.length : null,
    usage: data.usage ?? null
  };
  log("AI 响应诊断：");
  log(JSON.stringify(diagnostic, null, 2));
  fail(
    `模型没有返回审批结论；诊断：${JSON.stringify(diagnostic)}`,
    [
      "## AI 审批：未获得结论（阻止部署）",
      "",
      metaLines,
      "",
      "### 响应诊断",
      "",
      fence(JSON.stringify(diagnostic, null, 2)),
      "",
      "### 响应预览",
      "",
      fence(JSON.stringify(data).slice(0, 2000)),
      ""
    ].join("\n")
  );
}

log("AI 原始回复：");
log(verdict);

const headLines = verdict.split("\n").slice(0, 8).join("\n").toUpperCase();
if (/\bREJECT\b/.test(headLines)) {
  fail(
    "AI 审批结论为 REJECT，阻止部署。详见 Job Summary。",
    [
      "## AI 审批：REJECT（阻止部署）",
      "",
      metaLines,
      "",
      "### AI 回复",
      "",
      fence(verdict),
      ""
    ].join("\n")
  );
}
if (!/\bAPPROVE\b/.test(headLines)) {
  fail(
    "无法从模型输出中识别 APPROVE/REJECT，保守起见阻止部署。",
    [
      "## AI 审批：未识别结论（阻止部署）",
      "",
      metaLines,
      "",
      "### AI 回复",
      "",
      fence(verdict),
      ""
    ].join("\n")
  );
}

writeSummary(
  [
    "## AI 审批：APPROVE ✅",
    "",
    metaLines,
    "",
    "### AI 回复",
    "",
    fence(verdict),
    ""
  ].join("\n")
);
log(`::notice::AI 审批结论：APPROVE（模型 ${model}，耗时 ${elapsed}s）`);
log("AI 审批结论为 APPROVE，放行部署。");
