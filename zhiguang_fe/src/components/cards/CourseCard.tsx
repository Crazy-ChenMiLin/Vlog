import { useEffect, useRef, useState } from "react";
import type { MouseEvent as ReactMouseEvent, ReactNode } from "react";
import clsx from "clsx";
import { Link, useLocation, useNavigate } from "react-router-dom";
import Tag from "@/components/common/Tag";
import { HeartIcon } from "@/components/icons/Icon";
import QuickPayModal from "@/features/market/QuickPayModal";
import { useAuth } from "@/context/AuthContext";
import { knowpostService } from "@/services/knowpostService";
import type { KnowpostDetailResponse, VisibleScope } from "@/types/knowpost";
import { formatCompactCount, formatPaidBadgeText, resolveCoverTopic } from "./cardHelpers";
import styles from "./CourseCard.module.css";

const renderEmHighlightedText = (text: string): ReactNode => {
  if (!text.includes("<em")) return text;

  const parts: ReactNode[] = [];
  const re = /<em(?:\s[^>]*)?>(.*?)<\/em>/gis;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = re.exec(text)) !== null) {
    const start = match.index;
    if (start > lastIndex) parts.push(text.slice(lastIndex, start));
    parts.push(<em key={`em-${key++}`}>{match[1]}</em>);
    lastIndex = start + match[0].length;
  }

  if (lastIndex < text.length) parts.push(text.slice(lastIndex));
  return parts.length ? <>{parts}</> : text;
};

const compactCoverTitle = (value: string) => {
  const cleaned = value
    .replace(/【[^】]+】/g, "")
    .replace(/\([^)]*\)/g, "")
    .replace(/（[^）]*）/g, "")
    .trim();
  const parts = cleaned.split(/[·｜|:：\-—]/).map(part => part.trim()).filter(Boolean);
  if (parts.length >= 2) {
    return parts.slice(-2).join("\n");
  }
  return cleaned.length > 12 ? `${cleaned.slice(0, 12)}\n${cleaned.slice(12, 20)}` : cleaned;
};

const buildCoverLines = (topic: string, title: string) => {
  const titleLines = title.split("\n").map(line => line.trim()).filter(Boolean);
  const normalizedTopic = topic.trim();
  const lines = normalizedTopic && !titleLines.some(line => line.includes(normalizedTopic))
    ? [normalizedTopic, ...titleLines]
    : titleLines;
  return lines.slice(0, 2);
};

export type CourseCardProps = {
  id: string;
  title: string;
  summary: string;
  tags: string[];
  authorTags?: string[];
  isFree?: boolean;
  isPaid?: boolean;
  priceFen?: number | null;
  hasEntitlement?: boolean | null;
  isTop?: boolean;
  teacher: {
    name: string;
    avatarText?: string;
    avatarUrl?: string;
  };
  stats?: {
    likes: number;
    views: number;
  };
  coverImage?: string;
  layout?: "vertical" | "horizontal";
  variant?: "default" | "media";
  showSummary?: boolean;
  showTags?: boolean;
  showPlayBadge?: boolean;
  footerExtra?: ReactNode;
  to?: string;
  className?: string;
  editable?: boolean;
  onChanged?: (action: "top" | "visibility" | "delete", payload?: unknown) => void;
  onPurchased?: (id: string) => void;
};

