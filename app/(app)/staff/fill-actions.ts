"use server";

/**
 * 每日填報的 Server Actions（FR-4）。登入的今日填報頁與催填信的免登入填報頁共用。
 * 第一個參數 token：空字串表示用登入狀態（需同仁角色）；否則為免登入填報連結，
 * 每次送出都重新檢查連結，且只能填寫連結指定的那一天（AC-5.3）。
 */
import { refresh } from "next/cache";
import { after } from "next/server";
import type { ActionState } from "@/components/action-form";
import { prisma } from "@/lib/db";
import { requireRole } from "@/lib/auth/guard";
import { checkFillToken } from "@/lib/auth/link-tokens";
import { Role } from "@/lib/auth/roles";
import { processEvaluation } from "@/lib/ai/queue";
import {
  cancelLeaveOn,
  cleanEntryInput,
  clearDayStatus,
  createEntry,
  DayStatusType,
  deleteEntry,
  setDayStatus,
  setQuickLeave,
  updateEntry,
  type EntryErrors,
  type EntryInput,
} from "@/lib/entries";

export type EntryFormState = { errors?: EntryErrors; values?: EntryInput; message?: string; savedAt?: number };

type Filler = { ok: true; userId: number } | { ok: false; message: string };

const LINK_EXPIRED = "填報連結已失效，請重新登入後填寫";

/** 確認是誰在填報；免登入連結只能用在連結指定的日期。 */
async function resolveFiller(token: string, date: string | null): Promise<Filler> {
  if (!token) {
    const user = await requireRole(Role.staff);
    return { ok: true, userId: user.id };
  }
  const check = await checkFillToken(token);
  if (check.status !== "valid") return { ok: false, message: LINK_EXPIRED };
  if (date !== null && date !== check.date) return { ok: false, message: LINK_EXPIRED };
  return { ok: true, userId: check.userId };
}

/** 成果所屬日期；不是本人的成果回傳 null（交由資料函式回「找不到」）。 */
async function entryDate(entryId: number): Promise<string | null> {
  const entry = await prisma.entry.findUnique({ where: { id: entryId }, select: { workDate: true } });
  return entry?.workDate ?? null;
}

function readEntryForm(formData: FormData): EntryInput {
  return cleanEntryInput({
    content: formData.get("content"),
    quantValue: formData.get("quantValue"),
    unitChoice: formData.get("unitChoice"),
    customUnit: formData.get("customUnit"),
    recommended: formData.get("recommended"),
  });
}

/** 送出後在背景做 AI 初評，同仁不需等待（AC-11.1）。 */
function evaluateLater(evaluationId: number | null) {
  if (!evaluationId) return;
  after(async () => {
    try {
      await processEvaluation(evaluationId);
    } catch (error) {
      console.error("AI 初評背景處理失敗（worker 會再重試）", error);
    }
  });
}

/** 新增成果（AC-4.1～4.3） */
export async function createEntryAction(token: string, date: string, _prev: EntryFormState, formData: FormData): Promise<EntryFormState> {
  const input = readEntryForm(formData);
  const filler = await resolveFiller(token, date);
  if (!filler.ok) return { errors: { form: filler.message }, values: input };

  const result = await createEntry(filler.userId, date, input);
  if (!result.ok) return { errors: result.errors, values: input };
  evaluateLater(result.evaluationId);
  refresh();
  return { message: "已送出", savedAt: Date.now() };
}

/** 修改成果（AC-4.6、AC-4.7） */
export async function updateEntryAction(token: string, entryId: number, _prev: EntryFormState, formData: FormData): Promise<EntryFormState> {
  const input = readEntryForm(formData);
  const filler = await resolveFiller(token, token ? await entryDate(entryId) : null);
  if (!filler.ok) return { errors: { form: filler.message }, values: input };

  const result = await updateEntry(filler.userId, entryId, input);
  if (!result.ok) return { errors: result.errors, values: input };
  evaluateLater(result.evaluationId);
  refresh();
  return { message: "已儲存修改", values: input, savedAt: Date.now() };
}

/** 刪除成果；編號以表單欄位送出，伺服器端確認是本人的（AC-1.5）。 */
export async function deleteEntryAction(token: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const entryId = Number(formData.get("entryId"));
  if (!Number.isInteger(entryId) || entryId <= 0) return { error: "找不到這筆成果" };
  const filler = await resolveFiller(token, token ? await entryDate(entryId) : null);
  if (!filler.ok) return { error: filler.message };

  const result = await deleteEntry(filler.userId, entryId);
  if (!result.ok) return { error: result.message };
  refresh();
  return { message: "已刪除" };
}

/** 快速狀態（AC-4.5）：routine、out、leave，或 clear 取消例行／外出、cancel-leave 取消請假 */
export async function quickStatusAction(token: string, date: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const filler = await resolveFiller(token, date);
  if (!filler.ok) return { error: filler.message };

  const choice = formData.get("status");
  const result =
    choice === DayStatusType.routine || choice === DayStatusType.out
      ? await setDayStatus(filler.userId, date, choice)
      : choice === "leave"
        ? await setQuickLeave(filler.userId, date)
        : choice === "clear"
          ? await clearDayStatus(filler.userId, date)
          : choice === "cancel-leave"
            ? await cancelLeaveOn(filler.userId, date)
            : { ok: false as const, message: "請選擇狀態" };
  if (!result.ok) return { error: result.message };
  refresh();
  return {};
}
