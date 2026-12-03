/**
 * 系統中使用的列舉值（資料庫為 Firestore，資料以字串保存）。
 * 用法與一般列舉相同：`Role.staff` 為值，`Role` 也是型別。
 */

function values<const T extends string>(...items: T[]): { readonly [K in T]: K } {
  return Object.fromEntries(items.map((item) => [item, item])) as { readonly [K in T]: K };
}

export const Role = values("staff", "manager", "admin", "owner");
export type Role = (typeof Role)[keyof typeof Role];

export const UserStatus = values("active", "disabled");
export type UserStatus = (typeof UserStatus)[keyof typeof UserStatus];

export const TokenPurpose = values("login", "fill", "action");
export type TokenPurpose = (typeof TokenPurpose)[keyof typeof TokenPurpose];

/** 行事曆例外：holiday＝放假（平日不上班）、workday＝補班（週末上班） */
export const CalendarDayType = values("holiday", "workday");
export type CalendarDayType = (typeof CalendarDayType)[keyof typeof CalendarDayType];

/** 快速狀態：routine＝今日以例行事務為主、out＝外出／出差 */
export const DayStatusType = values("routine", "out");
export type DayStatusType = (typeof DayStatusType)[keyof typeof DayStatusType];

export const ReactionType = values("like", "star", "comment");
export type ReactionType = (typeof ReactionType)[keyof typeof ReactionType];

/** 分數來源：manual＝主管自評、ai_accept＝採用 AI 建議 */
export const ScoreSource = values("manual", "ai_accept");
export type ScoreSource = (typeof ScoreSource)[keyof typeof ScoreSource];

export const AiStatus = values("pending", "running", "done", "failed");
export type AiStatus = (typeof AiStatus)[keyof typeof AiStatus];

export const EmailStatus = values("pending", "sent", "retrying", "failed", "skipped");
export type EmailStatus = (typeof EmailStatus)[keyof typeof EmailStatus];
