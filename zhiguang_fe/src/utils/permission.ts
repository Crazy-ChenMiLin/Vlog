import type { AuthenticatedUser } from "@/types/auth";

/** 管理员按钮权限码，与后端 AdminPermissions 保持一致。 */
export const ADMIN_PERMISSIONS = {
  PRODUCT_LIST: "market:product:list",
  PRODUCT_DELETE: "market:product:delete"
} as const;

/** 是否为管理员。 */
export const isAdmin = (user: AuthenticatedUser | null | undefined): boolean =>
  user?.role === "ADMIN";

/** 按钮权限判断：支持单个权限码或“任一满足”的权限码数组。 */
export const checkButtonPermission = (
  user: AuthenticatedUser | null | undefined,
  buttonCode: string | string[]
): boolean => {
  const permissions = user?.permissions ?? [];
  if (permissions.length === 0) {
    return false;
  }
  if (typeof buttonCode === "string") {
    return permissions.includes(buttonCode);
  }
  if (Array.isArray(buttonCode)) {
    return buttonCode.some(code => permissions.includes(code));
  }
  return false;
};
