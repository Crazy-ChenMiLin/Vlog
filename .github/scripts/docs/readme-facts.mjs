/**
 * README 事实抽取器（确定性，无 AI、无第三方依赖）。
 *
 * 设计前提：README 之所以被改乱，是因为「事实」和「叙述」混在一份文件里，AI 改叙述时顺手
 * 也把事实改了。所以这里把事实单独抽出来，交给渲染器写进 `<!-- AUTO:xxx -->` 机器块；
 * AI 只允许动 `<!-- AI:xxx -->` 叙述块，且产物要过校验（事实块必须字节一致、引用的路径必须存在）。
 *
 * 枚举文件一律走 `git ls-files`：runner 上是干净 checkout，本地会把 node_modules/target 之类
 * 已 gitignore 的东西排除掉，保证本地 `--check` 与 CI 结果一致。
 */
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { posix } from "node:path";

const posixPath = (p) => String(p).replaceAll("\\", "/");
const stripBom = (text) => String(text).replace(/^\uFEFF/, "");

// ---------- 文件枚举 ----------

/**
 * 文件系统兜底遍历要跳过的目录：与 .gitignore 的主要条目保持一致。
 * 只在 git 不可用时使用（例如受限沙箱里 spawn 子进程被拒），所以宁可多跳几个也不要把
 * node_modules / target 算进「仓库结构」，否则本地和 CI 的事实会不一致。
 */
const IGNORED_DIRS = new Set([
  ".git",
  ".idea",
  ".vscode",
  ".tmp",
  ".workbuddy",
  ".codex",
  ".agents",
  "node_modules",
  "target",
  "dist",
  "build",
  "artifacts",
  "test-results",
  "playwright-report",
  "__pycache__",
  ".schemathesis",
  ".hypothesis",
  ".wrangler"
]);

const walk = (root, rel = "") => {
  const abs = rel ? `${root}/${rel}` : root;
  const out = [];
  for (const entry of readdirSync(abs, { withFileTypes: true })) {
    const childRel = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(entry.name)) continue;
      out.push(...walk(root, childRel));
    } else if (entry.isFile()) {
      out.push(childRel);
    }
  }
  return out;
};

/** 返回仓库内全部 git 跟踪的文件（posix 相对路径）。git 不可用时退回文件系统遍历。 */
export const listTrackedFiles = (root) => {
  try {
    const out = execFileSync("git", ["ls-files", "-z"], {
      cwd: root,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
      stdio: ["ignore", "pipe", "ignore"]
    });
    return out.split("\0").filter(Boolean).map(posixPath).sort();
  } catch {
    // git 不可用（受限沙箱 / 没有 git）：退回遍历，跳过 gitignore 的主要目录。
    try {
      return walk(root).sort();
    } catch {
      return null;
    }
  }
};

export const readText = (root, relPath) => {
  const abs = `${root}/${relPath}`;
  if (!existsSync(abs)) return "";
  return stripBom(readFileSync(abs, "utf8"));
};

// ---------- 解析工具 ----------

const firstMatch = (text, pattern) => {
  const match = text.match(pattern);
  return match ? match[1].trim() : "";
};

