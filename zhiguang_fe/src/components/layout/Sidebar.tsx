import { useEffect, useState } from "react";
import type { ComponentType, SVGProps } from "react";
import { NavLink } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import { isAdmin } from "@/utils/permission";
import { marketService } from "@/services/marketService";
import {
  ChatBubbleIcon,
  CreateIcon,
  GlobeIcon,
  HomeIcon,
  McpIcon,
  ProfileIcon,
  ProposalIcon,
  ShoppingBagIcon,
  SparkIcon,
  StudyIcon,
  TerminalIcon
} from "@/components/icons/Icon";
import styles from "./Sidebar.module.css";

type NavItem = {
  to: string;
  label: string;
  Icon: ComponentType<SVGProps<SVGSVGElement>>;
  adminOnly?: boolean;
};

type NavGroup = {
  title: string;
  items: NavItem[];
};

const navGroups: NavGroup[] = [
  {
    title: "发现",
    items: [
      { to: "/", label: "知识广场", Icon: HomeIcon },
      { to: "/learn", label: "打赏站长", Icon: StudyIcon },
      { to: "/sites", label: "站点导航", Icon: GlobeIcon }
    ]
  },
  {
    title: "MCP",
    items: [{ to: "/mcp", label: "MCP 服务", Icon: McpIcon }]
  },
  {
    title: "CLI",
    items: [{ to: "/cli", label: "CLI 工具", Icon: TerminalIcon }]
  },
  {
    title: "创作",
    items: [{ to: "/create", label: "知识创作", Icon: CreateIcon }]
  },
  {
    title: "市集",
    items: [
      { to: "/apply", label: "商品申请", Icon: ProposalIcon },
      { to: "/orders", label: "我的购买", Icon: ShoppingBagIcon }
    ]
  },
  {
    title: "我的",
    items: [
      { to: "/profile", label: "我的账户", Icon: ProfileIcon },
      { to: "/messages", label: "我的消息", Icon: ChatBubbleIcon },
      { to: "/my-agent", label: "我的 Agent", Icon: SparkIcon },
      { to: "/admin/products", label: "商品管理", Icon: ProposalIcon, adminOnly: true },
      { to: "/admin/agent-workspace", label: "Agent 会话", Icon: ChatBubbleIcon, adminOnly: true }
    ]
  }
];

const Sidebar = () => {
  const { tokens, user } = useAuth();
  const [pendingCount, setPendingCount] = useState(0);
  const [unreadCount, setUnreadCount] = useState(0);
  const admin = isAdmin(user);
  const groups = navGroups
    .map(group => ({ ...group, items: group.items.filter(item => !item.adminOnly || admin) }))
    .filter(group => group.items.length > 0);

  useEffect(() => {
    if (!tokens?.accessToken) {
      setPendingCount(0);
      return;
    }
    const controller = new AbortController();
    marketService
      .pendingApplicationCount(controller.signal)
      .then(resp => setPendingCount(resp?.count ?? 0))
      .catch(() => setPendingCount(0));
    return () => controller.abort();
  }, [tokens?.accessToken]);

  // 未读消息：60s 轮询一次，未登录不请求
  useEffect(() => {
    if (!tokens?.accessToken) {
      setUnreadCount(0);
      return;
    }
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const status = await marketService.noticeStatus(controller.signal);
        if (controller.signal.aborted) return;
        setUnreadCount(status?.unreadCount ?? 0);
      } catch {
        if (controller.signal.aborted) return;
      }
      timer = setTimeout(poll, 60000);
    };
    void poll();
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [tokens?.accessToken]);

  return (
    <aside className={styles.sidebar}>
      <div className={styles.logo}>
        <SparkIcon width={30} height={30} stroke="none" fill="#fff" />
      </div>
      <nav className={styles.nav}>
        {groups.map(group => (
          <div className={styles.group} key={group.title}>
            <div className={styles.groupTitle}>{group.title}</div>
            {group.items.map(({ to, label, Icon }) => (
              <NavLink
                key={to}
                to={to}
                end={to === "/"}
                className={({ isActive }) => (isActive ? `${styles.link} ${styles.linkActive}` : styles.link)}
              >
                <Icon />
                <span className={styles.label}>{label}</span>
                {label === "商品申请" && pendingCount > 0 ? (
                  <span className={styles.badge}>{pendingCount > 99 ? "99+" : pendingCount}</span>
                ) : label === "我的消息" && unreadCount > 0 ? (
                  <span className={styles.badge}>{unreadCount > 99 ? "99+" : unreadCount}</span>
                ) : null}
              </NavLink>
            ))}
          </div>
        ))}
      </nav>
      <div className={styles.divider} />
      <div className={styles.footer}>
        <span>知光</span>
      </div>
    </aside>
  );
};

export default Sidebar;
