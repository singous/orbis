import { existsSync } from "node:fs";
import { fileURLToPath, URL } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import type { ProxyOptions } from "vite";
import { configDefaults, defineConfig } from "vitest/config";
import { boneyardPlugin } from "boneyard-js/vite";
import { themeScopes } from "./scripts/theme-scopes";

const apiTarget = process.env.ORBIS_DEV_API_TARGET || "http://127.0.0.1:9202";
const proxy = {
  "/api": {
    target: apiTarget,
    changeOrigin: true,
    ws: true,
    configure(proxy) {
      proxy.on("proxyReqWs", (proxyReq, req) => {
        const origin = req.headers.origin;
        const host = req.headers.host;
        // 只映射本地同源连接；其他来源继续交给上游校验。
        if (!host || (origin !== `http://${host}` && origin !== `https://${host}`)) return;
        proxyReq.setHeader("origin", new URL(apiTarget).origin);
      });
    },
  },
  "/public/sites": { target: apiTarget, changeOrigin: true },
  "^/s(?:/|$)": { target: apiTarget, changeOrigin: true },
  "^/robots\\.txt$": { target: apiTarget, changeOrigin: true },
} satisfies Record<string, ProxyOptions>;

// UI tests also run in development mode, but without the skeleton plugin.
// Sharing optimized chunks across these servers can load dnd-kit classes twice.
const cacheScope = process.env.ORBIS_E2E_DIR ? "e2e" : process.env.VITEST ? "test" : "dev";

export default defineConfig({
  cacheDir: `node_modules/.vite/orbis-${cacheScope}`,
  plugins: [
    react(),
    tailwindcss({ optimize: false }),
    themeScopes(),
    // 骨架屏快照已随源码提供。未安装采集工具时，开发服务器无需启动浏览器。
    !process.env.VITEST && existsSync(new URL("./node_modules/playwright/package.json", import.meta.url)) && boneyardPlugin({ routes: ["/__bones"], out: "./src/shared/ui/bones", breakpoints: [390, 768, 1024, 1280, 1440] }),
  ],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
    dedupe: ["react", "react-dom"],
  },
  envDir: process.env.ORBIS_E2E_DIR || process.env.VITEST ? false : undefined,
  optimizeDeps: {
    entries: ["index.html"],
  },
  build: {
    manifest: true,
    rollupOptions: {
      output: {
        manualChunks: {
          react: ["react", "react-dom", "react-router-dom"],
          editor: [
            "@tiptap/react",
            "@tiptap/starter-kit",
            "@tiptap/extension-code-block",
            "@tiptap/extension-underline",
            "@tiptap/extension-placeholder",
            "@tiptap/extension-link",
            "@tiptap/extension-task-list",
            "@tiptap/extension-task-item",
            "@tiptap/extension-table",
            "@tiptap/extension-table-row",
            "@tiptap/extension-table-cell",
            "@tiptap/extension-table-header",
            "marked",
          ],
          query: ["@tanstack/react-query", "zustand"],
        },
      },
    },
  },
  server: {
    // 测试和生成的许可清单不参与页面热更新，避免打断正在编辑的文档。
    watch: process.env.VITEST ? undefined : {
      ignored: ["**/tests/**", "**/*.{test,spec}.{ts,tsx,js,mjs}", "**/public/licenses/**"],
    },
    host: "127.0.0.1",
    port: 9200,
    strictPort: true,
    proxy,
  },
  preview: {
    host: "127.0.0.1",
    port: 9200,
    strictPort: true,
    proxy,
  },
  test: {
    exclude: [...configDefaults.exclude, "tests/e2e/**", "tests/ui-browser/**", "tests/visual/**", "test-results/**", "docs/**", "packages/ui/**"],
    environment: "jsdom",
    globals: true,
    setupFiles: "./vitest.setup.ts",
  },
});