const CourseCard = ({
  id,
  title,
  summary,
  tags,
  authorTags,
  isFree = true,
  isPaid = false,
  priceFen = null,
  hasEntitlement = null,
  isTop,
  teacher,
  stats,
  coverImage,
  layout = "vertical",
  variant = "default",
  showSummary = true,
  showTags = true,
  showPlayBadge,
  footerExtra,
  to,
  className,
  editable = false,
  onChanged,
  onPurchased
}: CourseCardProps) => {
  const { tokens } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [detail, setDetail] = useState<KnowpostDetailResponse | null>(null);
  const [menuLoading, setMenuLoading] = useState(false);
  const [menuError, setMenuError] = useState<string | null>(null);
  const [avatarLoadFailed, setAvatarLoadFailed] = useState(false);
  const [entitled, setEntitled] = useState(Boolean(hasEntitlement));
  const [payOpen, setPayOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const coverKicker = resolveCoverTopic(tags ?? []);
  const generatedCoverTitle = compactCoverTitle(title);
  const generatedCoverLines = buildCoverLines(coverKicker, generatedCoverTitle);
  const paidContent = isPaid || !isFree;
  const quickBuy = paidContent && !entitled && !editable;

  useEffect(() => {
    setEntitled(Boolean(hasEntitlement));
  }, [hasEntitlement]);

  const openPay = () => {
    if (!tokens?.accessToken) {
      navigate("/login", { state: { from: location.pathname + location.search } });
      return;
    }
    setPayOpen(true);
  };

  const handleCardClick = (event: ReactMouseEvent<HTMLAnchorElement>) => {
    if (!quickBuy) return;
    // 保留 Ctrl/⌘/Shift/中键在新标签打开详情页的原生行为
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    openPay();
  };

  const loadDetailIfNeeded = async (id: string) => {
    if (detail || menuLoading) return;
    try {
      setMenuLoading(true);
      const d = await knowpostService.detail(id, tokens?.accessToken ?? undefined);
      setDetail(d);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "加载详情失败";
      setMenuError(msg);
    } finally {
      setMenuLoading(false);
    }
  };

  const toggleMenu = async (id: string) => {
    const next = !menuOpen;
    setMenuOpen(next);
    if (next) {
      await loadDetailIfNeeded(id);
    }
  };

  // 点击卡片其他区域收起菜单
  useEffect(() => {
    setAvatarLoadFailed(false);
  }, [teacher.avatarUrl]);

  useEffect(() => {
    if (!menuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node;
      const btn = buttonRef.current;
      const menu = menuRef.current;
      if (menu && menu.contains(target)) return;
      if (btn && btn.contains(target)) return;
      setMenuOpen(false);
    };
    document.addEventListener("mousedown", onDocClick, true);
    return () => document.removeEventListener("mousedown", onDocClick, true);
  }, [menuOpen]);

  const handleSetTop = async (id: string, isTop: boolean) => {
    try {
      if (!tokens?.accessToken) {
        setMenuError("请先登录");
        return;
      }
      setMenuLoading(true);
      await knowpostService.setTop(id, isTop, tokens.accessToken);
      setDetail(prev => prev ? { ...prev, isTop } : prev);
      setMenuOpen(false);
      onChanged?.("top", { isTop });
    } catch (e) {
      const msg = e instanceof Error ? e.message : "设置置顶失败";
      setMenuError(msg);
    } finally {
      setMenuLoading(false);
    }
  };

  const handleSetVisibility = async (id: string, visible: VisibleScope) => {
    try {
      if (!tokens?.accessToken) {
        setMenuError("请先登录");
        return;
      }
      setMenuLoading(true);
      await knowpostService.setVisibility(id, visible, tokens.accessToken);
      setDetail(prev => prev ? { ...prev, visible } : prev);
      setMenuOpen(false);
      onChanged?.("visibility", { visible });
    } catch (e) {
      const msg = e instanceof Error ? e.message : "设置可见性失败";
      setMenuError(msg);
    } finally {
      setMenuLoading(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      if (!tokens?.accessToken) {
        setMenuError("请先登录");
        return;
      }
      if (!window.confirm("确认删除这篇知文吗？删除后不可恢复")) return;
      setMenuLoading(true);
      await knowpostService.remove(id, tokens.accessToken);
      setMenuOpen(false);
      onChanged?.("delete");
    } catch (e) {
      const msg = e instanceof Error ? e.message : "删除失败";
      setMenuError(msg);
    } finally {
      setMenuLoading(false);
    }
  };

  const isMedia = variant === "media";
  const effectiveLayout = isMedia ? "vertical" : layout;
  const shouldShowSummary = showSummary && Boolean(summary.trim());
  const shouldShowTags = showTags && Boolean(tags?.length);

  const avatarEl = teacher.avatarUrl && !avatarLoadFailed ? (
    <img
      className={styles.teacherAvatarImg}
      src={teacher.avatarUrl}
      alt={teacher.name}
      onError={() => setAvatarLoadFailed(true)}
    />
  ) : (
    <div className={styles.teacherAvatar}>{teacher.avatarText ?? (teacher.name?.charAt(0) || "?")}</div>
  );

  const statsEl = footerExtra ? (
    footerExtra
  ) : stats ? (
    <div className={styles.stats}>
      <span className={styles.statItem} title={String(stats.likes)}>
        <HeartIcon width={14} height={14} strokeWidth={1.6} />
        {isMedia ? formatCompactCount(stats.likes) : stats.likes}
      </span>
      <span className={styles.statItem} title={String(stats.views)}>
        👁️ {isMedia ? formatCompactCount(stats.views) : stats.views}
      </span>
    </div>
  ) : null;

  const content = (
    <>
      <div className={styles.coverWrap}>
        {coverImage ? (
          <img className={styles.cover} src={coverImage} alt={title} loading="lazy" />
        ) : (
          <div className={styles.generatedCover} aria-hidden="true">
            <strong>
              {generatedCoverLines.map((line) => (
                <em key={line}>{line}</em>
              ))}
            </strong>
          </div>
        )}
        {showPlayBadge ? (
          <div className={styles.playBadge}>
            <svg width="24" height="24" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <polygon points="6,4 12,8 6,12" fill="currentColor" />
            </svg>
          </div>
        ) : null}
        {paidContent ? (
          entitled ? (
            <span className={clsx(styles.paidBadge, styles.paidBadgeOwned)}>
              {formatPaidBadgeText(true, priceFen)}
            </span>
          ) : editable ? (
            <span className={styles.paidBadge}>
              {formatPaidBadgeText(false, priceFen)}
            </span>
          ) : (
            <button
              type="button"
              className={clsx(styles.paidBadge, styles.paidBadgeButton)}
              onClick={event => {
                event.preventDefault();
                event.stopPropagation();
                openPay();
              }}
              aria-label={`购买《${title}》`}
              title="扫码购买"
            >
              {formatPaidBadgeText(false, priceFen)}
            </button>
          )
        ) : null}
      </div>

      {isMedia ? (
        <div className={styles.mediaLockup}>
          {avatarEl}
          <div className={styles.mediaMain}>
            <h3 className={styles.title}>{title}</h3>
            {shouldShowSummary ? (
              <p className={styles.description}>{renderEmHighlightedText(summary)}</p>
            ) : null}
            {shouldShowTags ? (
              <div className={styles.tagGroups}>
                {tags.map(tag => (
                  <Tag key={tag}>#{tag}</Tag>
                ))}
              </div>
            ) : null}
            <div className={styles.mediaSubRow}>
              <span className={styles.teacherName} title={teacher.name}>{teacher.name}</span>
              <div className={styles.footerActions}>{statsEl}</div>
            </div>
          </div>
        </div>
      ) : (
        <>
          <div className={styles.content}>
            <h3 className={styles.title}>{title}</h3>
            {shouldShowSummary ? (
              <p className={styles.description}>{renderEmHighlightedText(summary)}</p>
            ) : null}
            {shouldShowTags ? (
              <div className={styles.tagGroups}>
                {tags.map(tag => (
                  <Tag key={tag}>#{tag}</Tag>
                ))}
              </div>
            ) : null}
          </div>

          <div className={styles.footer}>
            <div className={styles.teacher}>
              {avatarEl}
              <div className={styles.teacherInfo}>
                <span className={styles.teacherName} title={teacher.name}>{teacher.name}</span>
                {authorTags?.length ? (
                  <span className={styles.authorTag}>#{authorTags[0]}</span>
                ) : null}
              </div>
            </div>

            <div className={styles.footerActions}>{statsEl}</div>
          </div>
        </>
      )}
    </>
  );

  return (
    <>
      <article className={clsx(styles.card, isMedia && styles.mediaCard, effectiveLayout === "horizontal" && styles.variantHorizontal, className)}>
        {(detail?.isTop ?? isTop) ? (
          <div className={styles.topBadge}><span>置顶</span></div>
        ) : null}
        {editable ? (
          <>
            <button ref={buttonRef} type="button" className={styles.menuButton} onClick={() => toggleMenu(id)} aria-haspopup="true" aria-expanded={menuOpen} title="编辑">
              ⋯
            </button>
            {menuOpen ? (
              <div ref={menuRef} className={styles.menuList} role="menu">
                {menuError ? <div style={{ color: "var(--color-danger)", padding: 6 }}>{menuError}</div> : null}
                <button type="button" className={styles.menuItem} onClick={() => handleSetTop(id, !(detail?.isTop))} disabled={menuLoading}>
                  {detail?.isTop ? "取消置顶" : "置顶"}
                </button>
                <button type="button" className={styles.menuItem} onClick={() => handleSetVisibility(id, "public")} disabled={menuLoading}>
                  设为公开
                </button>
                <button type="button" className={styles.menuItem} onClick={() => handleSetVisibility(id, "private")} disabled={menuLoading}>
                  设为私密
                </button>
                <button type="button" className={clsx(styles.menuItem, styles.menuDanger)} onClick={() => handleDelete(id)} disabled={menuLoading}>
                  删除
                </button>
              </div>
            ) : null}
          </>
        ) : null}
        {/* 整卡点击用覆盖式链接；购买/点赞/收藏按钮作为兄弟节点置于上层，避免把 button 嵌进 a */}
        <div className={styles.cardBody}>{content}</div>
        {to ? (
          <Link
            to={to}
            className={styles.stretchedLink}
            onClick={handleCardClick}
            aria-label={quickBuy ? `扫码购买《${title}》` : `阅读《${title}》`}
            title={quickBuy ? "扫码购买" : undefined}
          />
        ) : null}
      </article>
      {payOpen ? (
        <QuickPayModal
          postId={id}
          title={title}
          priceFen={priceFen}
          onClose={() => setPayOpen(false)}
          onPaid={purchasedId => {
            setEntitled(true);
            onPurchased?.(purchasedId);
          }}
        />
      ) : null}
    </>
  );
};

export default CourseCard;
