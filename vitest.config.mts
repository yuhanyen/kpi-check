import { tmpdir } from "node:os";
import path from "node:path";
import { defineConfig } from "vitest/config";

/**
 * 測試用獨立的 SQLite 資料庫（放在系統暫存資料夾，不在 OneDrive 內），
 * 每次執行前由 tests/global-setup.ts 重建並套用所有 migration。
 */
const testDbPath = path.join(tmpdir(), "kpi-check-test.db").replace(/\\/g, "/");

export default defineConfig({
  resolve: {
    alias: [{ find: /^@\//, replacement: `${process.cwd().replace(/\\/g, "/")}/` }],
  },
  test: {
    globalSetup: ["tests/global-setup.ts"],
    // 所有測試共用同一個資料庫，依序執行避免互相干擾
    fileParallelism: false,
    env: {
      DATABASE_URL: `file:${testDbPath}`,
      SESSION_SECRET: "test-secret-for-vitest-only-0123456789abcdef",
      MAIL_MODE: "dev",
      APP_BASE_URL: "http://localhost:3000",
    },
  },
});
