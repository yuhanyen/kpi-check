/**
 * 模擬模式 AI（spec.md 第 7 節）：不需金鑰，依簡單規則回傳符合格式的初評，供開發與測試使用。
 *
 * 測試失敗處理用的特殊字（只在模擬模式有效，AC-11.4、AC-11.7）：
 * - 工作內容含「[模擬逾時]」：拋出逾時錯誤
 * - 工作內容含「[模擬格式錯誤]」：回傳分數 9、缺少理由的不合法結果
 */
import { DEFAULT_VAGUE_TERMS } from "@/lib/settings-config";
import type { AiFlag, AiProvider, AiRequest } from "@/lib/ai/types";

export const MOCK_TIMEOUT_MARKER = "[模擬逾時]";
export const MOCK_INVALID_MARKER = "[模擬格式錯誤]";

function normalize(text: string): string {
  return text.replace(/\s+/g, "").toLowerCase();
}

export function mockEvaluate(request: AiRequest): unknown {
  const content = request.content;
  if (content.includes(MOCK_TIMEOUT_MARKER)) throw new Error("AI 服務逾時（模擬）");
  if (content.includes(MOCK_INVALID_MARKER)) return { score: 9, isCandidate: "yes" };

  const flags: AiFlag[] = [];
  const hasQuant = request.quantValue !== null;
  const vague = DEFAULT_VAGUE_TERMS.some((term) => content.includes(term)) && !hasQuant;
  if (vague) flags.push("vague");
  if (hasQuant && request.quantValue! > 1000 && ["場", "件", "份", "小時"].includes(request.quantUnit ?? "")) {
    flags.push("unreasonable_number");
  }
  if (request.recentContents.some((recent) => normalize(recent) === normalize(content))) flags.push("duplicate");

  let score: number;
  let reason: string;
  if (vague) {
    score = 1;
    reason = "內容空泛，無法判斷做了什麼，符合 1 分";
  } else if (Array.from(content).length < 10) {
    score = 2;
    reason = "內容過短，看不出產出或結果，符合 2 分";
  } else if (hasQuant) {
    score = 4;
    reason = `有量化產出（${request.quantValue} ${request.quantUnit}），符合 4 分「成果明確」`;
  } else {
    score = 3;
    reason = "內容具體但沒有量化產出，符合 3 分";
  }
  if (Array.from(reason).length > 50) reason = Array.from(reason).slice(0, 50).join("");

  return { score, reason, isCandidate: score >= 4 && flags.length === 0, flags };
}

export const mockProvider: AiProvider = {
  name: "mock",
  async evaluate(request) {
    return mockEvaluate(request);
  },
};
