import type { BotPostItem } from "@/types/botpost";
import styles from "./NewsCard.module.css";

const relativeTime = (iso: string): string => {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  const diff = Date.now() - t;
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return "刚刚";
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小时前`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} 天前`;
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export type NewsCardProps = {
  item: BotPostItem;
  activeChannel?: string;
  onChannelClick?: (channel: string) => void;
};

/**
 * 资讯卡片：整卡点击跳原文（新窗口），不进站内详情页；频道标签支持点击速筛。
 * 契约：Swagger UI（/swagger-ui/index.html）或 zhiguang_be/docs/API interface/模块说明_资讯.md
 */
const NewsCard = ({ item, activeChannel, onChannelClick }: NewsCardProps) => {
  const showChannel = Boolean(item.channel && !(activeChannel && activeChannel === item.channel));

  return (
    <article className={styles.card}>
      <div className={styles.metaRow}>
        <span className={styles.badge}>资讯</span>
        {showChannel ? (
          onChannelClick ? (
            <button
              type="button"
              className={styles.channelButton}
              title={`仅看 ${item.channel} 的资讯`}
              onClick={() => onChannelClick(item.channel)}
            >
              {item.channel}
            </button>
          ) : (
            <span className={styles.channel}>{item.channel}</span>
          )
        ) : null}
        {item.publishedAt ? <span className={styles.time}>{relativeTime(item.publishedAt)}</span> : null}
      </div>

      <h3 className={styles.title}>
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

      {item.description ? <p className={styles.description}>{item.description}</p> : null}
    </article>
  );
};

export default NewsCard;
