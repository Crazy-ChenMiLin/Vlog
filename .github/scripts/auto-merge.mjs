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
  "zhiguang_fe/zhiguang_fe-main/src/",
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
  if (!comment) return null;
  // 「✅ 通过」与「💬 有建议」都允许自动合并；只有明确「❌ 不通过」才转人工。
  if (comment.body.includes("**结论**：❌ 不通过")) return "NOT_APPROVE";
  if (comment.body.includes("**结论**：✅ 通过") || comment.body.includes("**结论**：💬 有建议")) return "APPROVE";
  return "NOT_APPROVE";
};

const comment = async (prNumber, body) => {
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
    const names = (pr.labels ?? []).map((label) => label.name);
    return names.includes("ai-auto-merge")
      && !names.includes("ai-stop")
      && !names.includes("do-not-merge")
      && !pr.draft
      && pr.head?.repo?.full_name === repo;
  });
  console.log(`auto-merge candidates: ${candidates.map((pr) => `#${pr.number}`).join(", ") || "(none)"}`);

  for (const pr of candidates) {
    try {
      const files = await api(`/repos/${repo}/pulls/${pr.number}/files?per_page=100`);
      const unsafe = (files ?? []).filter((file) => !isSafePath(file.filename));
      if (unsafe.length > 0) {
        await comment(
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
      const verdict = readAiReviewVerdict(comments, pr.head.sha);
      if (verdict !== "APPROVE") {
        await comment(pr.number, "自动合并等待：PR AI Review 给出「❌ 不通过」，转人工处理。");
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

      await comment(
        pr.number,
        `✅ 已通过全部门禁并自动 squash merge。\n\nmain 部署流水线将被触发；若部署失败，CI Failure Triage 会自动建 issue。`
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
