import type { BotPostItem } from "@/types/botpost";
import styles from "./NewsEditorialFeed.module.css";

const formatNewsDate = (iso: string): string => {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  const d = new Date(t);
  const now = new Date();
  const month = d.getMonth() + 1;
  const day = d.getDate();
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  if (d.getFullYear() === now.getFullYear()) {
    return `${month}月${day}日 ${hh}:${mm}`;
  }
  return `${d.getFullYear()}年${month}月${day}日 ${hh}:${mm}`;
};

export type NewsEditorialFeedProps = {
  items: BotPostItem[];
  activeChannel?: string;
  onChannelClick?: (channel: string) => void;
};

/**
 * 在花新闻风格编辑室布局：顶部「焦点 01 / 02 / 03」Bento 网格 + 下方「RECENT NEWS」最新资讯流。
 */
const NewsEditorialFeed = ({ items, activeChannel, onChannelClick }: NewsEditorialFeedProps) => {
  if (items.length === 0) return null;

  const spotlight = items.slice(0, 3);
  const recent = items.slice(3);
  const hero = spotlight[0];
  const secondary = spotlight.slice(1);

  const renderChannelTag = (channel: string) => {
    if (!channel) return null;
    const isActive = Boolean(activeChannel && activeChannel === channel);
    if (!onChannelClick) {
      return <span className={styles.channelTag}>{channel}</span>;
    }
    return (
      <button
        type="button"
        className={`${styles.channelButton} ${isActive ? styles.channelButtonActive : ""}`}
        title={isActive ? `取消筛选 ${channel}` : `仅看 ${channel} 的资讯`}
        onClick={() => onChannelClick(channel)}
      >
        {channel}
      </button>
    );
  };

  return (
    <div className={styles.wrapper}>
      {/* 顶部 Bento 焦点区 */}
      <section
        className={`${styles.spotlightGrid} ${secondary.length === 0 ? styles.spotlightSingle : ""}`}
        aria-label="焦点资讯"
      >
        {/* 焦点 01 主卡 */}
        <article className={styles.heroCard}>
          <div className={`${styles.coverFrame} ${styles.heroCover}`}>
            <span className={styles.focusBadge}>焦点 01</span>
            <div className={styles.heroPoster}>
              <div className={styles.posterKicker}>{hero.channel || "TECH DISPATCH"}</div>
              <div className={styles.posterHeadline}>{hero.title}</div>
              {hero.description ? <p className={styles.posterExcerpt}>{hero.description}</p> : null}
            </div>
          </div>

          <div className={styles.heroBody}>
            <h2 className={styles.heroTitle}>
              {hero.sourceUrl ? (
                <a
                  className={styles.cardLink}
                  href={hero.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {hero.title}
                </a>
              ) : (
                hero.title
              )}
            </h2>
            <div className={styles.metaRow}>
              {renderChannelTag(hero.channel)}
              {hero.publishedAt ? <time dateTime={hero.publishedAt}>{formatNewsDate(hero.publishedAt)}</time> : null}
            </div>
          </div>
        </article>

        {/* 焦点 02 / 03 右侧叠卡 */}
        {secondary.length > 0 ? (
          <div className={styles.secondaryStack}>
            {secondary.map((item, idx) => {
              const label = `焦点 0${idx + 2}`;
              const variantClass = idx === 0 ? styles.coverVariantSlate : styles.coverVariantPaper;
              return (
                <article key={item.id} className={styles.sideCard}>
                  <div className={`${styles.coverFrame} ${styles.sideCover} ${variantClass}`}>
                    <span className={styles.focusBadge}>{label}</span>
                    <div className={styles.sidePoster}>
                      <span className={styles.sidePosterChannel}>{item.channel || "NEWS"}</span>
                      <div className={styles.sidePosterTitle}>{item.title}</div>
                      {item.description ? (
                        <p className={styles.sidePosterDesc}>{item.description}</p>
                      ) : null}
                    </div>
                  </div>

                  <div className={styles.sideBody}>
                    <h3 className={styles.sideTitle}>
                      {item.sourceUrl ? (
                        <a
                          className={styles.cardLink}
                          href={item.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {item.title}
                        </a>
                      ) : (
                        item.title
                      )}
                    </h3>
                    <div className={styles.metaRow}>
                      {renderChannelTag(item.channel)}
                      {item.publishedAt ? <time dateTime={item.publishedAt}>{formatNewsDate(item.publishedAt)}</time> : null}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        ) : null}
      </section>

      {/* RECENT NEWS 最新资讯区 */}
      {recent.length > 0 ? (
        <section className={styles.recentSection} aria-label="最新资讯">
          <header className={styles.recentHeader}>
            <span className={styles.recentEyebrow}>RECENT NEWS</span>
            <span className={styles.recentSub}>最新实时聚合 · 共 {items.length} 条</span>
          </header>

          <div className={styles.recentGrid}>
            {recent.map((item) => (
              <article key={item.id} className={styles.recentCard}>
                <div className={styles.recentMeta}>
                  {renderChannelTag(item.channel)}
                  {item.publishedAt ? (
                    <time className={styles.recentTime} dateTime={item.publishedAt}>
                      {formatNewsDate(item.publishedAt)}
                    </time>
                  ) : null}
                </div>

                <h3 className={styles.recentTitle}>
                  {item.sourceUrl ? (
                    <a
                      className={styles.cardLink}
                      href={item.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {item.title}
                    </a>
                  ) : (
                    item.title
                  )}
                </h3>

                {item.description ? <p className={styles.recentDesc}>{item.description}</p> : null}

                {item.sourceUrl ? (
                  <span className={styles.recentFooter} aria-hidden="true">
                    阅读原文
                    <svg viewBox="0 0 16 16" width="12" height="12">
                      <path
                        d="M4 12L12 4M12 4H6M12 4v6"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.6"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </span>
                ) : null}
              </article>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
};

export default NewsEditorialFeed;
