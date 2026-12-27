import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath, URL } from "node:url";

const devProxyTarget = process.env.VITE_DEV_PROXY_TARGET ?? "http://100.83.242.114:18080";
const nativeDshTarget = process.env.ZG_LOCAL_DSH_PROXY_TARGET;
if (nativeDshTarget) {
  const url = new URL(nativeDshTarget);
  if (url.origin !== nativeDshTarget || url.protocol !== "http:" || url.hostname !== "127.0.0.1") {
    throw new Error("ZG_LOCAL_DSH_PROXY_TARGET must be a loopback HTTP origin");
  }
}

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    ...(nativeDshTarget ? { host: "127.0.0.1", strictPort: true } : {}),
    watch: {
      // 原子写入会在源码旁生成 .xxx.tmpdir 临时目录，Windows 下 watcher 跟进去会 EBUSY 退出
      ignored: ["**/node_modules/**", "**/.git/**", "**/*.tmpdir/**", "**/*.tmp"]
    },
    proxy: {
      "/api": {
        target: devProxyTarget,
        changeOrigin: true
      },
      // Keep the prefix and original Origin: the native gateway validates both.
      ...(nativeDshTarget ? {
        "^/native-dsh(?:/|$)": { target: nativeDshTarget, changeOrigin: false, ws: true },
      } : {}),
    }
  },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url))
    }
  }
});
