/**
 * 時間與時區工具。
 * 系統一律以台灣時間判斷「今天」與工作日（spec.md 第 7 節）。
 * 所有取得「現在時間」的地方都要呼叫 now()，不要直接 new Date()，
 * 這樣測試與「指定日期執行」指令才能替換時鐘。
 */

export const TIME_ZONE = "Asia/Taipei";

const systemClock = () => new Date();
let clock: () => Date = systemClock;

/** 取得現在時間（可被測試或指令替換）。 */
export function now(): Date {
  return clock();
}

/** 替換時鐘，只給測試與 CLI 指令使用。 */
export function setClock(fn: () => Date): void {
  clock = fn;
}

/** 還原為系統時鐘。 */
export function resetClock(): void {
  clock = systemClock;
}

function taipeiParts(date: Date, options: Intl.DateTimeFormatOptions) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: TIME_ZONE,
    hourCycle: "h23",
    ...options,
  }).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? "";
  return get;
}

/** 回傳台灣日期字串，格式 YYYY-MM-DD。 */
export function toTaipeiDateString(date: Date): string {
  const get = taipeiParts(date, { year: "numeric", month: "2-digit", day: "2-digit" });
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** 台灣的今天，YYYY-MM-DD。 */
export function todayInTaipei(): string {
  return toTaipeiDateString(now());
}

/** 台灣時間的時分，格式 HH:MM（排程判斷用）。 */
export function toTaipeiTimeString(date: Date): string {
  const get = taipeiParts(date, { hour: "2-digit", minute: "2-digit" });
  return `${get("hour")}:${get("minute")}`;
}

/** 台灣日期＋時分轉成時間點，例如 taipeiDateTime("2026-12-02", "16:30")。 */
export function taipeiDateTime(date: string, time: string): Date {
  return new Date(`${date}T${time}:00+08:00`);
}

/** 台灣某日的最後一刻（23:59:59.999）。 */
export function endOfTaipeiDay(date: string): Date {
  return new Date(`${date}T23:59:59.999+08:00`);
}

// ───── 台灣日期字串（YYYY-MM-DD）的計算 ─────
// 日期字串不帶時區，計算時一律當成 UTC 午夜，避免受伺服器時區影響。

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function parseDate(date: string): Date {
  return new Date(`${date}T00:00:00Z`);
}

function formatDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** 是否為存在的日期，格式 YYYY-MM-DD（例如 2026-02-30 不合法）。 */
export function isValidDateString(value: string): boolean {
  if (!DATE_PATTERN.test(value)) return false;
  const date = parseDate(value);
  return !Number.isNaN(date.getTime()) && formatDate(date) === value;
}

/** 日期加減天數。 */
export function addDays(date: string, days: number): string {
  const d = parseDate(date);
  d.setUTCDate(d.getUTCDate() + days);
  return formatDate(d);
}

/** 星期幾：0 = 週日 … 6 = 週六。 */
export function dayOfWeek(date: string): number {
  return parseDate(date).getUTCDay();
}

/** 兩個日期相差幾天（to − from）。 */
export function daysBetween(from: string, to: string): number {
  return Math.round((parseDate(to).getTime() - parseDate(from).getTime()) / 86_400_000);
}

const MONTH_PATTERN = /^(\d{4})-(0[1-9]|1[0-2])$/;

/** 是否為 YYYY-MM 格式的月份。 */
export function isValidMonthString(value: string): boolean {
  return MONTH_PATTERN.test(value);
}

/** 月份加減，例如 addMonths("2026-12", 1) → "2027-01"。 */
export function addMonths(month: string, months: number): string {
  const d = parseDate(`${month}-01`);
  d.setUTCMonth(d.getUTCMonth() + months);
  return formatDate(d).slice(0, 7);
}

/** 某月的最後一天，YYYY-MM-DD。 */
export function lastDayOfMonth(month: string): string {
  return addDays(`${addMonths(month, 1)}-01`, -1);
}

/** 某日所在週的週一（週一至週日為一週）。 */
export function startOfWeek(date: string): string {
  return addDays(date, -((dayOfWeek(date) + 6) % 7));
}

export type DatePreset = { key: "today" | "week" | "month" | "year"; label: string; from: string; to: string };

/** 日期區間的快捷選項：今天、本週（週一起）、本月、今年，結束日都是今天。 */
export function datePresets(today = todayInTaipei()): DatePreset[] {
  return [
    { key: "today", label: "今天", from: today, to: today },
    { key: "week", label: "本週", from: startOfWeek(today), to: today },
    { key: "month", label: "本月", from: `${today.slice(0, 7)}-01`, to: today },
    { key: "year", label: "今年", from: `${today.slice(0, 4)}-01-01`, to: today },
  ];
}

/** 從 from 起算一年的最後一天，例如 2026-01-01 → 2026-12-31（查詢區間上限，AC-10.5）。 */
export function oneYearLater(from: string): string {
  const [y, m, d] = from.split("-").map(Number);
  // 2/29 往後一年不存在時，以 3/1 的前一天計
  const target = new Date(Date.UTC(y + 1, m - 1, d));
  if (target.getUTCMonth() !== m - 1) target.setUTCDate(0);
  else target.setUTCDate(target.getUTCDate() - 1);
  return formatDate(target);
}

export const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];

/** 顯示用，例如「2026/12/02（三）」。 */
export function formatDateLabel(date: string): string {
  return `${date.replaceAll("-", "/")}（${WEEKDAYS[dayOfWeek(date)]}）`;
}

/** 顯示用，例如「2026/11/24（二）20:30」。 */
export function formatTaipeiDateTime(date: Date): string {
  const get = taipeiParts(date, {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
  });
  const weekdayIndex = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday"));
  return `${get("year")}/${get("month")}/${get("day")}（${WEEKDAYS[weekdayIndex]}）${get("hour")}:${get("minute")}`;
}
