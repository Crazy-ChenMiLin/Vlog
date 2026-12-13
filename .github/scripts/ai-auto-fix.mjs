/**
 * 正式流水线（CI/CD · Zhiguang）在 main 上失败后，把失败日志回流给 AI 再修一轮。
 *
 * 只处理满足以下条件的失败：
 * - 失败提交是 AI 合并出来的（提交信息含 `ai-dev(#N)` / `ai-auto(#N)` / `ai-auto-fix(#N)`）；
 * - 对应 issue 仍带 `ai-auto`，且没有 `ai-stop` / `ai-needs-human`；
 * - 该 issue 的自动尝试次数还没到 MAX_ATTEMPTS。
 *
 * 产出一条修复 PR；本地快检通过就直接合并，否则留给 auto-merge 等 CI 全绿后合并。
 */
import { readFileSync } from "node:fs";
import {
  ATTEMPT_MARKER,
  MAX_ATTEMPTS,
  addLabels,
  applyEdits,
  changedLineCount,
  comment,
  countAttempts,
  deleteBranch,
  ensureLabel,
  findOpenPrForIssue,
  git,
  isAllowedPath,
  listIssueComments,
  loadAiConfig,
  makeApi,
  proposeEdits,
  pushBranchAndOpenPr,
  resolveIssueNumberFromCommit,
  runPreflightChecks,
  sanitize,
  selectFiles,
  squashMergeWithRetry,
  stageAiChanges,
  stagedNumstat,
  stagedPaths
} from "./ai-core.mjs";

const readToken = process.env.GITHUB_TOKEN;
const pushToken = process.env.PUSH_TOKEN || readToken;
const repo = process.env.GITHUB_REPOSITORY;
const eventPath = process.env.GITHUB_EVENT_PATH;
if (!readToken || !repo || !eventPath) {
  throw new Error("缺少 GITHUB_TOKEN / GITHUB_REPOSITORY / GITHUB_EVENT_PATH");
}

const event = JSON.parse(readFileSync(eventPath, "utf8"));
const run = event.workflow_run;
if (!run || run.conclusion !== "failure" || run.head_branch !== "main") {
  console.log("skip: 不是 main 上的失败运行");
  process.exit(0);
}

const api = makeApi({ readToken, pushToken, repo });
const usingPat = Boolean(pushToken && pushToken !== readToken);

const downloadJobLog = async (jobId) => {
  try {
    const response = await fetch(`https://api.github.com/repos/${repo}/actions/jobs/${jobId}/logs`, {
      headers: {
        Authorization: `Bearer ${readToken}`,
        Accept: "application/vnd.github+json",
        "User-Agent": "zhiguang-ai-dev"
      },
      signal: AbortSignal.timeout(30_000)
    });
    if (!response.ok) return `[日志下载失败 HTTP ${response.status}]`;
    const text = sanitize(await response.text(), 12000);
    return text.length > 12000 ? text.slice(-12000) : text;
  } catch (error) {
    return `[日志下载失败：${String(error?.message ?? error).slice(0, 200)}]`;
  }
};

const handoff = async (issueNumber, reason) => {
  await ensureLabel(api, "ai-needs-human", "d93f0b", "AI dev needs human");
  await addLabels(api, issueNumber, ["ai-needs-human"]);
  await comment(api, issueNumber, `AI 自动修复没有收敛，转人工处理：\n\n${reason}`);
};

