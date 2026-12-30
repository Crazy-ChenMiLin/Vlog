import { useEffect, useState } from "react";
import type { MouseEvent as ReactMouseEvent, ReactNode } from "react";
import clsx from "clsx";
import { Link, useLocation, useNavigate } from "react-router-dom";
import LikeFavBar from "@/components/common/LikeFavBar";
import WaterfallLayout from "@/components/common/WaterfallLayout";
import QuickPayModal from "@/features/market/QuickPayModal";
import { useAuth } from "@/context/AuthContext";
import type { FeedItem } from "@/types/knowpost";
import { formatPaidBadgeText, resolveCoverTopic } from "./cardHelpers";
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
  onPayClick,
  surface = "light"
}: {
  item: FeedItem;
  paidContent: boolean;
  entitled: boolean;
  onPayClick: () => void;
  surface?: "dark" | "light";
}) => {
  if (!paidContent) return null;
  const label = formatPaidBadgeText(entitled, item.priceFen);
  const toneClass =
    surface === "dark"
      ? entitled
        ? styles.paidBadgeDarkOwned
        : styles.paidBadgeDark
      : entitled
        ? styles.paidBadgeLightOwned
        : styles.paidBadgeLight;

  if (entitled) {
    return <span className={clsx(styles.paidBadge, toneClass)}>{label}</span>;
  }
  return (
    <button
      type="button"
      className={clsx(styles.paidBadge, toneClass, styles.paidBadgeAction)}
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

const AuthorAvatar = ({ item, size = "md" }: { item: FeedItem; size?: "lg" | "md" | "sm" }) => {
  const avatarUrl = item.authorAvatar ?? item.authorAvator;
  const [avatarFailed, setAvatarFailed] = useState(false);

  useEffect(() => {
    setAvatarFailed(false);
  }, [avatarUrl]);

  const sizeClass =
    size === "lg" ? styles.avatarLg : size === "sm" ? styles.avatarSm : styles.avatarMd;

  return avatarUrl && !avatarFailed ? (
    <img
      className={clsx(styles.authorAvatarImg, sizeClass)}
      src={avatarUrl}
      alt={item.authorNickname}
      onError={() => setAvatarFailed(true)}
    />
  ) : (
    <span className={clsx(styles.authorAvatarFallback, sizeClass)}>
      {item.authorNickname?.charAt(0) || "知"}
    </span>
  );
};

const AuthorRow = ({ item }: { item: FeedItem }) => (
  <div className={styles.authorWrap}>
    <AuthorAvatar item={item} size="sm" />
    <span className={styles.authorName} title={item.authorNickname}>
      {item.authorNickname}
    </span>
  </div>
);

const PostLinkOverlay = ({
  item,
  onClick
}: {
  item: FeedItem;
  onClick: (event: ReactMouseEvent<HTMLAnchorElement>) => void;
}) => (
  <Link
    to={`/post/${item.id}`}
    className={styles.stretchedLink}
    onClick={onClick}
    aria-label={`阅读《${item.title}》`}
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

const useCoverImageState = (coverImage?: string) => {
  const coverSrc = coverImage?.trim() || "";
  const [coverFailed, setCoverFailed] = useState(false);

  useEffect(() => {
    setCoverFailed(false);
  }, [coverSrc]);

  return {
    coverSrc,
    hasCover: Boolean(coverSrc) && !coverFailed,
    handleCoverError: () => setCoverFailed(true)
  };
};

const SpotlightCard = ({
  item,
  isHero,
  onPurchased
}: {
  item: FeedItem;
  isHero: boolean;
  onPurchased: (postId: string) => void;
}) => {
  const pay = usePostCardPay(item, onPurchased);
  const { coverSrc, hasCover, handleCoverError } = useCoverImageState(item.coverImage);
  const coverTopic = resolveCoverTopic(item.tags ?? []);

  return (
    <>
      <article className={clsx(styles.spotlightCard, styles.mediaCard, isHero ? styles.heroCard : styles.sideCard)}>
        <div
          className={clsx(
            isHero ? styles.heroStage : styles.sideStage,
            !hasCover && styles.stageTextOnly
          )}
        >
          {hasCover ? (
            <img
              className={styles.stageCoverImg}
              src={coverSrc}
              alt=""
              aria-hidden="true"
              loading={isHero ? "eager" : "lazy"}
              onError={handleCoverError}
            />
          ) : (
            <div className={styles.textStageCenter} aria-hidden="true">
              <span className={isHero ? styles.textStageHeroTitle : styles.textStageSideTitle}>
                {coverTopic}
              </span>
            </div>
          )}

          {item.isTop ? (
            <span className={clsx(styles.stageTopCorner, hasCover ? styles.heroTopBadge : styles.sideTopBadge)}>
              置顶
            </span>
          ) : null}

          {pay.paidContent ? (
            <div className={styles.stageBottomCorner}>
              <PaidChip
                item={item}
                paidContent={pay.paidContent}
                entitled={pay.entitled}
                onPayClick={pay.openPay}
                surface={hasCover ? "dark" : "light"}
              />
            </div>
          ) : null}
        </div>

        <div className={styles.metaLockup}>
          <AuthorAvatar item={item} size={isHero ? "lg" : "md"} />
          <div className={styles.metaMain}>
            <h3 className={isHero ? styles.heroTitle : styles.sideTitle}>{item.title}</h3>
            <div className={styles.metaSubRow}>
              <span className={styles.metaAuthor} title={item.authorNickname}>
                {item.authorNickname}
                {isHero && item.description?.trim() ? ` · ${item.description.trim()}` : ""}
              </span>
              <InteractiveLikeFav item={item} />
            </div>
          </div>
        </div>

        <PostLinkOverlay item={item} onClick={pay.handleCardClick} />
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
  const { coverSrc, hasCover, handleCoverError } = useCoverImageState(item.coverImage);
  const coverTopic = resolveCoverTopic(item.tags ?? []);

  return (
    <>
      <article className={clsx(styles.spotlightCard, styles.mediaCard, styles.featureCard)}>
        <div className={clsx(styles.featureStage, !hasCover && styles.stageTextOnly)}>
          {hasCover ? (
            <img
              className={styles.stageCoverImg}
              src={coverSrc}
              alt=""
              aria-hidden="true"
              loading="lazy"
              onError={handleCoverError}
            />
          ) : (
            <div className={styles.textStageCenter} aria-hidden="true">
              <span className={styles.textStageSideTitle}>{coverTopic}</span>
            </div>
          )}

          {pay.paidContent ? (
            <div className={styles.stageBottomCorner}>
              <PaidChip
                item={item}
                paidContent={pay.paidContent}
                entitled={pay.entitled}
                onPayClick={pay.openPay}
                surface={hasCover ? "dark" : "light"}
              />
            </div>
          ) : null}
        </div>

        <div className={styles.metaLockup}>
          <AuthorAvatar item={item} size="md" />
          <div className={styles.metaMain}>
            <h3 className={styles.featureTitle}>{item.title}</h3>
            <div className={styles.metaSubRow}>
              <span className={styles.metaAuthor} title={item.authorNickname}>
                {item.authorNickname}
                {item.description?.trim() ? ` · ${item.description.trim()}` : ""}
              </span>
              <InteractiveLikeFav item={item} />
            </div>
          </div>
        </div>

        <PostLinkOverlay item={item} onClick={pay.handleCardClick} />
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

  return (
    <>
      <article className={clsx(styles.spotlightCard, styles.digestRow)}>
        <span className={styles.digestIndex} aria-label={`推荐第 ${index + 1} 篇`}>
          {`0${index + 1}`}
        </span>
        <div className={styles.digestBody}>
          <div className={styles.digestHeadRow}>
            <h3 className={styles.digestTitle}>{item.title}</h3>
            <PaidChip item={item} paidContent={pay.paidContent} entitled={pay.entitled} onPayClick={pay.openPay} />
          </div>
          {item.description?.trim() ? <p className={styles.digestExcerpt}>{item.description}</p> : null}
          <div className={styles.digestMetaRow}>
            <AuthorRow item={item} />
            <InteractiveLikeFav item={item} />
          </div>
        </div>
        <PostLinkOverlay item={item} onClick={pay.handleCardClick} />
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

  return (
    <>
      <article className={clsx(styles.spotlightCard, styles.paidShowcaseCard)}>
        <div className={styles.paidHeadRow}>
          <PaidChip item={item} paidContent={pay.paidContent} entitled={pay.entitled} onPayClick={pay.openPay} />
        </div>
        <h3 className={styles.paidTitle}>{item.title}</h3>
        {item.description?.trim() ? <p className={styles.sideExcerpt}>{item.description}</p> : null}
        <div className={styles.sideFooter}>
          <AuthorRow item={item} />
          <InteractiveLikeFav item={item} />
        </div>
        <PostLinkOverlay item={item} onClick={pay.handleCardClick} />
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
 * 知识广场「原创文章」板块化视图：
 * 1+2 编辑焦点（左主卡突出、右副卡铺满封面与底部紧凑元信息）→ 精选速读 → 付费专栏 → 更多知文（瀑布流）。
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

  return (
    <div className={styles.wrapper}>
      <section className={styles.spotlightSection} aria-label="精选推荐">
        <div className={styles.spotlightGrid}>
          <SpotlightCard key={hero.id} item={hero} isHero onPurchased={onPurchased} />
          <div className={styles.secondaryStack}>
            {secondary.map((item) => (
              <SpotlightCard key={item.id} item={item} isHero={false} onPurchased={onPurchased} />
            ))}
          </div>
        </div>
      </section>

      {digestItems.length >= 4 ? (
        <section className={styles.digestSection} aria-label="精选速读">
          <div className={styles.sectionRule} aria-hidden="true" />
          <div className={styles.sectionHeader}>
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
          <div className={styles.sectionRule} aria-hidden="true" />
          <div className={styles.sectionHeader}>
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
