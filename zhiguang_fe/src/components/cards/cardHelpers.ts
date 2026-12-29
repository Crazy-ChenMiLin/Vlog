/** 价格（分）转金额文案；缺失时返回空串 */
export const formatPriceLabel = (fen?: number | null): string => {
  if (fen === null || fen === undefined) return "付费";
  const yuan = fen / 100;
  return Number.isInteger(yuan) ? `¥${yuan}` : `¥${yuan.toFixed(2)}`;
};

/** 组合「付费 / 已购」与价格徽标，避免 priceFen 缺失时重复拼接 */
export const formatPaidBadgeText = (entitled: boolean, fen?: number | null): string => {
  const prefix = entitled ? "已购" : "付费";
  if (fen === null || fen === undefined) return prefix;
  return `${prefix} · ${formatPriceLabel(fen)}`;
};

/** 从标签列表提取封面主题词 */
export const resolveCoverTopic = (tags: string[]): string => {
  const latinTag = tags.find(tag => /[A-Za-z]/.test(tag));
  if (latinTag) {
    return latinTag.replace(/^#/, "").toUpperCase();
  }
  return (tags[0] ?? "知光").replace(/^#/, "");
};

/** 提取主卡 Kicker 并过滤重复标签 */
export const splitHeroKickerTags = (tags: string[]): { kicker: string; remainingTags: string[] } => {
  if (tags.length === 0) {
    return { kicker: "知光", remainingTags: [] };
  }
  const latinIndex = tags.findIndex(tag => /[A-Za-z]/.test(tag));
  const pickedIndex = latinIndex >= 0 ? latinIndex : 0;
  const kicker = tags[pickedIndex].replace(/^#/, "");
  const formattedKicker = /[A-Za-z]/.test(kicker) ? kicker.toUpperCase() : kicker;
  const remainingTags = tags.filter((_, idx) => idx !== pickedIndex);
  return { kicker: formattedKicker, remainingTags };
};
