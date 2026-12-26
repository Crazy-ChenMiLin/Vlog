import assert from "node:assert/strict";
import { test } from "node:test";
import { buildDiffBatches, combineReviews, getAllChangedFiles, parseReview, prioritizeFindings } from "./pr-review-batches.mjs";

const file = (filename, size = 7_000) => ({ filename, status: "modified", additions: 1, deletions: 0, patch: "a".repeat(size) });

test("limits each file and starts a fresh batch when a frontend file needs more context", () => {
  const files = [file("first.java", 9_000), file("second.java"), file("zhiguang_fe/src/pages/Home.tsx"), file("fourth.java")];
  const batches = buildDiffBatches(files);
  assert.deepEqual(batches.flatMap(batch => batch.files), files.map(entry => entry.filename));
  assert.match(batches[0].diff, /\[此文件 diff 已截断\]/);
  assert.deepEqual(batches[1].files, ["zhiguang_fe/src/pages/Home.tsx"]);
  assert.deepEqual(buildDiffBatches([]), []);
  assert.equal(buildDiffBatches(files, { diffBudget: 68_000, frontendBudget: 68_000 }).length, 3);
});

test("the configured diff budget also limits a first file with a long header", () => {
  const filename = "long-" + "b".repeat(2_000) + ".java";
  const [batch] = buildDiffBatches([file(filename, 10_000)], { diffBudget: "9000" });
  assert.equal(batch.diff.length, 9_000);
  assert.match(batch.diff, /\[此文件 diff 已截断\]/);
  assert.deepEqual(batch.files, [filename]);
});

test("validates the review shape and preserves the most restrictive result", () => {
  const approved = parseReview('{"verdict":"APPROVE","findings":[]}');
  const changes = parseReview('{"verdict":"REQUEST_CHANGES","findings":[{"severity":"high"}]}');
  assert.equal(parseReview('{"verdict":"UNKNOWN","findings":[]}'), null);
  assert.equal(parseReview('{"verdict":"APPROVE"}'), null);
  assert.equal(parseReview('{"verdict":'), null);
  assert.deepEqual(parseReview('```json\n{"verdict":"APPROVE","findings":[]}\n```'), approved);
  assert.deepEqual(parseReview('评审结果如下\n```json\n{"verdict":"APPROVE","findings":[]}\n```'), approved);
  assert.deepEqual(parseReview('```text\n说明\n```\n```json\n{"verdict":"APPROVE","findings":[]}\n```'), approved);
  assert.equal(combineReviews([approved, changes]).verdict, "REQUEST_CHANGES");
  assert.deepEqual(combineReviews([]), { verdict: null, summary: "", findings: [], test_coverage: "" });
});

test("includes all pages of changed files and refuses an incomplete listing", async () => {
  const files = Array.from({ length: 101 }, (_, index) => file(`${index}.java`));
  const requested = [];
  const result = await getAllChangedFiles(async (page, size) => {
    requested.push(page);
    return files.slice((page - 1) * size, page * size);
  }, files.length);
  assert.deepEqual(requested, [1, 2]);
  assert.deepEqual(result, { files, complete: true });
  assert.deepEqual(await getAllChangedFiles(async () => [], files.length), { files: [], complete: false });
  const duplicatePage = files.slice(0, 100);
  assert.deepEqual(await getAllChangedFiles(async () => duplicatePage), { files: duplicatePage, complete: false });
});

test("unknown severity cannot displace a high finding from the comment", () => {
  const high = { file: "code.mjs", severity: "high", issue: "requires attention" };
  const unknown = Array.from({ length: 12 }, (_, index) => ({ file: `file-${index}`, issue: "unspecified severity" }));
  const result = prioritizeFindings([undefined, ...unknown, high, { ...high, severity: "medium" }]);
  assert.equal(result.length, 12);
  assert.equal(result[0], high);
  assert.equal(result.filter(item => item.issue === high.issue).length, 1);
  assert.equal(prioritizeFindings([{ file: "one" }, { file: "one" }]).length, 2);
});
