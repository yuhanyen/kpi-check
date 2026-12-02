/**
 * 排程（FR-13、plan.md 第 2 節）。worker 每分鐘呼叫 runDueJobs()：
 * 讀取系統設定的寄信時間，「今天的這個工作到時間了且還沒跑過」才執行（AC-13.1）。
 * 用 job_runs 記錄「工作＋日期」，同一工作同一天只跑一次，避免重複寄送。
 * 所有日期與時間都取自可替換的時鐘 now()，指定日期執行指令（scripts/job.ts）靠它模擬任一時間。
 */
import { prisma } from "@/lib/db";
import { isUniqueViolation } from "@/lib/users";
import { processAiQueue } from "@/lib/ai/queue";
import { processMailRetries } from "@/lib/mail/send";
import { getSettings, type MailTimeKey } from "@/lib/settings";
import { now, taipeiDateTime, toTaipeiDateString, toTaipeiTimeString } from "@/lib/time";
import { runDigestJob } from "@/lib/jobs/digest";
import { runFeedbackJob } from "@/lib/jobs/feedback";
import { runHighlightJob } from "@/lib/jobs/highlight";
import { runReminderJob } from "@/lib/jobs/reminder";

export type JobName = "reminder" | "digest" | "feedback" | "highlight";

export const JOBS: Record<JobName, { label: string; timeKey: MailTimeKey; run: (date: string, scheduledAt: Date) => Promise<string> }> = {
  reminder: { label: "催填信", timeKey: "reminderTime", run: runReminderJob },
  digest: { label: "主管總集合信", timeKey: "digestTime", run: runDigestJob },
  feedback: { label: "回饋信", timeKey: "feedbackTime", run: runFeedbackJob },
  highlight: { label: "週亮點信", timeKey: "highlightTime", run: runHighlightJob },
};

export function isJobName(value: string): value is JobName {
  return value in JOBS;
}

export type JobOutcome = { job: JobName; date: string; ran: boolean; summary: string };

/**
 * 執行某個排程工作（以 now() 的台灣日期為「今天」）。
 * 同一天已執行過時略過；force 為 true 時仍會執行（只給指定日期指令測試用）。
 */
export async function runJob(job: JobName, options: { force?: boolean } = {}): Promise<JobOutcome> {
  const current = now();
  const date = toTaipeiDateString(current);
  const settings = await getSettings();
  const scheduledAt = taipeiDateTime(date, settings[JOBS[job].timeKey]);

  try {
    if (options.force) {
      await prisma.jobRun.upsert({
        where: { job_runDate: { job, runDate: date } },
        create: { job, runDate: date, startedAt: current },
        update: { startedAt: current, finishedAt: null, summary: null },
      });
    } else {
      await prisma.jobRun.create({ data: { job, runDate: date, startedAt: current } });
    }
  } catch (error) {
    if (isUniqueViolation(error)) return { job, date, ran: false, summary: "今天已執行過" };
    throw error;
  }

  let summary: string;
  try {
    summary = await JOBS[job].run(date, scheduledAt);
  } catch (error) {
    summary = `執行失敗：${error instanceof Error ? error.message : String(error)}`.slice(0, 300);
    console.error(`[排程] ${JOBS[job].label} 執行失敗`, error);
  }
  await prisma.jobRun.update({
    where: { job_runDate: { job, runDate: date } },
    data: { finishedAt: now(), summary },
  });
  return { job, date, ran: true, summary };
}

/** 到時間且今天還沒跑過的工作。 */
export async function dueJobs(): Promise<JobName[]> {
  const current = now();
  const date = toTaipeiDateString(current);
  const time = toTaipeiTimeString(current);
  const settings = await getSettings();
  const done = await prisma.jobRun.findMany({ where: { runDate: date }, select: { job: true } });
  const doneSet = new Set(done.map((d) => d.job));
  return (Object.keys(JOBS) as JobName[]).filter((job) => time >= settings[JOBS[job].timeKey] && !doneSet.has(job));
}

/** worker 每分鐘的工作：到時間的排程、AI 初評佇列、寄信重試。 */
export async function runDueJobs(): Promise<{ jobs: JobOutcome[]; ai: number; retries: number }> {
  const jobs: JobOutcome[] = [];
  for (const job of await dueJobs()) {
    jobs.push(await runJob(job));
  }
  const ai = await processAiQueue();
  const retries = await processMailRetries();
  return { jobs, ai, retries };
}
