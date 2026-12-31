import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * 前端产品设计规范的仓库镜像目录。
 *
 * 规范源头维护在 Obsidian《产品设计skills》，仓库内副本供 AI 开发 / AI Review 自动读取。
 * 只要改动 zhiguang_fe/src 下的前端文件，就必须把对应规范注入 prompt。
 */
export const PRODUCT_DESIGN_DIR_REL = "zhiguang_fe/docs/产品设计";
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const PRODUCT_DESIGN_DIR = join(REPO_ROOT, PRODUCT_DESIGN_DIR_REL);

const DOC_RULES = [
  {
    doc: "表单设计skills.md",
    test: (path) =>
      /(form|field|feedback|modal|login|register|editprofile|createpage|applypage|profilepage|saleapplication)/i.test(
        path
      )
  },
  {
    doc: "上传组件设计规范.md",
    test: (path) => /(upload|DocumentFileUpload|SaleApplicationFields|CreatePage)/i.test(path)
  },
  {
    doc: "列表与页面设计.md",
    test: (path) =>
      /(^|\/)pages\/.+\.tsx$|list|table|card|panel/i.test(path)
  },
  {
    doc: "内容详情页设计.md",
    test: (path) => /(detail|related|rail|rag)/i.test(path)
  },
  {
    doc: "导航栏设计.md",
    test: (path) =>
      /(^|\/)(App\.tsx$|.*layout\/|.*sidebar|.*header|.*footer|.*navigation|.*AppLayout|.*MainHeader|.*HeaderActions)/i.test(
        path
      )
  },
  {
    doc: "查询规范.md",
    test: (path) => /(search|query|filter)/i.test(path)
  }
];

const ALL_DOCS = [...new Set(DOC_RULES.map((rule) => rule.doc))];

export const normalizePath = (path) => String(path ?? "").replaceAll("\\", "/").replace(/^\.\//, "");

/**
 * 根据本次涉及的前端文件路径，选出需要阅读的产品设计规范。
 * 只要涉及前端文件，就至少返回一份；无法归类时回退为全部规范。
 */
export const designDocsForPaths = (paths) => {
  const frontendPaths = (Array.isArray(paths) ? paths : [])
    .map(normalizePath)
    .filter((path) => path.startsWith("zhiguang_fe/src/"));
  if (frontendPaths.length === 0) return [];

  const selected = new Set();
  for (const path of frontendPaths) {
    let matched = false;
    for (const rule of DOC_RULES) {
      if (rule.test(path)) {
        selected.add(rule.doc);
        matched = true;
      }
    }
    if (!matched) {
      for (const doc of ALL_DOCS) selected.add(doc);
    }
  }
  return [...selected];
};

/**
 * 拼接给 AI 的前端产品设计规范上下文；无前端文件或规范缺失时返回空串。
 */
export const loadProductDesignContext = (paths, maxChars = 26000) => {
  const docs = designDocsForPaths(paths);
  if (docs.length === 0) return "";

  const blocks = [];
  for (const doc of docs) {
    const file = join(PRODUCT_DESIGN_DIR, doc);
    if (!existsSync(file)) continue;
    blocks.push(`===== ${PRODUCT_DESIGN_DIR_REL}/${doc} =====\n${readFileSync(file, "utf8")}`);
  }
  if (blocks.length === 0) return "";

  const intro =
    "## 产品设计规范（前端改动前必读）\n" +
    "改动 zhiguang_fe 前端页面/组件/样式前必须先遵守以下规范；规范与个人习惯冲突时以规范为准，" +
    "规范未覆盖的新设计需在说明中写清依据。\n" +
    "UI 文案硬性要求：同一信息只讲一次，标题/页头副标题/hero 说明/卡片标题与说明/按钮链接之间禁止换句话重复；标题、命令或按钮已表达的不再补解释小字。";
  const context = `${intro}\n\n${blocks.join("\n\n")}`;
  return context.length > maxChars ? `${context.slice(0, maxChars)}\n...[产品设计规范过长已截断]` : context;
};
