import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import AppLayout from "@/components/layout/AppLayout";
import MainHeader from "@/components/layout/MainHeader";
import AuthStatus from "@/features/auth/AuthStatus";
import { ExternalLinkIcon } from "@/components/icons/Icon";
import { usePageMeta } from "@/hooks/usePageMeta";
import { CLI_TOOLS } from "@/data/cliTools";
import styles from "./CliToolsPage.module.css";

const CliToolsPage = () => {
  usePageMeta({
    title: "CLI 工具 - 知光",
    description:
      "陈米林（chenmilin.xyz）的命令行工具目录：知光 CLI（zhiguang-cli），在终端登录、检索、阅读、发布与管理知光内容。",
    canonicalPath: "/cli"
  });
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const copyCommand = async (id: string, command: string) => {
    try {
      await navigator.clipboard.writeText(command);
      setCopiedId(id);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedId((current) => (current === id ? null : current));
        copyTimerRef.current = null;
      }, 1800);
    } catch {
      setCopiedId(null);
    }
  };

  return (
    <AppLayout
      header={
        <MainHeader
          headline="CLI 工具"
          subtitle="陈米林（chenmilin.xyz）的命令行工具"
          rightSlot={<AuthStatus />}
        />
      }
      variant="cardless"
    >
      <div className={styles.page}>
        <div className={styles.list}>
          {CLI_TOOLS.map((tool) => (
            <article key={tool.id} className={styles.card}>
              <div className={styles.cardHead}>
                <div className={styles.titleWrap}>
                  <span className={styles.icon} aria-hidden="true">{tool.icon}</span>
                  <div className={styles.nameBlock}>
                    <h2 className={styles.title}>{tool.name}</h2>
                    <span className={styles.category}>{tool.categoryLabel}</span>
                  </div>
                </div>
                <span className={styles.commandBadge}>{tool.commandName}</span>
              </div>

              <p className={styles.description}>{tool.description}</p>

              <div className={styles.installRow}>
                <code className={styles.installCommand}>{tool.installCommand}</code>
                <button
                  type="button"
                  className={styles.copyBtn}
                  onClick={() => void copyCommand(tool.id, tool.installCommand)}
                  aria-label={`复制 ${tool.name} 安装命令`}
                >
                  {copiedId === tool.id ? "已复制" : "复制"}
                </button>
              </div>

              <dl className={styles.metaList}>
                <div className={styles.metaItem}>
                  <dt>命令</dt>
                  <dd>
                    <code className={styles.inlineCode}>{tool.commandName}</code>
                  </dd>
                </div>
                <div className={styles.metaItem}>
                  <dt>运行环境</dt>
                  <dd>{tool.runtime}</dd>
                </div>
                <div className={styles.metaItem}>
                  <dt>npm 包</dt>
                  <dd>
                    <code className={styles.inlineCode}>{tool.packageName}</code>
                  </dd>
                </div>
              </dl>

              <section className={styles.commandSection} aria-label={`${tool.name} 常用命令`}>
                <h3 className={styles.sectionTitle}>常用命令</h3>
                <div className={styles.tableWrap}>
                  <table className={styles.commandTable}>
                    <thead>
                      <tr>
                        <th scope="col">命令</th>
                        <th scope="col">作用</th>
                      </tr>
                    </thead>
                    <tbody>
                      {tool.commands.map((item) => (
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
              </section>

              {tool.docsPath || tool.npmUrl || tool.repoUrl ? (
                <div className={styles.actions}>
                  {tool.docsPath ? (
                    <Link className={styles.actionLink} to={tool.docsPath}>
                      完整文档
                    </Link>
                  ) : null}
                  {tool.npmUrl ? (
                    <a className={styles.actionLink} href={tool.npmUrl} target="_blank" rel="noopener noreferrer">
                      npm
                      <ExternalLinkIcon width={12} height={12} aria-hidden="true" />
                    </a>
                  ) : null}
                  {tool.repoUrl ? (
                    <a className={styles.actionLink} href={tool.repoUrl} target="_blank" rel="noopener noreferrer">
                      源码
                      <ExternalLinkIcon width={12} height={12} aria-hidden="true" />
                    </a>
                  ) : null}
                </div>
              ) : null}
            </article>
          ))}
        </div>
      </div>
    </AppLayout>
  );
};

export default CliToolsPage;
