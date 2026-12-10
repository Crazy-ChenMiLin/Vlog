import { useEffect, useState } from "react";
import { NavLink } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import { isAdmin } from "@/utils/permission";
import { marketService } from "@/services/marketService";
import {
  CreateIcon,
  GlobeIcon,
  HomeIcon,
  ProfileIcon,
  ProposalIcon,
  ShoppingBagIcon,
  SparkIcon,
  StudyIcon
} from "@/components/icons/Icon";
import styles from "./Sidebar.module.css";

const navItems = [
  { to: "/", label: "知识广场", Icon: HomeIcon },
  { to: "/create", label: "知识创作", Icon: CreateIcon },
  { to: "/learn", label: "学习中心", Icon: StudyIcon },
  { to: "/sites", label: "站点导航", Icon: GlobeIcon },
  { to: "/apply", label: "商品申请", Icon: ProposalIcon },
  { to: "/orders", label: "我的购买", Icon: ShoppingBagIcon },
  { to: "/profile", label: "我的文章", Icon: ProfileIcon }
] as const;

const Sidebar = () => {
  const { tokens, user } = useAuth();
  const [pendingCount, setPendingCount] = useState(0);
  const items = isAdmin(user)
    ? [...navItems, { to: "/admin/products", label: "商品管理", Icon: ProposalIcon }]
    : navItems;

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

  return (
    <aside className={styles.sidebar}>
      <div className={styles.logo}>
        <SparkIcon width={30} height={30} stroke="none" fill="#fff" />
      </div>
      <nav className={styles.nav}>
        {items.map(({ to, label, Icon }) => (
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
            ) : null}
          </NavLink>
        ))}
      </nav>
      <div className={styles.divider} />
      <div className={styles.footer}>
        <NavLink to="/sites" className={styles.matrixBadge}>
          <span className={styles.dot} />
          chenmilin.xyz 矩阵
        </NavLink>
        <span>知光</span>
      </div>
    </aside>
  );
};

export default Sidebar;
