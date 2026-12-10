import type { ReactNode } from "react";
import { Navigate } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import { isAdmin } from "@/utils/permission";

type RequireAdminProps = {
  children: ReactNode;
};

/** 管理员路由守卫：非管理员直接回首页。 */
const RequireAdmin = ({ children }: RequireAdminProps) => {
  const { user, isLoading } = useAuth();
  if (isLoading) {
    return null;
  }
  if (!user || !isAdmin(user)) {
    return <Navigate to="/" replace />;
  }
  return <>{children}</>;
};

export default RequireAdmin;
