import { AnimationEvent, FormEvent, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import clsx from "clsx";
import { useAuth } from "@/context/AuthContext";
import { authService } from "@/services/authService";
import { SITE_NAME, usePageMeta } from "@/hooks/usePageMeta";
import type { OAuthProvider } from "@/types/auth";
import styles from "./LoginPage.module.css";

type LocationState = {
  from?: string;
};

/** 内联图标：按后端返回的 icon 字段映射，未知图标用通用钥匙 */
const OAuthIcon = ({ icon }: { icon?: string }) => {
  switch ((icon ?? "").toLowerCase()) {
    case "github":
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0024 12c0-6.63-5.37-12-12-12z" />
        </svg>
      );
    case "cloudflare":
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M13.4 7.6a5 5 0 0 0-9.2 2.5A4 4 0 0 0 5 18h11.6a3.2 3.2 0 0 0 .5-6.36 5 5 0 0 0-3.7-4.04z" />
          <path d="M15.5 18h3.2a2.3 2.3 0 0 0 .3-4.58" />
        </svg>
      );
    case "qq":
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M12 2c-2.9 0-4.4 2.2-4.4 4.9 0 .9-.2 1.3-.6 2-.9 1.5-2.3 3.4-2.3 5.6 0 .9.2 1.6.6 2.1-.5.3-1 .8-1 1.4 0 .4.3.7.8.9.6.2 1.3.2 1.9 0 .5.7 1.2 1.2 2 1.5-.4.2-.7.5-.7.9 0 .7 1.2 1.2 2.9 1.2h1.6c1.7 0 2.9-.5 2.9-1.2 0-.4-.3-.7-.7-.9.8-.3 1.5-.8 2-1.5.6.2 1.3.2 1.9 0 .5-.2.8-.5.8-.9 0-.6-.5-1.1-1-1.4.4-.5.6-1.2.6-2.1 0-2.2-1.4-4.1-2.3-5.6-.4-.7-.6-1.1-.6-2C16.4 4.2 14.9 2 12 2z" />
        </svg>
      );
    case "google":
      return (
        <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
          <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
          <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
          <path fill="#FBBC05" d="M10.53 28.59A14.5 14.5 0 0 1 9.77 24c0-1.6.27-3.14.76-4.59l-7.98-6.19A23.94 23.94 0 0 0 0 24c0 3.88.93 7.54 2.56 10.78l7.97-6.19z" />
          <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
        </svg>
      );
    case "campus":
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M22 10v6M2 10l10-5 10 5-10 5z" />
          <path d="M6 12v5c3 3 9 3 12 0v-5" />
        </svg>
      );
    default:
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="8" cy="8" r="4" />
          <path d="M11.2 11.2 20 20M16.5 16.5l2-2M19.5 19.5l2-2" />
        </svg>
      );
  }
};

const isInputAutofilled = (input: HTMLInputElement | null): boolean => {
  if (!input) return false;
  for (const selector of [":-webkit-autofill", ":autofill"]) {
    try {
      if (input.matches(selector)) return true;
    } catch {
      // 忽略当前环境不支持的伪类
    }
  }
  return false;
};

