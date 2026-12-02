/**
 * 每日填報（FR-4）：成果的新增、修改、刪除，以及快速狀態（例行事務、外出出差、請假）。
 * 權限由呼叫端確認「是誰」（登入或免登入填報連結）；這裡負責資料規則：
 * - 只能填寫「今天及前 2 個工作日」（AC-4.6）
 * - 同一天最多 3 筆（AC-4.1）
 * - 已評分的成果鎖定（AC-4.7）
 * - 不是本人的成果一律回「找不到」（AC-1.5）
 */
import type { Entry } from "@/generated/prisma/client";
import { DayStatusType } from "@/generated/prisma/enums";
import { prisma } from "@/lib/db";
import { previousWorkdays } from "@/lib/calendar";
import { enqueueEvaluation } from "@/lib/ai/queue";
import { canStaffDelete, createOwnLeave, deleteOwnLeave } from "@/lib/leaves";
import {
  EDITABLE_PAST_WORKDAYS,
  MAX_ENTRIES_PER_DAY,
  validateEntryInput,
  type EntryErrors,
  type EntryInput,
} from "@/lib/entry-rules";
import { formatDateLabel, isValidDateString, now, todayInTaipei } from "@/lib/time";

export * from "@/lib/entry-rules";
export { DayStatusType };

/** 可以填寫的日期：今天及前 2 個工作日，由新到舊（AC-4.6）。 */
export async function fillableDates(today = todayInTaipei()): Promise<string[]> {
  return [today, ...(await previousWorkdays(today, EDITABLE_PAST_WORKDAYS))];
}

export async function isFillable(date: string, today = todayInTaipei()): Promise<boolean> {
  return isValidDateString(date) && (await fillableDates(today)).includes(date);
}

export const LOCKED_MESSAGE = "已評分，無法修改";
const NOT_FOUND = "找不到這筆成果";
const EXPIRED = "這一天已超過修改期限（只能填寫今天及前 2 個工作日）";

/** 送出結果：成功時附上排入的 AI 初評編號，讓呼叫端在背景處理。 */
export type EntryResult =
  | { ok: true; entryId: number; evaluationId: number | null }
  | { ok: false; errors: EntryErrors };
export type SimpleResult = { ok: true } | { ok: false; message: string };

export async function createEntry(userId: number, date: string, input: EntryInput): Promise<EntryResult> {
  if (!(await isFillable(date))) return { ok: false, errors: { form: EXPIRED } };
  const { errors, values } = validateEntryInput(input);
  if (!values) return { ok: false, errors };

  const count = await prisma.entry.count({ where: { userId, workDate: date } });
  if (count >= MAX_ENTRIES_PER_DAY) {
    return { ok: false, errors: { form: `同一天最多 ${MAX_ENTRIES_PER_DAY} 筆成果` } };
  }

  const current = now();
  const entry = await prisma.entry.create({
    data: { userId, workDate: date, ...values, createdAt: current, updatedAt: current },
  });
  return { ok: true, entryId: entry.id, evaluationId: await enqueueEvaluation(entry.id) };
}

/** 找出本人可修改的成果；不可修改時回傳原因。 */
async function findEditable(userId: number, entryId: number): Promise<{ entry: Entry } | { error: string }> {
  const entry = await prisma.entry.findUnique({ where: { id: entryId } });
  if (!entry || entry.userId !== userId) return { error: NOT_FOUND };
  if (entry.currentScore !== null) return { error: LOCKED_MESSAGE };
  if (!(await isFillable(entry.workDate))) return { error: EXPIRED };
  return { entry };
}

export async function updateEntry(userId: number, entryId: number, input: EntryInput): Promise<EntryResult> {
  const found = await findEditable(userId, entryId);
  if ("error" in found) return { ok: false, errors: { form: found.error } };
  const { errors, values } = validateEntryInput(input);
  if (!values) return { ok: false, errors };

  const { entry } = found;
  const unchanged =
    entry.content === values.content &&
    entry.quantValue === values.quantValue &&
    entry.quantUnit === values.quantUnit &&
    entry.recommended === values.recommended;
  if (unchanged) return { ok: true, entryId, evaluationId: null };

  // 以「仍未評分」為條件更新，避免主管剛好在這時評分
  const { count } = await prisma.entry.updateMany({
    where: { id: entryId, currentScore: null },
    data: { ...values, updatedAt: now() },
  });
  if (count === 0) return { ok: false, errors: { form: LOCKED_MESSAGE } };
  return { ok: true, entryId, evaluationId: await enqueueEvaluation(entryId) };
}

