import { fileURLToPath, URL } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { "@": here("./src") }
  },
  server: { fs: { allow: [here("../..")] } },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: [here("./src/__tests__/setup.ts")],
    include: [here("./src/__tests__/**/*.test.{ts,tsx}").replace(/\\/g, "/")],
    css: false
  }
});
