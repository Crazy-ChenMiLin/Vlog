import { useEffect, useRef, useState } from "react";
import styles from "./UserBadge.module.css";

type UserBadgeProps = {
  name: string;
  alias?: string;
  avatarUrl?: string;
  /** 传入后，点击头像徽章会出现含"退出登录"的下拉菜单 */
  onLogout?: () => Promise<void> | void;
};

const getInitial = (value: string) => value.trim().charAt(0).toUpperCase() || "?";

const UserBadge = ({ name, alias, avatarUrl, onLogout }: UserBadgeProps) => {
  const [avatarLoadFailed, setAvatarLoadFailed] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setAvatarLoadFailed(false);
  }, [avatarUrl]);

  // 点击徽章外部关闭下拉菜单
  useEffect(() => {
    if (!menuOpen) return;
    const onDocClick = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onEsc = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onEsc);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onEsc);
    };
  }, [menuOpen]);

  const handleConfirmLogout = async () => {
    if (!onLogout) return;
    setLoggingOut(true);
    try {
      await onLogout();
      setConfirmOpen(false);
      setMenuOpen(false);
    } finally {
      setLoggingOut(false);
    }
  };

  return (
    <div className={styles.badgeWrap} ref={rootRef}>
      <button
        type="button"
        className="header-chip"
        style={{ paddingLeft: 4, paddingRight: 14 }}
        onClick={() => setMenuOpen(open => !open)}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        title={name}
      >
        <div className={styles.avatar}>
          {avatarUrl && !avatarLoadFailed ? (
            <img
              src={avatarUrl}
              alt="avatar"
              className={styles.avatarImg}
              onError={() => setAvatarLoadFailed(true)}
            />
          ) : (
            getInitial(name)
          )}
        </div>
        <div className={styles.meta}>
          <span className={styles.name}>{name}</span>
          {alias ? <span className={styles.alias}>{alias}</span> : null}
        </div>
      </button>

      {menuOpen && onLogout ? (
        <div className={styles.menu} role="menu">
          <button
            type="button"
            className={`${styles.menuItem} ${styles.menuItemDanger}`}
            role="menuitem"
            onClick={() => {
              setMenuOpen(false);
              setConfirmOpen(true);
            }}
          >
            退出登录
          </button>
        </div>
      ) : null}

      {confirmOpen ? (
        <div
          className={styles.overlay}
          role="dialog"
          aria-modal="true"
          aria-label="确认退出登录"
          onClick={() => !loggingOut && setConfirmOpen(false)}
        >
          <div className={styles.dialog} onClick={event => event.stopPropagation()}>
            <h3 className={styles.dialogTitle}>退出登录</h3>
            <p className={styles.dialogText}>确定要退出当前账号吗？</p>
            <div className={styles.dialogActions}>
              <button
                type="button"
                className={styles.dialogCancel}
                disabled={loggingOut}
                onClick={() => setConfirmOpen(false)}
              >
                取消
              </button>
              <button
                type="button"
                className={styles.dialogConfirm}
                disabled={loggingOut}
                onClick={handleConfirmLogout}
              >
                {loggingOut ? "退出中…" : "退出登录"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
};

export default UserBadge;
