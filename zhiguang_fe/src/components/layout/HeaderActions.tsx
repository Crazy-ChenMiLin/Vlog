import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import clsx from "clsx";
import UserBadge from "@/components/common/UserBadge";
import { ApiIcon, ChatBubbleIcon, GitHubIcon, McpIcon } from "@/components/icons/Icon";
import styles from "./HeaderActions.module.css";

export type HeaderActionsProps = {
  rightSlot?: ReactNode;
  user?: {
    name: string;
    alias?: string;
    avatarUrl?: string;
  };
  className?: string;
};

const HeaderActions = ({ rightSlot, user, className }: HeaderActionsProps) => {
  return (
    <div className={clsx(styles.actions, className)}>
      <a
        className="header-chip header-chip--icon"
        href="https://github.com/Crazy-ChenMiLin/Vlog"
        target="_blank"
        rel="noopener noreferrer"
        aria-label="在新标签页打开知光的 GitHub 仓库"
        title="知光 · GitHub"
      >
        <GitHubIcon width={20} height={20} aria-hidden="true" />
      </a>
      <Link
        className="header-chip header-chip--icon"
        to="/developers/api"
        aria-label="打开 API 接口文档"
        title="API 接口文档（OpenAPI）"
      >
        <ApiIcon width={20} height={20} aria-hidden="true" />
      </Link>
      <Link
        className="header-chip header-chip--icon"
        to="/developers"
        aria-label="打开开发者文档（CLI / MCP）"
        title="开发者文档（CLI / MCP）"
      >
        <McpIcon width={20} height={20} aria-hidden="true" />
      </Link>
      <Link
        className="header-chip header-chip--icon"
        to="/feedback"
        aria-label="反馈与建议"
        title="反馈与建议"
      >
        <ChatBubbleIcon width={20} height={20} aria-hidden="true" />
      </Link>
      {rightSlot}
      {user ? <UserBadge name={user.name} alias={user.alias} avatarUrl={user.avatarUrl} /> : null}
    </div>
  );
};

export default HeaderActions;
