import type { ReactNode } from "react";
import AuthStatus from "@/features/auth/AuthStatus";
import HeaderActions from "./HeaderActions";
import Sidebar from "./Sidebar";
import styles from "./AppLayout.module.css";

type AppLayoutProps = {
  header?: ReactNode;
  children: ReactNode;
  variant?: "default" | "cardless" | "canvas";
};

const AppLayout = ({ header, children, variant = "default" }: AppLayoutProps) => {
  const containerClass = variant === "canvas" ? `${styles.container} ${styles.canvasContainer}` : styles.container;

  return (
    <div className="app-shell">
      <Sidebar />
      <div className={containerClass}>
        {header ?? (
          <div className={styles.utilityBar}>
            <HeaderActions rightSlot={<AuthStatus />} />
          </div>
        )}
        <div className={variant === "default" ? styles.pageCard : styles.main}>{children}</div>
      </div>
    </div>
  );
};

export default AppLayout;
