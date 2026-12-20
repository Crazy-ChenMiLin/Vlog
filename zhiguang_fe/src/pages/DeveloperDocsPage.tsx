import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import AppLayout from "@/components/layout/AppLayout";
import MainHeader from "@/components/layout/MainHeader";
import AuthStatus from "@/features/auth/AuthStatus";
import { ApiIcon, ExternalLinkIcon } from "@/components/icons/Icon";
import { usePageMeta } from "@/hooks/usePageMeta";
import styles from "./DeveloperDocsPage.module.css";

const MCP_ENDPOINT = "https://mcp.chenmilin.xyz/mcp";
const MCP_HEALTH_URL = "https://mcp.chenmilin.xyz/health";
const OPENAPI_URL = "/openapi.json";
const MCP_REPO_URL = "https://github.com/Crazy-ChenMiLin/Vlog/tree/main/zhiguang_mcp";
const CLI_NPM_URL = "https://www.npmjs.com/package/zhiguang-cli";
const CLI_REPO_URL = "https://github.com/Crazy-ChenMiLin/Vlog/tree/main/zhiguang_cli";

const TOC_CLI_SECTIONS = [
  { id: "cli-install", label: "安装与登录" },
  { id: "cli-publish", label: "发布文章" },
  { id: "cli-commands", label: "常用命令" }
];

const TOC_MCP_SECTIONS = [
  { id: "quickstart", label: "快速开始" },
  { id: "auth", label: "鉴权" },
  { id: "tools", label: "工具目录" },
  { id: "examples", label: "调用示例" },
  { id: "limits", label: "协议与限制" }
];

const CLI_COMMANDS = [
  { command: "zg login", description: "密码或验证码登录，登录态按 API 地址保存" },
  { command: "zg send-code", description: "发送短信或邮箱验证码（LOGIN / REGISTER / RESET_PASSWORD）" },
  { command: "zg register", description: "用验证码注册并自动登录（需 --agree-terms）" },
  { command: "zg reset-password", description: "用验证码重置密码" },
  { command: "zg logout", description: "撤销 refresh token 并清除本地登录态" },
  { command: "zg whoami", description: "查看当前登录用户，支持 --json" },
  { command: "zg feed", description: "查看首页知文流，支持分页与 price-type 筛选" },
  { command: "zg search <关键词>", description: "搜索知文，支持标签、价格筛选与 --after 翻页" },
  { command: "zg suggest <前缀>", description: "搜索联想建议" },
  { command: "zg detail <文章ID>", description: "查看知文详情，支持 --json" },
  { command: "zg markdown <文章ID>", description: "输出公开知文 Markdown 原文" },
  { command: "zg news", description: "查看资讯 Feed，支持频道筛选与分页" },
  { command: "zg channels", description: "查看资讯来源频道及条数" },
  { command: "zg sites [关键词]", description: "搜索或筛选站点导航，支持 --category" },
  { command: "zg directory", description: "输出 llms.txt 站点目录" },
  { command: "zg comments <文章ID>", description: "查看帖子评论，支持分页与 --json" },
  { command: "zg comment <文章ID> <内容>", description: "发表评论" },
  { command: "zg publish <文件>", description: "预览或发布文章，支持 .md / .markdown / .txt / .html / .htm" },
  { command: "zg update <文章ID>", description: "更新标题、标签、摘要、可见性或置顶" },
  { command: "zg visibility <文章ID> <范围>", description: "设置文章可见性" },
  { command: "zg top <文章ID>", description: "置顶文章，加 --off 取消置顶" },
  { command: "zg delete <文章ID>", description: "删除文章（非交互环境需加 --yes）" },
  { command: "zg mine", description: "查看我发布的文章（不含草稿），支持 --page / --size / --json" }
];

