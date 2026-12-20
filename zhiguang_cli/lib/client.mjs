import fs from "node:fs";
import path from "node:path";
import { ApiError, AuthExpiredError, CliError } from "./errors.mjs";

const API_TIMEOUT_MS = 60_000;

function readStore(file) {
  let raw;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch (err) {
    if (err && err.code === "ENOENT") return { version: 1, tokens: {} };
    throw new CliError(`读取登录态失败：${file}（${err.message}）`);
  }
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && parsed.tokens && typeof parsed.tokens === "object") {
      return parsed;
    }
  } catch {
    // fall through to the format error below
  }
  throw new CliError(`登录态文件格式不正确：${file}。可删除该文件后重新运行 zg login`);
}

function writeStore(file, store) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(store, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(tmp, file);
  try {
    fs.chmodSync(file, 0o600);
  } catch {
    // Windows 上 chmod 可能不生效，忽略即可
  }
}

function normalizeToken(token) {
  if (!token || typeof token !== "object" || typeof token.accessToken !== "string" || !token.accessToken) {
    throw new CliError("登录响应缺少 accessToken");
  }
  return {
    accessToken: token.accessToken,
    accessTokenExpiresAt: token.accessTokenExpiresAt ?? null,
    refreshToken: token.refreshToken ?? null,
    refreshTokenExpiresAt: token.refreshTokenExpiresAt ?? null,
  };
}

