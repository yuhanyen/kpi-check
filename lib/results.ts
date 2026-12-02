/**
 * 個人成果頁與 CSV 匯出（FR-10）。
 * 同仁只看得到自己的成果；不含 AI 初評（AC-8.6）；分數依設定（AC-8.4）。
 */
import { staffEntriesOn, type StaffEntryView } from "@/lib/entries";
import { formatNumber } from "@/lib/entry-rules";
import { formatDateLabel, isValidDateString, oneYearLater, todayInTaipei } from "@/lib/time";

export type RangeInput = { from: string; to: string };
export type RangeResult = { ok: true; from: string; to: string } | { ok: false; error: string; from: string; to: string };

/** 預設區間：本月 1 日到今天。 */
export function defaultRange(today = todayInTaipei()): RangeInput {
  return { from: `${today.slice(0, 7)}-01`, to: today };
}

/** 檢查查詢區間：日期格式、起訖順序、最長一年（AC-10.5）。 */
export function validateRange(input: RangeInput): RangeResult {
  const { from, to } = input;
  if (!isValidDateString(from) || !isValidDateString(to)) return { ok: false, error: "請選擇開始日與結束日", from, to };
  if (to < from) return { ok: false, error: "結束日不可早於開始日", from, to };
  if (to > oneYearLater(from)) return { ok: false, error: `查詢區間最長一年（${formatDateLabel(from)} 起最晚到 ${formatDateLabel(oneYearLater(from))}）`, from, to };
  return { ok: true, from, to };
}

export type ResultsSummary = {
  entryCount: number;
  starCount: number;
  likeTotal: number;
  /** 依單位分別加總，不同單位不相加（AC-10.2） */
  quantByUnit: { unit: string; total: number }[];
};

export function summarize(entries: StaffEntryView[]): ResultsSummary {
  const byUnit = new Map<string, number>();
  for (const entry of entries) {
    if (entry.quantValue !== null && entry.quantUnit) {
      byUnit.set(entry.quantUnit, (byUnit.get(entry.quantUnit) ?? 0) + entry.quantValue);
    }
  }
  return {
    entryCount: entries.length,
    starCount: entries.filter((e) => e.starred).length,
    likeTotal: entries.reduce((sum, e) => sum + e.likeCount, 0),
    quantByUnit: [...byUnit].map(([unit, total]) => ({ unit, total: Math.round(total * 10_000) / 10_000 })),
  };
}

export async function getResults(userId: number, range: { from: string; to: string }, showScore: boolean) {
  const entries = await staffEntriesOn(userId, range.from, range.to, showScore);
  return { entries, summary: summarize(entries) };
}

// ───── CSV（AC-10.3） ─────

/** 欄位與頁面列表一致；分數只在設定開啟時加入（AC-8.4）。 */
export function csvColumns(showScore: boolean): string[] {
  return ["日期", "工作內容", "數值", "單位", "推薦為亮點", "👍 數", "⭐ 亮點", "主管留言", ...(showScore ? ["分數"] : []), "主管已讀"];
}

/** 防止試算表把文字當成公式執行（CSV 注入）：以 = + - @ 開頭的文字前面加單引號。 */
function safeText(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

function cell(value: string | number): string {
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function resultsCsv(entries: StaffEntryView[], showScore: boolean): string {
  const rows = entries.map((entry) => [
    entry.workDate,
    safeText(entry.content),
    entry.quantValue === null ? "" : formatNumber(entry.quantValue),
    entry.quantUnit ? safeText(entry.quantUnit) : "",
    entry.recommended ? "是" : "",
    entry.likeCount,
    entry.starred ? "⭐" : "",
    safeText(entry.comments.map((c) => `${c.managerName}：${c.text}`).join("\n")),
    ...(showScore ? [entry.score ?? ""] : []),
    entry.read ? "已讀" : "",
  ]);
  const lines = [csvColumns(showScore), ...rows].map((row) => row.map(cell).join(","));
  // UTF-8 BOM：Excel 直接開啟時才會以 UTF-8 解讀，中文不亂碼
  return `﻿${lines.join("\r\n")}\r\n`;
}

export function csvFileName(range: { from: string; to: string }): string {
  return `我的工作成果_${range.from}_${range.to}.csv`;
}
