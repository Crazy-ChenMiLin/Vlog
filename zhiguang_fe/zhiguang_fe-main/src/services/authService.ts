import { apiFetch } from "./apiClient";
import type {
  AuthenticatedUser,
  LoginRequest,
  LoginResponse,
  LogoutRequest,
  OAuthLoginUrlResponse,
  OAuthProvidersResponse,
  RefreshResponse,
  RegisterRequest,
  RegisterResponse,
  SendCodeRequest,
  SendCodeResponse
} from "@/types/auth";

const AUTH_PREFIX = "/api/v1/auth";

export const authService = {
  sendCode: (payload: SendCodeRequest) =>
    apiFetch<SendCodeResponse>(`${AUTH_PREFIX}/send-code`, {
      method: "POST",
      body: payload
    }),

  register: (payload: RegisterRequest) =>
    apiFetch<RegisterResponse>(`${AUTH_PREFIX}/register`, {
      method: "POST",
      body: payload
    }),

  login: (payload: LoginRequest) =>
    apiFetch<LoginResponse>(`${AUTH_PREFIX}/login`, {
      method: "POST",
      body: payload
    }),

  logout: (payload: LogoutRequest, accessToken: string) =>
    apiFetch<void>(`${AUTH_PREFIX}/logout`, {
      method: "POST",
      body: payload,
      accessToken
    }),

  fetchCurrentUser: (accessToken: string) =>
    apiFetch<AuthenticatedUser>(`${AUTH_PREFIX}/me`, {
      accessToken
    }),

  refresh: (refreshToken: string) =>
    apiFetch<RefreshResponse>(`${AUTH_PREFIX}/token/refresh`, {
      method: "POST",
      body: { refreshToken },
      // 刷新接口不应携带（已过期的）access token
      accessToken: null
    }),

  getGitHubLoginUrl: () =>
    apiFetch<{ code: number; message: string; loginUrl: string }>(
      `${AUTH_PREFIX}/github/login-url`
    ),

  githubCallback: (code: string) =>
    apiFetch<LoginResponse>(
      `${AUTH_PREFIX}/github/callback?code=${encodeURIComponent(code)}`
    ),

  getCampusLoginUrl: () =>
    apiFetch<{ code: number; message: string; loginUrl: string }>(
      `${AUTH_PREFIX}/campus/login-url`
    ),

  campusCallback: (code: string, state: string) =>
    apiFetch<LoginResponse>(
      `${AUTH_PREFIX}/campus/callback?code=${encodeURIComponent(code)}&state=${encodeURIComponent(state)}`
    ),

  // ===== 通用 OAuth 渠道 =====

  getOAuthProviders: () =>
    apiFetch<OAuthProvidersResponse>(`${AUTH_PREFIX}/oauth/providers`),

  getOAuthLoginUrl: (provider: string) =>
    apiFetch<OAuthLoginUrlResponse>(
      `${AUTH_PREFIX}/oauth/${encodeURIComponent(provider)}/login-url`
    ),

  oauthCallback: (provider: string, code: string, state: string | null) => {
    const query = `code=${encodeURIComponent(code)}`;
    const statePart = state ? `&state=${encodeURIComponent(state)}` : "";
    return apiFetch<LoginResponse>(
      `${AUTH_PREFIX}/oauth/${encodeURIComponent(provider)}/callback?${query}${statePart}`
    );
  }
};
