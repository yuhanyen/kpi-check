/**
 * 每日填報（FR-4）：成果的新增、修改、刪除，以及快速狀態（例行事務、外出出差、請假）。
 * 權限由呼叫端確認「是誰」（登入或免登入填報連結）；這裡負責資料規則：
 * - 只能填寫「今天及前 2 個工作日」（AC-4.6）
 * - 同一天最多 3 筆（AC-4.1）
 * - 已評分的成果鎖定（AC-4.7）
 * - 不是本人的成果一律回「找不到」（AC-1.5）
 * 成果與當天的填報摘要（days）在同一個交易中更新。
 */
import { allocateIds, C, col, data, db, deleteWhere, rows, type Transaction } from "@/lib/db";
import { DayStatusType, ReactionType } from "@/lib/enums";
import type { DayDoc, EntryDoc, ReactionDoc } from "@/lib/models";
import { previousWorkdays } from "@/lib/calendar";
import { enqueueEvaluation } from "@/lib/ai/queue";
import { canStaffDelete, createOwnLeave, deleteOwnLeave, leaveOn } from "@/lib/leaves";
import { userNames } from "@/lib/users";
import {
  EDITABLE_PAST_WORKDAYS,
  MAX_ENTRIES_PER_DAY,
  validateEntryInput,
  type EntryErrors,
  type EntryInput,
  type EntryValues,
} from "@/lib/entry-rules";
import { formatDateLabel, isValidDateString, now, todayInTaipei } from "@/lib/time";

export * from "@/lib/entry-rules";
export { DayStatusType };
export type Entry = EntryDoc;

export const entryRef = (id: number) => col(C.entries).doc(String(id));
export const dayRef = (userId: number, date: string) => col(C.days).doc(`${userId}_${date}`);

export async function getEntry(id: number): Promise<Entry | null> {
  if (!Number.isInteger(id) || id <= 0) return null;
  return data<Entry>(await entryRef(id).get());
}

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
const FULL = `同一天最多 ${MAX_ENTRIES_PER_DAY} 筆成果`;

/** 送出結果：成功時附上排入的 AI 初評編號，讓呼叫端在背景處理。 */
export type EntryResult =
  | { ok: true; entryId: number; evaluationId: string | null }
  | { ok: false; errors: EntryErrors };
export type SimpleResult = { ok: true } | { ok: false; message: string };

/** 更新當天的填報摘要；摘要已空（沒有成果也沒有快速狀態）時刪除。須在交易的讀取之後呼叫。 */
function writeDay(tx: Transaction, userId: number, date: string, day: DayDoc | null, change: { entryDelta?: number; status?: DayStatusType | null }) {
  const entryCount = Math.max(0, (day?.entryCount ?? 0) + (change.entryDelta ?? 0));
  const status = change.status !== undefined ? change.status : (day?.status ?? null);
  if (entryCount === 0 && status === null) {
    if (day) tx.delete(dayRef(userId, date));
    return;
  }
  const next: DayDoc = { userId, workDate: date, entryCount, status, updatedAt: now() };
  tx.set(dayRef(userId, date), next);
}

/**
 * 寫入一筆成果並更新當天摘要（只檢查同一天最多 3 筆）。
 * 一般請用 createEntry；這個函式也供測試直接建立特定日期與時間的資料。
 */
export async function addEntryRecord(
  userId: number,
  workDate: string,
  values: EntryValues,
  options: { createdAt?: Date; currentScore?: number | null } = {},
): Promise<{ ok: true; entryId: number } | { ok: false; message: string }> {
  return db().runTransaction(async (tx) => {
    const day = data<DayDoc>(await tx.get(dayRef(userId, workDate)));
    if ((day?.entryCount ?? 0) >= MAX_ENTRIES_PER_DAY) return { ok: false as const, message: FULL };
    const [id] = await allocateIds(tx, [C.entries]);
    const createdAt = options.createdAt ?? now();
    const entry: Entry = {
      id,
      userId,
      workDate,
      ...values,
      currentScore: options.currentScore ?? null,
      createdAt,
      updatedAt: createdAt,
      responded: false,
      firstResponseAt: null,
      likeManagerIds: [],
      starred: false,
      readBy: [],
      aiStatus: null,
      ai: null,
      aiFlags: [],
      aiCandidate: false,
      highlightDigestId: null,
    };
    tx.create(entryRef(id), entry);
    writeDay(tx, userId, workDate, day, { entryDelta: 1 });
    return { ok: true as const, entryId: id };
  });
}

export async function createEntry(userId: number, date: string, input: EntryInput): Promise<EntryResult> {
  if (!(await isFillable(date))) return { ok: false, errors: { form: EXPIRED } };
  const { errors, values } = validateEntryInput(input);
  if (!values) return { ok: false, errors };

  const result = await addEntryRecord(userId, date, values);
  if (!result.ok) return { ok: false, errors: { form: result.message } };
  return { ok: true, entryId: result.entryId, evaluationId: await enqueueEvaluation(result.entryId) };
}

