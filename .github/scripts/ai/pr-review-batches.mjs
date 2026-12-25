const DIFF_BATCH_SIZE = 24_000;
const FRONTEND_DIFF_BATCH_SIZE = 12_000;
const FILE_PATCH_SIZE = 8_000;
const VERDICT_PRIORITY = new Map([["APPROVE", 0], ["COMMENT", 1], ["REQUEST_CHANGES", 2]]);
const SEVERITY_RANK = new Map([["high", 0], ["medium", 1], ["low", 2]]);

const readDiffBudget = (value, fallback) => {
  const size = Number(value);
  // 旧脚本在累积 60,000 字符后才检查，并可能先附上最多 8,000 字符的单文件补丁。
  return Number.isInteger(size) && size >= 9_000 && size <= 68_000 ? size : fallback;
};

export const buildDiffBatches = (files, options = {}) => {
  const diffBudget = readDiffBudget(options.diffBudget, DIFF_BATCH_SIZE);
  const frontendBudget = readDiffBudget(options.frontendBudget, FRONTEND_DIFF_BATCH_SIZE);
  const batches = [];
  for (const file of files) {
    let batch = batches.at(-1);
    const frontend = file.filename.startsWith("zhiguang_fe/src/") || batch?.files.some(path => path.startsWith("zhiguang_fe/src/"));
    const budget = frontend ? Math.min(diffBudget, frontendBudget) : diffBudget;
    // 预算包含文件头、换行和截断提示，首个文件也受约束。
    const truncation = "\n...[此文件 diff 已截断]";
    const patch = file.patch || "[无文本 patch：二进制或过大文件]";
    const header = `### ${file.filename} (${file.status}, +${file.additions}/-${file.deletions})`.slice(0, budget - truncation.length - 2);
    const patchLimit = Math.min(FILE_PATCH_SIZE, budget - header.length - truncation.length - 2);
    const section = `${header}\n${patch.slice(0, patchLimit)}${patch.length > patchLimit ? truncation : ""}\n`;
    if (!batch || batch.diff.length + section.length > budget) {
      batch = { files: [], diff: "" };
      batches.push(batch);
    }
    batch.diff += section;
    batch.files.push(file.filename);
  }
  return batches;
};

export const parseReview = (text) => {
  const fenced = text.match(/^\s*```(?:json)?\s*([\s\S]*?)\s*```\s*$/i);
  try {
    const result = JSON.parse(fenced?.[1] ?? text);
    return VERDICT_PRIORITY.has(result?.verdict) && Array.isArray(result.findings) ? result : null;
  } catch {
    return null;
  }
};

export const combineReviews = (reviews) => {
  const verdict = reviews.reduce((strictest, { verdict }) =>
    (VERDICT_PRIORITY.get(verdict) ?? -1) > (VERDICT_PRIORITY.get(strictest) ?? -1) ? verdict : strictest, undefined);
  if (!verdict) throw new Error("没有可汇总的 AI 评审结论");
  return {
    verdict,
    summary: reviews.map(review => review.summary).filter(Boolean).join("\n"),
    findings: reviews.flatMap(review => review.findings),
    test_coverage: reviews.map(review => review.test_coverage).filter(Boolean).join("\n")
  };
};

export const prioritizeFindings = (findings) => {
  const distinct = new Map();
  const ordered = findings.filter(item => item && typeof item === "object")
    .sort((a, b) => (SEVERITY_RANK.get(a.severity) ?? 2) - (SEVERITY_RANK.get(b.severity) ?? 2));
  for (const item of ordered) {
    const key = JSON.stringify([item.file, item.issue]);
    if (!distinct.has(key)) distinct.set(key, item);
    if (distinct.size === 12) break;
  }
  return [...distinct.values()];
};