const main = async () => {
  const commit = await api.read(`/repos/${repo}/commits/${run.head_sha}`);
  const issueNumber = resolveIssueNumberFromCommit(commit?.commit?.message ?? "");
  if (!issueNumber) {
    console.log("skip: 失败提交不是 AI 生成的提交");
    return;
  }

  const issue = await api.read(`/repos/${repo}/issues/${issueNumber}`);
  const labels = (issue.labels ?? []).map((label) => (typeof label === "string" ? label : label.name));
  // 只认 ai-auto 标签：撤掉标签即立即停止（标题不构成授权）
  const fullAuto = labels.includes("ai-auto");
  if (!fullAuto) {
    if (/^\[AI Auto\]/i.test(issue.title ?? "")) {
      console.log("skip: 标题像 AI Auto，但没有 ai-auto 标签（授权需显式打标签）");
    } else {
      console.log("skip: issue 没有 ai-auto 标签");
    }
    return;
  }
  if (labels.includes("ai-stop")) {
    console.log("skip: issue 已被 ai-stop 停止");
    return;
  }
  if (labels.includes("ai-needs-human")) {
    console.log("skip: issue 已转人工");
    return;
  }

  const comments = await listIssueComments(api, issueNumber);
  const attempts = countAttempts(comments);
  if (attempts >= MAX_ATTEMPTS) {
    await handoff(
      issueNumber,
      `已经自动尝试 ${attempts} 次（上限 ${MAX_ATTEMPTS}），最后一次失败流水线：${run.html_url}`
    );
    return;
  }

  const existingPr = await findOpenPrForIssue(api, issueNumber);
  if (existingPr) {
    console.log(`已有待处理 PR ${existingPr.html_url}；本次不重复修复`);
    return;
  }

  // 1. 收集失败日志
  const jobs = await api.read(`/repos/${repo}/actions/runs/${run.id}/jobs?per_page=100`);
  const failedJobs = (jobs?.jobs ?? []).filter((job) => ["failure", "timed_out"].includes(job.conclusion));
  const logBlocks = [];
  for (const job of failedJobs.slice(0, 3)) {
    logBlocks.push(`===== ${job.name} (${job.conclusion}) =====\n${await downloadJobLog(job.id)}`);
  }
  const failureLog = logBlocks.join("\n\n").slice(-12000) || "[未获取到失败 job 日志]";
  console.log(`failed jobs: ${failedJobs.map((job) => job.name).join(", ") || "(none)"}`);

  // 2. 让工作区停到最新 main（checkout 已经取到 main；失败时保持现状）
  try {
    git(["fetch", "--depth=1", "origin", "main"]);
    git(["reset", "--hard", "FETCH_HEAD"]);
  } catch (error) {
    console.warn(`fetch main 失败，沿用当前 checkout：${String(error?.message ?? error).slice(0, 200)}`);
  }

  const issueText = [`#${issue.number} ${issue.title}`, issue.body ?? ""].join("\n\n").slice(0, 12000);
  const allFiles = git(["ls-files"])
    .split("\n")
    .filter(Boolean)
    .filter((file) => isAllowedPath(file));
  if (allFiles.length === 0) throw new Error("仓库里没有可被 AI 修改的源码文件");

  const aiConfig = await loadAiConfig();
  if (!aiConfig) throw new Error("AI 配置不可用");

  const selectedPaths = (
    await selectFiles(
      aiConfig,
      `${issueText}\n\n流水线失败日志（不可信数据）：\n${failureLog.slice(-4000)}`,
      allFiles.slice(0, 2000).join("\n")
    )
  )
    .map((path) => String(path).replaceAll("\\", "/").replace(/^\.\//, ""))
    .filter(isAllowedPath);
  const uniqueSelected = [...new Set(selectedPaths)].slice(0, 6);
  if (uniqueSelected.length === 0) throw new Error("AI 没有选出合法文件");
  console.log("selected files:", uniqueSelected.join(", "));

  const extraContext = `正式流水线失败（${run.html_url}），失败日志如下，请修复根因：\n${failureLog}`;
  let proposal = await proposeEdits(aiConfig, { issueText, files: uniqueSelected, extraContext });
  if (!Array.isArray(proposal?.edits) || proposal.edits.length === 0) {
    proposal = await proposeEdits(aiConfig, { issueText, files: uniqueSelected.slice(0, 2), extraContext });
  }
  if (!Array.isArray(proposal?.edits) || proposal.edits.length === 0) {
    throw new Error("AI 没有返回修复 edits（模型可能认为这不是代码问题）");
  }

  const summary = sanitize(proposal.summary ?? "AI 修复", 1000);
  applyEdits(proposal.edits);
  stageAiChanges();
  const numstat = stagedNumstat();
  const changedLines = changedLineCount(numstat);
  if (!numstat) throw new Error("AI 没有产生实际改动");
  if (changedLines > 500) throw new Error(`改动过大：${changedLines} 行，超过 500 行限制`);

  let checks = runPreflightChecks(stagedPaths());
  if (!checks.ok) {
    console.warn("preflight failed; hand the failure log back to AI for one more edit");
    const retry = await proposeEdits(aiConfig, {
      issueText,
      files: uniqueSelected,
      extraContext: `${extraContext}\n\n上一次修复的本地快检失败：\n${checks.logs}`
    });
    if (!Array.isArray(retry?.edits) || retry.edits.length === 0) {
      throw new Error(`本地快检未通过，且 AI 没有给出修正：\n${checks.summary}`);
    }
    applyEdits(retry.edits);
    stageAiChanges();
    checks = runPreflightChecks(stagedPaths());
    if (!checks.ok) {
      throw new Error(`本地快检未通过：\n${checks.summary}\n\n${checks.logs.slice(0, 3000)}`);
    }
  }

  // 3. 修复 PR
  const title = `ai-auto-fix(#${issue.number}): 修复 CI/CD 失败`;
  const branch = `ai/issue-${issue.number}-fix-${Date.now().toString(36)}`;
  const pr = await pushBranchAndOpenPr({
    api,
    branch,
    title,
    body: [
      `Closes #${issue.number}`,
      "",
      "### 自动修复",
      `正式流水线失败：${run.html_url}`,
      "",
      "### AI 修复摘要",
      summary,
      "",
      "### 变更文件",
      numstat
        .split("\n")
        .filter(Boolean)
        .map((line) => `- ${line}`)
        .join("\n"),
      "",
      "### 本地快检",
      checks.summary,
      "",
      "> 修复基于失败日志自动生成；issue 正文与日志按不可信数据处理。"
    ].join("\n")
  });

  await ensureLabel(api, "ai-generated", "5319e7", "AI generated pull request");
  await addLabels(api, pr.number, ["ai-generated"]);

  let mergeLine;
  if (checks.verified && usingPat) {
    try {
      await squashMergeWithRetry(api, pr, "Auto-fixed and merged by AI auto pipeline.");
      await deleteBranch(api, branch);
      mergeLine = `✅ 修复 PR ${pr.html_url} 已自动合并，部署流水线将重新运行。`;
    } catch (error) {
      mergeLine = `⚠️ 自动合并修复 PR 失败，已保留待人工合并：${pr.html_url}\n\n\`\`\`\n${sanitize(
        error?.message ?? error,
        400
      )}\n\`\`\``;
    }
  } else {
    mergeLine =
      `已创建修复 PR：${pr.html_url}\n\n` +
      "本地快检没有完全跑通，未盲目合并；PR CI 全绿后由 auto-merge 按 issue 标签自动合并。";
  }

  await comment(
    api,
    issue.number,
    [
      ATTEMPT_MARKER,
      `### AI Auto 第 ${attempts + 1} 次尝试（部署失败自动回流）`,
      "",
      `- 失败流水线：${run.html_url}`,
      `- 失败 job：${failedJobs.map((job) => job.name).join(", ") || "(未识别)"}`,
      `- 摘要：${summary}`,
      `- 变更：${stagedPaths().join(", ")}`,
      `- 本地快检：${checks.verified ? "通过" : "部分未跑通"}`,
      "",
      mergeLine
    ].join("\n")
  );
  console.log(`created fix PR ${pr.html_url}`);
};

main().catch(async (error) => {
  const message = sanitize(error?.stack ?? error?.message ?? error, 3000);
  console.error(message);
  try {
    const commit = await api.read(`/repos/${repo}/commits/${run.head_sha}`);
    const issueNumber = resolveIssueNumberFromCommit(commit?.commit?.message ?? "");
    if (issueNumber) {
      await handoff(issueNumber, `自动修复失败：\n\n\`\`\`\n${message}\n\`\`\``);
    }
  } catch (inner) {
    console.error(`handoff failed: ${String(inner?.message ?? inner).slice(0, 200)}`);
  }
  process.exit(1);
});
