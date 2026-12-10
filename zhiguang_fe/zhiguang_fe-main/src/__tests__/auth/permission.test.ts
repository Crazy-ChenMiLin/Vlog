import { describe, expect, it } from "vitest";
import { ADMIN_PERMISSIONS, checkButtonPermission, isAdmin } from "@/utils/permission";
import type { AuthenticatedUser } from "@/types/auth";

const admin = {
  id: 1000000001,
  nickname: "admin",
  phone: null,
  role: "ADMIN",
  permissions: [ADMIN_PERMISSIONS.PRODUCT_LIST, ADMIN_PERMISSIONS.PRODUCT_DELETE]
} as AuthenticatedUser;

const normalUser = {
  id: 2,
  nickname: "user",
  phone: null,
  role: "USER",
  permissions: []
} as AuthenticatedUser;

describe("permission", () => {
  it("recognizes admin role", () => {
    expect(isAdmin(admin)).toBe(true);
    expect(isAdmin(normalUser)).toBe(false);
    expect(isAdmin(null)).toBe(false);
  });

  it("checks single and array button permissions", () => {
    expect(checkButtonPermission(admin, ADMIN_PERMISSIONS.PRODUCT_DELETE)).toBe(true);
    expect(
      checkButtonPermission(admin, [ADMIN_PERMISSIONS.PRODUCT_LIST, "other:permission"])
    ).toBe(true);
    expect(checkButtonPermission(normalUser, ADMIN_PERMISSIONS.PRODUCT_DELETE)).toBe(false);
    expect(checkButtonPermission(null, ADMIN_PERMISSIONS.PRODUCT_DELETE)).toBe(false);
  });
});
