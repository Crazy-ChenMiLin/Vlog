export type ApprovalTone = "pending" | "good" | "bad";

export const APPROVAL_LABELS: Record<string, string> = {
  PENDING_NOTIFY: "待提交审核",
  PENDING_APPROVAL: "审核中",
  APPROVED: "已通过",
  REJECTED: "已拒绝"
};

export const LISTING_LABELS: Record<string, string> = {
  UNLISTED: "未上架",
  ON_SALE: "在售",
  OFF_SALE: "已停售"
};

export const approvalTone = (status: string): ApprovalTone => {
  if (status === "APPROVED") return "good";
  if (status === "REJECTED") return "bad";
  return "pending";
};

export const listingTone = (status: string): ApprovalTone => {
  if (status === "ON_SALE") return "good";
  if (status === "OFF_SALE") return "bad";
  return "pending";
};

export const formatFen = (fen: number | null | undefined) =>
  fen == null ? "—" : `¥${(fen / 100).toFixed(2)}`;

export const formatTime = (iso: string | null | undefined) => {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

export type ListingAction = "ON_SALE" | "OFF_SALE" | null;

/** 只有审批通过的商品才允许用户自助上架 / 停售 */
export const listingAction = (approvalStatus: string, listingStatus: string): ListingAction => {
  if (approvalStatus !== "APPROVED") return null;
  return listingStatus === "ON_SALE" ? "OFF_SALE" : "ON_SALE";
};
