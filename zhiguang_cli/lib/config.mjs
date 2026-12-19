import os from "node:os";
import path from "node:path";

export function normalizeBase(value) {
  return String(value).trim().replace(/\/+$/, "");
}

export function resolveConfig(env = process.env) {
  const apiBase = normalizeBase(env.ZG_API_BASE || "https://web.chenmilin.xyz");
  const webBase = normalizeBase(env.ZG_WEB_BASE || apiBase);
  const configDir = env.ZG_CONFIG_DIR || path.join(os.homedir(), ".zhiguang");
  return { apiBase, webBase, configDir, tokenFile: path.join(configDir, "tokens.json") };
}
