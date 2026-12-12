import { useCallback } from "react";
import { useAuth } from "@/context/AuthContext";
import { checkButtonPermission } from "@/utils/permission";

/**
 * React 版按钮权限判断：从当前登录用户读取 permissions。
 * <pre>
 *   const hasPermission = useButtonPermission();
 *   hasPermission("market:product:delete");
 * </pre>
 */
export const useButtonPermission = () => {
  const { user } = useAuth();
  return useCallback(
    (buttonCode: string | string[]) => checkButtonPermission(user, buttonCode),
    [user]
  );
};
