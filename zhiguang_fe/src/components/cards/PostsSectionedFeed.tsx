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
import { formatPaidBadgeText, splitHeroKickerTags } from "./cardHelpers";
import styles from "./PostsSectionedFeed.module.css";

export type PostsSectionedFeedProps = {
  items: FeedItem[];
  estimateHeight: (item: FeedItem) => number;
  renderCard: (item: FeedItem) => ReactNode;
  onPurchased: (postId: string) => void;
};

type PostCardActionState = {
  entitled: boolean;
  paidContent: boolean;
  quickBuy: boolean;
  payOpen: boolean;
  setPayOpen: (open: boolean) => void;
  markPaid: () => void;
  openPay: () => void;
  handleCardClick: (event: ReactMouseEvent<HTMLAnchorElement>) => void;
};

const usePostCardPay = (item: FeedItem, onPurchased: (postId: string) => void): PostCardActionState => {
  const { tokens } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [entitled, setEntitled] = useState(Boolean(item.hasEntitlement));
  const [payOpen, setPayOpen] = useState(false);

  useEffect(() => {
    setEntitled(Boolean(item.hasEntitlement));
  }, [item.hasEntitlement]);

  const paidContent = Boolean(item.isPaid);
  const quickBuy = paidContent && !entitled;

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

  const markPaid = () => {
    setEntitled(true);
    onPurchased(item.id);
  };

  return { entitled, paidContent, quickBuy, payOpen, setPayOpen, markPaid, openPay, handleCardClick };
};

const PaidChip = ({
  item,
  paidContent,
  entitled,
  onPayClick
}: {
  item: FeedItem;
  paidContent: boolean;
  entitled: boolean;
  onPayClick: () => void;
}) => {
  if (!paidContent) return null;
  const label = formatPaidBadgeText(entitled, item.priceFen);
  if (entitled) {
    return <span className={clsx(styles.paidBadge, styles.paidBadgeOwned)}>{label}</span>;
  }
  return (
    <button
      type="button"
      className={clsx(styles.paidBadge, styles.paidBadgeAction)}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onPayClick();
      }}
      aria-label={`购买《${item.title}》`}
    >
      {label}
    </button>
  );
};

const AuthorRow = ({ item }: { item: FeedItem }) => {
  const avatarUrl = item.authorAvatar ?? item.authorAvator;
  const [avatarFailed, setAvatarFailed] = useState(false);

  useEffect(() => {
    setAvatarFailed(false);
  }, [avatarUrl]);

  return (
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
};

const PostLinkOverlay = ({
  item,
  quickBuy,
  onClick
}: {
  item: FeedItem;
  quickBuy: boolean;
  onClick: (event: ReactMouseEvent<HTMLAnchorElement>) => void;
}) => (
  <Link
    to={`/post/${item.id}`}
    className={styles.stretchedLink}
    onClick={onClick}
    aria-label={quickBuy ? `扫码购买《${item.title}》` : `阅读《${item.title}》`}
    title={quickBuy ? "扫码购买" : undefined}
  />
);

const InteractiveLikeFav = ({ item }: { item: FeedItem }) => (
  <div className={styles.interactiveSlot}>
    <LikeFavBar
      entityId={item.id}
      compact
      initialCounts={{ like: item.likeCount ?? 0, fav: item.favoriteCount ?? 0 }}
      initialState={{ liked: item.liked, faved: item.faved }}
    />
  </div>
);

const SpotlightIcon = ({ variant }: { variant: "blue" | "amber" }) => (
  <div
    className={clsx(styles.sideThumbIcon, variant === "blue" ? styles.sideThumbBlue : styles.sideThumbAmber)}
    aria-hidden="true"
  >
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

const SpotlightCard = ({
  item,
  slotIndex,
  onPurchased
}: {
  item: FeedItem;
  slotIndex: 0 | 1 | 2;
  onPurchased: (postId: string) => void;
}) => {
  const pay = usePostCardPay(item, onPurchased);
  const isHero = slotIndex === 0;
  const focusLabel = `焦点 0${slotIndex + 1}`;
  const tags = item.tags ?? [];
  const { kicker, remainingTags } = splitHeroKickerTags(tags);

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
                <PaidChip item={item} paidContent={pay.paidContent} entitled={pay.entitled} onPayClick={pay.openPay} />
              </div>

              <div className={styles.heroStageBody}>
                <span className={styles.heroKicker}>{kicker}</span>
                <h3 className={styles.heroTitle}>{item.title}</h3>
                {item.description?.trim() ? <p className={styles.heroExcerpt}>{item.description}</p> : null}
              </div>
            </div>

            <div className={styles.heroFooter}>
              <div className={styles.heroAuthorGroup}>
                <AuthorRow item={item} />
                {remainingTags.slice(0, 2).length > 0 ? (
                  <div className={styles.tagList}>
                    {remainingTags.slice(0, 2).map((tag) => (
                      <Tag key={tag}>#{tag}</Tag>
                    ))}
                  </div>
                ) : null}
              </div>
              <InteractiveLikeFav item={item} />
            </div>
          </>
        ) : (
          <>
            <div className={styles.sideMain}>
              <div className={styles.sideTextCol}>
                <div className={styles.sideTopRow}>
                  <div className={styles.badgeCluster}>
                    <span
                      className={clsx(
                        styles.sideFocusBadge,
                        slotIndex === 1 ? styles.sideBadgeBlue : styles.sideBadgeAmber
                      )}
                    >
                      {focusLabel}
                    </span>
                    {item.isTop ? <span className={styles.sideTopBadge}>置顶</span> : null}
                  </div>
                  <PaidChip item={item} paidContent={pay.paidContent} entitled={pay.entitled} onPayClick={pay.openPay} />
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
                <AuthorRow item={item} />
                {tags[0] ? <Tag>#{tags[0]}</Tag> : null}
              </div>
              <InteractiveLikeFav item={item} />
            </div>
          </>
        )}

        <PostLinkOverlay item={item} quickBuy={pay.quickBuy} onClick={pay.handleCardClick} />
      </article>

      {pay.payOpen ? (
        <QuickPayModal
          postId={item.id}
          title={item.title}
          priceFen={item.priceFen ?? null}
          onClose={() => pay.setPayOpen(false)}
          onPaid={pay.markPaid}
        />
      ) : null}
    </>
  );
};

