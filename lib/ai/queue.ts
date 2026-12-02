/**
 * AI 初評佇列（FR-11）。
 * - 成果送出或修改後排入佇列，同仁不需等待（AC-11.1）；web 端送出後立即在背景處理，worker 每分鐘補處理與重試。
 * - 失敗或格式不正確時，1 分鐘後重試，最多重試 2 次；仍失敗就標示「AI 初評未完成」（AC-11.4、AC-11.7）。
 * - 只送出 AC-11.5 允許的欄位，並把實際送出的資料存在 requestJson。
 * - 保存使用的評分標準版本；與主管分數分開保存（AC-11.9、AC-13.3）。
 * - AI 初評關閉時不送出任何請求（AC-11.8）。
 */
import { AiStatus } from "@/generated/prisma/enums";
import { prisma } from "@/lib/db";
import { previousWorkdays } from "@/lib/calendar";
import { getLatestRubric } from "@/lib/rubric";
import { getSettings } from "@/lib/settings";
import { now } from "@/lib/time";
import { getAiProvider } from "@/lib/ai/provider";
import { parseAiResult } from "@/lib/ai/validate";
import type { AiRequest } from "@/lib/ai/types";

/** 第一次＋重試 2 次 */
export const AI_MAX_ATTEMPTS = 3;
export const AI_RETRY_DELAY_MS = 60_000;
/** 處理中超過這個時間（例如程序中斷）就重新排入佇列 */
const STALE_RUNNING_MS = 5 * 60_000;
/** 判斷重複時參考的近期工作日數（AC-11.5） */
export const RECENT_WORKDAYS = 5;

export const AI_FAILED_LABEL = "AI 初評未完成";

/** 排入初評佇列；AI 關閉時不排入，回傳 null。同一筆成果尚未開始的舊請求會被取代。 */
export async function enqueueEvaluation(entryId: number): Promise<number | null> {
  const { aiEnabled } = await getSettings();
  if (!aiEnabled) return null;
  const current = now();
  const [, created] = await prisma.$transaction([
    prisma.aiEvaluation.deleteMany({ where: { entryId, status: AiStatus.pending, attempts: 0 } }),
    prisma.aiEvaluation.create({
      data: { entryId, status: AiStatus.pending, nextAttemptAt: current, createdAt: current },
    }),
  ]);
  return created.id;
}

/** 組出送給 AI 的資料：只有 AC-11.5 允許的欄位。 */
export async function buildAiRequest(entryId: number): Promise<{ request: AiRequest; rubricVersionId: number } | null> {
  const entry = await prisma.entry.findUnique({ where: { id: entryId } });
  if (!entry) return null;

  const earlier = await previousWorkdays(entry.workDate, RECENT_WORKDAYS);
  const from = earlier.at(-1) ?? entry.workDate;
  const recent = await prisma.entry.findMany({
    where: { userId: entry.userId, id: { not: entry.id }, workDate: { gte: from, lte: entry.workDate } },
    orderBy: [{ workDate: "asc" }, { id: "asc" }],
    select: { content: true },
  });
  const rubric = await getLatestRubric();

  return {
    rubricVersionId: rubric.id,
    request: {
      workDate: entry.workDate,
      content: entry.content,
      quantValue: entry.quantValue,
      quantUnit: entry.quantUnit,
      recentContents: recent.map((r) => r.content),
      rubric: rubric.levels,
    },
  };
}

function errorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.slice(0, 300);
}

