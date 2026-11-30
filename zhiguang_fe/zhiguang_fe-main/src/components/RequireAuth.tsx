import { ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";

/**
 * 路由守卫：未登录时跳登录页，并把当前地址记进 state.from，登录后可原路返回。
 * <p>
 * 注意：网页是 SPA，网关（nginx）无法判断登录态，所以「能不能进页面」必须由前端守，
 * 真正的写接口仍由后端 SecurityConfig 的 authenticated() 兜底。
 */
const RequireAuth = ({ children }: { children: ReactNode }) => {
  const { user, isLoading } = useAuth();
  const location = useLocation();

  // 首屏还在读取本地令牌时不急着跳，避免已登录用户刷新后被踢回登录页
  if (isLoading) {
    return (
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          minHeight: "40vh",
          color: "var(--color-text-secondary, #666)",
          fontSize: 14
        }}
      >
        加载中...
      </div>
    );
  }

  if (!user) {
    return (
      <Navigate
        to="/login"
        replace
        state={{ from: `${location.pathname}${location.search}` }}
      />
    );
  }

  return <>{children}</>;
};

export default RequireAuth;
