/**
 * 請假（FR-3）。
 * - 同仁：新增自己的請假；只能刪除尚未開始的請假，或當天取消「當天自設的單日請假」（AC-3.5）。
 * - 系統管理員：可代為新增、修改、刪除任何人的請假，並寫入稽核紀錄。
 * 權限檢查由呼叫端（Server Action）負責。
 */
import { allocateIds, C, col, data, db, rows } from "@/lib/db";
import type { LeaveDoc } from "@/lib/models";
import { changedFields, writeAudit } from "@/lib/audit";
import { previousWorkdays } from "@/lib/calendar";
import { Role } from "@/lib/auth/roles";
import { getUser, userLabel } from "@/lib/users";
import { formatDateLabel, isValidDateString, now, toTaipeiDateString, todayInTaipei } from "@/lib/time";

export type Leave = LeaveDoc;
export type LeaveInput = { startDate: string; endDate: string };
export type LeaveErrors = Partial<Record<keyof LeaveInput | "form", string>>;
export type LeaveResult = { ok: true; leaveId: number } | { ok: false; errors: LeaveErrors };
export type SimpleResult = { ok: true } | { ok: false; message: string };

/** 請假表單的畫面狀態（同仁頁與管理員頁共用）。 */
export type LeaveFormState = { errors?: LeaveErrors; message?: string; saved?: boolean; values?: LeaveInput };
export type LeaveDeleteState = { error?: string };

/** 同仁自行補設請假時，最早可以從「今天及前 2 個工作日」開始，與補填期限一致（AC-4.6）。 */
export const SELF_LEAVE_PAST_WORKDAYS = 2;

const leaveRef = (id: number) => col(C.leaves).doc(String(id));

export function cleanLeaveInput(raw: { startDate?: unknown; endDate?: unknown }): LeaveInput {
  const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
  const startDate = text(raw.startDate);
  // 結束日留空表示單日請假
  return { startDate, endDate: text(raw.endDate) || startDate };
}

export function validateLeaveRange(input: LeaveInput): LeaveErrors {
  const errors: LeaveErrors = {};
  if (!input.startDate) errors.startDate = "請選擇開始日";
  else if (!isValidDateString(input.startDate)) errors.startDate = "日期格式不正確";

  if (input.endDate && !isValidDateString(input.endDate)) errors.endDate = "日期格式不正確";
  else if (!errors.startDate && input.endDate < input.startDate) errors.endDate = "結束日不可早於開始日";
  return errors;
}

export function formatLeaveRange(leave: LeaveInput): string {
  return leave.startDate === leave.endDate
    ? formatDateLabel(leave.startDate)
    : `${formatDateLabel(leave.startDate)}～${formatDateLabel(leave.endDate)}`;
}

export async function getLeave(id: number): Promise<Leave | null> {
  if (!Number.isInteger(id) || id <= 0) return null;
  return data<Leave>(await leaveRef(id).get());
}

/** 某人的所有請假（新的在前）。 */
export async function listLeaves(userId: number): Promise<Leave[]> {
  const leaves = rows<Leave>(await col(C.leaves).where("userId", "==", userId).get());
  return leaves.sort((a, b) => b.startDate.localeCompare(a.startDate) || b.id - a.id);
}

/** 與期間（含頭尾）重疊的請假：以開始日查詢，再篩選結束日。 */
export async function leavesOverlapping(from: string, to: string, userId?: number): Promise<Leave[]> {
  if (userId !== undefined) {
    return (await listLeaves(userId)).filter((leave) => leave.startDate <= to && leave.endDate >= from);
  }
  const leaves = rows<Leave>(await col(C.leaves).where("startDate", "<=", to).get());
  return leaves.filter((leave) => leave.endDate >= from);
}

/** 某人某日的請假（沒有則為 null）。 */
export async function leaveOn(userId: number, date: string): Promise<Leave | null> {
  return (await leavesOverlapping(date, date, userId))[0] ?? null;
}

/** 某人某日是否請假。 */
export async function isOnLeave(userId: number, date: string): Promise<boolean> {
  return (await leaveOn(userId, date)) !== null;
}

/** 檢查格式與重疊；通過時回傳 null。 */
async function checkLeave(userId: number, input: LeaveInput, excludeId?: number): Promise<LeaveErrors | null> {
  const errors = validateLeaveRange(input);
  if (Object.keys(errors).length > 0) return errors;
  const overlap = (await leavesOverlapping(input.startDate, input.endDate, userId)).find((leave) => leave.id !== excludeId);
  if (overlap) return { form: `與已設定的請假（${formatLeaveRange(overlap)}）重疊` };
  return null;
}

