import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";

const CLOUDFLARE_SEAT_HINT =
  "Cloudflare 登录席位可能已满：Zero Trust 当前套餐的用户数达到上限后，新用户会被拒绝授权。" +
  "请联系管理员在 Cloudflare Zero Trust 的 Users 页面移除不活跃用户，或开启“Remove inactive users from seats”；" +
  "也可以改用 GitHub、Google 或校园账号登录。";

const describeOAuthError = (
  provider: string,
  error: string,
  description?: string | null
) => {
  const text = `${error} ${description ?? ""}`.toLowerCase();
  if (
    provider === "cloudflare" &&
    /(seat|user.?limit|maximum.+user|too many users|quota|capacity|exceeded.+user|usage limit)/i.test(text)
  ) {
    return CLOUDFLARE_SEAT_HINT;
  }
  if (error === "access_denied") {
    return "登录授权被取消或拒绝，请重试；如果持续失败，可以改用其他登录方式。";
  }
  return description?.trim() || `第三方登录失败（${error}），请返回重试。`;
};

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
    const providerError = params.get("error");
    const errorDescription =
      params.get("error_description") ?? params.get("error_message");

    // 授权方（例如 Cloudflare Access）拒绝授权时会直接带回 error，
    // 以前这里会静默跳回登录页，用户只能看到“登不进去”。
    if (providerError) {
      console.warn("[oauth] provider returned error", {
        provider: providerType,
        error: providerError,
        description: errorDescription
      });
      setError(describeOAuthError(providerType, providerError, errorDescription));
      return;
    }

    const code = params.get("code");
    const state = params.get("state");
    if (!code) {
      setError("登录回调缺少授权码，请返回登录页重试。");
      return;
    }

    loginWithOAuth(providerType, code, state)
      .then(() => navigate("/", { replace: true }))
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : "第三方登录失败，请返回重试");
      });
  }, [loginWithOAuth, navigate, provider]);

  if (error) {
    const showSeatHint = provider === "cloudflare" && error === CLOUDFLARE_SEAT_HINT;
    return (
      <div style={{ textAlign: "center", padding: "80px 20px", maxWidth: 620, margin: "0 auto" }}>
        <p style={{ color: "var(--color-danger, #c62828)", marginBottom: "16px", lineHeight: 1.7 }}>
          {error}
        </p>
        {showSeatHint ? (
          <p style={{ color: "var(--color-text-muted, #746f67)", fontSize: 13, marginBottom: "18px" }}>
            可在{" "}
            <a
              href="https://one.dash.cloudflare.com/"
              target="_blank"
              rel="noreferrer"
              style={{ color: "var(--color-primary-strong, #9f4823)", textDecoration: "underline" }}
            >
              Cloudflare Zero Trust 控制台
            </a>{" "}
            的 Team &amp; Resources → Users 中查看席位占用。
          </p>
        ) : null}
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
