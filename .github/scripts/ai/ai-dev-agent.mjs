/**
 * Issue → AI 修改 → 本地快检 → PR →（ai-auto 模式）自动合并 → 正式部署流水线。
 *
 * 标签语义：
 * - `ai-dev`：只生成 PR，人工合并；PR CI 负责验证。
 * - `ai-auto`：全权交给 AI —— 本地快检通过后直接合并，随后由部署流水线做全量验证；
 *   部署失败会由 ai-auto-fix 自动再修一轮（最多 MAX_ATTEMPTS 次），超过转人工。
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
const dryRun = process.env.AI_DEV_DRY_RUN === "1";
if (!readToken || !repo || !eventPath) {
  throw new Error("缺少 GITHUB_TOKEN / GITHUB_REPOSITORY / GITHUB_EVENT_PATH");
}

const event = JSON.parse(readFileSync(eventPath, "utf8"));
const issue = event.issue;
if (!issue) {
  console.log("skip: not an issue event");
  process.exit(0);
}

const labels = (issue.labels ?? []).map((label) => (typeof label === "string" ? label : label.name));
// 标签是唯一授权语义；标题前缀只是模板的兜底触发（仓库里还没建 ai-auto 标签时也能用），
// 触发后会自动把标签补上，保证之后 auto-merge 的回查逻辑一致。
const viaTemplateTitle = /^\[AI Auto\]/i.test(String(issue.title ?? ""));
const fullAuto = labels.includes("ai-auto") || viaTemplateTitle;
if (!fullAuto && !labels.includes("ai-dev")) {
  console.log("skip: issue has neither ai-dev nor ai-auto");
  process.exit(0);
}
if (labels.includes("ai-stop")) {
  console.log("skip: issue is stopped by ai-stop");
  process.exit(0);
}

const api = makeApi({ readToken, pushToken, repo });
const usingPat = Boolean(pushToken && pushToken !== readToken);

// 只有仓库成员提交的 issue 才允许触发：runner 是 self-hosted + PAT，
// 如果仓库公开，任何陌生人都能用模板给 AI 派活、占用 runner 和模型额度。
const allowedAssociations = new Set(["OWNER", "MEMBER", "COLLABORATOR"]);
if (!allowedAssociations.has(issue.author_association ?? "NONE")) {
  await comment(
    api,
    issue.number,
    "已忽略 AI 自动化：仅仓库成员（OWNER / MEMBER / COLLABORATOR）提交的 issue 会交给 AI。"
  );
  console.log(`skip: untrusted issue author association=${issue.author_association}`);
  process.exit(0);
}

const handleFailure = async (error) => {
  const message = sanitize(error?.stack ?? error?.message ?? error, 3000);
  console.error(message);
  await comment(api, issue.number, `AI 开发 agent 失败，已转人工处理：\n\n\`\`\`\n${message}\n\`\`\``);
  await ensureLabel(api, "ai-needs-human", "d93f0b", "AI dev needs human");
  await addLabels(api, issue.number, ["ai-needs-human"]);
  process.exit(1);
};

const main = async () => {
  // 1. 尝试次数预算：ai-auto 最多自动尝试 MAX_ATTEMPTS 次
  const comments = await listIssueComments(api, issue.number);
  const attempts = countAttempts(comments);
  if (fullAuto && attempts >= MAX_ATTEMPTS) {
    await ensureLabel(api, "ai-needs-human", "d93f0b", "AI dev needs human");
    await addLabels(api, issue.number, ["ai-needs-human"]);
    await comment(
      api,
      issue.number,
      `已自动尝试 ${attempts} 次仍未收敛，转人工处理。人工修复后可新建一个 ai-auto issue 继续交给 AI。`
    );
    console.log(`skip: attempts=${attempts} >= ${MAX_ATTEMPTS}`);
    return;
  }

  // 2. 同一 issue 只维护一个 AI PR
  const existingPr = await findOpenPrForIssue(api, issue.number);
  if (existingPr) {
    console.log(`existing PR ${existingPr.html_url}; skip`);
    await comment(
      api,
      issue.number,
      `已存在 AI PR：${existingPr.html_url}，本次不重复创建。` +
        (fullAuto ? "自动合并会按本 issue 的标签继续推进。" : "")
    );
    return;
  }

  const issueText = [`#${issue.number} ${issue.title}`, issue.body ?? ""].join("\n\n").slice(0, 12000);
  const allFiles = git(["ls-files"])
    .split("\n")
    .filter(Boolean)
    .filter((file) => isAllowedPath(file));
  if (allFiles.length === 0) throw new Error("仓库里没有可被 AI 修改的源码文件");

  const aiConfig = await loadAiConfig();
  if (!aiConfig) throw new Error("AI 配置不可用（Nacos 读取失败或缺少 base-url / api-key / model）");

  const selectedPaths = (await selectFiles(aiConfig, issueText, allFiles.slice(0, 2000).join("\n")))
    .map((path) => String(path).replaceAll("\\", "/").replace(/^\.\//, ""))
    .filter(isAllowedPath);
  const uniqueSelected = [...new Set(selectedPaths)].slice(0, 6);
  if (uniqueSelected.length === 0) throw new Error("AI 没有选出合法文件");
  console.log("selected files:", uniqueSelected.join(", "));

  // 3. 生成修改（首次为空时按更少的文件重试一次）
  let proposal = await proposeEdits(aiConfig, { issueText, files: uniqueSelected });
  if (!Array.isArray(proposal?.edits) || proposal.edits.length === 0) {
    console.warn("first edit attempt empty; retry with fewer files");
    proposal = await proposeEdits(aiConfig, { issueText, files: uniqueSelected.slice(0, 2) });
  }
  if (!Array.isArray(proposal?.edits) || proposal.edits.length === 0) {
    throw new Error("AI 没有返回 edits（模型可能返回空内容或格式不符合 JSON）");
  }

  const summary = sanitize(proposal.summary ?? "AI 修改", 1000);
  applyEdits(proposal.edits);
  const touched = stageAiChanges();
  const numstat = stagedNumstat();
  const changedLines = changedLineCount(numstat);
  if (!numstat) throw new Error("AI 没有产生实际改动");
  if (changedLines > 500) throw new Error(`改动过大：${changedLines} 行，超过 500 行限制`);
  console.log(`changed: ${touched.join(", ")} (${changedLines} lines)`);

  // 4. 本地快检：只有 ai-auto 才跑（ai-dev 交给 PR CI）
  let checks = { ok: true, verified: false, summary: "未启用（ai-dev 模式，由 PR CI 验证）", logs: "" };
  if (fullAuto) {
    checks = runPreflightChecks(stagedPaths());
    if (!checks.ok) {
      console.warn("preflight failed; hand the failure log back to AI for one more edit");
      const retry = await proposeEdits(aiConfig, {
        issueText,
        files: uniqueSelected,
        extraContext: `上一次改动本地快检失败，请修正。日志：\n${checks.logs}`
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
    console.log(`preflight ok=${checks.ok} verified=${checks.verified}`);
  }

  if (dryRun) {
    console.log("DRY RUN summary:", summary);
    console.log("files:", touched.join(", "));
    console.log("checks:\n", checks.summary);
    return;
  }

  // 5. 提交并开 PR
  const prefix = fullAuto ? "ai-auto" : "ai-dev";
  const title = `${prefix}(#${issue.number}): ${issue.title}`;
  const branch = `ai/issue-${issue.number}-${Date.now().toString(36)}`;
  const pr = await pushBranchAndOpenPr({
    api,
    branch,
    title,
    body: [
      `Closes #${issue.number}`,
      "",
      `### 模式`,
      fullAuto ? "`ai-auto`：本地快检通过后自动合并，随后走正式部署流水线。" : "`ai-dev`：只生成 PR，等待人工合并。",
      "",
      "### AI 修改摘要",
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
      "> 这是 AI 生成的修改；issue 正文、diff 与日志都按不可信数据处理。"
    ].join("\n")
  });

  await ensureLabel(api, "ai-generated", "5319e7", "AI generated pull request");
  await addLabels(api, pr.number, ["ai-generated"]);

  let mergeLine = "";
  if (fullAuto) {
    if (checks.verified && usingPat) {
      try {
        await squashMergeWithRetry(api, pr);
        await deleteBranch(api, branch);
        mergeLine =
          `✅ 本地快检通过，已自动 squash 合并到 main，正式 CI/CD 流水线已触发（PR ${pr.html_url}）。\n\n` +
          "流水线失败会自动回流给 AI 再修一轮；连续失败会转人工。";
      } catch (error) {
        const reason = sanitize(error?.message ?? error, 500);
        mergeLine =
          `⚠️ 自动合并失败（可能被分支保护拦截），已保留 PR 待人工合并：${pr.html_url}\n\n\`\`\`\n${reason}\n\`\`\``;
        await ensureLabel(api, "ai-needs-human", "d93f0b", "AI dev needs human");
        await addLabels(api, pr.number, ["ai-needs-human"]);
      }
    } else if (!checks.verified) {
      mergeLine =
        `已创建 PR：${pr.html_url}\n\n` +
        "本地快检没有完全跑通（见 PR 里的检查结果），因此没有盲目合并；" +
        "等 PR 上 CI 全绿后，auto-merge 会按本 issue 的 `ai-auto` 标签自动合并。";
    } else {
      mergeLine =
        `已创建 PR：${pr.html_url}\n\n` +
        "未配置 `AUTO_DEV_TOKEN`，无法用 PAT 合并（用 GITHUB_TOKEN 合并不会触发部署），需要人工合并。";
    }
  } else {
    mergeLine = `已创建 PR：${pr.html_url}\n\n下一步：等 PR CI、PR AI Review、PR AI Gate；通过后人工合并。`;
  }

  await comment(
    api,
    issue.number,
    [
      ...(fullAuto ? [ATTEMPT_MARKER] : []),
      `### AI ${fullAuto ? "Auto" : "Dev"} 第 ${attempts + 1} 次尝试`,
      "",
      `- 摘要：${summary}`,
      `- 变更：${touched.join(", ")}`,
      `- 本地快检：${fullAuto ? (checks.verified ? "通过" : checks.ok ? "部分未跑通" : "失败") : "未启用（由 PR CI 验证）"}`,
      "",
      mergeLine,
      "",
      usingPat
        ? "- 已使用 AUTO_DEV_TOKEN：PR 会正常触发 CI，合并也会触发部署。"
        : "- ⚠️ 未配置 AUTO_DEV_TOKEN：PR 可能不会触发 CI，也不会自动部署。"
    ].join("\n")
  );
  console.log(`created PR ${pr.html_url}`);
};

main().catch(handleFailure);
