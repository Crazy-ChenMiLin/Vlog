// 前端 UI 冗余提示/AI 味废话小字 + 导语/卡片重复文案静态拦截器（零外部依赖，运行在 AI 审批之前）。
// 检查本次提交新增/修改的前端组件行（zhiguang_fe/src/**/*.{tsx,jsx}），命中即阻断；
// 导语重复则按当前文件中的 subtitle / *title / *desc / *lead 等文案块比较最长公共片段。
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const TARGET_FILE_RE = /^zhiguang_fe\/src\/.*\.(?:tsx|jsx)$/;
const IGNORED_FILE_RE = /(?:^|\/)__tests__\/|\.(?:test|spec)\.(?:tsx|jsx)$/;

const AI_HINT_CLASS_RE =
  /\bstyles\.(?:filter|tab|bar|header|card|stat|summary|metric|toolbar|pill|chip)(?:Tip|Hint|Note|Desc|Caption|Sub(?:title)?)\b/;

const AI_PROSE_RULES = [
  {
    name: "冗余筛选/切换说明",
    pattern: /支持按.{1,20}(?:筛选|过滤|搜索|查看|切换)/
  },
  {
    name: "冗余操作旁白",
    pattern: /(?:点开|点击).{1,20}(?:可直接|即可|直达原文|查看详情)/
  },
  {
    name: "模板化聚合标语",
    pattern: /(?:最新|技术频道)?实时聚合/
  },
  {
    name: "AI 宣传/引导废话",
    pattern: /(?:站内原创专栏与深度教程|助你快速|一站式(?:体验|管理|查看|阅读)|为你呈现|可用于快速|方便你快速|帮助你快速)/
  }
];

const NON_VISIBLE_LINE_RE =
  /^\s*(?:\/\/|\/\*|\*|aria-label=|placeholder=|title=|alt=|console\.|throw\s)/;

const LEAD_COPY_OVERLAP_MIN = 7;
const LEAD_COPY_TAG_RE = /<(h[1-6]|p|span|strong|em|small)\b/gi;
const LEAD_COPY_CLASS_RE = /(?:title|subtitle|desc|description|lead|intro|summary)$/i;

const hanCount = (text) => (text.match(/\p{Script=Han}/gu) ?? []).length;

const normalizeCopy = (text) =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");

const lineNumberAt = (source, index) => {
  let line = 1;
  for (let i = 0; i < index; i += 1) {
    if (source.charCodeAt(i) === 10) line += 1;
  }
  return line;
};

const findTagEnd = (source, start) => {
  let braceDepth = 0;
  let quote = "";
  for (let i = start + 1; i < source.length; i += 1) {
    const ch = source[i];
    if (quote) {
      if (ch === quote && source[i - 1] !== "\\") quote = "";
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
      continue;
    }
    if (ch === "{") braceDepth += 1;
    else if (ch === "}") braceDepth = Math.max(0, braceDepth - 1);
    else if (ch === ">" && braceDepth === 0) return i;
  }
  return -1;
};

const cleanCopyText = (inner) =>
  inner
    .replace(/<[^>]*>/g, " ")
    .replace(/\{[^{}]*\}/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();

export const extractLeadCopyBlocks = (source) => {
  const lines = source.split(/\r?\n/);
  const blocks = [];
  const seen = new Set();

  const addBlock = ({ text, startLine, endLine }) => {
    const normalized = normalizeCopy(text);
    if (normalized.length < LEAD_COPY_OVERLAP_MIN || hanCount(text) < 2) return;
    if (lines.slice(startLine - 1, endLine).some((line) => line.includes("ui-lint-ignore"))) return;
    const key = `${startLine}:${endLine}:${normalized}`;
    if (seen.has(key)) return;
    seen.add(key);
    blocks.push({ text, normalized, startLine, endLine });
  };

  for (const match of source.matchAll(/\bsubtitle\s*=\s*"([^"]+)"/g)) {
    addBlock({
      text: match[1].trim(),
      startLine: lineNumberAt(source, match.index),
      endLine: lineNumberAt(source, match.index + match[0].length)
    });
  }

  for (const match of source.matchAll(LEAD_COPY_TAG_RE)) {
    const tag = match[1].toLowerCase();
    const openStart = match.index;
    const openEnd = findTagEnd(source, openStart);
    if (openEnd < 0) continue;
    const openTag = source.slice(openStart, openEnd + 1);
    const classMatch =
      openTag.match(/className\s*=\s*\{\s*(?:styles|classes)\.([A-Za-z0-9_]+)\s*\}/) ||
      openTag.match(/className\s*=\s*["']([^"']+)["']/);
    if (!classMatch) continue;
    const isLeadClass = classMatch[1]
      .split(/\s+/)
      .some((name) => LEAD_COPY_CLASS_RE.test(name));
    if (!isLeadClass) continue;
    const closeRe = new RegExp(`</${tag}\\s*>`, "i");
    const closeMatch = closeRe.exec(source.slice(openEnd + 1));
    if (!closeMatch) continue;
    const closeStart = openEnd + 1 + closeMatch.index;
    const closeEnd = closeStart + closeMatch[0].length;
    addBlock({
      text: cleanCopyText(source.slice(openEnd + 1, closeStart)),
      startLine: lineNumberAt(source, openStart),
      endLine: lineNumberAt(source, closeEnd - 1)
    });
  }

  return blocks;
};