const CLI_OPTIONS = [
  { flag: "--title <标题>", description: "标题；不传则取正文第一个 # 标题，并从正文移除该行" },
  { flag: "--tags <标签>", description: "标签，逗号分隔（最多 20 个），如 --tags \"java,编程\"" },
  { flag: "--visible <范围>", description: "public | followers | school | private | unlisted，默认 public" },
  { flag: "--description <摘要>", description: "摘要；不传时取正文前 50 个字" },
  { flag: "--image <文件>", description: "上传一张图片，可重复多次（jpg / jpeg / png / webp / gif / bmp）" },
  { flag: "--video <文件>", description: "上传一个视频（mp4 / webm / mov / mkv）" },
  { flag: "--draft <草稿ID>", description: "在已有草稿上继续，上传失败后重试时使用" },
  { flag: "--top", description: "发布时置顶" },
  { flag: "--dry-run", description: "只打印计划，不发送请求也不登录" }
];

const CURATED_TOOLS = [
  { name: "search_posts", role: "搜索公开知文", params: "query（必填）、size 1–20、tags、priceType" },
  { name: "get_post", role: "读取知文详情", params: "postId（必填）" },
  { name: "get_post_markdown", role: "读取公开知文 Markdown", params: "postId（必填）" },
  { name: "get_feed", role: "分页读取首页公开知文流", params: "page、size 1–50、priceType" },
  { name: "list_news", role: "分页读取资讯 Feed", params: "page、size 1–50、channel" },
  { name: "list_news_channels", role: "读取资讯来源频道及条数", params: "无" },
  { name: "get_site_directory", role: "读取 llms.txt 站点目录", params: "无" }
];

const CLI_INSTALL_COMMAND = "npm install -g zhiguang-cli";
const CLI_INSTALL = `${CLI_INSTALL_COMMAND}
zg --version`;
const CLI_LOGIN = `zg login
zg whoami`;
const CLI_CODE_LOGIN = `zg send-code --identifier me@example.com --scene LOGIN
zg login --identifier me@example.com --code 123456`;
const CLI_ARTICLE = `# 我的第一篇文章

正文内容……`;
const CLI_PUBLISH = `zg publish article.md --dry-run
zg publish article.md --tags "随笔,编程" --visible public`;

const CLIENT_CONFIG = `{
  "mcpServers": {
    "zhiguang": {
      "type": "http",
      "url": "https://mcp.chenmilin.xyz/mcp"
    }
  }
}`;

const HEALTH_CURL = `curl -s https://mcp.chenmilin.xyz/health`;

const AUTH_CURL = `# 登录，获取 accessToken 与 refreshToken
curl -s https://web.chenmilin.xyz/api/v1/auth/login \\
  -H 'Content-Type: application/json' \\
  -d '{"identifierType":"EMAIL","identifier":"you@example.com","password":"<password>"}'

# accessToken 过期后，用 refreshToken 刷新
curl -s https://web.chenmilin.xyz/api/v1/auth/token/refresh \\
  -H 'Content-Type: application/json' \\
  -d '{"refreshToken":"<refreshToken>"}'`;

const TOOLS_CURL = `curl -s https://mcp.chenmilin.xyz/mcp \\
  -H 'Content-Type: application/json' \\
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' \\
  | jq -r '.result.tools[].name'`;

const SEARCH_CURL = `curl -s https://mcp.chenmilin.xyz/mcp \\
  -H 'Content-Type: application/json' \\
  -d '{
    "jsonrpc": "2.0",
    "id": 1,
    "method": "tools/call",
    "params": {
      "name": "search_posts",
      "arguments": { "query": "MCP", "size": 3 }
    }
  }'`;

const AUTH_CALL_CURL = `curl -s https://mcp.chenmilin.xyz/mcp \\
  -H 'Content-Type: application/json' \\
  -H "Authorization: Bearer $ZG_ACCESS_TOKEN" \\
  -d '{
    "jsonrpc": "2.0",
    "id": 2,
    "method": "tools/call",
    "params": { "name": "me", "arguments": {} }
  }'`;

type HealthState = {
  status: "checking" | "online" | "unavailable";
  tools?: number;
};

type CodeBlockProps = {
  id: string;
  label: string;
  code: string;
  copiedId: string | null;
  onCopy: (id: string, code: string) => void;
};

