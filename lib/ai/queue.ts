/**
 * AI 初評佇列（FR-11）。
 * - 成果送出或修改後排入佇列，同仁不需等待（AC-11.1）；web 端送出後立即在背景處理，worker 每分鐘補處理與重試。
 * - 失敗或格式不正確時，1 分鐘後重試，最多重試 2 次；仍失敗就標示「AI 初評未完成」（AC-11.4、AC-11.7）。
 * - 只送出 AC-11.5 允許的欄位，並把實際送出的資料存在 requestJson。
 * - 保存使用的評分標準版本；與主管分數分開保存（AC-11.9、AC-13.3）。
 * - AI 初評關閉時不送出任何請求（AC-11.8）。
 * 最新一次完成的結果同時寫在成果文件的 ai 欄位（主管畫面、篩選、一致率都讀它）。
 */
import { C, col, data, db, deleteWhere, rows, sortKey } from "@/lib/db";
import { AiStatus } from "@/lib/enums";
import type { AiEvaluationDoc, EntryAi, EntryDoc } from "@/lib/models";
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

const evalRef = (id: string) => col(C.aiEvaluations).doc(id);
const entryRef = (id: number) => col(C.entries).doc(String(id));

/** 排入初評佇列；AI 關閉時不排入，回傳 null。同一筆成果尚未開始的舊請求會被取代。 */
export async function enqueueEvaluation(entryId: number): Promise<string | null> {
  const { aiEnabled } = await getSettings();
  if (!aiEnabled) return null;
  await deleteWhere(
    col(C.aiEvaluations).where("entryId", "==", entryId).where("status", "==", AiStatus.pending).where("attempts", "==", 0),
  );
  const current = now();
  const id = sortKey();
  const evaluation: AiEvaluationDoc = {
    id,
    entryId,
    rubricVersion: null,
    status: AiStatus.pending,
    attempts: 0,
    nextAttemptAt: current,
    suggestedScore: null,
    reason: null,
    isCandidate: null,
    flags: null,
    error: null,
    requestJson: null,
    isLatest: false,
    createdAt: current,
    startedAt: null,
    completedAt: null,
  };
  const batch = db().batch();
  batch.create(evalRef(id), evaluation);
  batch.update(entryRef(entryId), { aiStatus: AiStatus.pending });
  await batch.commit();
  return id;
}

