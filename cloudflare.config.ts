import { bindings, defineConfig, exports } from "cf/config";

export default defineConfig({
  accountId: "34ba60f7fe4fccb2d78f12b4c37306b3",
  worker: {
    name: "webcraft",
    compatibilityDate: "2026-12-07",
    compatibilityFlags: ["enable_ctx_exports"],
    entrypoint: "./src/worker.mjs",
    workersDev: true,
    limits: { cpuMs: 10 },
    observability: { enabled: true },
    env: {
      CONTENT_DB: bindings.d1({ id: "9684e631-2459-4df9-beb1-d06fbb29c840" }),
      ADMIN_TOKEN: bindings.secret(),
      ASSETS: bindings.assets()
    },
    exports: {
      GameCenter: exports.durableObject({ storage: "sqlite" })
    },
    assets: {
      notFoundHandling: "single-page-application",
      runWorkerFirst: [
        "/", "/index.html", "/api/*", "/remote/cms/*",
        "/assets/data/uil*", "/assets/daily/wordmark.svg",
        "/assets/js/app.1780406240914.js", "/uploads/*",
        "/__health", "/ws", "/admin*"
      ]
    }
  }
});
