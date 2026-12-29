import { useEffect, useState } from "react";
import type { MouseEvent as ReactMouseEvent, ReactNode } from "react";
import clsx from "clsx";
import { Link, useLocation, useNavigate } from "react-router-dom";
import LikeFavBar from "@/components/common/LikeFavBar";
import Tag from "@/components/common/Tag";
import WaterfallLayout from "@/components/common/WaterfallLayout";
import QuickPayModal from "@/features/market/QuickPayModal";
import { useAuth } from "@/context/AuthContext";
import type { FeedItem } from "@/types/knowpost";
import { formatPriceLabel, resolveCoverTopic } from "./cardHelpers";
import styles from "./PostsSectionedFeed.module.css";

export type PostsSectionedFeedProps = {
  items: FeedItem[];
  estimateHeight: (item: FeedItem) => number;
  renderCard: (item: FeedItem) => ReactNode;
  onPurchased: (postId: string) => void;
};

type SpotlightCardProps = {
  item: FeedItem;
  slotIndex: 0 | 1 | 2;
  onPurchased: (postId: string) => void;
};

const SpotlightIcon = ({ variant }: { variant: "blue" | "amber" }) => (
  <div className={clsx(styles.sideThumbIcon, variant === "blue" ? styles.sideThumbBlue : styles.sideThumbAmber)} aria-hidden="true">
    {variant === "blue" ? (
      <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
        <circle cx="6" cy="6" r="2.5" />
        <circle cx="18" cy="7" r="2.5" />
        <circle cx="12" cy="18" r="2.5" />
        <path d="M8 7.5 16 7.5M7.2 8.2 10.8 15.8M16.8 9.2 13.2 15.8" />
      </svg>
    ) : (
      <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
        <rect x="4" y="4" width="6" height="6" rx="1.5" />
        <rect x="14" y="4" width="6" height="6" rx="1.5" />
        <rect x="9" y="14" width="6" height="6" rx="1.5" />
        <path d="M10 7h4M7 10l3.5 4M17 10l-3.5 4" />
      </svg>
    )}
  </div>
);