export async function deleteEntry(userId: number, entryId: number): Promise<SimpleResult> {
  const found = await findEditable(userId, entryId);
  if ("error" in found) return { ok: false, message: found.error };
  const { count } = await prisma.entry.deleteMany({ where: { id: entryId, currentScore: null } });
  if (count === 0) return { ok: false, message: LOCKED_MESSAGE };
  return { ok: true };
}

// ───── 快速狀態（AC-4.5） ─────

export async function setDayStatus(userId: number, date: string, status: DayStatusType): Promise<SimpleResult> {
  if (!(await isFillable(date))) return { ok: false, message: EXPIRED };
  await prisma.dayStatus.upsert({
    where: { userId_workDate: { userId, workDate: date } },
    create: { userId, workDate: date, status, createdAt: now() },
    update: { status },
  });
  return { ok: true };
}

export async function clearDayStatus(userId: number, date: string): Promise<SimpleResult> {
  if (!(await isFillable(date))) return { ok: false, message: EXPIRED };
  await prisma.dayStatus.deleteMany({ where: { userId, workDate: date } });
  return { ok: true };
}

/** 快速狀態「請假」：設定當天的單日請假，效果同 AC-3.3。 */
export async function setQuickLeave(userId: number, date: string): Promise<SimpleResult> {
  if (!(await isFillable(date))) return { ok: false, message: EXPIRED };
  const result = await createOwnLeave(userId, { startDate: date, endDate: date });
  if (!result.ok) {
    const message = result.errors.form ?? result.errors.startDate ?? result.errors.endDate ?? "無法設定請假";
    return { ok: false, message };
  }
  return { ok: true };
}

/** 取消當天的請假（只限同仁可自行刪除的請假，AC-3.5）。 */
export async function cancelLeaveOn(userId: number, date: string): Promise<SimpleResult> {
  const leave = await prisma.leave.findFirst({ where: { userId, startDate: { lte: date }, endDate: { gte: date } } });
  if (!leave) return { ok: false, message: `${formatDateLabel(date)} 沒有請假` };
  return deleteOwnLeave(userId, leave.id);
}

// ───── 填報頁的資料 ─────

export type StaffEntryView = {
  id: number;
  workDate: string;
  content: string;
  quantValue: number | null;
  quantUnit: string | null;
  recommended: boolean;
  /** 只有「分數對同仁顯示」開啟時才有值（AC-8.4） */
  score: number | null;
  locked: boolean;
  read: boolean;
  likeCount: number;
  starred: boolean;
  comments: { id: number; text: string; managerName: string; createdAt: Date }[];
};

/**
 * 同仁看到的成果。不含任何 AI 初評內容（AC-8.6）；分數依設定（AC-8.4）。
 */
export async function staffEntriesOn(userId: number, from: string, to: string, showScore: boolean): Promise<StaffEntryView[]> {
  const entries = await prisma.entry.findMany({
    where: { userId, workDate: { gte: from, lte: to } },
    orderBy: [{ workDate: "asc" }, { createdAt: "asc" }, { id: "asc" }],
    include: {
      reactions: { where: { canceledAt: null }, include: { manager: { select: { name: true } } }, orderBy: { createdAt: "asc" } },
      reads: { select: { managerId: true }, take: 1 },
    },
  });
  return entries.map((entry) => ({
    id: entry.id,
    workDate: entry.workDate,
    content: entry.content,
    quantValue: entry.quantValue,
    quantUnit: entry.quantUnit,
    recommended: entry.recommended,
    score: showScore ? entry.currentScore : null,
    locked: entry.currentScore !== null,
    read: entry.reads.length > 0,
    likeCount: entry.reactions.filter((r) => r.type === "like").length,
    starred: entry.reactions.some((r) => r.type === "star"),
    comments: entry.reactions
      .filter((r) => r.type === "comment")
      .map((r) => ({ id: r.id, text: r.comment ?? "", managerName: r.manager.name, createdAt: r.createdAt })),
  }));
}

export type FillDay = {
  date: string;
  editable: boolean;
  entries: StaffEntryView[];
  dayStatus: DayStatusType | null;
  leave: { id: number; canCancel: boolean } | null;
};

export async function getFillDay(userId: number, date: string, showScore: boolean): Promise<FillDay> {
  const today = todayInTaipei();
  const [editable, entries, dayStatus, leave] = await Promise.all([
    isFillable(date, today),
    staffEntriesOn(userId, date, date, showScore),
    prisma.dayStatus.findUnique({ where: { userId_workDate: { userId, workDate: date } } }),
    prisma.leave.findFirst({ where: { userId, startDate: { lte: date }, endDate: { gte: date } } }),
  ]);
  return {
    date,
    editable,
    entries,
    dayStatus: dayStatus?.status ?? null,
    leave: leave ? { id: leave.id, canCancel: canStaffDelete(leave, userId, today) } : null,
  };
}
