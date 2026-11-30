import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";

/**
 * 通用 OAuth 回调页。
 * <p>
 * 路由：/oauth/callback/:provider
 * 后端配置的渠道授权后回跳到此路径，页面从 URL 取 code 与 state，
 * 调后端换取 JWT；成功后跳首页，缺 code 回登录页，失败显示错误与返回按钮。
 */
const OAuthCallbackPage = () => {
  const navigate = useNavigate();
  const { loginWithOAuth } = useAuth();
  const { provider } = useParams<{ provider: string }>();
  const [error, setError] = useState<string | null>(null);
  // 防止 React StrictMode 下重复发起换取请求（code 通常只能消费一次）
  const startedRef = useRef(false);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;

    const providerType = (provider ?? "").trim();
    if (!providerType) {
      navigate("/login", { replace: true });
      return;
    }

    const params = new URLSearchParams(window.location.search);
    const code = params.get("code");
    const state = params.get("state");
    if (!code) {
      navigate("/login", { replace: true });
      return;
    }

    loginWithOAuth(providerType, code, state)
      .then(() => navigate("/", { replace: true }))
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : "第三方登录失败，请返回重试");
      });
  }, [loginWithOAuth, navigate, provider]);

  if (error) {
    return (
      <div style={{ textAlign: "center", padding: "80px 20px" }}>
        <p style={{ color: "var(--color-danger, #c62828)", marginBottom: "16px" }}>
          {error}
        </p>
        <button
          onClick={() => navigate("/login")}
          style={{
            padding: "10px 24px",
            cursor: "pointer",
            border: "1px solid var(--color-border, #ddd)",
            borderRadius: "6px",
            background: "transparent"
          }}
        >
          返回登录
        </button>
      </div>
    );
  }

  return (
    <div style={{ textAlign: "center", padding: "80px 20px", color: "var(--color-text-secondary, #666)" }}>
      正在登录...
    </div>
  );
};

export default OAuthCallbackPage;
