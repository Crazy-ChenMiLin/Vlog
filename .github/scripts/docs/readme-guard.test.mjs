#!/usr/bin/env node
/**
 * README 校验器的负向测试。
 *
 * 目的：证明「AI 把 README 改乱」这件事确实会被拦下来，而不只是我们相信它会被拦下来。
 * 每加一条校验规则，就往这里补一个对应用例；否则规则很容易在后续重构中被悄悄弱化。
 *
 * 用法：node .github/scripts/docs/readme-guard.test.mjs
 * 退出码：0 全部符合预期；1 有规则失效或误报。
 *
 * 不依赖测试框架（仓库里没有给 .github/scripts 配 Node 测试运行器），
 * 所以这里手写断言，保证在 CI 与本地都能直接 node 跑。
 */
import { readFileSync } from "node:fs";
import { collectFacts } from "./readme-facts.mjs";
import { AUTO_KINDS, parseBlocks, renderAuto, replaceBlock, validateReadme } from "./readme-render.mjs";

const README_PATH = "README.md";
const NOTES_PATH = ".github/scripts/docs/readme-notes.json";
const LIMITS = { intro: 2000, features: 4000, flows: 4000 };

const root = process.cwd();

// 必须与 readme-agent.mjs 用同一套输入，否则渲染结果不一致会误报
const notes = JSON.parse(readFileSync(`${root}/${NOTES_PATH}`, "utf8"));
const facts = collectFacts(root, notes);
const raw = readFileSync(`${root}/${README_PATH}`, "utf8");

/**
 * 测试的基准文本：把 README 的机器区块先重渲染到最新。
 *
 * 这样测试只考察「校验规则是否生效」，不考察「README 是否新鲜」——后者是 --check 的职责。
 * 否则只要仓库里多一个脚本文件，这里就会全线飘红，把真正的规则回归掩盖掉。
 */
const base = AUTO_KINDS.reduce((markdown, kind) => {
  const blocks = parseBlocks(markdown);
  if (!blocks.some((block) => block.type === "AUTO" && block.kind === kind)) return markdown;
  return replaceBlock(markdown, blocks, kind, "AUTO", renderAuto(kind, facts));
}, raw);

let pass = 0;
const failures = [];

/** 断言：这种改法必须被校验拦住。 */
const mustCatch = (name, markdown) => {
  const problems = validateReadme(markdown, facts, LIMITS);
  if (problems.length > 0) {
    pass += 1;
    console.log(`  ✓ 拦住：${name}`);
  } else {
    failures.push(`${name}（应被拦住，实际通过）`);
    console.log(`  ✗ 没拦住：${name}`);
  }
};

/** 断言：这种改法是合法的，不能误报。 */
const mustPass = (name, markdown) => {
  const problems = validateReadme(markdown, facts, LIMITS);
  if (problems.length === 0) {
    pass += 1;
    console.log(`  ✓ 放行：${name}`);
  } else {
    failures.push(`${name}（应放行，实际报错：${problems[0]}）`);
    console.log(`  ✗ 误报：${name} → ${problems.slice(0, 2).join("；")}`);
  }
};

const setAi = (markdown, kind, body) =>
  markdown.replace(new RegExp(`(<!-- AI:${kind} -->\\n)([\\s\\S]*?)(\\n<!-- /AI:${kind} -->)`), `$1${body}$3`);

console.log("README 校验器负向测试\n");

console.log("【结构完整性】");
mustCatch("删掉整个 AUTO 区块", base.replace(/<!-- AUTO:stack -->[\s\S]*?<!-- \/AUTO:stack -->\n?/, ""));
mustCatch("同一区块重复出现", `${base}\n<!-- AUTO:docs -->\n<!-- /AUTO:docs -->\n`);
mustCatch("只有开标记没有闭标记", base.replace("<!-- /AUTO:docs -->", ""));

console.log("\n【机器区块被手改】");
mustCatch("改动模块表的文件数", base.replace(/\| `llm` \| \d+ \|/, "| `llm` | 999 |"));
mustCatch("往技术栈表塞假版本", base.replace("| Spring Boot | `3.2.4` |", "| Spring Boot | `9.9.9` |"));
mustCatch("清空机器区块", base.replace(/(<!-- AUTO:workflows -->)[\s\S]*?(<!-- \/AUTO:workflows -->)/, "$1\n$2"));

console.log("\n【AI 叙述越界】");
mustCatch(
  "引用不存在的模块目录",
  setAi(base, "features", "- 支持 `zhiguang_be/src/main/java/com/tongji/blockchain` 链上存证。")
);
mustCatch("引用不存在的文件", setAi(base, "intro", "详见 `zhiguang_be/docs/不存在的方案.md`。"));
mustCatch("叙述里夹带机器标记", setAi(base, "intro", "<!-- AUTO:stack -->\n假表格\n<!-- /AUTO:stack -->"));
mustCatch("叙述超长", setAi(base, "intro", "知光。".repeat(1200)));

console.log("\n【合法改动必须放行】");
mustPass("引用真实文件", setAi(base, "features", "- **新能力**：表结构见 `zhiguang_be/docs/sql/schema.sql`。"));
mustPass("引用真实目录前缀", setAi(base, "intro", "后端模块都在 `zhiguang_be/src/main/java/com/tongji` 下。"));
mustPass("引用裸文件名与通配", setAi(base, "intro", "部署见 `cd-deploy.yml`，脚本见 `zhiguang_be/scripts/seed_*.py`。"));
mustPass("人工正文随意修改", base.replace("## 环境要求", "## 环境要求（我手动加的）"));

console.log(`\n通过 ${pass} 项，失败 ${failures.length} 项`);
if (failures.length > 0) {
  console.error("\n失败项：");
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}
