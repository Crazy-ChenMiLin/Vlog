import type { ReactNode } from "react";
import AuthStatus from "@/features/auth/AuthStatus";
import HeaderActions from "./HeaderActions";
import Sidebar from "./Sidebar";
import styles from "./AppLayout.module.css";

type AppLayoutProps = {
  header?: ReactNode;
  children: ReactNode;
  variant?: "default" | "cardless";
};

const AppLayout = ({ header, children, variant = "default" }: AppLayoutProps) => {
  return (
    <div className="app-shell">
      <Sidebar />
      <div className={styles.container}>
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
