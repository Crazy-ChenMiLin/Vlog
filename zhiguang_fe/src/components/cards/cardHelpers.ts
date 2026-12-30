/** 价格（分）转纯金额文案；缺失时返回空串，避免重复前缀 */
export const formatPriceLabel = (fen?: number | null): string => {
  if (fen === null || fen === undefined) return "";
  const yuan = fen / 100;
  return Number.isInteger(yuan) ? `¥${yuan}` : `¥${yuan.toFixed(2)}`;
};

/** 组合「付费 / 已购」与价格徽标 */
export const formatPaidBadgeText = (entitled: boolean, fen?: number | null): string => {
  const prefix = entitled ? "已购" : "付费";
  const price = formatPriceLabel(fen);
  return price ? `${prefix} · ${price}` : prefix;
};

/** 提取主卡 Kicker 并过滤重复标签 */
export const splitHeroKickerTags = (tags: string[]): { kicker: string; remainingTags: string[] } => {
  if (tags.length === 0) {
    return { kicker: "知光", remainingTags: [] };
  }
  const latinIndex = tags.findIndex(tag => /[A-Za-z]/.test(tag));
  const pickedIndex = latinIndex >= 0 ? latinIndex : 0;
  const raw = tags[pickedIndex].replace(/^#/, "");
  const kicker = /[A-Za-z]/.test(raw) ? raw.toUpperCase() : raw;
  const remainingTags = tags.filter((_, idx) => idx !== pickedIndex);
  return { kicker, remainingTags };
};

/** 从标签列表提取封面主题词（复用同一 Kicker 规则） */
export const resolveCoverTopic = (tags: string[]): string => splitHeroKickerTags(tags).kicker;

/** 计数缩写：1 万及以上显示为「x.x万」，避免 6 位数在卡片脚注中过于拥挤 */
export const formatCompactCount = (count?: number | null): string => {
  const safe = typeof count === "number" && Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
  if (safe < 10000) return String(safe);
  if (safe >= 1000000) return `${Math.round(safe / 10000)}万`;
  const wan = (safe / 10000).toFixed(1).replace(/\.0$/, "");
  return `${wan}万`;
};