export const longestCommonSubstring = (a, b) => {
  let bestLength = 0;
  let bestEnd = 0;
  let previous = new Uint16Array(b.length + 1);
  for (let i = 1; i <= a.length; i += 1) {
    const current = new Uint16Array(b.length + 1);
    for (let j = 1; j <= b.length; j += 1) {
      if (a[i - 1] === b[j - 1]) {
        current[j] = previous[j - 1] + 1;
        if (current[j] > bestLength) {
          bestLength = current[j];
          bestEnd = i;
        }
      }
    }
    previous = current;
  }
  return { length: bestLength, value: a.slice(bestEnd - bestLength, bestEnd) };
};

export const findRedundantLeadCopy = (blocks, changedLines = null) => {
  const isChanged = (block) =>
    !changedLines ||
    [...changedLines].some((line) => line >= block.startLine && line <= block.endLine);
  const hits = [];
  for (let i = 0; i < blocks.length; i += 1) {
    for (let j = i + 1; j < blocks.length; j += 1) {
      const first = blocks[i];
      const second = blocks[j];
      const firstChanged = isChanged(first);
      const secondChanged = isChanged(second);
      if (changedLines && !firstChanged && !secondChanged) continue;
      if (
        first.startLine === second.startLine &&
        first.endLine === second.endLine &&
        first.normalized === second.normalized
      ) {
        continue;
      }
      const common = longestCommonSubstring(first.normalized, second.normalized);
      if (common.length < LEAD_COPY_OVERLAP_MIN || hanCount(common.value) < 2) continue;
      const anchor = firstChanged ? first : second;
      const other = anchor === first ? second : first;
      hits.push({
        line: anchor.startLine,
        text: anchor.text,
        otherLine: other.startLine,
        otherText: other.text,
        common: common.value
      });
    }
  }
  return hits;
};

export const scanRedundantLeadCopy = (diffText, rootDir = process.cwd()) => {
  const addedByFile = new Map();
  let currentFile = "";
  let newLineNum = 0;

  for (const rawLine of diffText.split(/\r?\n/)) {
    if (rawLine.startsWith("+++ b/")) {
      currentFile = rawLine.slice(6).trim();
      newLineNum = 0;
      continue;
    }
    if (rawLine.startsWith("+++ /dev/null")) {
      currentFile = "";
      continue;
    }
    if (!currentFile || !TARGET_FILE_RE.test(currentFile) || IGNORED_FILE_RE.test(currentFile)) {
      continue;
    }
    const hunk = rawLine.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
    if (hunk) {
      newLineNum = Number(hunk[1]);
      continue;
    }
    if (rawLine.startsWith("+") && !rawLine.startsWith("+++")) {
      if (!addedByFile.has(currentFile)) addedByFile.set(currentFile, new Set());
      addedByFile.get(currentFile).add(newLineNum);
      newLineNum += 1;
      continue;
    }
    if (!rawLine.startsWith("-")) newLineNum += 1;
  }

  const violations = [];
  for (const [file, changedLines] of addedByFile) {
    let source;
    try {
      source = readFileSync(resolve(rootDir, file), "utf8");
    } catch {
      continue;
    }
    const blocks = extractLeadCopyBlocks(source);
    for (const hit of findRedundantLeadCopy(blocks, changedLines)) {
      violations.push({
        file,
        line: hit.line,
        content: hit.text,
        reason: `导语/卡片说明重复（与第 ${hit.otherLine} 行共有「${hit.common}」）：同一信息只保留一处，其余删除或改写为补充信息`
      });
    }
  }
  return violations;
};

export function inspectAddedLine(line) {
  if (!line || line.includes("ui-lint-ignore")) return [];
  if (NON_VISIBLE_LINE_RE.test(line)) return [];

  const hits = [];
  if (AI_HINT_CLASS_RE.test(line)) {
    hits.push("命中冗余提示容器类名（*Tip/*Hint/*Note/*Subtitle 等，禁止在筛选条/Tab/卡片旁挂说明小字）");
  }
  for (const rule of AI_PROSE_RULES) {
    if (rule.pattern.test(line)) {
      hits.push(`命中「${rule.name}」冗余 UI 文案`);
    }
  }
  return hits;
}

