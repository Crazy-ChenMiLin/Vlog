// 前端 UI 冗余提示/AI 味废话小字静态拦截器（零外部依赖，运行在 AI 审批之前）。
// 只检查本次提交新增/修改的前端组件行（zhiguang_fe/src/**/*.{tsx,jsx}），命中即阻断。
import { execFileSync } from "node:child_process";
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

  const violations = scanUnifiedDiff(diffText);
  if (violations.length === 0) {
    console.log("✓ 前端 UI 冗余文案/注释检查通过");
    return;
  }

  console.error("✗ 检测到疑似 AI 自造的前端 UI 冗余说明小字/注释（已阻断，无需进入 AI Review）：");
  for (const v of violations) {
    console.error(`  - ${v.file}:${v.line} ${v.reason}`);
    console.error(`    ${v.content}`);
  }
  console.error("请删除多余的界面说明小字；如属极特殊业务必需，可在该行末尾加 // ui-lint-ignore 或在提交信息加 [skip-ui-lint]。");
  process.exit(1);
}

const isCli =
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isCli) {
  main();
}