/** 解析 `@RequestMapping("/x")` / `@RequestMapping(value = "/x")` 的类级路径前缀。 */
const parseRequestMapping = (text) => {
  const match = text.match(/@RequestMapping\s*\(\s*(?:value\s*=\s*)?(?:\{[^}]*)?["']([^"']+)["']/);
  return match ? match[1].trim() : "";
};

/**
 * 收集方法级映射路径，与类级前缀拼成完整路径。
 * 有类级前缀时取「前缀 + 方法路径」；没有前缀的（如 GeoController 直接写全路径）按原样收。
 *
 * 注意：注解可能是 `@GetMapping("/a")`、`@GetMapping({"/a", "/b"})` 或 `@GetMapping(value = "/a")`。
 * 这里先把括号内的参数整体取出来，再取其中第一个字符串字面量——不要用一条大正则直接匹配，
 * 多路径写法会让正则回溯到下一个注解的引号上去。
 */
const parseMethodPaths = (text, classPrefix) => {
  const paths = [];
  const annotation = /@(?:Get|Post|Put|Delete|Patch)Mapping\s*\(/g;
  let match;
  while ((match = annotation.exec(text)) !== null) {
    const argsStart = match.index + match[0].length;
    const argsEnd = findClosingParen(text, argsStart - 1);
    const args = text.slice(argsStart, argsEnd);
    // 参数里的第一个字符串字面量就是路径（path/value 都可能被省略）
    const literal = args.match(/["']([^"']*)["']/);
    if (!literal) continue;
    const methodPath = literal[1].trim();
    if (!methodPath) continue;
    let full;
    if (!classPrefix) full = methodPath;
    else if (methodPath === classPrefix) full = classPrefix;
    else full = `${classPrefix.replace(/\/$/, "")}${methodPath.startsWith("/") ? "" : "/"}${methodPath}`;
    if (!paths.includes(full)) paths.push(full);
  }
  return paths;
};

/** 从 `(` 的位置开始，找到配对的 `)`，跳过字符串字面量里的括号。 */
const findClosingParen = (text, openIndex) => {
  let depth = 0;
  let inString = false;
  let quote = "";
  for (let i = openIndex; i < text.length; i += 1) {
    const char = text[i];
    if (inString) {
      if (char === "\\") i += 1;
      else if (char === quote) inString = false;
      continue;
    }
    if (char === '"' || char === "'") {
      inString = true;
      quote = char;
      continue;
    }
    if (char === "(") depth += 1;
    else if (char === ")") {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return text.length;
};

/** 解析 `@Tag(name = "…", description = "…")`。 */
const parseTag = (text) => {
  const block = firstMatch(text, /@Tag\s*\(([\s\S]*?)\)\s*(?:\n|@|public)/);
  if (!block) return null;
  const name = firstMatch(block, /name\s*=\s*"([^"]*)"/);
  const description = firstMatch(block, /description\s*=\s*"([^"]*)"/);
  if (!name) return null;
  return { name, description };
};

/** 极简 XML 依赖解析：够读 pom 的 properties 与 dependency 版本，不引第三方库。 */
const parsePom = (xml) => {
  const properties = {};
  const propsBlock = firstMatch(xml, /<properties>([\s\S]*?)<\/properties>/);
  for (const match of propsBlock.matchAll(/<([\w.-]+)>([^<]*)<\/\1>/g)) {
    properties[match[1]] = match[2].trim();
  }
  const resolve = (value) => {
    const text = String(value ?? "").trim();
    if (!text) return "";
    const inner = text.match(/^\$\{([\w.-]+)\}$/);
    if (inner) return properties[inner[1]] ?? "";
    return text;
  };
  const dependencies = [];
  for (const match of xml.matchAll(/<dependency>([\s\S]*?)<\/dependency>/g)) {
    const block = match[1];
    const artifactId = firstMatch(block, /<artifactId>([^<]+)<\/artifactId>/);
    const version = resolve(firstMatch(block, /<version>([^<]+)<\/version>/));
    const scope = firstMatch(block, /<scope>([^<]+)<\/scope>/);
    if (!artifactId) continue;
    dependencies.push({ artifactId, version, scope });
  }
  const parentVersion = resolve(firstMatch(xml, /<parent>[\s\S]*?<version>([^<]+)<\/version>[\s\S]*?<\/parent>/));
  return { properties, dependencies, parentVersion };
};

// ---------- 事实抽取 ----------

const BACKEND_ROOT = "zhiguang_be/src/main/java/com/tongji";

/** 后端模块：包目录 → 文件数、Controller 的 @Tag 与路径前缀。 */
const collectBackend = (root, files) => {
  const javaFiles = files.filter((p) => p.startsWith(`${BACKEND_ROOT}/`) && p.endsWith(".java"));
  const modules = new Map();

  for (const file of javaFiles) {
    const rest = file.slice(BACKEND_ROOT.length + 1);
    // 根包下的 ZhiGuangApplication 等启动类不算业务模块
    if (!rest.includes("/")) continue;
    const moduleName = rest.split("/")[0];
    if (!modules.has(moduleName)) {
      modules.set(moduleName, { name: moduleName, files: 0, controllers: [] });
    }
    const entry = modules.get(moduleName);
    entry.files += 1;
    if (!file.endsWith("Controller.java")) continue;

    const text = readText(root, file);
    const tag = parseTag(text);
    const prefix = parseRequestMapping(text);
    entry.controllers.push({
      file,
      className: posix.basename(file, ".java"),
      prefix,
      paths: parseMethodPaths(text, prefix),
      tag
    });
  }

  const sorted = [...modules.values()].sort((a, b) => a.name.localeCompare(b.name));
  const controllers = sorted
    .flatMap((module) => module.controllers.map((controller) => ({ module: module.name, ...controller })))
    .filter((controller) => controller.tag || controller.prefix)
    .sort((a, b) => (a.prefix || a.file).localeCompare(b.prefix || b.file));

  return { modules: sorted, controllers };
};

/** 前端路由：从 App.tsx 的 <Route> 里读，鉴权由包裹组件推断。 */
const collectFrontendRoutes = (root) => {
  const appPath = "zhiguang_fe/src/App.tsx";
  const text = readText(root, appPath);
  if (!text) return [];
  const routes = [];
  for (const match of text.matchAll(/<Route\s+path="([^"]+)"\s+element=\{([\s\S]*?)\}\s*\/>/g)) {
    const [, path, element] = match;
    const page = firstMatch(element, /<([A-Z]\w+)\s*\/>/);
    const guard = element.includes("RequireAdmin")
      ? "管理员"
      : element.includes("RequireAuth")
        ? "需登录"
        : "公开";
    routes.push({ path, page: page || "重定向", guard });
  }
  return routes;
};

const collectFrontendServices = (root, files) =>
  files
    .filter((p) => p.startsWith("zhiguang_fe/src/services/") && p.endsWith(".ts"))
    .map((p) => posix.basename(p, ".ts"))
    .sort();

const collectFrontendFeatures = (root, files) => {
  const names = new Set();
  for (const file of files) {
    const match = file.match(/^zhiguang_fe\/src\/features\/([^/]+)\//);
    if (match) names.add(match[1]);
  }
  return [...names].sort();
};

/** 技术栈：后端 pom 的关键依赖 + 前端 package.json。只收「有版本号」的，避免变成依赖清单。 */
const collectStack = (root) => {
  const pomText = readText(root, "zhiguang_be/pom.xml");
  const pom = parsePom(pomText);
  const want = [
    ["spring-boot-starter-parent", "Spring Boot"],
    ["spring-ai-bom", "Spring AI"],
    ["spring-cloud-starter-alibaba-nacos-config", "Spring Cloud Alibaba / Nacos"],
    ["mybatis-spring-boot-starter", "MyBatis"],
    ["mysql-connector-j", "MySQL 驱动"],
    ["redisson", "Redisson"],
    ["elasticsearch-java", "Elasticsearch Java Client"],
    ["caffeine", "Caffeine"],
    ["spring-kafka", "Spring Kafka"],
    ["alipay-sdk-java", "支付宝 SDK"],
    ["spring-boot-starter-data-neo4j", "Neo4j"]
  ];
  const backend = [];
  for (const [artifactId, label] of want) {
    const dependency = pom.dependencies.find((item) => item.artifactId === artifactId);
    const version =
      dependency?.version ||
      (artifactId === "spring-boot-starter-parent" ? pom.parentVersion : "") ||
      (artifactId === "spring-ai-bom" ? pom.properties["spring-ai.version"] : "") ||
      (artifactId === "spring-cloud-starter-alibaba-nacos-config"
        ? pom.properties["spring-cloud-alibaba.version"]
        : "");
    backend.push({ label, version: version || "（由 BOM 管理）", artifactId });
  }

  const feText = readText(root, "zhiguang_fe/package.json");
  const frontend = [];
  if (feText) {
    const pkg = JSON.parse(feText);
    const merged = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
    for (const [name, version] of Object.entries(merged)) {
      frontend.push({ name, version });
    }
  }

  return {
    backend,
    frontend,
    javaVersion: pom.properties["java.version"] || "",
    pomDependencyCount: pom.dependencies.length
  };
};

/** 流水线：文件名 / name / 触发 / runner。YAML 只做行级粗解析，够生成表格。 */
const collectWorkflows = (root, files) => {
  const dir = ".github/workflows/";
  const ymls = files.filter((p) => p.startsWith(dir) && /\.ya?ml$/.test(p));
  return ymls
    .map((file) => {
      const text = readText(root, file);
      const lines = text.split("\n");
      const name = firstMatch(text, /^name:\s*(.+)$/m);
      const runners = [...new Set(lines.filter((line) => /^\s*runs-on:/.test(line)).map((line) => line.split(":")[1].trim()))];

      // on: 块内的顶层键（schedule / push / pull_request / workflow_dispatch / workflow_run / issues）
      const triggers = new Set();
      const onIndex = lines.findIndex((line) => /^on:\s*$/.test(line));
      if (onIndex >= 0) {
        for (let i = onIndex + 1; i < lines.length; i += 1) {
          const line = lines[i];
          if (/^\S/.test(line) && line.trim()) break; // 回到顶格 = on: 块结束
          const key = line.match(/^ {2}([a-z_]+):/);
          if (key) triggers.add(key[1]);
        }
      } else {
        const inline = firstMatch(text, /^on:\s*\[([^\]]+)\]/m);
        if (inline) inline.split(",").forEach((item) => triggers.add(item.trim()));
      }
      const cron = firstMatch(text, /cron:\s*["']?([^"'\n]+)["']?/);

      return {
        file: file.slice(dir.length),
        name: name || file,
        triggers: [...triggers].sort(),
        cron: cron || "",
        runners
      };
    })
    .sort((a, b) => a.file.localeCompare(b.file));
};

/** 文档索引：docs 目录下的 markdown，取一级标题当说明。 */
const collectDocs = (root, files) => {
  const roots = ["zhiguang_be/docs/", "zhiguang_fe/docs/", "docs/"];
  return files
    .filter((p) => roots.some((prefix) => p.startsWith(prefix)) && p.endsWith(".md"))
    .map((p) => {
      const title = firstMatch(readText(root, p), /^#\s+(.+)$/m);
      return { path: p, title: title || posix.basename(p, ".md") };
    })
    .sort((a, b) => a.path.localeCompare(b.path));
};

/** 脚本目录：scripts 下的一级子目录 + 根级脚本，说明来自 notes.json（缺失时留空）。 */
const collectScripts = (root, files) => {
  const prefixes = ["zhiguang_be/scripts/", "news_collect/", "test/", ".github/scripts/"];
  const groups = new Map();
  for (const file of files) {
    for (const prefix of prefixes) {
      if (!file.startsWith(prefix)) continue;
      const rest = file.slice(prefix.length);
      const top = rest.includes("/") ? rest.split("/")[0] : "(根级脚本)";
      const key = `${prefix}${top}`;
      groups.set(key, (groups.get(key) ?? 0) + 1);
    }
  }
  return [...groups.entries()]
    .map(([path, count]) => ({ path: path.replace(/\/$/, ""), count }))
    .sort((a, b) => a.path.localeCompare(b.path));
};

/** 顶层目录（只算 git 跟踪的，gitignore 的本地目录不会混进来）。 */
const collectTopDirs = (files) => {
  const dirs = new Map();
  for (const file of files) {
    if (!file.includes("/")) continue;
    const top = file.split("/")[0];
    dirs.set(top, (dirs.get(top) ?? 0) + 1);
  }
  return [...dirs.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => a.name.localeCompare(b.name));
};

/** 版本号从 package.json 的 "^18.2.0" 里取干净的主版本。 */
export const cleanVersion = (range) => String(range ?? "").replace(/^[\^~>=<]+/, "");

export const collectFacts = (root, notes = {}) => {
  const files = listTrackedFiles(root);
  if (!files) {
    throw new Error("无法枚举仓库文件：需要 git（git ls-files）。请在 git 仓库内运行。");
  }
  const backend = collectBackend(root, files);
  return {
    files,
    topDirs: collectTopDirs(files).map((dir) => ({
      ...dir,
      note: notes.topDirs?.[dir.name] ?? ""
    })),
    backend: {
      ...backend,
      modules: backend.modules.map((module) => ({
        ...module,
        note: notes.backendModules?.[module.name] ?? ""
      }))
    },
    frontend: {
      routes: collectFrontendRoutes(root),
      services: collectFrontendServices(root, files),
      features: collectFrontendFeatures(root, files),
      pages: files
        .filter((p) => p.startsWith("zhiguang_fe/src/pages/") && p.endsWith("Page.tsx"))
        .map((p) => posix.basename(p, ".tsx"))
        .sort()
    },
    stack: collectStack(root),
    workflows: collectWorkflows(root, files),
    docs: collectDocs(root, files),
    scripts: collectScripts(root, files).map((group) => ({
      ...group,
      note: notes.scripts?.[group.path] ?? ""
    })),
    fileCount: files.length
  };
};