/** 找出本人可修改的成果；不可修改時回傳原因。 */
async function findEditable(userId: number, entryId: number): Promise<{ entry: Entry } | { error: string }> {
  const entry = await getEntry(entryId);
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

  // 在交易中確認「仍未評分」再更新，避免主管剛好在這時評分
  const locked = await db().runTransaction(async (tx) => {
    const current = data<Entry>(await tx.get(entryRef(entryId)));
    if (!current || current.currentScore !== null) return true;
    tx.update(entryRef(entryId), { ...values, updatedAt: now() });
    return false;
  });
  if (locked) return { ok: false, errors: { form: LOCKED_MESSAGE } };
  return { ok: true, entryId, evaluationId: await enqueueEvaluation(entryId) };
}

export async function deleteEntry(userId: number, entryId: number): Promise<SimpleResult> {
  const found = await findEditable(userId, entryId);
  if ("error" in found) return { ok: false, message: found.error };
  const { entry } = found;

  const locked = await db().runTransaction(async (tx) => {
    const current = data<Entry>(await tx.get(entryRef(entryId)));
    const day = data<DayDoc>(await tx.get(dayRef(entry.userId, entry.workDate)));
    if (!current || current.currentScore !== null) return true;
    tx.delete(entryRef(entryId));
    writeDay(tx, entry.userId, entry.workDate, day, { entryDelta: -1 });
    return false;
  });
  if (locked) return { ok: false, message: LOCKED_MESSAGE };

  // 一併清掉這筆成果的回應、通知與初評（評分前只可能有 👍、⭐、留言）
  await Promise.all(
    [C.reactions, C.notifications, C.aiEvaluations].map((name) => deleteWhere(col(name).where("entryId", "==", entryId))),
  );
  return { ok: true };
}

// ───── 快速狀態（AC-4.5） ─────

async function writeStatus(userId: number, date: string, status: DayStatusType | null): Promise<void> {
  await db().runTransaction(async (tx) => {
    const day = data<DayDoc>(await tx.get(dayRef(userId, date)));
    writeDay(tx, userId, date, day, { status });
  });
}

export async function setDayStatus(userId: number, date: string, status: DayStatusType): Promise<SimpleResult> {
  if (!(await isFillable(date))) return { ok: false, message: EXPIRED };
  await writeStatus(userId, date, status);
  return { ok: true };
}

export async function clearDayStatus(userId: number, date: string): Promise<SimpleResult> {
  if (!(await isFillable(date))) return { ok: false, message: EXPIRED };
  await writeStatus(userId, date, null);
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
  const leave = await leaveOn(userId, date);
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
  comments: { id: string; text: string; managerName: string; createdAt: Date }[];
};

/** 某人在期間內（含頭尾）的成果，依日期與送出時間排序。 */
export async function entriesOf(userId: number, from: string, to: string): Promise<Entry[]> {
  const entries = rows<Entry>(
    await col(C.entries).where("userId", "==", userId).where("workDate", ">=", from).where("workDate", "<=", to).get(),
  );
  return entries.sort((a, b) => a.workDate.localeCompare(b.workDate) || a.createdAt.getTime() - b.createdAt.getTime() || a.id - b.id);
}

/**
 * 同仁看到的成果。不含任何 AI 初評內容（AC-8.6）；分數依設定（AC-8.4）。
 */
export async function staffEntriesOn(userId: number, from: string, to: string, showScore: boolean): Promise<StaffEntryView[]> {
  const entries = await entriesOf(userId, from, to);
  if (entries.length === 0) return [];
  const ids = new Set(entries.map((e) => e.id));
  const [comments, names] = await Promise.all([
    col(C.reactions).where("entryUserId", "==", userId).where("type", "==", ReactionType.comment).get(),
    userNames(),
  ]);
  const byEntry = new Map<number, ReactionDoc[]>();
  for (const comment of rows<ReactionDoc>(comments)) {
    if (!ids.has(comment.entryId) || comment.canceledAt) continue;
    byEntry.set(comment.entryId, [...(byEntry.get(comment.entryId) ?? []), comment]);
  }
  return entries.map((entry) => ({
    id: entry.id,
    workDate: entry.workDate,
    content: entry.content,
    quantValue: entry.quantValue,
    quantUnit: entry.quantUnit,
    recommended: entry.recommended,
    score: showScore ? entry.currentScore : null,
    locked: entry.currentScore !== null,
    read: entry.readBy.length > 0,
    likeCount: entry.likeManagerIds.length,
    starred: entry.starred,
    comments: (byEntry.get(entry.id) ?? [])
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((r) => ({ id: r.id, text: r.comment ?? "", managerName: names.get(r.managerId) ?? "", createdAt: r.createdAt })),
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
  const [editable, entries, day, leave] = await Promise.all([
    isFillable(date, today),
    staffEntriesOn(userId, date, date, showScore),
    dayRef(userId, date).get().then((snap) => data<DayDoc>(snap)),
    leaveOn(userId, date),
  ]);
  return {
    date,
    editable,
    entries,
    dayStatus: day?.status ?? null,
    leave: leave ? { id: leave.id, canCancel: canStaffDelete(leave, userId, today) } : null,
  };
}
