import { describe, expect, it } from "vitest";
import {
  listingAction,
  APPROVAL_LABELS,
  LISTING_LABELS,
  approvalTone,
  formatFen,
  formatTime,
  listingTone
} from "@/features/market/applicationStatus";

describe("申请/上架状态", () => {
  it("审批状态有中文标签且映射到对应的色板", () => {
    expect(APPROVAL_LABELS.APPROVED).toBe("已通过");
    expect(APPROVAL_LABELS.REJECTED).toBe("已拒绝");
    expect(approvalTone("APPROVED")).toBe("good");
    expect(approvalTone("REJECTED")).toBe("bad");
    expect(approvalTone("PENDING_APPROVAL")).toBe("pending");
  });

  it("上架状态有中文标签且映射到对应的色板", () => {
    expect(LISTING_LABELS.ON_SALE).toBe("在售");
    expect(LISTING_LABELS.OFF_SALE).toBe("已停售");
    expect(listingTone("ON_SALE")).toBe("good");
    expect(listingTone("OFF_SALE")).toBe("bad");
    expect(listingTone("UNLISTED")).toBe("pending");
  });

  it("只有审批通过才允许自助上架/停售", () => {
    expect(listingAction("PENDING_APPROVAL", "UNLISTED")).toBeNull();
    expect(listingAction("REJECTED", "UNLISTED")).toBeNull();
    expect(listingAction("APPROVED", "UNLISTED")).toBe("ON_SALE");
    expect(listingAction("APPROVED", "OFF_SALE")).toBe("ON_SALE");
    expect(listingAction("APPROVED", "ON_SALE")).toBe("OFF_SALE");
  });

  it("金额与时间格式化", () => {
    expect(formatFen(1290)).toBe("¥12.90");
    expect(formatFen(null)).toBe("—");
    expect(formatTime("2026-12-05T13:30:00")).toMatch(/^2026-12-05 \d{2}:\d{2}$/);
    expect(formatTime(null)).toBe("—");
  });
});