async function insertLeave(userId: number, input: LeaveInput, createdById: number, audit?: { actorId: number; label: string }): Promise<number> {
  return db().runTransaction(async (tx) => {
    const [id] = await allocateIds(tx, [C.leaves]);
    const current = now();
    // createdAt 用可替換的時鐘，「當天自設」的判斷才能在測試與指定日期指令中正確運作
    const leave: Leave = { id, userId, ...input, createdById, createdAt: current, updatedAt: current };
    tx.create(leaveRef(id), leave);
    if (audit) {
      writeAudit(tx, { actorId: audit.actorId, entity: "leave", entityId: id, targetLabel: audit.label, action: "create", after: { ...input } });
    }
    return id;
  });
}

// ───── 同仁本人 ─────

/** 同仁自行設定請假的最早開始日。 */
export async function earliestSelfLeaveDate(today: string): Promise<string> {
  const days = await previousWorkdays(today, SELF_LEAVE_PAST_WORKDAYS);
  return days.at(-1) ?? today;
}

export async function createOwnLeave(userId: number, input: LeaveInput): Promise<LeaveResult> {
  const errors = await checkLeave(userId, input);
  if (errors) return { ok: false, errors };

  const earliest = await earliestSelfLeaveDate(todayInTaipei());
  if (input.startDate < earliest) {
    return {
      ok: false,
      errors: { startDate: `只能設定 ${formatDateLabel(earliest)} 以後的請假；更早的日期請洽系統管理員` },
    };
  }
  return { ok: true, leaveId: await insertLeave(userId, input, userId) };
}

/** 同仁能否自行刪除這筆請假（AC-3.5）。 */
export function canStaffDelete(leave: Leave, userId: number, today: string): boolean {
  if (leave.userId !== userId) return false;
  if (leave.startDate > today) return true;
  return (
    leave.startDate === today &&
    leave.endDate === today &&
    leave.createdById === userId &&
    toTaipeiDateString(leave.createdAt) === today
  );
}

export async function deleteOwnLeave(userId: number, leaveId: number): Promise<SimpleResult> {
  const leave = await getLeave(leaveId);
  // 不是本人的請假一律回「找不到」，不透露他人資料是否存在（AC-1.5）
  if (!leave || leave.userId !== userId) return { ok: false, message: "找不到這筆請假" };
  if (!canStaffDelete(leave, userId, todayInTaipei())) {
    return { ok: false, message: "這筆請假已開始或已過去，如需修改請洽系統管理員" };
  }
  await leaveRef(leaveId).delete();
  return { ok: true };
}

// ───── 系統管理員代為設定 ─────

function leaveLabel(user: { name: string; email: string }): string {
  return `${userLabel(user)}的請假`;
}

export async function adminCreateLeave(actorId: number, userId: number, input: LeaveInput): Promise<LeaveResult> {
  const user = await getUser(userId);
  if (!user) return { ok: false, errors: { form: "找不到這位人員" } };
  if (!user.roles.includes(Role.staff)) {
    return { ok: false, errors: { form: "這位人員沒有「一般同仁」角色，不需設定請假" } };
  }

  const errors = await checkLeave(userId, input);
  if (errors) return { ok: false, errors };
  return { ok: true, leaveId: await insertLeave(userId, input, actorId, { actorId, label: leaveLabel(user) }) };
}

export async function adminUpdateLeave(actorId: number, leaveId: number, input: LeaveInput): Promise<LeaveResult> {
  const leave = await getLeave(leaveId);
  if (!leave) return { ok: false, errors: { form: "找不到這筆請假" } };
  const user = await getUser(leave.userId);

  const errors = await checkLeave(leave.userId, input, leaveId);
  if (errors) return { ok: false, errors };

  const changes = changedFields({ startDate: leave.startDate, endDate: leave.endDate }, { ...input });
  if (!changes) return { ok: true, leaveId };

  await db().runTransaction(async (tx) => {
    tx.update(leaveRef(leaveId), { ...input, updatedAt: now() });
    writeAudit(tx, { actorId, entity: "leave", entityId: leaveId, targetLabel: leaveLabel(user ?? { name: "", email: "" }), action: "update", ...changes });
  });
  return { ok: true, leaveId };
}

export async function adminDeleteLeave(actorId: number, leaveId: number): Promise<SimpleResult> {
  const leave = await getLeave(leaveId);
  if (!leave) return { ok: false, message: "找不到這筆請假" };
  const user = await getUser(leave.userId);

  await db().runTransaction(async (tx) => {
    tx.delete(leaveRef(leaveId));
    writeAudit(tx, {
      actorId,
      entity: "leave",
      entityId: leaveId,
      targetLabel: leaveLabel(user ?? { name: "", email: "" }),
      action: "delete",
      before: { startDate: leave.startDate, endDate: leave.endDate },
    });
  });
  return { ok: true };
}
