"use server";

/**
 * 主管回應的 Server Actions（FR-7、FR-11）。成果編號以表單欄位送出；
 * 每個動作都在伺服器端確認主管角色，並拒絕回應自己的成果（AC-7.8）。
 */
import { refresh } from "next/cache";
import { after } from "next/server";
import type { ActionState } from "@/components/action-form";
import { requireRole, requireWriteRole } from "@/lib/auth/guard";
import { Role } from "@/lib/auth/roles";
import { processEvaluation, requestReevaluation } from "@/lib/ai/queue";
import { MANUAL_REMINDER_COOLDOWN_MINUTES, sendManualReminders } from "@/lib/jobs/reminder";
import { MAIL_RETRY_MINUTES } from "@/lib/mail/send";
import { clearKeepIds, writeKeepIds } from "@/lib/overview-keep";
import { todayInTaipei } from "@/lib/time";
import { acceptAiSuggestion, addComment, setScore, toggleLike, toggleStar, type ReviewResult } from "@/lib/reviews";

function readEntryId(formData: FormData): number | null {
  const id = Number(formData.get("entryId"));
  return Number.isInteger(id) && id > 0 ? id : null;
}

/**
 * 從總覽頁的「未回應」清單回應時，表單會帶 keepView（當時的篩選條件）與 keepIds（已暫留的成果）：
 * 把這筆也加進暫留名單，重新整理後卡片才會留在原位。
 */
async function keepVisible(formData: FormData, entryId: number): Promise<void> {
  const view = formData.get("keepView");
  if (typeof view !== "string" || !view.startsWith("/manager") || view.length > 300) return;
  const ids = String(formData.get("keepIds") ?? "").split(",");
  await writeKeepIds(view, [...ids, entryId]);
}

async function run(formData: FormData, fn: (managerId: number, entryId: number) => Promise<ReviewResult>): Promise<ActionState> {
  const manager = await requireWriteRole(Role.manager);
  const entryId = readEntryId(formData);
  if (!entryId) return { error: "找不到這筆成果" };
  const result = await fn(manager.id, entryId);
  if (!result.ok) return { error: result.message };
  await keepVisible(formData, entryId);
  refresh();
  return { message: result.message };
}

/**
 * 今日待辦：補寄催填信給今天應填、尚未填的同仁（最近 60 分鐘內已收過催填信的人略過）。
 * 信件與排程催填信相同，都會寫入寄信紀錄。
 */
export async function sendReminderNowAction(): Promise<ActionState> {
  await requireWriteRole(Role.manager);
  const result = await sendManualReminders(todayInTaipei());
  if (!result.workday) return { error: "今天不是工作日，不寄催填信" };
  refresh();
  const { sent, failed, skipped } = result;
  if (sent + failed + skipped === 0) return { message: "目前沒有人需要催填" };
  const parts = [
    sent + failed > 0 ? `已補寄 ${sent + failed} 封催填信` : "沒有補寄",
    failed > 0 ? `其中 ${failed} 封寄送失敗，${MAIL_RETRY_MINUTES} 分鐘後自動重試` : "",
    skipped > 0 ? `${skipped} 人在 ${MANUAL_REMINDER_COOLDOWN_MINUTES} 分鐘內已收過，略過` : "",
  ];
  return { message: `${parts.filter(Boolean).join("；")}。` };
}

/** 把暫留在「未回應」清單的已回應成果移除（只清掉畫面用的 cookie，不修改資料）。 */
export async function clearKeepAction(): Promise<void> {
  await requireRole(Role.manager);
  await clearKeepIds();
  refresh();
}

export async function toggleLikeAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return run(formData, toggleLike);
}

export async function toggleStarAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return run(formData, toggleStar);
}

/** 評分：五個分數按鈕共用一個表單，按下的按鈕帶 score 值 */
export async function setScoreAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const score = Number(formData.get("score"));
  return run(formData, (managerId, entryId) => setScore(managerId, entryId, score));
}

/** 一鍵同意 AI 建議分數（AC-11.2） */
export async function acceptAiAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  return run(formData, acceptAiSuggestion);
}

export type CommentState = ActionState & { text?: string; savedAt?: number };

/** 留言（AC-7.6）：空白或超過 200 字時阻擋 */
export async function commentAction(_prev: CommentState, formData: FormData): Promise<CommentState> {
  const text = String(formData.get("comment") ?? "");
  const result = await run(formData, (managerId, entryId) => addComment(managerId, entryId, text));
  return result.error ? { ...result, text } : { ...result, savedAt: Date.now() };
}

/** 重新初評（AC-11.4） */
export async function reevaluateAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireWriteRole(Role.manager);
  const entryId = readEntryId(formData);
  if (!entryId) return { error: "找不到這筆成果" };
  const result = await requestReevaluation(entryId);
  if (!result.ok) return { error: result.message };
  after(async () => {
    try {
      await processEvaluation(result.evaluationId);
    } catch (error) {
      console.error("AI 初評背景處理失敗（worker 會再重試）", error);
    }
  });
  refresh();
  return { message: "已重新送出初評" };
}
