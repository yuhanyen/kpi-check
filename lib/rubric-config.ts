/**
 * 評分標準的型別與預設內容（spec.md 附錄 A）。不含資料庫存取，畫面元件也可以引用。
 */

export type RubricLevel = { score: number; meaning: string; example: string };

/** 由高到低：5 分到 1 分 */
export const RUBRIC_SCORES = [5, 4, 3, 2, 1] as const;

export const DEFAULT_RUBRIC: RubricLevel[] = [
  { score: 5, meaning: "成果明確、有量化，且影響超出日常（超前目標、外部肯定、跨單位成果）", example: "「完成跨 3 單位資料整合，提前 2 週上線」" },
  { score: 4, meaning: "成果明確，有量化或具體產出", example: "「辦理說明會 3 場，共 120 人次」" },
  { score: 3, meaning: "完成必要的工作，內容具體但產出有限", example: "「完成採購規格書初稿，送簽核」" },
  { score: 2, meaning: "看得出在做什麼，但沒有產出或結果", example: "「與廠商討論規格」" },
  { score: 1, meaning: "內容空泛，無法判斷做了什麼", example: "「持續辦理相關業務」" },
];

export const MAX_RUBRIC_TEXT = 100;
