/**
 * 系統設定的型別、預設值與欄位說明（不含資料庫存取，畫面元件也可以引用）。
 * 預設值依 spec.md 第 9 節 Q-8、Q-6 與附錄 B。
 */

export type AppSettings = {
  reminderTime: string;
  digestTime: string;
  feedbackTime: string;
  highlightTime: string;
  showScoreToStaff: boolean;
  /** AI 初評開關（FR-13、AC-11.8） */
  aiEnabled: boolean;
};

export const SETTING_DEFAULTS: AppSettings = {
  reminderTime: "16:30",
  digestTime: "09:00",
  feedbackTime: "17:30",
  highlightTime: "16:00",
  showScoreToStaff: false,
  aiEnabled: true,
};

export type MailTimeKey = "reminderTime" | "digestTime" | "feedbackTime" | "highlightTime";

export const MAIL_TIME_FIELDS: { key: MailTimeKey; label: string; hint: string }[] = [
  { key: "reminderTime", label: "催填信", hint: "每個工作日寄給當天尚未填報的同仁" },
  { key: "digestTime", label: "主管總集合信", hint: "每個工作日寄給所有主管與經營者" },
  { key: "feedbackTime", label: "回饋彙整信", hint: "有新回應時寄給同仁" },
  { key: "highlightTime", label: "週亮點信", hint: "每週最後一個工作日寄給全體" },
];

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

/** 24 小時制 HH:MM（AC-13.2）。 */
export function isValidTime(value: string): boolean {
  return TIME_PATTERN.test(value);
}

/** unit＝填報的量化單位、vague_term＝空泛用語、title＝人員的職稱 */
export type ListKind = "unit" | "vague_term" | "title";
export type ListItem = { id: number; label: string };

export const DEFAULT_UNITS = ["件", "場", "人次", "份", "萬元", "%", "小時"];
export const DEFAULT_VAGUE_TERMS = ["持續辦理", "研議中", "配合辦理", "處理中", "進行中", "持續追蹤", "相關業務"];

export const LIST_CONFIG: Record<ListKind, { name: string; itemName: string; maxLength: number }> = {
  unit: { name: "單位清單", itemName: "單位", maxLength: 10 },
  vague_term: { name: "空泛用語清單", itemName: "用語", maxLength: 20 },
  title: { name: "職稱清單", itemName: "職稱", maxLength: 50 },
};
