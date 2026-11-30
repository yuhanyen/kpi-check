/**
 * 請假（FR-3）。
 * - 同仁：新增自己的請假；只能刪除尚未開始的請假，或當天取消「當天自設的單日請假」（AC-3.5）。
 * - 系統管理者：可代為新增、修改、刪除任何人的請假，並寫入稽核紀錄。
 * 權限檢查由呼叫端（Server Action）負責。
 */
import type { Leave } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { changedFields, writeAudit } from "@/lib/audit";
import { previousWorkdays } from "@/lib/calendar";
import { Role } from "@/lib/auth/roles";
import { userLabel } from "@/lib/users";
import { formatDateLabel, isValidDateString, now, toTaipeiDateString, todayInTaipei } from "@/lib/time";

export type LeaveInput = { startDate: string; endDate: string };
export type LeaveErrors = Partial<Record<keyof LeaveInput | "form", string>>;
export type LeaveResult = { ok: true; leaveId: number } | { ok: false; errors: LeaveErrors };
export type SimpleResult = { ok: true } | { ok: false; message: string };

/** 請假表單的畫面狀態（同仁頁與管理者頁共用）。 */
export type LeaveFormState = { errors?: LeaveErrors; message?: string; saved?: boolean; values?: LeaveInput };
export type LeaveDeleteState = { error?: string };

/** 同仁自行補設請假時，最早可以從「今天及前 2 個工作日」開始，與補填期限一致（AC-4.6）。 */
export const SELF_LEAVE_PAST_WORKDAYS = 2;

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

async function findOverlap(userId: number, input: LeaveInput, excludeId?: number) {
  return prisma.leave.findFirst({
    where: {
      userId,
      id: excludeId ? { not: excludeId } : undefined,
      startDate: { lte: input.endDate },
      endDate: { gte: input.startDate },
    },
  });
}

/** 檢查格式與重疊；通過時回傳 null。 */
async function checkLeave(userId: number, input: LeaveInput, excludeId?: number): Promise<LeaveErrors | null> {
  const errors = validateLeaveRange(input);
  if (Object.keys(errors).length > 0) return errors;
  const overlap = await findOverlap(userId, input, excludeId);
  if (overlap) return { form: `與已設定的請假（${formatLeaveRange(overlap)}）重疊` };
  return null;
}

export async function listLeaves(userId: number): Promise<Leave[]> {
  return prisma.leave.findMany({ where: { userId }, orderBy: { startDate: "desc" } });
}

/** 某人某日是否請假。 */
export async function isOnLeave(userId: number, date: string): Promise<boolean> {
  const count = await prisma.leave.count({
    where: { userId, startDate: { lte: date }, endDate: { gte: date } },
  });
  return count > 0;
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
      errors: { startDate: `只能設定 ${formatDateLabel(earliest)} 以後的請假；更早的日期請洽系統管理者` },
    };
  }

  // createdAt 用可替換的時鐘，「當天自設」的判斷才能在測試與指定日期指令中正確運作
  const leave = await prisma.leave.create({ data: { userId, ...input, createdById: userId, createdAt: now() } });
  return { ok: true, leaveId: leave.id };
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
  const leave = await prisma.leave.findUnique({ where: { id: leaveId } });
  // 不是本人的請假一律回「找不到」，不透露他人資料是否存在（AC-1.5）
  if (!leave || leave.userId !== userId) return { ok: false, message: "找不到這筆請假" };
  if (!canStaffDelete(leave, userId, todayInTaipei())) {
    return { ok: false, message: "這筆請假已開始或已過去，如需修改請洽系統管理者" };
  }
  await prisma.leave.delete({ where: { id: leaveId } });
  return { ok: true };
}

// ───── 系統管理者代為設定 ─────

function leaveLabel(user: { name: string; email: string }): string {
  return `${userLabel(user)}的請假`;
}

export async function adminCreateLeave(actorId: number, userId: number, input: LeaveInput): Promise<LeaveResult> {
  const user = await prisma.user.findUnique({ where: { id: userId }, include: { roles: true } });
  if (!user) return { ok: false, errors: { form: "找不到這位人員" } };
  if (!user.roles.some((r) => r.role === Role.staff)) {
    return { ok: false, errors: { form: "這位人員沒有「同仁」角色，不需設定請假" } };
  }

  const errors = await checkLeave(userId, input);
  if (errors) return { ok: false, errors };

  const leave = await prisma.$transaction(async (tx) => {
    const created = await tx.leave.create({ data: { userId, ...input, createdById: actorId, createdAt: now() } });
    await writeAudit(tx, {
      actorId,
      entity: "leave",
      entityId: created.id,
      targetLabel: leaveLabel(user),
      action: "create",
      after: { ...input },
    });
    return created;
  });
  return { ok: true, leaveId: leave.id };
}

export async function adminUpdateLeave(actorId: number, leaveId: number, input: LeaveInput): Promise<LeaveResult> {
  const leave = await prisma.leave.findUnique({ where: { id: leaveId }, include: { user: true } });
  if (!leave) return { ok: false, errors: { form: "找不到這筆請假" } };

  const errors = await checkLeave(leave.userId, input, leaveId);
  if (errors) return { ok: false, errors };

  const changes = changedFields({ startDate: leave.startDate, endDate: leave.endDate }, { ...input });
  if (!changes) return { ok: true, leaveId };

  await prisma.$transaction(async (tx) => {
    await tx.leave.update({ where: { id: leaveId }, data: input });
    await writeAudit(tx, {
      actorId,
      entity: "leave",
      entityId: leaveId,
      targetLabel: leaveLabel(leave.user),
      action: "update",
      ...changes,
    });
  });
  return { ok: true, leaveId };
}

export async function adminDeleteLeave(actorId: number, leaveId: number): Promise<SimpleResult> {
  const leave = await prisma.leave.findUnique({ where: { id: leaveId }, include: { user: true } });
  if (!leave) return { ok: false, message: "找不到這筆請假" };

  await prisma.$transaction(async (tx) => {
    await tx.leave.delete({ where: { id: leaveId } });
    await writeAudit(tx, {
      actorId,
      entity: "leave",
      entityId: leaveId,
      targetLabel: leaveLabel(leave.user),
      action: "delete",
      before: { startDate: leave.startDate, endDate: leave.endDate },
    });
  });
  return { ok: true };
}