/** 處理一筆初評。先以條件更新「搶下」這筆，避免 web 與 worker 重複處理。 */
export async function processEvaluation(evaluationId: number): Promise<void> {
  const startedAt = now();
  const { count } = await prisma.aiEvaluation.updateMany({
    where: { id: evaluationId, status: AiStatus.pending, nextAttemptAt: { lte: startedAt } },
    data: { status: AiStatus.running, startedAt, attempts: { increment: 1 } },
  });
  if (count === 0) return;

  const evaluation = await prisma.aiEvaluation.findUniqueOrThrow({ where: { id: evaluationId } });
  const built = await buildAiRequest(evaluation.entryId);
  if (!built) {
    await prisma.aiEvaluation.update({
      where: { id: evaluationId },
      data: { status: AiStatus.failed, error: "成果已刪除", completedAt: now() },
    });
    return;
  }

  const requestJson = JSON.stringify(built.request);
  if (process.env.NODE_ENV !== "production") {
    // 開發日誌：記錄實際送出的資料，供檢查 AC-11.5（不含姓名、Email、單位、職稱）
    console.info(`[AI 初評請求] 成果 ${evaluation.entryId}：${requestJson}`);
  }

  let failure: string | null = null;
  let result = null;
  try {
    const raw = await getAiProvider().evaluate(built.request);
    const parsed = parseAiResult(raw);
    if (parsed.ok) result = parsed.result;
    else failure = `回傳格式不正確：${parsed.error}`;
  } catch (error) {
    failure = errorMessage(error);
  }

  const finishedAt = now();
  if (result) {
    await prisma.$transaction([
      prisma.aiEvaluation.updateMany({
        where: { entryId: evaluation.entryId, isLatest: true },
        data: { isLatest: false },
      }),
      prisma.aiEvaluation.update({
        where: { id: evaluationId },
        data: {
          status: AiStatus.done,
          rubricVersionId: built.rubricVersionId,
          suggestedScore: result.score,
          reason: result.reason,
          isCandidate: result.isCandidate,
          flags: JSON.stringify(result.flags),
          error: null,
          requestJson,
          completedAt: finishedAt,
          isLatest: true,
        },
      }),
    ]);
    return;
  }

  const giveUp = evaluation.attempts >= AI_MAX_ATTEMPTS;
  await prisma.aiEvaluation.update({
    where: { id: evaluationId },
    data: giveUp
      ? { status: AiStatus.failed, error: failure, requestJson, completedAt: finishedAt }
      : {
          status: AiStatus.pending,
          error: failure,
          requestJson,
          nextAttemptAt: new Date(finishedAt.getTime() + AI_RETRY_DELAY_MS),
        },
  });
}

/** worker 每分鐘呼叫：處理到期的初評與重試。AI 關閉時不處理（AC-11.8）。回傳處理筆數。 */
export async function processAiQueue(limit = 50): Promise<number> {
  const { aiEnabled } = await getSettings();
  if (!aiEnabled) return 0;

  const current = now();
  await prisma.aiEvaluation.updateMany({
    where: { status: AiStatus.running, startedAt: { lt: new Date(current.getTime() - STALE_RUNNING_MS) } },
    data: { status: AiStatus.pending, nextAttemptAt: current },
  });

  const due = await prisma.aiEvaluation.findMany({
    where: { status: AiStatus.pending, nextAttemptAt: { lte: current } },
    orderBy: { createdAt: "asc" },
    take: limit,
    select: { id: true },
  });
  for (const { id } of due) {
    await processEvaluation(id);
  }
  return due.length;
}

/** 主管按「重新初評」（AC-11.4）。 */
export async function requestReevaluation(entryId: number): Promise<{ ok: true; evaluationId: number } | { ok: false; message: string }> {
  const entry = await prisma.entry.findUnique({ where: { id: entryId }, select: { id: true } });
  if (!entry) return { ok: false, message: "找不到這筆成果" };
  const id = await enqueueEvaluation(entryId);
  if (!id) return { ok: false, message: "AI 初評已關閉" };
  return { ok: true, evaluationId: id };
}

export type AiView = {
  status: "pending" | "done" | "failed";
  suggestedScore: number | null;
  reason: string | null;
  isCandidate: boolean;
  flags: string[];
  rubricVersion: number | null;
};

/**
 * 主管畫面顯示用的初評狀態：
 * 有尚未完成的請求時顯示「初評中」；否則顯示最新一次完成的結果；都沒有且最後一次失敗時顯示「未完成」。
 */
export function toAiView(
  evaluations: {
    status: AiStatus;
    suggestedScore: number | null;
    reason: string | null;
    isCandidate: boolean | null;
    flags: string | null;
    isLatest: boolean;
    createdAt: Date;
    rubricVersion?: { version: number } | null;
  }[],
): AiView | null {
  if (evaluations.length === 0) return null;
  const sorted = [...evaluations].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const newest = sorted[0];
  const latestDone = sorted.find((e) => e.isLatest && e.status === AiStatus.done);

  if (newest.status === AiStatus.pending || newest.status === AiStatus.running) {
    return { status: "pending", suggestedScore: null, reason: null, isCandidate: false, flags: [], rubricVersion: null };
  }
  if (newest.status === AiStatus.failed) {
    return { status: "failed", suggestedScore: null, reason: null, isCandidate: false, flags: [], rubricVersion: null };
  }
  const done = latestDone ?? newest;
  return {
    status: "done",
    suggestedScore: done.suggestedScore,
    reason: done.reason,
    isCandidate: done.isCandidate ?? false,
    flags: done.flags ? (JSON.parse(done.flags) as string[]) : [],
    rubricVersion: done.rubricVersion?.version ?? null,
  };
}
