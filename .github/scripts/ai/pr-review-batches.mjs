const DIFF_BATCH_SIZE = 24_000;
const FRONTEND_DIFF_BATCH_SIZE = 12_000;
const FILE_PATCH_SIZE = 8_000;
const VERDICTS = ["APPROVE", "COMMENT", "REQUEST_CHANGES"];
const SEVERITY_RANK = new Map([["high", 0], ["medium", 1], ["low", 2]]);

export const buildDiffBatches = (files) => {
  const batches = [];
  for (const file of files) {
    const patch = file.patch ?? "";
    const excerpt = patch.slice(0, FILE_PATCH_SIZE) + (patch.length > FILE_PATCH_SIZE ? "\n...[此文件 diff 已截断]" : "");
    const header = `### ${file.filename} (${file.status}, +${file.additions}/-${file.deletions})`;
    const section = `${header}\n${excerpt || "[无文本 patch：二进制或过大文件]"}\n`;
    let batch = batches.at(-1);
    const frontend = file.filename.startsWith("zhiguang_fe/src/") || batch?.files.some(path => path.startsWith("zhiguang_fe/src/"));
    const budget = frontend ? FRONTEND_DIFF_BATCH_SIZE : DIFF_BATCH_SIZE;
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
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) return null;
  try {
    const result = JSON.parse(match[0]);
    return VERDICTS.includes(result.verdict) && Array.isArray(result.findings) ? result : null;
  } catch {
    return null;
  }
};

export const combineReviews = (reviews) => {
  const verdict = VERDICTS.findLast(value => reviews.some(review => review.verdict === value));
  if (!verdict) throw new Error("没有可汇总的 AI 评审结论");
  return {
    verdict,
    summary: reviews.map(review => review.summary).filter(Boolean).join("\n"),
    findings: reviews.flatMap(review => review.findings),
    test_coverage: reviews.map(review => review.test_coverage).filter(Boolean).join("\n")
  };
};

export const prioritizeFindings = (findings) => findings
  .filter(item => item && typeof item === "object")
  .sort((a, b) => (SEVERITY_RANK.get(a.severity) ?? 2) - (SEVERITY_RANK.get(b.severity) ?? 2))
  .slice(0, 12);
