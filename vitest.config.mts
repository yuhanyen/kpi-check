import { defineConfig } from "vitest/config";

/**
 * 測試使用本機 Firestore 模擬器的獨立專案 demo-kpi-check-test（與開發用的 demo-kpi-check 分開），
 * 每個測試前由 tests/helpers.ts 的 resetDb() 清空。模擬器由 tests/global-setup.ts 確保已啟動。
 */
export default defineConfig({
  resolve: {
    alias: [{ find: /^@\//, replacement: `${process.cwd().replace(/\\/g, "/")}/` }],
  },
  test: {
    globalSetup: ["tests/global-setup.ts"],
    // 所有測試共用同一個模擬器專案，依序執行避免互相干擾
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 30_000,
    env: {
      FIREBASE_PROJECT_ID: "demo-kpi-check-test",
      FIRESTORE_EMULATOR_HOST: "127.0.0.1:8085",
      SESSION_SECRET: "test-secret-for-vitest-only-0123456789abcdef",
      MAIL_MODE: "dev",
      APP_BASE_URL: "http://localhost:3000",
      AI_PROVIDER: "mock",
    },
  },
});
