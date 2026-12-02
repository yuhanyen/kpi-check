import { spawn, execSync, type ChildProcess } from "node:child_process";
import type { TestProject } from "vitest/node";

/**
 * 單元測試使用本機 Firestore 模擬器的獨立專案（demo-kpi-check-test），不會影響開發資料。
 * 模擬器已在執行（例如開發中開著 npm run emulators）就沿用；沒有的話自動啟動，測試結束後關閉。
 */
async function isUp(host: string): Promise<boolean> {
  try {
    await fetch(`http://${host}/`);
    return true;
  } catch {
    return false;
  }
}

export default async function setup(project: TestProject) {
  const host = project.config.env.FIRESTORE_EMULATOR_HOST as string;
  let child: ChildProcess | null = null;
  if (!(await isUp(host))) {
    child = spawn("firebase", ["emulators:start", "--only", "firestore", "--project", "demo-kpi-check"], {
      shell: true,
      stdio: "ignore",
    });
    for (let i = 0; i < 60 && !(await isUp(host)); i++) await new Promise((r) => setTimeout(r, 1000));
    if (!(await isUp(host))) throw new Error("Firestore 模擬器沒有啟動（需要 Firebase CLI 與 Java）");
  }
  return () => {
    if (child?.pid) {
      // Windows 需結束整個程序樹（firebase → java）
      if (process.platform === "win32") execSync(`taskkill /pid ${child.pid} /T /F`, { stdio: "ignore" });
      else child.kill("SIGTERM");
    }
  };
}