/** 組出送給 AI 的資料：只有 AC-11.5 允許的欄位。 */
export async function buildAiRequest(entryId: number): Promise<{ request: AiRequest; rubricVersion: number } | null> {
  const entry = data<EntryDoc>(await entryRef(entryId).get());
  if (!entry) return null;

  const earlier = await previousWorkdays(entry.workDate, RECENT_WORKDAYS);
  const from = earlier.at(-1) ?? entry.workDate;
  const recent = rows<EntryDoc>(
    await col(C.entries).where("userId", "==", entry.userId).where("workDate", ">=", from).where("workDate", "<=", entry.workDate).get(),
  )
    .filter((e) => e.id !== entry.id)
    .sort((a, b) => a.workDate.localeCompare(b.workDate) || a.id - b.id);
  const rubric = await getLatestRubric();

  return {
    rubricVersion: rubric.version,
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

/** 同一筆成果是否還有比這筆更新、尚未完成的請求（有的話成果仍顯示「初評中」）。 */
async function hasNewerPending(entryId: number, evaluationId: string): Promise<boolean> {
  const others = rows<AiEvaluationDoc>(await col(C.aiEvaluations).where("entryId", "==", entryId).get());
  return others.some((e) => e.id > evaluationId && (e.status === AiStatus.pending || e.status === AiStatus.running));
}

/** 處理一筆初評。先在交易中「搶下」這筆，避免 web 與 worker 重複處理。 */
export async function processEvaluation(evaluationId: string): Promise<void> {
  const claimed = await db().runTransaction(async (tx) => {
    const evaluation = data<AiEvaluationDoc>(await tx.get(evalRef(evaluationId)));
    const startedAt = now();
    if (!evaluation || evaluation.status !== AiStatus.pending || evaluation.nextAttemptAt > startedAt) return null;
    const attempts = evaluation.attempts + 1;
    tx.update(evalRef(evaluationId), { status: AiStatus.running, startedAt, attempts });
    return { ...evaluation, attempts };
  });
  if (!claimed) return;

  const built = await buildAiRequest(claimed.entryId);
  if (!built) {
    await evalRef(evaluationId).update({ status: AiStatus.failed, error: "成果已刪除", completedAt: now() });
    return;
  }

  const requestJson = JSON.stringify(built.request);
  if (process.env.NODE_ENV !== "production") {
    // 開發日誌：記錄實際送出的資料，供檢查 AC-11.5（不含姓名、Email、單位、職稱）
    console.info(`[AI 初評請求] 成果 ${claimed.entryId}：${requestJson}`);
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
  const newerPending = await hasNewerPending(claimed.entryId, evaluationId);

  if (result) {
    const ai: EntryAi = {
      evaluationId,
      score: result.score,
      reason: result.reason,
      isCandidate: result.isCandidate,
      flags: result.flags,
      rubricVersion: built.rubricVersion,
    };
    await db().runTransaction(async (tx) => {
      const previous = await tx.get(col(C.aiEvaluations).where("entryId", "==", claimed.entryId).where("isLatest", "==", true));
      const entry = await tx.get(entryRef(claimed.entryId));
      for (const doc of previous.docs) tx.update(doc.ref, { isLatest: false });
      tx.update(evalRef(evaluationId), {
        status: AiStatus.done,
        rubricVersion: built.rubricVersion,
        suggestedScore: result.score,
        reason: result.reason,
        isCandidate: result.isCandidate,
        flags: JSON.stringify(result.flags),
        error: null,
        requestJson,
        completedAt: finishedAt,
        isLatest: true,
      });
      if (entry.exists) {
        tx.update(entryRef(claimed.entryId), {
          ai,
          aiFlags: result.flags,
          aiCandidate: result.isCandidate,
          aiStatus: newerPending ? AiStatus.pending : AiStatus.done,
        });
      }
    });
    return;
  }

  const giveUp = claimed.attempts >= AI_MAX_ATTEMPTS;
  const batch = db().batch();
  batch.update(
    evalRef(evaluationId),
    giveUp
      ? { status: AiStatus.failed, error: failure, requestJson, completedAt: finishedAt }
      : { status: AiStatus.pending, error: failure, requestJson, nextAttemptAt: new Date(finishedAt.getTime() + AI_RETRY_DELAY_MS) },
  );
  if (giveUp && !newerPending && (await entryRef(claimed.entryId).get()).exists) {
    batch.update(entryRef(claimed.entryId), { aiStatus: AiStatus.failed });
  }
  await batch.commit();
}

/** worker 每分鐘呼叫：處理到期的初評與重試。AI 關閉時不處理（AC-11.8）。回傳處理筆數。 */
export async function processAiQueue(limit = 50): Promise<number> {
  const { aiEnabled } = await getSettings();
  if (!aiEnabled) return 0;

  const current = now();
  const running = rows<AiEvaluationDoc>(await col(C.aiEvaluations).where("status", "==", AiStatus.running).get());
  for (const stale of running.filter((e) => e.startedAt && e.startedAt.getTime() < current.getTime() - STALE_RUNNING_MS)) {
    await evalRef(stale.id).update({ status: AiStatus.pending, nextAttemptAt: current });
  }

  const due = rows<AiEvaluationDoc>(await col(C.aiEvaluations).where("status", "==", AiStatus.pending).get())
    .filter((e) => e.nextAttemptAt <= current)
    .sort((a, b) => a.id.localeCompare(b.id))
    .slice(0, limit);
  for (const { id } of due) {
    await processEvaluation(id);
  }
  return due.length;
}

/** 主管按「重新初評」（AC-11.4）。 */
export async function requestReevaluation(entryId: number): Promise<{ ok: true; evaluationId: string } | { ok: false; message: string }> {
  if (!(await entryRef(entryId).get()).exists) return { ok: false, message: "找不到這筆成果" };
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
 * 主管畫面顯示用的初評狀態（依成果上的 aiStatus 與 ai 欄位）：
 * 有尚未完成的請求時顯示「初評中」；最近一次失敗時顯示「未完成」；否則顯示最新一次完成的結果。
 */
export function toAiView(entry: Pick<EntryDoc, "aiStatus" | "ai">): AiView | null {
  if (!entry.aiStatus) return null;
  if (entry.aiStatus === AiStatus.pending || entry.aiStatus === AiStatus.running) {
    return { status: "pending", suggestedScore: null, reason: null, isCandidate: false, flags: [], rubricVersion: null };
  }
  if (entry.aiStatus === AiStatus.failed || !entry.ai) {
    return { status: "failed", suggestedScore: null, reason: null, isCandidate: false, flags: [], rubricVersion: null };
  }
  return {
    status: "done",
    suggestedScore: entry.ai.score,
    reason: entry.ai.reason,
    isCandidate: entry.ai.isCandidate,
    flags: entry.ai.flags,
    rubricVersion: entry.ai.rubricVersion,
  };
}