export function scanUnifiedDiff(diffText) {
  const violations = [];
  let currentFile = "";
  let newLineNum = 0;

  for (const rawLine of diffText.split(/\r?\n/)) {
    if (rawLine.startsWith("+++ b/")) {
      currentFile = rawLine.slice(6).trim();
      newLineNum = 0;
      continue;
    }
    if (rawLine.startsWith("+++ /dev/null")) {
      currentFile = "";
      continue;
    }
    if (!currentFile || !TARGET_FILE_RE.test(currentFile) || IGNORED_FILE_RE.test(currentFile)) {
      continue;
    }
    const hunk = rawLine.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
    if (hunk) {
      newLineNum = Number(hunk[1]);
      continue;
    }
    if (rawLine.startsWith("+") && !rawLine.startsWith("+++")) {
      const content = rawLine.slice(1);
      const reasons = inspectAddedLine(content);
      for (const reason of reasons) {
        violations.push({
          file: currentFile,
          line: newLineNum,
          content: content.trim(),
          reason
        });
      }
      newLineNum += 1;
      continue;
    }
    if (!rawLine.startsWith("-")) {
      newLineNum += 1;
    }
  }

  return violations;
}

function readCommitMessage(headRef) {
  if (process.env.COMMIT_MESSAGE) return process.env.COMMIT_MESSAGE;
  try {
    return execFileSync("git", ["log", "-1", "--pretty=%B", headRef || "HEAD"], {
      encoding: "utf8"
    });
  } catch {
    return "";
  }
}

function ensureCommitExists(ref) {
  try {
    execFileSync("git", ["cat-file", "-e", `${ref}^{commit}`], { stdio: "ignore" });
    return true;
  } catch {
    if (/^[0-9a-f]{7,40}$/i.test(ref)) {
      try {
        execFileSync("git", ["fetch", "--no-tags", "--depth=1", "origin", ref], {
          stdio: "ignore"
        });
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }
}

function parseArgs(argv) {
  const args = { base: process.env.BASE_SHA || "", head: process.env.HEAD_SHA || "HEAD", working: false };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--base" && argv[i + 1]) args.base = argv[++i];
    else if (argv[i] === "--head" && argv[i + 1]) args.head = argv[++i];
    else if (argv[i] === "--working") args.working = true;
  }
  return args;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const commitMessage = readCommitMessage(args.head);
  if (commitMessage.includes("[skip-ui-lint]")) {
    console.log("提交信息包含 [skip-ui-lint]，跳过前端 UI 冗余文案检查。");
    return;
  }

  let base = args.base;
  if (!base || /^0+$/.test(base)) base = "HEAD~1";

  let diffText = "";
  if (args.working) {
    if (ensureCommitExists(base)) {
      diffText = execFileSync("git", ["diff", "--unified=0", base, "--", "zhiguang_fe/src"], {
        encoding: "utf8",
        maxBuffer: 10 * 1024 * 1024
      });
    } else {
      diffText = execFileSync("git", ["diff", "--unified=0", "HEAD", "--", "zhiguang_fe/src"], {
        encoding: "utf8",
        maxBuffer: 10 * 1024 * 1024
      });
    }
  } else if (ensureCommitExists(base)) {
    diffText = execFileSync(
      "git",
      ["diff", "--unified=0", `${base}..${args.head}`, "--", "zhiguang_fe/src"],
      { encoding: "utf8", maxBuffer: 10 * 1024 * 1024 }
    );
  } else {
    diffText = execFileSync("git", ["show", "--unified=0", args.head, "--", "zhiguang_fe/src"], {
      encoding: "utf8",
      maxBuffer: 10 * 1024 * 1024
    });
  }

  const violations = [...scanUnifiedDiff(diffText), ...scanRedundantLeadCopy(diffText, process.cwd())];
  if (violations.length === 0) {
    console.log("✓ 前端 UI 冗余文案/重复文案检查通过");
    return;
  }

  console.error("✗ 检测到疑似 AI 自造的前端 UI 冗余说明小字/重复文案（已阻断，无需进入 AI Review）：");
  for (const v of violations) {
    console.error(`  - ${v.file}:${v.line} ${v.reason}`);
    console.error(`    ${v.content}`);
  }
  console.error("请删除多余的界面说明小字或重复文案；如属极特殊业务必需，可在该行末尾加 // ui-lint-ignore 或在提交信息加 [skip-ui-lint]。");
  process.exit(1);
}

const isCli =
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isCli) {
  main();
}
