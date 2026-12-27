/**
 * 定时扫描可自动合并的 AI PR：
 * 全部检查 + PR AI Review（结论 ✅ / 💬）+ PR AI Gate 通过后，用 AUTO_DEV_TOKEN squash merge，
 * 保证 merge 能触发 main 的部署 workflow。
 *
 * 授权来源（两者任一即可）：
 * 1. PR 上带 `ai-auto-merge`（人工显式授权这个 PR）；
 * 2. PR 关联的 issue 上带 `ai-auto` / `ai-auto-merge`，且 head 分支是 `ai/issue-<N>-*`
 *    —— 这样用户只需要在 issue 上打标签，事后加/撤都能立即生效，不用碰 PR。
 */
const readToken = process.env.GITHUB_TOKEN;
const mergeToken = process.env.MERGE_TOKEN;
const repo = process.env.GITHUB_REPOSITORY;
const dryRun = process.env.AUTO_MERGE_DRY_RUN === "1";
if (!readToken || !repo) throw new Error("缺少 GITHUB_TOKEN / GITHUB_REPOSITORY");

const headers = {
  Authorization: `Bearer ${readToken}`,
  Accept: "application/vnd.github+json",
  "User-Agent": "zhiguang-auto-merge"
};
const mergeHeaders = {
  Authorization: `Bearer ${mergeToken || readToken}`,
  Accept: "application/vnd.github+json",
  "User-Agent": "zhiguang-auto-merge"
};

const api = async (path, init = {}, useMergeToken = false) => {
  const response = await fetch(`https://api.github.com${path}`, {
    ...init,
    signal: init.signal ?? AbortSignal.timeout(30_000),
    headers: {
      ...(useMergeToken ? mergeHeaders : headers),
      ...(init.headers ?? {})
    }
  });
  const text = await response.text();
  let data = text;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    // keep raw
  }
  if (!response.ok) {
    throw new Error(`GitHub API ${path} -> HTTP ${response.status}: ${String(text).slice(0, 300)}`);
  }
  return data;
};

const allowedPrefixes = [
  "zhiguang_fe/src/",
  "zhiguang_be/src/main/java/",
  "zhiguang_be/src/test/",
  "test/"
];
const blockedPatterns = [
  /^\.github\//,
  /(^|\/)pom\.xml$/,
  /(^|\/)package(-lock)?\.json$/,
  /(^|\/)pnpm-lock\.yaml$/,
  /\.lock$/,
  /(^|\/)application[^/]*\.(ya?ml|properties)$/,
  /(^|\/)Dockerfile$/,
  /(^|\/)docker-compose[^/]*\.(ya?ml)$/,
  /\.(ya?ml|sql|sh|ps1|bat)$/i,
  /(^|\/)\.env/
];

const isSafePath = (path) => {
  const normalized = path.replaceAll("\\", "/");
  return allowedPrefixes.some((prefix) => normalized.startsWith(prefix))
    && !blockedPatterns.some((pattern) => pattern.test(normalized));
};

const requiredChecks = [
  "CI / Backend · 单元测试",
  "CI / Frontend · 类型检查与构建单测",
  "AI review pull request",
  "PR AI Gate"
];

const checkState = (checks) => {
  const byName = new Map(checks.map((check) => [check.name, check]));
  for (const name of requiredChecks) {
    const check = byName.get(name);
    if (!check || check.status !== "completed" || check.conclusion !== "success") {
      return `required check not ready: ${name}`;
    }
  }
  const bad = checks.find((check) =>
    ["failure", "cancelled", "timed_out", "action_required"].includes(check.conclusion)
  );
  if (bad) return `check failed: ${bad.name}`;
  const pending = checks.find((check) => check.status !== "completed");
  if (pending) return `check pending: ${pending.name}`;
  return null;
};

const readAiReviewVerdict = (comments, headSha) => {
  const marker = `<!-- pr-ai-review:${headSha} -->`;
  const comment = [...(comments ?? [])]
    .reverse()
    .find(
      (item) =>
        item.user?.login === "github-actions[bot]" &&
        typeof item.body === "string" &&
        item.body.includes(marker)
    );
  if (!comment) return { verdict: "MISSING", body: "" };
  const body = comment.body;
  // 只有明确「✅ 通过」和「💬 有建议」才允许自动合并；「⚠️ 建议修改」「❌ 不通过」一律拦下。
  if (body.includes("**结论**：❌ 不通过") || body.includes("**结论**：⚠️ 建议修改")) {
    return { verdict: "NOT_APPROVE", body };
  }
  if (body.includes("**结论**：✅ 通过") || body.includes("**结论**：💬 有建议")) {
    return { verdict: "APPROVE", body };
  }
  return { verdict: "NOT_APPROVE", body };
};

const labelsOf = (items) => (items ?? []).map((label) => (typeof label === "string" ? label : label.name));

