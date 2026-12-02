/**
 * 填報狀況的批次計算（催填信、總集合信、指標、同仁填報狀況表共用）。
 * 「應填」用 lib/fill-requirement.ts 的 evaluateFillRequirement；「已填報」＝當天有成果或選了例行事務／外出出差。
 * 一次讀出整段期間的填報摘要（days）、請假與行事曆，避免逐人逐日查資料庫。
 */
import { C, col, rows } from "@/lib/db";
import { DayStatusType, UserStatus } from "@/lib/enums";
import type { DayDoc } from "@/lib/models";
import { getCalendarExceptions, isWorkdayWith, type CalendarExceptionMap } from "@/lib/calendar";
import { evaluateFillRequirement, type FillRequirement } from "@/lib/fill-requirement";
import { leavesOverlapping } from "@/lib/leaves";
import { Role } from "@/lib/auth/roles";
import { listUsers } from "@/lib/users";
import { addDays } from "@/lib/time";

export type StaffUser = {
  id: number;
  name: string;
  email: string;
  unit: string;
  status: UserStatus;
  activatedAt: Date;
  roles: Role[];
};

export type FillData = {
  from: string;
  to: string;
  exceptions: CalendarExceptionMap;
  /** userId → 請假區間 */
  leaves: Map<number, { startDate: string; endDate: string }[]>;
  /** `${userId}|${date}` → 當天成果筆數 */
  entryCounts: Map<string, number>;
  /** `${userId}|${date}` → 快速狀態 */
  dayStatuses: Map<string, DayStatusType>;
};

const key = (userId: number, date: string) => `${userId}|${date}`;

/** 讀出期間內（含頭尾）判斷填報狀況需要的所有資料；指定 userIds 時只讀這些人。 */
export async function loadFillData(from: string, to: string, userIds?: number[]): Promise<FillData> {
  const daysQuery =
    userIds && userIds.length === 1
      ? col(C.days).where("userId", "==", userIds[0]).where("workDate", ">=", from).where("workDate", "<=", to)
      : col(C.days).where("workDate", ">=", from).where("workDate", "<=", to);
  const [exceptions, leaveRows, dayRows] = await Promise.all([
    getCalendarExceptions(from, to),
    leavesOverlapping(from, to),
    daysQuery.get().then((snap) => rows<DayDoc>(snap)),
  ]);
  const wanted = userIds ? new Set(userIds) : null;

  const leaves = new Map<number, { startDate: string; endDate: string }[]>();
  for (const leave of leaveRows) {
    if (wanted && !wanted.has(leave.userId)) continue;
    leaves.set(leave.userId, [...(leaves.get(leave.userId) ?? []), { startDate: leave.startDate, endDate: leave.endDate }]);
  }
  const entryCounts = new Map<string, number>();
  const dayStatuses = new Map<string, DayStatusType>();
  for (const day of dayRows) {
    if (wanted && !wanted.has(day.userId)) continue;
    if (day.entryCount > 0) entryCounts.set(key(day.userId, day.workDate), day.entryCount);
    if (day.status) dayStatuses.set(key(day.userId, day.workDate), day.status);
  }
  return { from, to, exceptions, leaves, entryCounts, dayStatuses };
}

export function isWorkdayIn(data: FillData, date: string): boolean {
  return isWorkdayWith(data.exceptions, date);
}

export function onLeaveIn(data: FillData, userId: number, date: string): boolean {
  return (data.leaves.get(userId) ?? []).some((leave) => leave.startDate <= date && date <= leave.endDate);
}

export function requirementIn(data: FillData, user: StaffUser, date: string): FillRequirement {
  return evaluateFillRequirement({
    roles: user.roles,
    status: user.status,
    activatedAt: user.activatedAt,
    date,
    workday: isWorkdayIn(data, date),
    onLeave: onLeaveIn(data, user.id, date),
  });
}

/** 已填報：當天有成果，或選了例行事務／外出出差（AC-4.5）。 */
export function isFilledIn(data: FillData, userId: number, date: string): boolean {
  return (data.entryCounts.get(key(userId, date)) ?? 0) > 0 || data.dayStatuses.has(key(userId, date));
}

export function dayStatusIn(data: FillData, userId: number, date: string): DayStatusType | undefined {
  return data.dayStatuses.get(key(userId, date));
}

/** 所有同仁（含停用者）。 */
export async function listStaffUsers(options: { activeOnly?: boolean } = {}): Promise<StaffUser[]> {
  return (await listUsers())
    .filter((user) => user.roles.includes(Role.staff) && (!options.activeOnly || user.status === UserStatus.active))
    .map((user) => ({
      id: user.id,
      name: user.name,
      email: user.email,
      unit: user.unit,
      status: user.status,
      activatedAt: user.activatedAt,
      roles: user.roles,
    }));
}

/** 往回找連續未填天數時最多看幾天 */
export const STREAK_LOOKBACK_DAYS = 120;
/** 總集合信中另外標註的連續未填天數（AC-6.1：3 個工作日以上） */
export const STREAK_ALERT_DAYS = 3;

/**
 * 截至 asOf（含）的連續未填工作日數（AC-6.2）：
 * 非工作日與請假日跳過，不計入也不中斷；遇到已填報的應填日或帳號啟用前的日子就停止。
 * data 需涵蓋 asOf 往前 STREAK_LOOKBACK_DAYS 天。
 */
export function consecutiveMissed(data: FillData, user: StaffUser, asOf: string): number {
  let count = 0;
  for (let date = asOf, i = 0; i < STREAK_LOOKBACK_DAYS && date >= data.from; date = addDays(date, -1), i++) {
    const requirement = requirementIn(data, user, date);
    if (!requirement.required) {
      if (requirement.reason === "not_workday" || requirement.reason === "on_leave") continue;
      break;
    }
    if (isFilledIn(data, user.id, date)) break;
    count++;
  }
  return count;
}

/**
 * 「目前」連續未填天數（同仁填報狀況表，AC-12.3）：
 * 今天尚未結束，今天沒填不算；今天已填則為 0。其餘與總集合信的算法相同。
 */
export function currentMissedStreak(data: FillData, user: StaffUser, today: string): number {
  if (isFilledIn(data, user.id, today) && requirementIn(data, user, today).required) return 0;
  return consecutiveMissed(data, user, addDays(today, -1));
}