const CodeBlock = ({ id, label, code, copiedId, onCopy }: CodeBlockProps) => (
  <div className={styles.codeBlock}>
    <div className={styles.codeBar}>
      <span className={styles.codeLabel}>{label}</span>
      <button
        type="button"
        className={styles.codeCopy}
        onClick={() => onCopy(id, code)}
        aria-label={`复制${label}`}
      >
        {copiedId === id ? "已复制" : "复制"}
      </button>
    </div>
    <pre className={styles.codePre}>
      <code>{code}</code>
    </pre>
  </div>
);

const DeveloperDocsPage = () => {
  usePageMeta({
    title: "开发者文档（CLI / MCP） - 知光",
    description:
      "知光开发者文档：使用 zhiguang-cli 在终端登录、搜索、阅读、发布与管理文章，或通过 MCP 把搜索、阅读与全量接口能力接入 AI 客户端。",
    canonicalPath: "/developers"
  });
  const [health, setHealth] = useState<HealthState>({ status: "checking" });
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 5000);
    fetch(MCP_HEALTH_URL, { signal: controller.signal })
      .then(response => {
        if (!response.ok) throw new Error("health check failed");
        return response.json();
      })
      .then((data: { ok?: boolean; tools?: number }) => {
        if (!active) return;
        if (!data?.ok) throw new Error("health not ok");
        setHealth({
          status: "online",
          tools: typeof data.tools === "number" ? data.tools : undefined
        });
      })
      .catch(() => {
        if (active) setHealth({ status: "unavailable" });
      })
      .finally(() => window.clearTimeout(timer));

    return () => {
      active = false;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, []);

  const copyText = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => {
        setCopiedId(current => (current === id ? null : current));
      }, 1800);
    } catch {
      setCopiedId(null);
    }
  };

  const statusLabel =
    health.status === "online"
      ? `服务在线${typeof health.tools === "number" ? ` · ${health.tools} 个工具` : ""}`
      : health.status === "unavailable"
        ? "服务状态暂时不可用"
        : "正在检测服务状态";
  const statusTone =
    health.status === "online"
      ? styles.statusOnline
      : health.status === "unavailable"
        ? styles.statusUnavailable
        : styles.statusChecking;

  const codeProps = { copiedId, onCopy: (id: string, code: string) => void copyText(id, code) };

  return (
    <AppLayout
      header={
        <MainHeader headline="开发者文档" rightSlot={<AuthStatus />} />
      }
      variant="cardless"
    >
      <div className={styles.page}>
        <section id="overview" className={styles.hero}>
          <div className={styles.heroMain}>
            <div className={styles.accessGrid} role="group" aria-label="接入方式">
              <div className={styles.accessCard}>
                <span className={styles.accessLabel}>CLI</span>
                <h3 className={styles.accessTitle}>在终端里阅读、发布与管理文章</h3>
                <div className={styles.accessCommandRow}>
                  <code className={styles.accessCommand}>{CLI_INSTALL_COMMAND}</code>
                  <button
                    type="button"
                    className={styles.accessCopy}
                    onClick={() => void copyText("cli-install-command", CLI_INSTALL_COMMAND)}
                    aria-label="复制 CLI 安装命令"
                  >
                    {copiedId === "cli-install-command" ? "已复制" : "复制"}
                  </button>
                </div>
                <a className={styles.accessLink} href="#cli-install">
                  查看 CLI 用法
                </a>
              </div>
              <div className={styles.accessCard}>
                <span className={styles.accessLabel}>MCP</span>
                <h3 className={styles.accessTitle}>接进 AI 客户端</h3>
                <div className={styles.accessCommandRow}>
                  <code className={styles.accessCommand}>{MCP_ENDPOINT}</code>
                  <button
                    type="button"
                    className={styles.accessCopy}
                    onClick={() => void copyText("endpoint", MCP_ENDPOINT)}
                    aria-label="复制 MCP 入口地址"
                  >
                    {copiedId === "endpoint" ? "已复制" : "复制"}
                  </button>
                </div>
                <a className={styles.accessLink} href="#quickstart">
                  查看 MCP 用法
                </a>
              </div>
            </div>
          </div>
          <aside className={styles.heroMeta} aria-label="开发者工具信息">
            <div className={styles.heroStatus}>
              <span className={`${styles.statusDot} ${statusTone}`} aria-hidden="true" />
              <span>{statusLabel}</span>
            </div>
            <dl className={styles.metaList}>
              <div className={styles.metaRow}>
                <dt>CLI</dt>
                <dd>Node.js ≥ 18 · npm 安装</dd>
              </div>
              <div className={styles.metaRow}>
                <dt>MCP</dt>
                <dd>Streamable HTTP · JSON-RPC 2.0</dd>
              </div>
              <div className={styles.metaRow}>
                <dt>鉴权</dt>
                <dd>公开工具免登录；其余 Bearer Token</dd>
              </div>
            </dl>
          </aside>
        </section>

        <div className={styles.docsLayout}>
          <nav className={styles.toc} aria-label="本页目录">
            <span className={styles.tocTitle}>本页目录</span>
            <span className={styles.tocGroupTitle}>CLI</span>
            {TOC_CLI_SECTIONS.map(section => (
              <a key={section.id} className={styles.tocLink} href={`#${section.id}`}>
                {section.label}
              </a>
            ))}
            <span className={styles.tocGroupTitle}>MCP</span>
            {TOC_MCP_SECTIONS.map(section => (
              <a key={section.id} className={styles.tocLink} href={`#${section.id}`}>
                {section.label}
              </a>
            ))}
            <div className={styles.tocDivider} />
            <a className={styles.tocLink} href="#resources">
              相关链接
            </a>
            <Link className={styles.tocLink} to="/developers/api">
              API 接口文档
            </Link>
            <a className={styles.tocLink} href={OPENAPI_URL} target="_blank" rel="noopener noreferrer">
              OpenAPI JSON ↗
            </a>
          </nav>

          <main className={styles.content}>
            <section id="cli-install" className={styles.section}>
              <h2 className={styles.sectionTitle}>
                <span className={styles.sectionNo}>01</span>
                安装与登录
              </h2>
              <p className={styles.prose}>
                CLI 是 npm 包 <code className={styles.inlineCode}>zhiguang-cli</code>，命令名为{" "}
                <code className={styles.inlineCode}>zg</code>，需要 Node.js 18 或更高版本。安装后确认版本：
              </p>
              <CodeBlock id="cli-install" label="安装并确认版本" code={CLI_INSTALL} {...codeProps} />
              <p className={styles.prose}>
                不想全局安装时，也可以用{" "}
                <code className={styles.inlineCode}>npx zhiguang-cli@latest --help</code> 临时运行。
              </p>
              <p className={styles.prose}>
                <code className={styles.inlineCode}>zg login</code> 会交互输入账号与密码，并把登录态保存到{" "}
                <code className={styles.inlineCode}>~/.zhiguang/tokens.json</code>（按 API 地址区分）；令牌快过期或遇到
                401 时会自动刷新。也可以改用验证码登录：
              </p>
              <CodeBlock id="cli-login" label="登录并查看当前用户" code={CLI_LOGIN} {...codeProps} />
              <CodeBlock id="cli-code-login" label="发送验证码并登录" code={CLI_CODE_LOGIN} {...codeProps} />
            </section>

            <section id="cli-publish" className={styles.section}>
              <h2 className={styles.sectionTitle}>
                <span className={styles.sectionNo}>02</span>
                发布文章
              </h2>
              <p className={styles.prose}>
                文章以本地 Markdown 文件为源。不传{" "}
                <code className={styles.inlineCode}>--title</code> 时，CLI 取正文第一个{" "}
                <code className={styles.inlineCode}># 标题</code> 作为标题并从正文移除该行；先用{" "}
                <code className={styles.inlineCode}>--dry-run</code> 查看计划，再正式发布：
              </p>
              <CodeBlock id="cli-article" label="article.md" code={CLI_ARTICLE} {...codeProps} />
              <CodeBlock id="cli-publish" label="预览并发布" code={CLI_PUBLISH} {...codeProps} />
              <p className={styles.prose}>
                支持的文件类型为 .md / .markdown / .txt / .html / .htm。图片与视频会先上传再发布，上传失败时返回的草稿 ID
                可通过 <code className={styles.inlineCode}>--draft</code> 续传。
              </p>
              <h3 className={styles.subTitle}>发布选项</h3>
              <div className={styles.tableWrap}>
                <table className={styles.toolTable}>
                  <thead>
                    <tr>
                      <th scope="col">选项</th>
                      <th scope="col">说明</th>
                    </tr>
                  </thead>
                  <tbody>
                    {CLI_OPTIONS.map(option => (
                      <tr key={option.flag}>
                        <td>
                          <code className={styles.inlineCode}>{option.flag}</code>
                        </td>
                        <td>{option.description}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section id="cli-commands" className={styles.section}>
              <h2 className={styles.sectionTitle}>
                <span className={styles.sectionNo}>03</span>
                常用命令
              </h2>
              <div className={styles.tableWrap}>
                <table className={styles.toolTable}>
                  <thead>
                    <tr>
                      <th scope="col">命令</th>
                      <th scope="col">作用</th>
                    </tr>
                  </thead>
                  <tbody>
                    {CLI_COMMANDS.map(item => (
                      <tr key={item.command}>
                        <td>
                          <code className={styles.inlineCode}>{item.command}</code>
                        </td>
                        <td>{item.description}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className={styles.prose}>
                脚本或 CI 中可以用 <code className={styles.inlineCode}>ZG_TOKEN</code> 直接提供 accessToken，或用{" "}
                <code className={styles.inlineCode}>ZG_IDENTIFIER</code> +{" "}
                <code className={styles.inlineCode}>ZG_PASSWORD</code> 非交互登录；{" "}
                <code className={styles.inlineCode}>ZG_API_BASE</code> 可切换 API 地址（本地联调如{" "}
                <code className={styles.inlineCode}>http://localhost:8080</code>）。完整变量与登录态行为见 CLI README。
              </p>
            </section>

            <section id="quickstart" className={styles.section}>
              <h2 className={styles.sectionTitle}>
                <span className={styles.sectionNo}>04</span>
                快速开始
              </h2>
              <p className={styles.prose}>
                在支持 MCP 的客户端里新增一个远程 MCP Server，传输方式选择{" "}
                <strong>Streamable HTTP</strong>，填入下面的地址。客户端会自动完成{" "}
                <code className={styles.inlineCode}>initialize</code> 与{" "}
                <code className={styles.inlineCode}>tools/list</code>。
              </p>
              <CodeBlock id="client-config" label="客户端配置" code={CLIENT_CONFIG} {...codeProps} />
              <p className={styles.prose}>
                不同客户端的配置字段可能不同，核心是使用远程 HTTP 传输并指向同一个 URL。也可以先用命令行确认服务是否正常：
              </p>
              <CodeBlock id="health-curl" label="检查服务健康状态" code={HEALTH_CURL} {...codeProps} />
              <p className={styles.prose}>
                返回 JSON 中包含 <code className={styles.inlineCode}>ok</code>、
                <code className={styles.inlineCode}>service</code>、
                <code className={styles.inlineCode}>version</code> 与当前工具数量{" "}
                <code className={styles.inlineCode}>tools</code>。
              </p>
            </section>

            <section id="auth" className={styles.section}>
              <h2 className={styles.sectionTitle}>
                <span className={styles.sectionNo}>05</span>
                鉴权
              </h2>
              <p className={styles.prose}>
                搜索、Feed、资讯与站点目录等公开工具无需令牌。需要登录的接口，在 MCP 连接上附加{" "}
                <code className={styles.inlineCode}>{"Authorization: Bearer <accessToken>"}</code>
                ，或在单次 <code className={styles.inlineCode}>tools/call</code> 的{" "}
                <code className={styles.inlineCode}>arguments.accessToken</code> 传入令牌；后者优先。
              </p>
              <p className={styles.prose}>
                <code className={styles.inlineCode}>accessToken</code> 默认有效期 15 分钟，
                <code className={styles.inlineCode}>refreshToken</code> 默认 7 天。先通过登录接口获取令牌，过期后刷新：
              </p>
              <CodeBlock id="auth-curl" label="获取与刷新令牌" code={AUTH_CURL} {...codeProps} />
              <p className={styles.prose}>
                登录接口支持密码或验证码等方式，完整字段与响应格式见 API 接口文档的「认证」分组。令牌只应保存在你的服务端或本地 MCP 客户端配置中，不要提交到公开仓库。
              </p>
            </section>

            <section id="tools" className={styles.section}>
              <h2 className={styles.sectionTitle}>
                <span className={styles.sectionNo}>06</span>
                工具目录
              </h2>
              <p className={styles.prose}>
                工具分两类：7 个精选只读工具适合直接交给模型使用；其余接口由{" "}
                <code className={styles.inlineCode}>openapi.json</code> 的 operationId 自动生成。当前服务状态与工具总数以顶部和{" "}
                <code className={styles.inlineCode}>/health</code> 为准。
              </p>
              <h3 className={styles.subTitle}>精选工具</h3>
              <div className={styles.tableWrap}>
                <table className={styles.toolTable}>
                  <thead>
                    <tr>
                      <th scope="col">工具</th>
                      <th scope="col">说明</th>
                      <th scope="col">参数</th>
                    </tr>
                  </thead>
                  <tbody>
                    {CURATED_TOOLS.map(tool => (
                      <tr key={tool.name}>
                        <td>
                          <code className={styles.inlineCode}>{tool.name}</code>
                        </td>
                        <td>{tool.role}</td>
                        <td>{tool.params}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <h3 className={styles.subTitle}>全量接口工具</h3>
              <p className={styles.prose}>
                其余接口工具的名称为 operationId，参数统一为以下对象：
              </p>
              <ul className={styles.bullets}>
                <li>
                  <code className={styles.inlineCode}>path</code>：路径参数对象
                </li>
                <li>
                  <code className={styles.inlineCode}>query</code>：查询参数对象
                </li>
                <li>
                  <code className={styles.inlineCode}>body</code>：JSON 请求体
                </li>
                <li>
                  <code className={styles.inlineCode}>accessToken</code>：可选，覆盖连接上的 Authorization
                </li>
              </ul>
              <p className={styles.prose}>
                以下接口不会出现在工具目录中：<code className={styles.inlineCode}>/api/internal/**</code>
                、SSE 流式接口（如 <code className={styles.inlineCode}>chatStream</code>、
                <code className={styles.inlineCode}>qaStream</code>、
                <code className={styles.inlineCode}>globalQaStream</code>）与 MCP 自身入口{" "}
                <code className={styles.inlineCode}>/api/v1/mcp</code>。非 JSON 请求体（如 multipart 上传）目前也不支持。写操作工具会真实生效，调用前请确认参数与权限。
              </p>
              <CodeBlock id="tools-curl" label="列出全部工具" code={TOOLS_CURL} {...codeProps} />
            </section>

            <section id="examples" className={styles.section}>
              <h2 className={styles.sectionTitle}>
                <span className={styles.sectionNo}>07</span>
                调用示例
              </h2>
              <p className={styles.prose}>
                MCP 客户端会自动完成握手；下面的 JSON-RPC 示例适合命令行调试或自建客户端。先调用公开工具：
              </p>
              <CodeBlock id="search-curl" label="调用 search_posts" code={SEARCH_CURL} {...codeProps} />
              <p className={styles.prose}>需要登录的工具在连接头中携带令牌：</p>
              <CodeBlock id="auth-call-curl" label="携带令牌调用 me" code={AUTH_CALL_CURL} {...codeProps} />
              <p className={styles.prose}>
                返回的 <code className={styles.inlineCode}>result.isError</code> 为 false 时，工具结果在{" "}
                <code className={styles.inlineCode}>result.content[0].text</code>；为 true 时文本包含失败原因，例如{" "}
                <code className={styles.inlineCode}>HTTP 401：…</code>。
              </p>
            </section>

            <section id="limits" className={styles.section}>
              <h2 className={styles.sectionTitle}>
                <span className={styles.sectionNo}>08</span>
                协议与限制
              </h2>
              <ul className={styles.bullets}>
                <li>
                  端点：<code className={styles.inlineCode}>POST /mcp</code>（也接受{" "}
                  <code className={styles.inlineCode}>/</code>）；<code className={styles.inlineCode}>GET /health</code>{" "}
                  用于健康检查；<code className={styles.inlineCode}>GET /mcp</code> 不提供 SSE 长连接。
                </li>
                <li>
                  Streamable HTTP + JSON-RPC 2.0，单次 POST、无状态，不签发或校验{" "}
                  <code className={styles.inlineCode}>Mcp-Session-Id</code>。
                </li>
                <li>
                  握手支持协议版本 <code className={styles.inlineCode}>2025-06-18</code>（默认）、
                  <code className={styles.inlineCode}>2025-03-26</code>、
                  <code className={styles.inlineCode}>2024-11-05</code>。
                </li>
                <li>工具调用上游超时 30 秒；上游非 2xx、超时与参数错误会以 isError 工具结果返回。</li>
                <li>工具目录由 OpenAPI 快照自动生成，后端接口契约更新后由流水线自动重新构建并部署 MCP Server。</li>
                <li>权限与登录态沿用知光接口；公开工具匿名可用，私有工具需要有效令牌。</li>
              </ul>
            </section>

            <section id="resources" className={styles.section}>
              <h2 className={styles.sectionTitle}>
                <span className={styles.sectionNo}>09</span>
                相关链接
              </h2>
              <div className={styles.resourceGrid}>
                <Link className={styles.resourceLink} to="/developers/api">
                  <span className={styles.resourceTitle}>
                    API 接口文档 <ApiIcon width={14} height={14} aria-hidden="true" />
                  </span>
                  <span className={styles.resourceText}>完整 OpenAPI 契约、分组浏览与在线调试（Swagger UI）。</span>
                </Link>
                <a className={styles.resourceLink} href={OPENAPI_URL} target="_blank" rel="noopener noreferrer">
                  <span className={styles.resourceTitle}>
                    OpenAPI JSON <ExternalLinkIcon width={14} height={14} aria-hidden="true" />
                  </span>
                  <span className={styles.resourceText}>发布在前端站点的契约快照，可直接导入 Apifox 或 Postman。</span>
                </a>
                <a className={styles.resourceLink} href={CLI_NPM_URL} target="_blank" rel="noopener noreferrer">
                  <span className={styles.resourceTitle}>
                    CLI npm 包 <ExternalLinkIcon width={14} height={14} aria-hidden="true" />
                  </span>
                  <span className={styles.resourceText}>zhiguang-cli：安装命令、版本记录与 npm 发布信息。</span>
                </a>
                <a className={styles.resourceLink} href={CLI_REPO_URL} target="_blank" rel="noopener noreferrer">
                  <span className={styles.resourceTitle}>
                    CLI 源码与 README <ExternalLinkIcon width={14} height={14} aria-hidden="true" />
                  </span>
                  <span className={styles.resourceText}>zhiguang_cli：完整命令、环境变量、登录态说明与本地开发方式。</span>
                </a>
                <a className={styles.resourceLink} href={MCP_REPO_URL} target="_blank" rel="noopener noreferrer">
                  <span className={styles.resourceTitle}>
                    MCP Server 源码 <ExternalLinkIcon width={14} height={14} aria-hidden="true" />
                  </span>
                  <span className={styles.resourceText}>zhiguang_mcp：工具生成脚本、Cloudflare Worker 与部署说明。</span>
                </a>
                <a className={styles.resourceLink} href={MCP_HEALTH_URL} target="_blank" rel="noopener noreferrer">
                  <span className={styles.resourceTitle}>
                    健康检查 <ExternalLinkIcon width={14} height={14} aria-hidden="true" />
                  </span>
                  <span className={styles.resourceText}>查看 MCP 服务当前状态与工具数量。</span>
                </a>
              </div>
            </section>
          </main>
        </div>
      </div>
    </AppLayout>
  );
};

export default DeveloperDocsPage;
