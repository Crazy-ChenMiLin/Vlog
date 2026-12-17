import { describe, expect, it } from "vitest";
import {
  emptySaleFields,
  getSaleFieldErrors,
  validateSaleFields
} from "@/features/market/SaleApplicationFields";
import type { ApplicationRules } from "@/types/market";

const rules: ApplicationRules = { available: true, minPriceFen: 100, maxPriceFen: 1000000 };
const validFields = {
  ...emptySaleFields,
  price: "12.50",
  stock: "5",
  reason: "包含完整章节与案例"
};

describe("validateSaleFields", () => {
  it("已有审批附件时不再要求重新上传", () => {
    expect(getSaleFieldErrors(validFields, rules, "https://files.example/proof.pdf")).toEqual({});
    expect(validateSaleFields(validFields, rules, "https://files.example/proof.pdf")).toEqual({
      requestedPriceFen: 1250,
      requestedTotalStock: 5,
      applyReason: "包含完整章节与案例"
    });
  });

  it("未传已有附件时要求上传审批附件", () => {
    expect(getSaleFieldErrors(validFields, rules)).toEqual({ attachment: "请上传审批附件" });
    expect(() => validateSaleFields(validFields, rules)).toThrow("请上传审批附件");
  });
});
