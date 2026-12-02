/**
 * AI 初評的型別（FR-11）。不含資料庫存取，畫面元件也可以引用。
 */
import type { RubricLevel } from "@/lib/rubric-config";

export const AI_FLAGS = ["vague", "unreasonable_number", "duplicate"] as const;
export type AiFlag = (typeof AI_FLAGS)[number];

export const AI_FLAG_LABELS: Record<AiFlag, string> = {
  vague: "內容空泛",
  unreasonable_number: "數字可能不合理",
  duplicate: "與近期填報重複",
};

export function isAiFlag(value: unknown): value is AiFlag {
  return typeof value === "string" && (AI_FLAGS as readonly string[]).includes(value);
}

/** 理由上限字數（spec.md 第 6 節） */
export const AI_REASON_MAX = 50;

/**
 * 送給 AI 的資料。只能有 AC-11.5 允許的欄位：
 * 工作內容、量化數值與單位、填報日期、近 5 個工作日的工作內容、評分標準。
 * 不得加入姓名、Email、單位、職稱等可識別個人的資料。
 */
export type AiRequest = {
  workDate: string;
  content: string;
  quantValue: number | null;
  quantUnit: string | null;
  recentContents: string[];
  rubric: RubricLevel[];
};

export type AiResult = {
  score: number;
  reason: string;
  isCandidate: boolean;
  flags: AiFlag[];
};

/** AI 供應商。evaluate 回傳未經檢查的原始輸出，由 parseAiResult 驗證（AC-11.7）。 */
export type AiProvider = {
  name: string;
  evaluate(request: AiRequest): Promise<unknown>;
};