const EditorialFeatureCard = ({ item, onPurchased }: { item: FeedItem; onPurchased: (postId: string) => void }) => {
  const pay = usePostCardPay(item, onPurchased);
  const tags = item.tags ?? [];
  const { kicker, remainingTags } = splitHeroKickerTags(tags);

  return (
    <>
      <article className={clsx(styles.spotlightCard, styles.featureCard)}>
        <div className={styles.featureStage}>
          <div className={styles.featureStageTop}>
            <span className={styles.featureTag}>{kicker}</span>
            <PaidChip item={item} paidContent={pay.paidContent} entitled={pay.entitled} onPayClick={pay.openPay} />
          </div>
          <h3 className={styles.featureTitle}>{item.title}</h3>
        </div>

        {item.description?.trim() ? <p className={styles.featureExcerpt}>{item.description}</p> : null}

        <div className={styles.sideFooter}>
          <div className={styles.heroAuthorGroup}>
            <AuthorRow item={item} />
            {remainingTags[0] ? <Tag>#{remainingTags[0]}</Tag> : null}
          </div>
          <InteractiveLikeFav item={item} />
        </div>

        <PostLinkOverlay item={item} quickBuy={pay.quickBuy} onClick={pay.handleCardClick} />
      </article>

      {pay.payOpen ? (
        <QuickPayModal
          postId={item.id}
          title={item.title}
          priceFen={item.priceFen ?? null}
          onClose={() => pay.setPayOpen(false)}
          onPaid={pay.markPaid}
        />
      ) : null}
    </>
  );
};

const NumberedDigestRow = ({
  item,
  index,
  onPurchased
}: {
  item: FeedItem;
  index: number;
  onPurchased: (postId: string) => void;
}) => {
  const pay = usePostCardPay(item, onPurchased);
  const tags = item.tags ?? [];

  return (
    <>
      <article className={clsx(styles.spotlightCard, styles.digestRow)}>
        <span className={styles.digestIndex}>{`0${index + 1}`}</span>
        <div className={styles.digestBody}>
          <div className={styles.digestHeadRow}>
            <h3 className={styles.digestTitle}>{item.title}</h3>
            <PaidChip item={item} paidContent={pay.paidContent} entitled={pay.entitled} onPayClick={pay.openPay} />
          </div>
          {item.description?.trim() ? <p className={styles.digestExcerpt}>{item.description}</p> : null}
          <div className={styles.digestMetaRow}>
            <div className={styles.heroAuthorGroup}>
              <AuthorRow item={item} />
              {tags[0] ? <Tag>#{tags[0]}</Tag> : null}
            </div>
            <InteractiveLikeFav item={item} />
          </div>
        </div>
        <PostLinkOverlay item={item} quickBuy={pay.quickBuy} onClick={pay.handleCardClick} />
      </article>

      {pay.payOpen ? (
        <QuickPayModal
          postId={item.id}
          title={item.title}
          priceFen={item.priceFen ?? null}
          onClose={() => pay.setPayOpen(false)}
          onPaid={pay.markPaid}
        />
      ) : null}
    </>
  );
};

const PaidShowcaseCard = ({ item, onPurchased }: { item: FeedItem; onPurchased: (postId: string) => void }) => {
  const pay = usePostCardPay(item, onPurchased);
  const tags = item.tags ?? [];

  return (
    <>
      <article className={clsx(styles.spotlightCard, styles.paidShowcaseCard)}>
        <div className={styles.sideTopRow}>
          <PaidChip item={item} paidContent={pay.paidContent} entitled={pay.entitled} onPayClick={pay.openPay} />
          {tags[0] ? <Tag>#{tags[0]}</Tag> : null}
        </div>
        <h3 className={styles.sideTitle}>{item.title}</h3>
        {item.description?.trim() ? <p className={styles.sideExcerpt}>{item.description}</p> : null}
        <div className={styles.sideFooter}>
          <AuthorRow item={item} />
          <InteractiveLikeFav item={item} />
        </div>
        <PostLinkOverlay item={item} quickBuy={pay.quickBuy} onClick={pay.handleCardClick} />
      </article>

      {pay.payOpen ? (
        <QuickPayModal
          postId={item.id}
          title={item.title}
          priceFen={item.priceFen ?? null}
          onClose={() => pay.setPayOpen(false)}
          onPaid={pay.markPaid}
        />
      ) : null}
    </>
  );
};

/**
 * 知识广场「原创文章」板块化视图（Step 2）：
 * 01 编辑焦点（1+2 Bento）→ 02 精选速读（左特写 + 右编号精读列表）→ 03 付费专栏 → 04 更多知文（自适应多列瀑布流）。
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

  const paidPool = rest.filter((item) => Boolean(item.isPaid));
  const freePool = rest.filter((item) => !item.isPaid);

  const digestSource = freePool.length >= 4 ? freePool : paidPool.length === 0 ? rest : [];
  const digestItems = digestSource.length >= 4 ? digestSource.slice(0, 4) : [];
  const digestIds = new Set(digestItems.map((item) => item.id));

  const paidShowcase = paidPool.slice(0, 4);
  const paidShowcaseIds = new Set(paidShowcase.map((item) => item.id));

  const waterfallItems = rest.filter((item) => !digestIds.has(item.id) && !paidShowcaseIds.has(item.id));

  let sectionOrder = 2;
  const digestOrder = digestItems.length > 0 ? sectionOrder++ : 0;
  const paidOrder = paidShowcase.length > 0 ? sectionOrder++ : 0;
  const moreOrder = waterfallItems.length > 0 ? sectionOrder : 0;

  return (
    <div className={styles.wrapper}>
      <section className={styles.spotlightSection} aria-label="编辑焦点">
        <div className={styles.sectionHeader}>
          <span className={styles.sectionEyebrow}>01 · CURATED SPOTLIGHT</span>
          <h2 className={styles.sectionHeading}>编辑焦点</h2>
        </div>

        <div className={styles.spotlightGrid}>
          <SpotlightCard key={hero.id} item={hero} slotIndex={0} onPurchased={onPurchased} />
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

      {digestItems.length >= 4 ? (
        <section className={styles.digestSection} aria-label="精选速读">
          <div className={styles.sectionRule} aria-hidden="true" />
          <div className={styles.sectionHeader}>
            <span className={styles.sectionEyebrow}>{`0${digestOrder} · FEATURED DIGEST`}</span>
            <h2 className={styles.sectionHeading}>精选速读</h2>
          </div>

          <div className={styles.digestGrid}>
            <EditorialFeatureCard key={digestItems[0].id} item={digestItems[0]} onPurchased={onPurchased} />
            <div className={styles.digestList}>
              {digestItems.slice(1).map((item, idx) => (
                <NumberedDigestRow
                  key={item.id}
                  item={item}
                  index={idx}
                  onPurchased={onPurchased}
                />
              ))}
            </div>
          </div>
        </section>
      ) : null}

      {paidShowcase.length > 0 ? (
        <section className={styles.paidSection} aria-label="付费专栏">
          <div className={styles.sectionHeader}>
            <span className={styles.sectionEyebrow}>{`0${paidOrder} · PREMIUM COLUMNS`}</span>
            <h2 className={styles.sectionHeading}>付费专栏</h2>
          </div>
          <div className={styles.paidGrid}>
            {paidShowcase.map((item) => (
              <PaidShowcaseCard key={item.id} item={item} onPurchased={onPurchased} />
            ))}
          </div>
        </section>
      ) : null}

      {waterfallItems.length > 0 ? (
        <section className={styles.moreSection} aria-label="更多知文">
          <div className={styles.sectionRule} aria-hidden="true" />
          <div className={styles.sectionHeader}>
            <span className={styles.sectionEyebrow}>{`0${moreOrder} · EXPLORE MORE`}</span>
            <h2 className={styles.sectionHeading}>更多知文</h2>
          </div>
          <WaterfallLayout
            items={waterfallItems}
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
