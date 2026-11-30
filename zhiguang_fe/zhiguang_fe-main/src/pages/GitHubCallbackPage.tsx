import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";

/**
 * GitHub OAuth 回调页。
 * <p>
 * GitHub 授权后回跳到 /callback?code=xxx&state=yyy，此页面取出 code 与 state
 * 调后端换 JWT（state 用于防 CSRF，后端会一次性消费），成功后跳首页，
 * 失败后显示错误并提供返回登录按钮。
 */
const GitHubCallbackPage = () => {
  const navigate = useNavigate();
  const { loginWithOAuth } = useAuth();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get("code");
    const state = params.get("state");
    if (!code) {
      navigate("/login", { replace: true });
      return;
    }
    loginWithOAuth("github", code, state)
      .then(() => navigate("/", { replace: true }))
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : "GitHub 登录失败");
      });
  }, [loginWithOAuth, navigate]);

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
      GitHub 登录中...
    </div>
  );
};

export default GitHubCallbackPage;