function parseBody(text) {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function expiresAtOrBefore(iso, skewMs = 0) {
  if (!iso) return false;
  const time = Date.parse(iso);
  return Number.isFinite(time) && time <= Date.now() + skewMs;
}

function bearer(token) {
  return token.startsWith("Bearer ") ? token : `Bearer ${token}`;
}

export class ZhiguangClient {
  constructor(config) {
    this.config = config;
    this.store = readStore(config.tokenFile);
  }

  tokens() {
    return this.store.tokens[this.config.apiBase] || null;
  }

  setTokens(token) {
    this.store.tokens[this.config.apiBase] = normalizeToken(token);
    writeStore(this.config.tokenFile, this.store);
  }

  clearTokens() {
    if (this.store.tokens[this.config.apiBase]) {
      delete this.store.tokens[this.config.apiBase];
      writeStore(this.config.tokenFile, this.store);
    }
  }

  envToken() {
    const token = process.env.ZG_TOKEN;
    return token && token.trim() ? token.trim() : null;
  }

  hasToken() {
    return Boolean(this.envToken() || this.tokens()?.accessToken);
  }

  requireTokens() {
    const token = this.tokens();
    if (!token || !token.accessToken) {
      throw new CliError(`未登录（${this.config.apiBase}），请先运行 zg login，或设置 ZG_TOKEN`);
    }
    return token;
  }

  async #send(method, pathname, { query, body, token, timeoutMs = API_TIMEOUT_MS, accept = "application/json" } = {}) {
    const base = this.config.apiBase;
    let url;
    try {
      url = new URL(pathname, base.endsWith("/") ? base : `${base}/`);
    } catch {
      throw new CliError(`API 地址不合法：${base}`);
    }
    for (const [key, value] of Object.entries(query || {})) {
      if (value === undefined || value === null) continue;
      if (Array.isArray(value)) value.forEach((item) => url.searchParams.append(key, String(item)));
      else url.searchParams.set(key, String(value));
    }

    const headers = { Accept: accept };
    if (token) headers.Authorization = bearer(token);
    const init = { method, headers };
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(body);
    }
    init.signal = AbortSignal.timeout(timeoutMs);

    let response;
    try {
      response = await fetch(url, init);
    } catch (err) {
      if (err && (err.name === "TimeoutError" || err.name === "AbortError")) {
        throw new CliError(`请求超时（${Math.round(timeoutMs / 1000)} 秒）：${method} ${pathname}`);
      }
      throw new CliError(`网络请求失败：${method} ${url.origin}${url.pathname}（${err?.message || err}）`);
    }
    const text = await response.text().catch(() => "");
    return { status: response.status, ok: response.ok, text, data: parseBody(text) };
  }

  #toApiError(res, method, pathname) {
    let code = null;
    let message = null;
    if (res.data && typeof res.data === "object") {
      code = res.data.code ?? res.data.error ?? null;
      message = res.data.message ?? res.data.error ?? null;
    }
    if (message && typeof message !== "string") message = JSON.stringify(message);
    if (!message) message = res.text ? res.text.slice(0, 500) : `${method} ${pathname} 请求失败`;
    return new ApiError(res.status, code, message, res.data);
  }

  async request(method, pathname, options = {}) {
    const { auth = true, ...sendOptions } = options;
    const envToken = auth ? this.envToken() : null;

    if (auth && !envToken) {
      const current = this.requireTokens();
      if (expiresAtOrBefore(current.accessTokenExpiresAt, 5_000)) {
        try {
          await this.refresh();
        } catch (err) {
          if (err instanceof AuthExpiredError) this.clearTokens();
          throw err;
        }
      }
    }

    const tokenForRequest = () => {
      if (!auth) return null;
      if (envToken) return envToken;
      return this.requireTokens().accessToken;
    };

    let res = await this.#send(method, pathname, { ...sendOptions, token: tokenForRequest() });

    if (res.status === 401 && auth && !envToken) {
      try {
        await this.refresh();
      } catch (err) {
        if (err instanceof AuthExpiredError) this.clearTokens();
        throw err;
      }
      res = await this.#send(method, pathname, { ...sendOptions, token: tokenForRequest() });
      if (res.status === 401) {
        this.clearTokens();
        throw new AuthExpiredError();
      }
    }

    if (!res.ok) throw this.#toApiError(res, method, pathname);
    if (!res.text) return null;
    return res.data;
  }

  async requestWithOptionalAuth(method, pathname, options = {}) {
    if (!this.hasToken()) return this.request(method, pathname, { ...options, auth: false });
    try {
      return await this.request(method, pathname, { ...options, auth: true });
    } catch (err) {
      if (err instanceof AuthExpiredError) {
        console.error("提示：登录态已过期，当前按匿名身份读取公开内容；请运行 zg login 重新登录。");
        return this.request(method, pathname, { ...options, auth: false });
      }
      throw err;
    }
  }

  async refresh() {
    const current = this.tokens();
    if (!current || !current.refreshToken) throw new AuthExpiredError();
    if (expiresAtOrBefore(current.refreshTokenExpiresAt)) throw new AuthExpiredError();

    let data;
    try {
      data = await this.request("POST", "/api/v1/auth/token/refresh", {
        auth: false,
        body: { refreshToken: current.refreshToken },
      });
    } catch (err) {
      if (err instanceof ApiError) throw new AuthExpiredError();
      throw err;
    }
    if (!data || typeof data !== "object" || !data.accessToken) {
      throw new CliError("刷新登录态失败：响应缺少 accessToken");
    }
    this.setTokens(data);
    return data;
  }

  async login({ identifier, identifierType, password, code }) {
    const body = { identifier, identifierType };
    if (code) body.code = code;
    else if (password !== undefined) body.password = password;

    const data = await this.request("POST", "/api/v1/auth/login", { auth: false, body });
    if (!data || !data.token) throw new CliError("登录响应格式不正确：缺少 token");
    this.setTokens(data.token);
    return data.user || {};
  }

  async sendCode({ identifier, identifierType, scene, deliveryEmail }) {
    const body = { identifier, identifierType, scene };
    if (deliveryEmail) body.deliveryEmail = deliveryEmail;
    return this.request("POST", "/api/v1/auth/send-code", { auth: false, body });
  }

  async register({ identifier, identifierType, code, password, agreeTerms }) {
    const body = { identifier, identifierType, code, agreeTerms };
    if (password !== undefined) body.password = password;
    const data = await this.request("POST", "/api/v1/auth/register", { auth: false, body });
    if (!data || !data.token) throw new CliError("注册响应格式不正确：缺少 token");
    this.setTokens(data.token);
    return data.user || {};
  }

  async resetPassword({ identifier, identifierType, code, newPassword }) {
    await this.request("POST", "/api/v1/auth/password/reset", {
      auth: false,
      body: { identifier, identifierType, code, newPassword },
    });
  }

  async logout() {
    const current = this.tokens();
    if (current && current.refreshToken) {
      try {
        await this.request("POST", "/api/v1/auth/logout", {
          auth: false,
          body: { refreshToken: current.refreshToken },
        });
      } catch (err) {
        if (err instanceof CliError) {
          console.error(`警告：服务端登出失败：${err.message}`);
        } else {
          throw err;
        }
      }
    }
    this.clearTokens();
  }

  async me() {
    return this.request("GET", "/api/v1/auth/me");
  }

  async createDraft() {
    return this.request("POST", "/api/v1/knowposts/drafts");
  }

  async presign(body) {
    return this.request("POST", "/api/v1/storage/presign", { body });
  }

  async confirmContent(postId, body) {
    return this.request("POST", `/api/v1/knowposts/${encodeURIComponent(String(postId))}/content/confirm`, { body });
  }

  async patchMetadata(postId, body) {
    return this.request("PATCH", `/api/v1/knowposts/${encodeURIComponent(String(postId))}`, { body });
  }

  async publish(postId) {
    return this.request("POST", `/api/v1/knowposts/${encodeURIComponent(String(postId))}/publish`);
  }

  async feed({ page = 1, size = 20, priceType } = {}) {
    return this.requestWithOptionalAuth("GET", "/api/v1/knowposts/feed", {
      query: { page, size, priceType },
    });
  }

  async search({ q, size, tags, after, priceType }) {
    return this.requestWithOptionalAuth("GET", "/api/v1/search", {
      query: { q, size, tags, after, priceType },
    });
  }

  async suggest({ prefix, size = 10 }) {
    return this.request("GET", "/api/v1/search/suggest", {
      auth: false,
      query: { prefix, size },
    });
  }

  async postMarkdown(postId) {
    const data = await this.request("GET", `/api/v1/geo/posts/${encodeURIComponent(String(postId))}.md`, {
      auth: false,
      accept: "text/markdown",
    });
    if (typeof data !== "string") throw new CliError("读取 Markdown 原文失败：服务端响应不是文本");
    return data;
  }

  async news({ page = 1, size = 20, channel } = {}) {
    return this.request("GET", "/api/v1/know-posts-bot/feed", {
      auth: false,
      query: { page, size, channel },
    });
  }

  async newsChannels() {
    return this.request("GET", "/api/v1/know-posts-bot/channels", { auth: false });
  }

  async sites({ q, category } = {}) {
    return this.request("GET", "/api/v1/sites", {
      auth: false,
      query: { q, category },
    });
  }

  async siteDirectory() {
    const data = await this.request("GET", "/api/v1/geo/llms.txt", {
      auth: false,
      accept: "text/plain",
    });
    if (typeof data !== "string") throw new CliError("读取站点目录失败：服务端响应不是文本");
    return data;
  }

  async comments({ postId, page = 1, size = 20 }) {
    return this.request("GET", "/api/v1/comments", {
      auth: false,
      query: { postId, page, size },
    });
  }

  async createComment({ postId, content }) {
    return this.request("POST", "/api/v1/comments", {
      body: { postId: String(postId), content },
    });
  }

  async deletePost(postId) {
    return this.request("DELETE", `/api/v1/knowposts/${encodeURIComponent(String(postId))}`);
  }

  async patchVisibility(postId, visible) {
    return this.request("PATCH", `/api/v1/knowposts/${encodeURIComponent(String(postId))}/visibility`, {
      body: { visible },
    });
  }

  async patchTop(postId, isTop) {
    return this.request("PATCH", `/api/v1/knowposts/${encodeURIComponent(String(postId))}/top`, {
      body: { isTop },
    });
  }

  async detail(postId) {
    const pathname = `/api/v1/knowposts/detail/${encodeURIComponent(String(postId))}`;
    return this.requestWithOptionalAuth("GET", pathname);
  }

  async mine({ page = 1, size = 20 } = {}) {
    return this.request("GET", "/api/v1/knowposts/mine", { query: { page, size } });
  }
}
