// 啟動本機 Firestore 模擬器（開發用）。資料存在 OneDrive 之外，關閉時自動匯出、下次啟動時匯入。
// 用法：npm run emulators（保持這個視窗開著；按 Ctrl+C 結束時會自動存檔）
import { spawn } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";

const base = process.env.LOCALAPPDATA ?? path.join(process.env.HOME ?? ".", ".local", "share");
const dir = path.join(base, "kpi-check", "firestore-data");
mkdirSync(dir, { recursive: true });
const hasExport = existsSync(path.join(dir, "firebase-export-metadata.json"));
const project = process.env.FIREBASE_PROJECT_ID ?? "demo-kpi-check";

const args = ["emulators:start", "--only", "firestore", "--project", project, "--export-on-exit", dir];
if (hasExport) args.push("--import", dir);
console.log(`Firestore 模擬器：專案 ${project}，資料位置 ${dir}${hasExport ? "（匯入上次的資料）" : "（全新）"}`);

const child = spawn("firebase", args, { stdio: "inherit", shell: true });
child.on("exit", (code) => process.exit(code ?? 0));
