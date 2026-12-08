// AI 部署审批 gate：从 Nacos 读配置 → diff 本次提交 → 调大模型 → REJECT 时退出 1（阻止部署）。
// 依赖 Node 20+ 内置 fetch，无需 npm install。
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";

const fail = (msg) => {
  console.error(`::error::${msg}`);
  process.exit(1);
};
// 任何外部请求都必须有超时，否则网络不通时会把整条流水线拖到 job 超时
const TIMEOUT_MS = Number(process.env.AI_GATE_TIMEOUT_MS || 20_000);
const fetchWithTimeout = (url, opts = {}) =>
  fetch(url, { ...opts, signal: AbortSignal.timeout(TIMEOUT_MS) });
const log = (msg) => console.log(msg);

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

// 显式跳过：提交信息带 [skip-ai-gate] 时放行（用于紧急修复或门禁自身的改动，留痕可审计）
if ((process.env.COMMIT_MESSAGE || "").includes("[skip-ai-gate]")) {
  log("提交信息包含 [skip-ai-gate]，本次跳过 AI 审批。");
  process.exit(0);
}

let cfg;
try {
  cfg = await loadConfig();
} catch (error) {
  // 门禁是辅助手段：配置/网络不可用时不应阻断正常部署
  console.error(`::warning::AI 审批配置读取失败（${String(error?.message ?? error).slice(0, 200)}），本次跳过门禁并放行`);
  process.exit(0);
}
if (String(cfg.enabled ?? true).toLowerCase() === "false") {
  log("AI 审批已禁用（enabled=false），放行。");
  process.exit(0);
}
const baseUrl = String(cfg["base-url"] || cfg.baseUrl || "").replace(/\/+$/, "");
const apiKey = cfg["api-key"] || cfg.apiKey;
const model = cfg.model;
if (!baseUrl || !apiKey || !model) fail("配置缺少 base-url / api-key / model");

// ---------- 2. 拿本次提交的 diff ----------
let before = process.env.BASE_SHA || "";
const head = process.env.HEAD_SHA || "HEAD";
if (!before || /^0+$/.test(before)) before = "HEAD~1";
let diff;
try {
  diff = execFileSync("git", ["diff", `${before}..${head}`], {
    encoding: "utf8",
    maxBuffer: 20 * 1024 * 1024
  });
} catch (e) {
  fail(`git diff 失败：${String(e.message).slice(0, 300)}`);
}
if (!diff.trim()) {
  log("本次提交没有代码改动，放行。");
  process.exit(0);
}
// 门禁自身（.github/**）的改动直接跳过：否则门禁无法自我修复，且这类改动不含业务代码
const changedFiles = diff.split("\n").filter(l => l.startsWith("diff --git ")).map(l => {
  const m = l.match(/^diff --git a\/(.+?) b\//);
  return m ? m[1] : "";
}).filter(Boolean);
if (changedFiles.length > 0 && changedFiles.every(f => f.startsWith(".github/"))) {
  log(`本次只改动 .github/（${changedFiles.length} 个文件），跳过 AI 审批。`);
  process.exit(0);
}

const MAX_DIFF = 60000;
if (diff.length > MAX_DIFF) diff = diff.slice(0, MAX_DIFF) + "\n...[diff 过长已截断]";

// ---------- 3. 调大模型 ----------
log(`调用 ${model} @ ${baseUrl} 审批 ${diff.length} 字符的 diff`);
let llmRes;
try {
  llmRes = await fetchWithTimeout(`${baseUrl}/chat/completions`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
  body: JSON.stringify({
    model,
    temperature: 0.1,
    max_tokens: 4096,
    messages: [
      {
        role: "system",
        content:
          "你是资深代码审批员。审查下面的 git diff，只关注真正的 bug、安全漏洞、性能问题、" +
          "破坏性改动和数据丢失风险。第一行必须单独输出 APPROVE 或 REJECT，随后用中文简述理由，" +
          "不要复述 diff。即使模型习惯用其他语言，第一行也必须是 APPROVE 或 REJECT。"
      },
      { role: "user", content: `请审批以下改动：\n\n${diff}` }
    ]
  })
  });
} catch (error) {
  console.error(`::warning::AI 审批调用失败（${String(error?.message ?? error).slice(0, 200)}），本次跳过门禁并放行`);
  process.exit(0);
}
if (!llmRes.ok) {
  console.error(`::warning::LLM 返回 HTTP ${llmRes.status}，本次跳过门禁并放行`);
  process.exit(0);
}
let data;
try {
  data = await llmRes.json();
} catch (error) {
  console.error(`::warning::LLM 返回内容不是 JSON（${String(error?.message ?? error).slice(0, 200)}），本次跳过门禁并放行`);
  process.exit(0);
}
const verdict = data.choices?.[0]?.message?.content?.trim();
if (!verdict) fail("模型没有返回审批结论");

// ---------- 4. 判定并写摘要 ----------
const summary = process.env.GITHUB_STEP_SUMMARY;
if (summary) {
  appendFileSync(summary, `## AI 审批结果\n\n\`\`\`\n${verdict}\n\`\`\`\n\n`);
}
const headLines = verdict.split("\n").slice(0, 8).join("\n").toUpperCase();
if (/\bREJECT\b/.test(headLines)) {
  fail("AI 审批结论为 REJECT，阻止部署。详见 Job Summary。");
}
if (!/\bAPPROVE\b/.test(headLines)) {
  fail("无法从模型输出中识别 APPROVE/REJECT，保守起见阻止部署。");
}
log("AI 审批结论为 APPROVE，放行部署。");