const SpotlightCard = ({ item, slotIndex, onPurchased }: SpotlightCardProps) => {
  const { tokens } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [entitled, setEntitled] = useState(Boolean(item.hasEntitlement));
  const [payOpen, setPayOpen] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);

  const isHero = slotIndex === 0;
  const focusLabel = `焦点 0${slotIndex + 1}`;
  const paidContent = Boolean(item.isPaid);
  const quickBuy = paidContent && !entitled;
  const avatarUrl = item.authorAvatar ?? item.authorAvator;
  const tags = item.tags ?? [];
  const kicker = resolveCoverTopic(tags);

  useEffect(() => {
    setEntitled(Boolean(item.hasEntitlement));
  }, [item.hasEntitlement]);

  useEffect(() => {
    setAvatarFailed(false);
  }, [avatarUrl]);

  const openPay = () => {
    if (!tokens?.accessToken) {
      navigate("/login", { state: { from: location.pathname + location.search } });
      return;
    }
    setPayOpen(true);
  };

  const handleCardClick = (event: ReactMouseEvent<HTMLAnchorElement>) => {
    if (!quickBuy) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    openPay();
  };

  const renderPaidChip = () => {
    if (!paidContent) return null;
    if (entitled) {
      return <span className={clsx(styles.paidBadge, styles.paidBadgeOwned)}>已购 · {formatPriceLabel(item.priceFen)}</span>;
    }
    return (
      <button
        type="button"
        className={clsx(styles.paidBadge, styles.paidBadgeAction)}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          openPay();
        }}
        aria-label={`购买《${item.title}》`}
      >
        付费 · {formatPriceLabel(item.priceFen)}
      </button>
    );
  };

  const renderAuthor = () => (
    <div className={styles.authorWrap}>
      {avatarUrl && !avatarFailed ? (
        <img
          className={styles.authorAvatarImg}
          src={avatarUrl}
          alt={item.authorNickname}
          onError={() => setAvatarFailed(true)}
        />
      ) : (
        <span className={styles.authorAvatarFallback}>{item.authorNickname?.charAt(0) || "知"}</span>
      )}
      <span className={styles.authorName} title={item.authorNickname}>
        {item.authorNickname}
      </span>
    </div>
  );

  const renderLikeFav = () => (
    <div className={styles.interactiveSlot}>
      <LikeFavBar
        entityId={item.id}
        compact
        initialCounts={{ like: item.likeCount ?? 0, fav: item.favoriteCount ?? 0 }}
        initialState={{ liked: item.liked, faved: item.faved }}
      />
    </div>
  );

  return (
    <>
      <article
        className={clsx(
          styles.spotlightCard,
          isHero ? styles.heroCard : slotIndex === 1 ? styles.sideCardBlue : styles.sideCardAmber
        )}
      >
        {isHero ? (
          <>
            <div className={styles.heroStage}>
              {item.coverImage ? (
                <>
                  <img className={styles.heroCoverImg} src={item.coverImage} alt="" aria-hidden="true" loading="lazy" />
                  <div className={styles.heroScrim} aria-hidden="true" />
                </>
              ) : (
                <svg className={styles.heroDecorSvg} viewBox="0 0 260 220" fill="none" aria-hidden="true">
                  <circle cx="195" cy="70" r="56" stroke="#f0a67e" strokeWidth="1" strokeDasharray="4 4" />
                  <circle cx="195" cy="70" r="92" stroke="#f0a67e" strokeWidth="0.8" opacity="0.6" />
                  <path d="M90 175 L155 110 L195 70 L235 42" stroke="#f0a67e" strokeWidth="1.2" />
                  <circle cx="155" cy="110" r="4" fill="#f0a67e" />
                  <circle cx="195" cy="70" r="5" fill="#fffdf7" />
                  <circle cx="90" cy="175" r="3.5" fill="#f0a67e" />
                </svg>
              )}

              <div className={styles.heroStageTop}>
                <div className={styles.badgeCluster}>
                  <span className={styles.heroFocusBadge}>{focusLabel}</span>
                  {item.isTop ? <span className={styles.heroTopBadge}>置顶</span> : null}
                </div>
                {renderPaidChip()}
              </div>

              <div className={styles.heroStageBody}>
                <span className={styles.heroKicker}>{kicker}</span>
                <h3 className={styles.heroTitle}>{item.title}</h3>
                {item.description?.trim() ? <p className={styles.heroExcerpt}>{item.description}</p> : null}
              </div>
            </div>

            <div className={styles.heroFooter}>
              <div className={styles.heroAuthorGroup}>
                {renderAuthor()}
                {tags.slice(0, 2).length > 0 ? (
                  <div className={styles.tagList}>
                    {tags.slice(0, 2).map((tag) => (
                      <Tag key={tag}>#{tag}</Tag>
                    ))}
                  </div>
                ) : null}
              </div>
              {renderLikeFav()}
            </div>
          </>
        ) : (
          <>
            <div className={styles.sideMain}>
              <div className={styles.sideTextCol}>
                <div className={styles.sideTopRow}>
                  <div className={styles.badgeCluster}>
                    <span className={clsx(styles.sideFocusBadge, slotIndex === 1 ? styles.sideBadgeBlue : styles.sideBadgeAmber)}>
                      {focusLabel}
                    </span>
                    {item.isTop ? <span className={styles.sideTopBadge}>置顶</span> : null}
                  </div>
                  {renderPaidChip()}
                </div>
                <h3 className={styles.sideTitle}>{item.title}</h3>
                {item.description?.trim() ? <p className={styles.sideExcerpt}>{item.description}</p> : null}
              </div>

              {item.coverImage ? (
                <img className={styles.sideThumbImg} src={item.coverImage} alt="" aria-hidden="true" loading="lazy" />
              ) : (
                <SpotlightIcon variant={slotIndex === 1 ? "blue" : "amber"} />
              )}
            </div>

            <div className={styles.sideFooter}>
              <div className={styles.heroAuthorGroup}>
                {renderAuthor()}
                {tags[0] ? <Tag>#{tags[0]}</Tag> : null}
              </div>
              {renderLikeFav()}
            </div>
          </>
        )}

        <Link
          to={`/post/${item.id}`}
          className={styles.stretchedLink}
          onClick={handleCardClick}
          aria-label={quickBuy ? `扫码购买《${item.title}》` : `阅读《${item.title}》`}
          title={quickBuy ? "扫码购买" : undefined}
        />
      </article>

      {payOpen ? (
        <QuickPayModal
          postId={item.id}
          title={item.title}
          priceFen={item.priceFen ?? null}
          onClose={() => setPayOpen(false)}
          onPaid={(purchasedId) => {
            setEntitled(true);
            onPurchased(purchasedId);
          }}
        />
      ) : null}
    </>
  );
};

/**
 * 知识广场「原创文章」板块化视图（Step 1）：
 * 顶部 1+2 Bento 编辑焦点区 + 下方延展瀑布流。
 */
const PostsSectionedFeed = ({ items, estimateHeight, renderCard, onPurchased }: PostsSectionedFeedProps) => {
  if (items.length < 3) {
    return (
      <WaterfallLayout
        items={items}
        getItemKey={(item) => item.id}
        estimateHeight={estimateHeight}
        gap={18}
        renderItem={renderCard}
      />
    );
  }

  const hero = items[0];
  const secondary = items.slice(1, 3);
  const rest = items.slice(3);

  return (
    <div className={styles.wrapper}>
      <section className={styles.spotlightSection} aria-label="编辑焦点">
        <div className={styles.sectionHeader}>
          <span className={styles.sectionEyebrow}>01 · CURATED SPOTLIGHT</span>
          <h2 className={styles.sectionHeading}>编辑焦点</h2>
        </div>

        <div className={styles.spotlightGrid}>
          <SpotlightCard item={hero} slotIndex={0} onPurchased={onPurchased} />
          <div className={styles.secondaryStack}>
            {secondary.map((item, idx) => (
              <SpotlightCard
                key={item.id}
                item={item}
                slotIndex={(idx + 1) as 1 | 2}
                onPurchased={onPurchased}
              />
            ))}
          </div>
        </div>
      </section>

      {rest.length > 0 ? (
        <section className={styles.moreSection} aria-label="更多知文">
          <div className={styles.sectionRule} aria-hidden="true" />
          <div className={styles.sectionHeader}>
            <span className={styles.sectionEyebrow}>02 · EXPLORE MORE</span>
            <h2 className={styles.sectionHeading}>更多知文</h2>
          </div>
          <WaterfallLayout
            items={rest}
            getItemKey={(item) => item.id}
            estimateHeight={estimateHeight}
            gap={18}
            renderItem={renderCard}
          />
        </section>
      ) : null}
    </div>
  );
};

export default PostsSectionedFeed;