/** 从 PR 正文里解析关联 issue（agent 生成 PR 时写的是 `Closes #N`）。 */
const linkedIssueNumber = (body) => {
  const match = String(body ?? "").match(/\b(?:closes|fixes|resolves)\s+#(\d+)/i);
  return match ? Number(match[1]) : null;
};

const commentOnce = async (prNumber, body, existingComments = []) => {
  if (existingComments.some((item) => item.body === body)) return;
  try {
    await api(
      `/repos/${repo}/issues/${prNumber}/comments`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body })
      },
      Boolean(mergeToken)
    );
  } catch (error) {
    console.warn(`comment failed: ${String(error?.message ?? error).slice(0, 200)}`);
  }
};

const main = async () => {
  if (!mergeToken) {
    console.log("AUTO_DEV_TOKEN not configured; auto-merge disabled");
    return;
  }

  const prs = await api(`/repos/${repo}/pulls?state=open&per_page=100`);
  const candidates = (prs ?? []).filter((pr) => {
    const names = labelsOf(pr.labels);
    return !names.includes("ai-stop")
      && !names.includes("do-not-merge")
      && !pr.draft
      && !pr.head?.ref?.startsWith("ai/contract-regression/")
      && pr.head?.repo?.full_name === repo;
  });
  console.log(`scanning ${candidates.length} open PR(s)`);

  for (const pr of candidates) {
    try {
      const prLabels = labelsOf(pr.labels);
      const issueNumber = linkedIssueNumber(pr.body);
      let issueLabels = [];
      let issueTitle = "";
      if (issueNumber) {
        try {
          const issue = await api(`/repos/${repo}/issues/${issueNumber}`);
          issueLabels = labelsOf(issue.labels);
          issueTitle = issue.title ?? "";
        } catch {
          // issue 查不到就只按 PR 标签判断
        }
      }

      const allLabels = [...new Set([...prLabels, ...issueLabels])];
      if (allLabels.includes("ai-stop") || allLabels.includes("do-not-merge")) continue;

      const authorizedByPr = prLabels.includes("ai-auto-merge");
      // 模板兜底：ai-auto 标签还没建时，"[AI Auto]" 标题等价授权（仍需分支匹配该 issue）。
      const authorizedByIssue = issueLabels.includes("ai-auto")
        || issueLabels.includes("ai-auto-merge")
        || /^\[AI Auto\]/i.test(issueTitle);
      // 用 issue 标签授权时，必须确认这个 PR 真的是该 issue 的 AI 分支，防止伪造 `Closes #N`。
      const branchMatchesIssue = issueNumber
        ? pr.head.ref.startsWith(`ai/issue-${issueNumber}-`)
        : false;
      if (!(authorizedByPr || (authorizedByIssue && branchMatchesIssue))) continue;

      const files = await api(`/repos/${repo}/pulls/${pr.number}/files?per_page=100`);
      const unsafe = (files ?? []).filter((file) => !isSafePath(file.filename));
      if (unsafe.length > 0) {
        await commentOnce(
          pr.number,
          `自动合并跳过：包含受保护/白名单外文件（${unsafe.map((file) => `\`${file.filename}\``).join(", ")}），请人工审核。`
        );
        continue;
      }

      const checksData = await api(`/repos/${repo}/commits/${pr.head.sha}/check-runs?per_page=100`);
      const checks = checksData.check_runs ?? [];
      const checkError = checkState(checks);
      if (checkError) {
        console.log(`#${pr.number} skip: ${checkError}`);
        continue;
      }

      const comments = await api(`/repos/${repo}/issues/${pr.number}/comments?per_page=100`);
      const { verdict } = readAiReviewVerdict(comments, pr.head.sha);
      if (verdict !== "APPROVE") {
        await commentOnce(
          pr.number,
          verdict === "MISSING"
            ? "自动合并等待：PR AI Review 还没有产出结论（可能 AI 审查不可用），暂不合并。"
            : "自动合并跳过：PR AI Review 结论为「⚠️ 建议修改」或「❌ 不通过」，转人工处理。",
          comments
        );
        continue;
      }

      if (dryRun) {
        console.log(`DRY RUN would merge #${pr.number} ${pr.title}`);
        continue;
      }

      await api(
        `/repos/${repo}/pulls/${pr.number}/merge`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            merge_method: "squash",
            commit_title: `${pr.title} (#${pr.number})`,
            commit_message: `Auto-merged by AI dev pipeline.\n\nPR: ${pr.html_url}`
          })
        },
        true
      );

      try {
        await api(
          `/repos/${repo}/git/refs/heads/${encodeURIComponent(pr.head.ref)}`,
          { method: "DELETE" },
          true
        );
      } catch {
        // branch already deleted / protected
      }

      await commentOnce(
        pr.number,
        `✅ 已通过全部门禁并自动 squash merge。\n\nmain 部署流水线将被触发；若部署失败，AI Auto 会自动再修一轮。`,
        comments
      );
      console.log(`merged #${pr.number}`);
    } catch (error) {
      console.warn(`#${pr.number} merge failed: ${String(error?.message ?? error).slice(0, 300)}`);
    }
  }
};

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
