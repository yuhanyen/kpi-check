/**
 * 每日填報的欄位規則與即時提示（FR-4）。不含資料庫存取，畫面元件與伺服器端共用。
 */

/** 同一天最多幾筆成果（AC-4.1） */
export const MAX_ENTRIES_PER_DAY = 3;
/** 工作內容上限字數（AC-4.2） */
export const MAX_CONTENT_LENGTH = 200;
/** 少於這個字數時提示「再多寫一點」（AC-4.4） */
export const SHORT_CONTENT_LENGTH = 10;
/** 自行填寫的單位上限字數（與單位清單相同） */
export const MAX_UNIT_LENGTH = 10;
/** 可補填或修改「今天及前幾個工作日」（AC-4.6） */
export const EDITABLE_PAST_WORKDAYS = 2;
/** 單位下拉選單中「其他（自行填寫）」的值 */
export const OTHER_UNIT = "__other__";

export const HINTS = {
  noQuant: "有可以量化的結果嗎？例如件數、人次、金額",
  short: "再多寫一點，主管比較能了解成果",
  vague: "這筆看不出成果，要不要補上具體進度？",
} as const;

export type EntryHint = keyof typeof HINTS;

/** 字數：以字元計算（中文、英文、表情符號都算 1 字）。 */
export function textLength(value: string): number {
  return Array.from(value).length;
}

/**
 * 即時提示（只提示、不阻擋送出，AC-4.4）。工作內容還沒輸入時不提示。
 */
export function entryHints(content: string, quantValue: string, vagueTerms: readonly string[]): EntryHint[] {
  const text = content.trim();
  if (!text) return [];
  const hints: EntryHint[] = [];
  if (!quantValue.trim()) hints.push("noQuant");
  if (textLength(text) < SHORT_CONTENT_LENGTH) hints.push("short");
  if (vagueTerms.some((term) => term && text.includes(term))) hints.push("vague");
  return hints;
}

export type EntryInput = {
  content: string;
  quantValue: string;
  /** 單位下拉選單的值；OTHER_UNIT 表示自行填寫 */
  unitChoice: string;
  customUnit: string;
  recommended: boolean;
};

export type EntryField = "content" | "quantValue" | "unit";
export type EntryErrors = Partial<Record<EntryField | "form", string>>;

/** 整理後要存進資料庫的值 */
export type EntryValues = {
  content: string;
  quantValue: number | null;
  quantUnit: string | null;
  recommended: boolean;
};

const NUMBER_PATTERN = /^-?\d{1,12}(\.\d{1,4})?$/;

export function cleanEntryInput(raw: {
  content?: unknown;
  quantValue?: unknown;
  unitChoice?: unknown;
  customUnit?: unknown;
  recommended?: unknown;
}): EntryInput {
  const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
  return {
    content: text(raw.content),
    quantValue: text(raw.quantValue),
    unitChoice: text(raw.unitChoice),
    customUnit: text(raw.customUnit),
    recommended: raw.recommended === "on" || raw.recommended === "true" || raw.recommended === true,
  };
}

/**
 * 新增表單一次可填多件成果：第 1 件的欄位名稱不加後綴（content、quantValue…），
 * 第 2、3 件加上 2、3（content2、content3…）。
 */
export const ENTRY_SLOT_SUFFIXES = ["", "2", "3"] as const;

export const EMPTY_ENTRY_INPUT: EntryInput = { content: "", quantValue: "", unitChoice: "", customUnit: "", recommended: false };

/** 這一件完全沒填（留白的格子送出時略過）。只勾了「推薦為亮點」也算沒填。 */
export function isBlankEntryInput(input: EntryInput): boolean {
  return !input.content && !input.quantValue && !input.unitChoice && !input.customUnit;
}

/** 欄位檢查（AC-4.2、AC-4.3）。通過時 errors 為空物件。 */
export function validateEntryInput(input: EntryInput): { errors: EntryErrors; values?: EntryValues } {
  const errors: EntryErrors = {};

  const length = textLength(input.content);
  if (!input.content) errors.content = "請填寫工作內容";
  else if (length > MAX_CONTENT_LENGTH) errors.content = `工作內容不可超過 ${MAX_CONTENT_LENGTH} 字（目前 ${length} 字）`;

  const unit = input.unitChoice === OTHER_UNIT ? input.customUnit : input.unitChoice;
  const hasValue = input.quantValue !== "";
  const hasUnit = unit !== "";

  if (hasValue && !NUMBER_PATTERN.test(input.quantValue)) {
    errors.quantValue = "數值請填數字，例如 3 或 1.5";
  } else if (!hasValue && (hasUnit || input.unitChoice === OTHER_UNIT)) {
    errors.quantValue = "選了單位，請一併填寫數值";
  }

  if (hasValue && !hasUnit) {
    errors.unit = input.unitChoice === OTHER_UNIT ? "請填寫單位" : "填了數值，請一併選擇單位";
  } else if (textLength(unit) > MAX_UNIT_LENGTH) {
    errors.unit = `單位不可超過 ${MAX_UNIT_LENGTH} 字`;
  }

  if (Object.keys(errors).length > 0) return { errors };
  return {
    errors,
    values: {
      content: input.content,
      quantValue: hasValue ? Number(input.quantValue) : null,
      quantUnit: hasValue ? unit : null,
      recommended: input.recommended,
    },
  };
}

/** 顯示用的量化文字，例如「3 場」。 */
export function formatQuant(value: number | null, unit: string | null): string {
  if (value === null || unit === null) return "";
  return `${formatNumber(value)} ${unit}`;
}

/** 數字顯示：去掉浮點誤差，最多 4 位小數。 */
export function formatNumber(value: number): string {
  return String(Math.round(value * 10_000) / 10_000);
}

export const DAY_STATUS_LABELS = {
  routine: "今日以例行事務為主",
  out: "外出／出差",
} as const;
