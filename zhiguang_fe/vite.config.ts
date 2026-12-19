import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath, URL } from "node:url";

const devProxyTarget = process.env.VITE_DEV_PROXY_TARGET ?? "http://100.83.242.114:18080";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    watch: {
      // 原子写入会在源码旁生成 .xxx.tmpdir 临时目录，Windows 下 watcher 跟进去会 EBUSY 退出
      ignored: ["**/node_modules/**", "**/.git/**", "**/*.tmpdir/**", "**/*.tmp"]
    },
    proxy: {
      "/api": {
        target: devProxyTarget,
        changeOrigin: true
      }
    }
  },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url))
    }
  }
});
