/**
 * 工作日行事曆（FR-3）。
 * 預設週一至週五為工作日；管理員可逐日設定「放假」（平日不上班）或「補班」（週末上班）。
 * 催填、總集合、週亮點、指標等功能都用這裡的判斷，不要各自計算。
 */
import { C, col, data, db, rows } from "@/lib/db";
import { CalendarDayType } from "@/lib/enums";
import type { CalendarExceptionDoc } from "@/lib/models";
import { changedFields, writeAudit } from "@/lib/audit";
import { addDays, dayOfWeek, formatDateLabel, isValidDateString, now } from "@/lib/time";

export { CalendarDayType };

export const DAY_TYPE_LABELS: Record<CalendarDayType, string> = {
  holiday: "放假",
  workday: "補班",
};

export type CalendarExceptionMap = Map<string, { type: CalendarDayType; note: string }>;

/** 不考慮例外時，是否為工作日（週一至週五）。 */
export function isDefaultWorkday(date: string): boolean {
  const day = dayOfWeek(date);
  return day >= 1 && day <= 5;
}

/** 依已讀出的例外判斷（批次計算用，避免逐日查資料庫）。 */
export function isWorkdayWith(exceptions: CalendarExceptionMap, date: string): boolean {
  const exception = exceptions.get(date);
  if (exception) return exception.type === CalendarDayType.workday;
  return isDefaultWorkday(date);
}

/** 讀出某段期間（含頭尾）的所有例外。文件 id 即日期字串，以 id 範圍查詢。 */
export async function getCalendarExceptions(from: string, to: string): Promise<CalendarExceptionMap> {
  const docs = rows<CalendarExceptionDoc>(
    await col(C.calendar).where("date", ">=", from).where("date", "<=", to).orderBy("date").get(),
  );
  return new Map(docs.map((row) => [row.date, { type: row.type, note: row.note }]));
}

/** 某日是否為工作日。 */
export async function isWorkday(date: string): Promise<boolean> {
  return isWorkdayWith(await getCalendarExceptions(date, date), date);
}

/** 某段期間（含頭尾）的所有工作日，由早到晚。 */
export async function listWorkdays(from: string, to: string): Promise<string[]> {
  const exceptions = await getCalendarExceptions(from, to);
  const days: string[] = [];
  for (let date = from; date <= to; date = addDays(date, 1)) {
    if (isWorkdayWith(exceptions, date)) days.push(date);
  }
  return days;
}

/** 某日之前的 count 個工作日（不含該日），由近到遠。最多往前找 90 天。 */
export async function previousWorkdays(date: string, count: number): Promise<string[]> {
  const exceptions = await getCalendarExceptions(addDays(date, -90), addDays(date, -1));
  const days: string[] = [];
  for (let d = addDays(date, -1), i = 0; days.length < count && i < 90; d = addDays(d, -1), i++) {
    if (isWorkdayWith(exceptions, d)) days.push(d);
  }
  return days;
}

// ───── 管理員設定例外 ─────

export type CalendarDayInput = { date: string; type: string; note: string };
export type CalendarErrors = Partial<Record<keyof CalendarDayInput, string>>;
export type CalendarResult = { ok: true } | { ok: false; errors: CalendarErrors };

const MAX_NOTE = 30;
const dayRef = (date: string) => col(C.calendar).doc(date);

export function cleanCalendarInput(raw: { date?: unknown; type?: unknown; note?: unknown }): CalendarDayInput {
  const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
  return { date: text(raw.date), type: text(raw.type), note: text(raw.note) };
}

export function validateCalendarInput(input: CalendarDayInput): CalendarErrors {
  const errors: CalendarErrors = {};
  if (!input.date) errors.date = "請選擇日期";
  else if (!isValidDateString(input.date)) errors.date = "日期格式不正確";

  if (input.type !== CalendarDayType.holiday && input.type !== CalendarDayType.workday) {
    errors.type = "請選擇放假或補班";
  } else if (!errors.date) {
    const weekday = isDefaultWorkday(input.date);
    if (input.type === CalendarDayType.holiday && !weekday) errors.type = "週末本來就不是工作日，不需設為放假";
    if (input.type === CalendarDayType.workday && weekday) errors.type = "平日本來就是工作日，不需設為補班";
  }

  if (input.note.length > MAX_NOTE) errors.note = `說明不可超過 ${MAX_NOTE} 字`;
  return errors;
}

/** 設定某日為放假或補班；已有設定時更新說明（AC-3.1、AC-3.2）。 */
export async function setCalendarDay(actorId: number, input: CalendarDayInput): Promise<CalendarResult> {
  const errors = validateCalendarInput(input);
  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const type = input.type as CalendarDayType;
  const after = { type, note: input.note };
  await db().runTransaction(async (tx) => {
    const existing = data<CalendarExceptionDoc>(await tx.get(dayRef(input.date)));
    const current = now();
    if (existing) {
      const changes = changedFields({ type: existing.type, note: existing.note }, after);
      if (!changes) return;
      tx.update(dayRef(input.date), { ...after, updatedAt: current });
      writeAudit(tx, { actorId, entity: "calendar", entityId: input.date, targetLabel: formatDateLabel(input.date), action: "update", ...changes });
      return;
    }
    const doc: CalendarExceptionDoc = { date: input.date, ...after, createdAt: current, updatedAt: current };
    tx.create(dayRef(input.date), doc);
    writeAudit(tx, { actorId, entity: "calendar", entityId: input.date, targetLabel: formatDateLabel(input.date), action: "create", after });
  });
  return { ok: true };
}

/** 取消某日的例外，恢復預設。 */
export async function clearCalendarDay(
  actorId: number,
  date: string,
): Promise<{ ok: true } | { ok: false; message: string }> {
  if (!isValidDateString(date)) return { ok: false, message: "這一天沒有特別設定" };
  return db().runTransaction(async (tx) => {
    const existing = data<CalendarExceptionDoc>(await tx.get(dayRef(date)));
    if (!existing) return { ok: false as const, message: "這一天沒有特別設定" };
    tx.delete(dayRef(date));
    writeAudit(tx, {
      actorId,
      entity: "calendar",
      entityId: date,
      targetLabel: formatDateLabel(date),
      action: "delete",
      before: { type: existing.type, note: existing.note },
    });
    return { ok: true as const };
  });
}
