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

const SECTIONS = [
  { id: "overview", label: "概览" },
  { id: "quickstart", label: "快速开始" },
  { id: "auth", label: "鉴权" },
  { id: "tools", label: "工具目录" },
  { id: "examples", label: "调用示例" },
  { id: "limits", label: "协议与限制" },
  { id: "resources", label: "相关链接" }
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
    title: "开发者文档 - 知光",
    description:
      "知光 MCP 开发者文档：通过 MCP 接入知光搜索、阅读与全量接口能力，包含鉴权、工具目录与调用示例。",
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
        <MainHeader
          headline="开发者文档"
          subtitle="通过 MCP 接入知光的搜索、阅读与全量接口能力"
          rightSlot={<AuthStatus />}
        />
      }
      variant="cardless"
    >
      <div className={styles.page}>
        <section id="overview" className={styles.hero}>
          <div className={styles.heroMain}>
            <span className={styles.heroBadge}>MCP · Streamable HTTP</span>
            <h2 className={styles.heroTitle}>用 MCP 把知光接进你的 AI 客户端</h2>
            <p className={styles.heroDesc}>
              知光 MCP Server 是独立部署的远程服务，工具目录由 OpenAPI 自动生成。连接一次，即可搜索公开知文、读取内容，并调用知光的全量接口工具。
            </p>
            <div className={styles.endpointRow}>
              <code className={styles.endpointValue}>{MCP_ENDPOINT}</code>
              <button
                type="button"
                className={styles.endpointCopy}
                onClick={() => void copyText("endpoint", MCP_ENDPOINT)}
              >
                {copiedId === "endpoint" ? "已复制" : "复制地址"}
              </button>
            </div>
          </div>
          <aside className={styles.heroMeta} aria-label="MCP 服务信息">
            <div className={styles.heroStatus}>
              <span className={`${styles.statusDot} ${statusTone}`} aria-hidden="true" />
              <span>{statusLabel}</span>
            </div>
            <dl className={styles.metaList}>
              <div className={styles.metaRow}>
                <dt>传输</dt>
                <dd>Streamable HTTP</dd>
              </div>
              <div className={styles.metaRow}>
                <dt>协议</dt>
                <dd>JSON-RPC 2.0</dd>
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
            {SECTIONS.map(section => (
              <a key={section.id} className={styles.tocLink} href={`#${section.id}`}>
                {section.label}
              </a>
            ))}
            <div className={styles.tocDivider} />
            <Link className={styles.tocLink} to="/developers/api">
              API 接口文档
            </Link>
            <a className={styles.tocLink} href={OPENAPI_URL} target="_blank" rel="noopener noreferrer">
              OpenAPI JSON ↗
            </a>
          </nav>

          <main className={styles.content}>
            <section id="quickstart" className={styles.section}>
              <h2 className={styles.sectionTitle}>
                <span className={styles.sectionNo}>01</span>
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
                <span className={styles.sectionNo}>02</span>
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
                <span className={styles.sectionNo}>03</span>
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
                <span className={styles.sectionNo}>04</span>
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
                <span className={styles.sectionNo}>05</span>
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
                <li>工具目录由 OpenAPI 快照生成，后端接口变更后需要重新构建并部署 MCP Server。</li>
                <li>权限与登录态沿用知光接口；公开工具匿名可用，私有工具需要有效令牌。</li>
              </ul>
            </section>

            <section id="resources" className={styles.section}>
              <h2 className={styles.sectionTitle}>
                <span className={styles.sectionNo}>06</span>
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
              <p className={styles.prose}>
                API 接口文档负责展示完整契约与调试接口；本页负责说明如何通过 MCP 把这些能力接进 AI 客户端。
              </p>
            </section>
          </main>
        </div>
      </div>
    </AppLayout>
  );
};

export default DeveloperDocsPage;
