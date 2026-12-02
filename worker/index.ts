/**
 * 排程 worker（plan.md 第 2 節）：與 web 分開的常駐程序，每分鐘醒來一次，
 * 執行到時間的寄信排程、AI 初評佇列與寄信重試。
 * 啟動：npm run worker（正式環境請用 pm2 或 Windows 服務常駐，並設定自動重啟）
 */
import "dotenv/config";
import { prisma } from "@/lib/db";
import { JOBS, runDueJobs } from "@/lib/jobs";
import { formatTaipeiDateTime, now } from "@/lib/time";

const INTERVAL_MS = 60_000;
let running = false;
let stopping = false;

async function tick() {
  if (running) return;
  running = true;
  try {
    const result = await runDueJobs();
    for (const outcome of result.jobs) {
      console.log(`[${formatTaipeiDateTime(now())}] ${JOBS[outcome.job].label}：${outcome.summary}`);
    }
    if (result.ai || result.retries) {
      console.log(`[${formatTaipeiDateTime(now())}] AI 初評 ${result.ai} 筆、寄信重試 ${result.retries} 封`);
    }
  } catch (error) {
    console.error(`[${formatTaipeiDateTime(now())}] worker 執行錯誤`, error);
  } finally {
    running = false;
  }
}

console.log(`[${formatTaipeiDateTime(now())}] worker 已啟動，每分鐘檢查一次排程`);
void tick();
const timer = setInterval(() => void tick(), INTERVAL_MS);

async function shutdown() {
  if (stopping) return;
  stopping = true;
  clearInterval(timer);
  while (running) await new Promise((resolve) => setTimeout(resolve, 200));
  await prisma.$disconnect();
  console.log("worker 已停止");
  process.exit(0);
}
process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
