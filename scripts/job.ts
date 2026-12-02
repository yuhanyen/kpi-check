/**
 * 以指定的日期時間執行排程工作（spec.md 第 7 節、task.md T6-2）。
 *
 * 用法：
 *   npm run job -- <工作> [--at "2026-12-05T16:30"] [--force]
 *
 * 工作：
 *   reminder   催填信
 *   digest     主管總集合信
 *   feedback   回饋信
 *   highlight  週亮點信
 *   ai         處理 AI 初評佇列（含重試）
 *   retry      處理寄信重試
 *   due        依系統設定的時間，執行「到時間且今天還沒跑過」的工作（worker 每分鐘做的事）
 *
 * --at     模擬的台灣時間（YYYY-MM-DDTHH:MM）；省略時用現在時間
 * --force  今天已執行過仍再執行一次（測試用）
 */
import "dotenv/config";
import { parseArgs } from "node:util";
import { prisma } from "@/lib/db";
import { processAiQueue } from "@/lib/ai/queue";
import { isJobName, JOBS, runDueJobs, runJob } from "@/lib/jobs";
import { processMailRetries } from "@/lib/mail/send";
import { formatTaipeiDateTime, now, setClock } from "@/lib/time";

const USAGE = '用法：npm run job -- <reminder|digest|feedback|highlight|ai|retry|due> [--at "2026-12-05T16:30"] [--force]';

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { at: { type: "string" }, force: { type: "boolean" } },
  });
  const job = positionals[0];
  if (!job) throw new Error(USAGE);

  if (values.at) {
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(values.at)) throw new Error(`--at 格式不正確。${USAGE}`);
    const simulated = new Date(`${values.at}:00+08:00`);
    if (Number.isNaN(simulated.getTime())) throw new Error(`--at 日期不存在。${USAGE}`);
    // 時鐘從指定時間起照常前進，讓同一次執行中的先後順序維持正確
    const offset = simulated.getTime() - Date.now();
    setClock(() => new Date(Date.now() + offset));
  }
  console.log(`模擬時間：${formatTaipeiDateTime(now())}`);

  if (isJobName(job)) {
    const outcome = await runJob(job, { force: values.force });
    console.log(`${JOBS[job].label}（${outcome.date}）：${outcome.ran ? outcome.summary : `${outcome.summary}，未執行（要再執行一次請加 --force）`}`);
  } else if (job === "ai") {
    console.log(`AI 初評：處理 ${await processAiQueue()} 筆`);
  } else if (job === "retry") {
    console.log(`寄信重試：處理 ${await processMailRetries()} 封`);
  } else if (job === "due") {
    const result = await runDueJobs();
    for (const outcome of result.jobs) console.log(`${JOBS[outcome.job].label}：${outcome.summary}`);
    if (result.jobs.length === 0) console.log("沒有到時間的排程");
    console.log(`AI 初評：處理 ${result.ai} 筆；寄信重試：處理 ${result.retries} 封`);
  } else {
    throw new Error(`不認識的工作「${job}」。${USAGE}`);
  }
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
