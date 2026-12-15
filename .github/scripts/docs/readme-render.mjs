/**
 * README 渲染与校验。
 *
 * 两种受管区块：
 *   <!-- AUTO:xxx --> … <!-- /AUTO:xxx -->   机器生成，AI 不得修改；校验时要求字节一致
 *   <!-- AI:xxx   --> … <!-- /AI:xxx   -->   AI 叙述，可改；校验时只放行「引用真实存在的东西」
 *
 * 标记外的正文完全不受流水线影响——想写什么写什么，永远安全。
 */

export const AUTO_KINDS = [
  "structure",
  "backend-modules",
  "api-groups",
  "frontend-routes",
  "stack",
  "workflows",
  "docs",
  "scripts"
];

export const AI_KINDS = ["intro", "features", "flows"];

const cell = (value) => String(value ?? "").replace(/\|/g, "\\|").replace(/\n+/g, " ").trim() || "—";

const table = (headers, rows) =>
  [
    `| ${headers.map(cell).join(" | ")} |`,
    `| ${headers.map(() => "---").join(" | ")} |`,
    ...rows.map((row) => `| ${row.map(cell).join(" | ")} |`)
  ].join("\n");

/** 顶层目录树（深度 2），带人工/事实层维护的一句话说明。 */
const renderTree = (facts) => {
  const lines = ["```text", "."];
  const children = new Map();
  for (const file of facts.files) {
    const parts = file.split("/");
    if (parts.length < 2) continue;
    const top = parts[0];
    if (!children.has(top)) children.set(top, new Set());
    if (parts.length >= 3) children.get(top).add(parts[1]);
  }
  const tops = [...children.keys()].sort();
  const notes = new Map(facts.topDirs.map((dir) => [dir.name, dir.note]));

  tops.forEach((top, index) => {
    const isLast = index === tops.length - 1;
    const branch = isLast ? "└── " : "├── ";
    const note = notes.get(top);
    lines.push(`${branch}${top}/${note ? `   # ${note}` : ""}`);
    const subs = [...children.get(top)].sort();
    const shown = subs.slice(0, 8);
    shown.forEach((sub, subIndex) => {
      const subLast = subIndex === shown.length - 1 && subs.length <= 8;
      lines.push(`${isLast ? "    " : "│   "}${subLast ? "└── " : "├── "}${sub}/`);
    });
    if (subs.length > 8) lines.push(`${isLast ? "    " : "│   "}└── …（其余 ${subs.length - 8} 个目录省略）`);
  });
  lines.push("```");
  return lines.join("\n");
};

const renderBackendModules = (facts) => {
  const rows = facts.backend.modules.map((module) => {
    const tags = [...new Set(module.controllers.map((c) => c.tag?.name).filter(Boolean))];
    // 取路径的公共前缀，避免把几十个具体路由塞进表格
    const allPaths = module.controllers.flatMap((c) => c.paths ?? []);
    const prefixes = [...new Set(module.controllers.map((c) => c.prefix).filter(Boolean))];
    const shown = prefixes.length ? prefixes : commonPrefixes(allPaths);
    return [
      `\`${module.name}\``,
      module.files,
      module.note || tags[0] || "—",
      shown.length ? shown.slice(0, 4).map((p) => `\`${p}\``).join("<br>") : "—"
    ];
  });
  return [
    `共 ${facts.backend.modules.length} 个业务包、${facts.backend.controllers.length} 个 Controller、${facts.files.filter((f) => f.endsWith(".java")).length} 个 Java 文件。`,
    "",
    table(["包", "Java 文件", "职责", "对外路径前缀"], rows)
  ].join("\n");
};

/** 没有类级前缀时，从方法路径里归纳出目录级前缀（取首两段）。 */
const commonPrefixes = (paths) => {
  const set = new Set();
  for (const path of paths) {
    const parts = path.split("/").filter(Boolean);
    if (parts.length === 0) continue;
    set.add(`/${parts.slice(0, Math.min(2, parts.length)).join("/")}`);
  }
  return [...set].sort();
};

const renderApiGroups = (facts) => {
  const rows = facts.backend.controllers.map((controller) => {
    const pathList = controller.paths ?? [];
    const prefix = controller.prefix || commonPrefixes(pathList)[0] || "";
    return [
      `\`${controller.tag?.name ?? "（缺 @Tag）"}\``,
      prefix ? `\`${prefix}\`` : "—",
      controller.className,
      controller.tag?.description || "—"
    ];
  });
  return [
    "契约由 `@Tag` / `@Operation` 注解自动生成，实时页面 `/swagger-ui/index.html`；下表只是索引。",
    "",
    table(["中文分组", "路径前缀", "Controller", "一句话职责"], rows)
  ].join("\n");
};

const renderFrontendRoutes = (facts) => {
  const rows = facts.frontend.routes.map((route) => [
    `\`${route.path}\``,
    route.page === "重定向" ? "重定向" : `\`${route.page}\``,
    route.guard
  ]);
  return table(["路由", "页面组件", "访问要求"], rows);
};

const renderStack = (facts) => {
  const backendRows = facts.stack.backend.map((item) => [item.label, `\`${item.version}\``]);
  const frontendRows = facts.stack.frontend
    .filter((item) => !/^@types\//.test(item.name))
    .map((item) => [`\`${item.name}\``, `\`${item.version}\``]);
  return [
    `后端 Java ${facts.stack.javaVersion}，共 ${facts.stack.pomDependencyCount} 个 Maven 依赖；版本号直接读自 \`zhiguang_be/pom.xml\` 与 \`zhiguang_fe/package.json\`。`,
    "",
    "**后端**",
    "",
    table(["组件", "版本"], backendRows),
    "",
    "**前端**",
    "",
    table(["依赖", "版本"], frontendRows)
  ].join("\n");
};

const renderWorkflows = (facts) => {
  const rows = facts.workflows.map((workflow) => [
    `\`${workflow.file}\``,
    workflow.name,
    workflow.triggers.map((t) => (t === "schedule" && workflow.cron ? `schedule \`${workflow.cron}\`` : t)).join(" / ") || "—",
    workflow.runners.join(" / ") || "—"
  ]);
  return [
    `共 ${facts.workflows.length} 条流水线，全部平铺在 \`.github/workflows/\`（GitHub 硬约束），分层靠文件名前缀 \`ci- / cd- / ai- / ops- / data- / eval- / docs-\`。`,
    "",
    table(["文件", "name", "触发", "Runner"], rows)
  ].join("\n");
};

const renderDocs = (facts) => {
  const rows = facts.docs.map((doc) => [`\`${doc.path}\``, doc.title]);
  return table(["文档", "标题"], rows);
};

const renderScripts = (facts) => {
  const rows = facts.scripts.map((group) => [`\`${group.path}\``, group.count, group.note || "—"]);
  return table(["目录", "文件数", "用途"], rows);
};

export const renderAuto = (kind, facts) => {
  switch (kind) {
    case "structure":
      return renderTree(facts);
    case "backend-modules":
      return renderBackendModules(facts);
    case "api-groups":
      return renderApiGroups(facts);
    case "frontend-routes":
      return renderFrontendRoutes(facts);
    case "stack":
      return renderStack(facts);
    case "workflows":
      return renderWorkflows(facts);
    case "docs":
      return renderDocs(facts);
    case "scripts":
      return renderScripts(facts);
    default:
      throw new Error(`未知的 AUTO 区块：${kind}`);
  }
};

// ---------- 标记解析 ----------

const blockPattern = (type) =>
  // 闭合标记前那个换行是可选的：空区块（首次生成前）里两个标记紧挨着，只有一行换行。
  new RegExp(`(<!-- ${type}:([\\w-]+) -->\\n)([\\s\\S]*?)((?:\\n)?<!-- /${type}:\\2 -->)`, "g");

/** 读出 README 里所有受管区块：{ type, kind, body, open, close, start, end }。 */
export const parseBlocks = (markdown) => {
  const blocks = [];
  for (const type of ["AUTO", "AI"]) {
    const pattern = blockPattern(type);
    let match;
    while ((match = pattern.exec(markdown)) !== null) {
      blocks.push({
        type,
        kind: match[2],
        body: match[3],
        open: match[1],
        close: `<!-- /${type}:${match[2]} -->`,
        // 整个区块（含标记）的绝对范围，替换时整段重建，避免空区块拼接出畸形结构
        start: match.index,
        end: match.index + match[0].length
      });
    }
  }
  return blocks.sort((a, b) => a.start - b.start);
};

/** 用新正文替换指定区块；从后往前替换，避免位移。 */
export const replaceBlock = (markdown, blocks, kind, type, newBody) => {
  const target = blocks.find((block) => block.type === type && block.kind === kind);
  if (!target) throw new Error(`README 里找不到 <!-- ${type}:${kind} --> 区块`);
  const rebuilt = `${target.open}${newBody}\n${target.close}`;
  return markdown.slice(0, target.start) + rebuilt + markdown.slice(target.end);
};

/** 校验 README 结构：受管区块齐全、无重复、无嵌套。返回问题列表。 */
export const validateStructure = (markdown) => {
  const problems = [];
  const blocks = parseBlocks(markdown);
  const seen = new Set();
  for (const block of blocks) {
    const key = `${block.type}:${block.kind}`;
    if (seen.has(key)) problems.push(`区块重复：${key}`);
    seen.add(key);
  }
  for (const kind of AUTO_KINDS) {
    if (!seen.has(`AUTO:${kind}`)) problems.push(`缺少机器区块：AUTO:${kind}`);
  }
  for (const kind of AI_KINDS) {
    if (!seen.has(`AI:${kind}`)) problems.push(`缺少叙述区块：AI:${kind}`);
  }
  // 未闭合的标记（只有开没有闭）
  const opens = (markdown.match(/<!-- (?:AUTO|AI):[\w-]+ -->/g) ?? []).length;
  const closes = (markdown.match(/<!-- \/(?:AUTO|AI):[\w-]+ -->/g) ?? []).length;
  if (opens !== closes) problems.push(`标记未闭合：开 ${opens} 个、闭 ${closes} 个`);
  return problems;
};

// ---------- 事实校验 ----------

/**
 * 从 markdown 里抽出「声称是仓库内路径」的字符串：行内代码里的路径 + 指向仓库文件的相对链接。
 *
 * 排除三类不构成「仓库路径」的写法，否则校验会一直误报：
 *   - HTTP 路由与外部地址：`/v3/api-docs`、`https://…`
 *   - 带尖括号的模板占位：`test/<板块>/backend/`
 *   - 纯命令/标识符：`mvn test`、`@Tag`
 */
export const extractClaimedPaths = (markdown) => {
  const candidates = new Set();
  for (const match of markdown.matchAll(/`([^`\n]+)`/g)) candidates.add(match[1].trim());
  for (const match of markdown.matchAll(/\]\(([^)\s]+)\)/g)) candidates.add(match[1].trim());
  return [...candidates].filter((value) => {
    if (!value || value.startsWith("#") || value.startsWith("mailto:")) return false;
    if (value.startsWith("http")) return false;
    // HTTP 路由（以 / 开头的绝对路径）不是仓库路径
    if (value.startsWith("/")) return false;
    // 模板占位符
    if (/[<>{}*]{1}.*[<>{}]/.test(value) || value.includes("<") || value.includes(">")) return false;
    if (value.includes(" ")) return false;
    return value.includes("/") || /\.[a-z]{1,5}$/i.test(value);
  });
};

/**
 * 判断一个声称的路径在仓库里是否真的存在。
 *
 * 支持的写法（README 里都会自然出现，不能因为写得含糊就判成错误）：
 *   - 精确文件或目录：`zhiguang_be/docs/sql/schema.sql`
 *   - 目录前缀：`zhiguang_be/docs`
 *   - 通配写法：`zhiguang_fe/src/**`、`application*.yml`、`zhiguang_be/scripts/seed_*.py`
 *   - 裸文件名：`cd-deploy.yml`、`openapi.json`（只要仓库里有同名文件即算存在）
 *   - 省略前缀的相对路径：`knowpost/service/impl/`、`llm/`（后端包内路径，按后缀匹配）
 */
export const pathExists = (claimed, fileSet, dirSet) => {
  const clean = claimed
    .replace(/^\.\//, "")
    .replace(/[),.;]+$/, "")
    .replace(/\/+$/, "");
  if (!clean) return true;
  if (fileSet.has(clean) || dirSet.has(clean)) return true;

  // 通配写法：把 * / ** 换成「匹配任意」，再转成正则
  if (clean.includes("*")) {
    const escaped = clean
      .replace(/[.+^${}()|[\]\\]/g, "\\$&")
      .replace(/\*\*/g, "\u0000")
      .replace(/\*/g, "[^/]*")
      .replace(/\u0000/g, ".*");
    // 通配模式既可能从仓库根写起（`zhiguang_fe/src/**`），也可能只写文件名部分
    // （`application*.yml`）——后者按「任一路径的末段匹配」处理。
    const anchored = new RegExp(`^${escaped}$`);
    const tail = new RegExp(`(^|/)${escaped}$`);
    for (const file of fileSet) {
      if (anchored.test(file) || tail.test(file)) return true;
    }
    return false;
  }

  // 目录前缀
  for (const file of fileSet) {
    if (file.startsWith(`${clean}/`)) return true;
  }

  // 裸文件名 / 省略前缀的路径：按后缀匹配
  const suffix = `/${clean}`;
  for (const file of fileSet) {
    if (file === clean || file.endsWith(suffix)) return true;
  }
  for (const dir of dirSet) {
    if (dir.endsWith(suffix)) return true;
  }
  return false;
};

export const buildPathIndex = (files) => {
  const fileSet = new Set(files);
  const dirSet = new Set();
  for (const file of files) {
    const parts = file.split("/");
    for (let i = 1; i < parts.length; i += 1) dirSet.add(parts.slice(0, i).join("/"));
  }
  return { fileSet, dirSet };
};

/**
 * 校验一段 AI 叙述：路径必须存在、不得出现幽灵模块名、长度受控、不得夹带机器标记。
 * 返回 { ok, problems }。
 */
export const validateAiBlock = (kind, body, facts, index, limits = {}) => {
  const problems = [];
  const maxLength = limits[kind] ?? 6000;

  if (!body.trim()) problems.push(`${kind}：内容为空`);
  if (body.length > maxLength) problems.push(`${kind}：超长 ${body.length} > ${maxLength}`);
  if (/<!-- (?:AUTO|AI|\/AUTO|\/AI):/.test(body)) problems.push(`${kind}：不得包含受管标记`);

  for (const claimed of extractClaimedPaths(body)) {
    if (!pathExists(claimed, index.fileSet, index.dirSet)) {
      problems.push(`${kind}：引用了不存在的路径 \`${claimed}\``);
    }
  }

  // 幽灵模块：出现 `xxx` 形式且形似后端包名，但不在真实模块里
  const moduleNames = new Set(facts.backend.modules.map((m) => m.name));
  for (const match of body.matchAll(/`([a-z][a-z0-9]{2,20})`/g)) {
    const name = match[1];
    if (!name.includes("/") && /^[a-z]+$/.test(name) && !moduleNames.has(name)) {
      // 只对「看起来像模块名」的做提示，不当硬错误（可能是 mvn/npm 之类的命令词）
      const known = ["mvn", "npm", "pom", "sql", "jwt", "rag", "sse", "api", "yaml", "yml", "md", "css", "tsx", "java", "kafka", "canal", "redis", "mysql", "nacos", "minio", "neo4j", "outbox", "openapi", "swagger", "vite", "react", "spring", "boot", "mybatis", "caffeine", "redisson", "elasticsearch", "docker", "compose", "nginx", "git", "github", "workflow", "benchmark", "llm", "ollama"];
      if (!known.includes(name)) problems.push(`${kind}：疑似幽灵模块 \`${name}\`（不在后端包列表里）`);
    }
  }

  return { ok: problems.length === 0, problems };
};

/** 校验整份 README：结构 + 所有 AUTO 区块字节一致 + 所有 AI 区块合规。 */
export const validateReadme = (markdown, facts, limits) => {
  const problems = [...validateStructure(markdown)];
  const blocks = parseBlocks(markdown);
  const index = buildPathIndex(facts.files);

  for (const block of blocks) {
    if (block.type === "AUTO") {
      const expected = renderAuto(block.kind, facts);
      if (block.body !== expected) {
        problems.push(`AUTO:${block.kind} 与代码不一致（机器区块被手改或代码已变，需重新生成）`);
      }
      continue;
    }
    const result = validateAiBlock(block.kind, block.body, facts, index, limits);
    problems.push(...result.problems);
  }
  return problems;
};
