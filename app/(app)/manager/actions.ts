"use server";

/**
 * 主管回應的 Server Actions（FR-7、FR-11）。成果編號以表單欄位送出；
 * 每個動作都在伺服器端確認主管角色，並拒絕回應自己的成果（AC-7.8）。
 */
import { refresh } from "next/cache";
import { after } from "next/server";
import type { ActionState } from "@/components/action-form";
import { requireWriteRole } from "@/lib/auth/guard";
import { Role } from "@/lib/auth/roles";
import { processEvaluation, requestReevaluation } from "@/lib/ai/queue";
import { acceptAiSuggestion, addComment, setScore, toggleLike, toggleStar, type ReviewResult } from "@/lib/reviews";

function readEntryId(formData: FormData): number | null {
  const id = Number(formData.get("entryId"));
  return Number.isInteger(id) && id > 0 ? id : null;
}

async function run(formData: FormData, fn: (managerId: number, entryId: number) => Promise<ReviewResult>): Promise<ActionState> {
  const manager = await requireWriteRole(Role.manager);
  const entryId = readEntryId(formData);
  if (!entryId) return { error: "找不到這筆成果" };
  const result = await fn(manager.id, entryId);
  if (!result.ok) return { error: result.message };
  refresh();
  return { message: result.message };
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
