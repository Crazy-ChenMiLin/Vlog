/** 价格（分）转展示文案 */
export const formatPriceLabel = (fen?: number | null): string => {
  if (fen === null || fen === undefined) return "付费";
  const yuan = fen / 100;
  return Number.isInteger(yuan) ? `¥${yuan}` : `¥${yuan.toFixed(2)}`;
};

/** 从标签列表提取封面主题词 */
export const resolveCoverTopic = (tags: string[]): string => {
  const latinTag = tags.find(tag => /[A-Za-z]/.test(tag));
  if (latinTag) {
    return latinTag.replace(/^#/, "").toUpperCase();
  }
  return (tags[0] ?? "知光").replace(/^#/, "");
};
