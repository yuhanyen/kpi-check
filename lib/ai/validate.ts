/**
 * 檢查 AI 回傳的格式（AC-11.7）。不合格就視為失敗，不寫入任何值。
 */
import { AI_REASON_MAX, isAiFlag, type AiFlag, type AiResult } from "@/lib/ai/types";

export type ParseResult = { ok: true; result: AiResult } | { ok: false; error: string };

export function parseAiResult(raw: unknown): ParseResult {
  let value = raw;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return { ok: false, error: "回傳內容不是 JSON" };
    }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ok: false, error: "回傳格式不正確" };
  }
  const data = value as Record<string, unknown>;

  const { score, reason, isCandidate, flags } = data;
  if (typeof score !== "number" || !Number.isInteger(score) || score < 1 || score > 5) {
    return { ok: false, error: "建議分數不在 1–5 之間" };
  }
  if (typeof reason !== "string" || !reason.trim()) return { ok: false, error: "缺少理由" };
  if (Array.from(reason.trim()).length > AI_REASON_MAX) {
    return { ok: false, error: `理由超過 ${AI_REASON_MAX} 字` };
  }
  if (typeof isCandidate !== "boolean") return { ok: false, error: "缺少亮點候選欄位" };
  if (!Array.isArray(flags) || !flags.every(isAiFlag)) return { ok: false, error: "問題標記格式不正確" };

  return {
    ok: true,
    result: {
      score,
      reason: reason.trim(),
      isCandidate,
      flags: [...new Set(flags as AiFlag[])],
    },
  };
}