const LoginPage = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { login, isLoading, user } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [emailAutofilled, setEmailAutofilled] = useState(false);
  const [passwordAutofilled, setPasswordAutofilled] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // null 表示未从接口拿到可用渠道，走回退的两个内置按钮
  const [oauthProviders, setOauthProviders] = useState<OAuthProvider[] | null>(null);
  const [providersLoading, setProvidersLoading] = useState(true);
  const [pendingProvider, setPendingProvider] = useState<string | null>(null);
  const emailInputRef = useRef<HTMLInputElement>(null);
  const passwordInputRef = useRef<HTMLInputElement>(null);

  const from = (location.state as LocationState | undefined)?.from ?? "/";
  const hasEmail = Boolean(email.trim()) || emailAutofilled;
  const hasPassword = Boolean(password.trim()) || passwordAutofilled;
  const isDisabled = submitting || !hasEmail || !hasPassword;

  usePageMeta({
    title: `登录 - ${SITE_NAME}`,
    description: "登录知光，发布与探索原创技术知文。",
    canonicalPath: "/login",
    robots: "noindex, nofollow"
  });

  useEffect(() => {
    const syncAutofillState = () => {
      const emailEl = emailInputRef.current;
      const passwordEl = passwordInputRef.current;
      if (emailEl?.value) setEmail(emailEl.value);
      if (passwordEl?.value) setPassword(passwordEl.value);
      // 只有真有值时才认为是 autofill：空输入被匹配到会让标签永久浮起
      if (emailEl?.value.trim() && isInputAutofilled(emailEl)) setEmailAutofilled(true);
      if (passwordEl?.value && isInputAutofilled(passwordEl)) setPasswordAutofilled(true);
    };
    const rafId = window.requestAnimationFrame(syncAutofillState);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  const handleAutofillAnimation = (
    event: AnimationEvent<HTMLInputElement>,
    setAutofilled: (value: boolean) => void
  ) => {
    const name = event.animationName ?? "";
    if (!name) return;
    if (name === styles.autofillStart || name.includes("autofillStart")) {
      // 浏览器对空输入也可能触发 autofill 动画，此时不能把标签顶起
      const target = event.target as HTMLInputElement | null;
      setAutofilled(Boolean(target?.value));
    } else if (name === styles.autofillCancel || name.includes("autofillCancel")) {
      setAutofilled(false);
    }
  };

  useEffect(() => {
    if (!isLoading && user) {
      navigate(from, { replace: true });
    }
  }, [isLoading, user, navigate, from]);

  // 挂载时拉取已启用的第三方登录渠道；失败或为空则回退内置按钮
  useEffect(() => {
    let cancelled = false;
    authService
      .getOAuthProviders()
      .then(response => {
        if (cancelled) return;
        const list = Array.isArray(response?.providers)
          ? response.providers.filter(item => item && item.type && item.name)
          : [];
        setOauthProviders(list.length > 0 ? list : null);
      })
      .catch(() => {
        if (!cancelled) {
          setOauthProviders(null);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setProvidersLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;

    const currentEmail = (email || emailInputRef.current?.value || "").trim();
    const currentPassword = password || passwordInputRef.current?.value || "";
    if (!currentEmail || !currentPassword.trim()) {
      setEmailAutofilled(false);
      setPasswordAutofilled(false);
      return;
    }

    if (currentEmail !== email) setEmail(currentEmail);
    if (currentPassword !== password) setPassword(currentPassword);

    setError(null);
    setSubmitting(true);

    try {
      await login({
        identifierType: "EMAIL",
        identifier: currentEmail,
        password: currentPassword
      });
      navigate(from, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "登录失败，请稍后重试");
    } finally {
      setSubmitting(false);
    }
  };

  const handleGitHubLogin = async () => {
    setError(null);
    try {
      const response = await authService.getGitHubLoginUrl();
      if (response.code === 10001 && response.loginUrl) {
        window.location.href = response.loginUrl;
      }
    } catch {
      setError("获取 GitHub 授权链接失败");
    }
  };

  const handleCampusLogin = async () => {
    setError(null);
    try {
      const response = await authService.getCampusLoginUrl();
      if (response.code === 10001 && response.loginUrl) {
        window.location.href = response.loginUrl;
      }
    } catch {
      setError("获取校园账号授权链接失败");
    }
  };

  const handleOAuthLogin = async (provider: OAuthProvider) => {
    setError(null);
    setPendingProvider(provider.type);
    try {
      const response = await authService.getOAuthLoginUrl(provider.type);
      if (response?.loginUrl) {
        window.location.href = response.loginUrl;
        return;
      }
      setError(`获取${provider.name}授权链接失败`);
    } catch (err) {
      setError(
        err instanceof Error && err.message
          ? err.message
          : `获取${provider.name}授权链接失败`
      );
    } finally {
      setPendingProvider(null);
    }
  };

  return (
    <div className={styles.page}>
      <div className={styles.card}>
        <button
          type="button"
          className={styles.homeButton}
          onClick={() => navigate("/")}
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
            <polyline points="9 22 9 12 15 12 15 22" />
          </svg>
          前往首页
        </button>

        <div className={styles.titleBlock}>
          <h1 className={styles.title}>欢迎</h1>
          <p className={styles.subtitle}>登录知光，与知识发光</p>
        </div>

        <form className={styles.form} onSubmit={handleSubmit}>
          <div className={clsx(styles.floatingField, (Boolean(email) || emailAutofilled) && styles.hasValue)}>
            <input
              ref={emailInputRef}
              id="loginEmail"
              name="email"
              className={styles.floatingInput}
              value={email}
              onChange={event => {
                setEmail(event.target.value);
                if (emailAutofilled) setEmailAutofilled(false);
                setEmailAutofilled(false);
              }}
              onAnimationStart={event => handleAutofillAnimation(event, setEmailAutofilled)}
              type="email"
              placeholder=" "
              autoComplete="username"
              required
            />
            <label className={styles.floatingLabel} htmlFor="loginEmail">
              邮箱
            </label>
          </div>

          <div className={clsx(styles.floatingField, (Boolean(password) || passwordAutofilled) && styles.hasValue)}>
            <input
              ref={passwordInputRef}
              id="loginPassword"
              name="password"
              className={styles.floatingInput}
              value={password}
              onChange={event => {
                setPassword(event.target.value);
                if (passwordAutofilled) setPasswordAutofilled(false);
                setPasswordAutofilled(false);
              }}
              onAnimationStart={event => handleAutofillAnimation(event, setPasswordAutofilled)}
              type="password"
              placeholder=" "
              autoComplete="current-password"
              required
            />
            <label className={styles.floatingLabel} htmlFor="loginPassword">
              密码
            </label>
          </div>

          {error ? <div className={styles.error} role="alert">{error}</div> : null}

          <div className={styles.actions}>
            <button type="submit" className={styles.submitButton} disabled={isDisabled}>
              {submitting ? "登录中..." : "登录"}
            </button>
            <div className={styles.switchLink}>
              还没有账号？
              <button
                type="button"
                className={styles.linkButton}
                onClick={() => navigate("/register", { state: { from } })}
              >
                前往注册
              </button>
            </div>
          </div>
        </form>

        <div className={styles.divider}>
          <span>或通过以下方式登录</span>
        </div>

        <div className={clsx(styles.oauthRow, styles.oauthRowDynamic)}>
          {providersLoading ? (
            <>
              <span className={clsx(styles.githubButton, styles.providerButton, styles.providerSkeleton)} aria-hidden="true" />
              <span className={clsx(styles.githubButton, styles.providerButton, styles.providerSkeleton)} aria-hidden="true" />
            </>
          ) : oauthProviders ? (
            oauthProviders.map(provider => (
              <button
                key={provider.type}
                type="button"
                className={clsx(styles.githubButton, styles.providerButton)}
                onClick={() => handleOAuthLogin(provider)}
                disabled={pendingProvider === provider.type}
              >
                <OAuthIcon icon={provider.icon} />
                {pendingProvider === provider.type ? "跳转中..." : provider.name}
              </button>
            ))
          ) : (
            <>
              <button
                type="button"
                className={clsx(styles.githubButton, styles.providerButton)}
                onClick={handleGitHubLogin}
              >
                <OAuthIcon icon="github" />
                GitHub 登录
              </button>
              <button
                type="button"
                className={clsx(styles.githubButton, styles.providerButton)}
                onClick={handleCampusLogin}
              >
                <OAuthIcon icon="campus" />
                校园账号登录
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default LoginPage;
