/**
 * Google Gemini（spec.md Q-2：使用 Gemini）。透過 generateContent REST API 呼叫，金鑰放在 .env 的 AI_API_KEY。
 * 要求模型依 RESPONSE_SCHEMA 輸出 JSON；回傳值仍由 parseAiResult 再檢查一次（AC-11.7）。
 */
import { buildUserPrompt, RESPONSE_SCHEMA, SYSTEM_PROMPT } from "@/lib/ai/prompt";
import type { AiProvider, AiRequest } from "@/lib/ai/types";

export const DEFAULT_GEMINI_MODEL = "gemini-3.6-flash";
const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";

export function buildGeminiBody(request: AiRequest) {
  return {
    systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
    contents: [{ role: "user", parts: [{ text: buildUserPrompt(request) }] }],
    generationConfig: {
      temperature: 0,
      responseMimeType: "application/json",
      responseSchema: RESPONSE_SCHEMA,
    },
  };
}

type GeminiResponse = {
  candidates?: { content?: { parts?: { text?: string }[] } }[];
};

export function geminiProvider(options: {
  apiKey: string;
  model?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}): AiProvider {
  const model = options.model || DEFAULT_GEMINI_MODEL;
  const timeoutMs = options.timeoutMs ?? 30_000;
  const fetchImpl = options.fetchImpl ?? fetch;

  return {
    name: `gemini:${model}`,
    async evaluate(request) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await fetchImpl(`${ENDPOINT}/${encodeURIComponent(model)}:generateContent`, {
          method: "POST",
          headers: { "content-type": "application/json", "x-goog-api-key": options.apiKey },
          body: JSON.stringify(buildGeminiBody(request)),
          signal: controller.signal,
        });
        // 錯誤訊息只記狀態碼，不記回應內容，避免把資料寫進紀錄
        if (!response.ok) throw new Error(`Gemini 回應錯誤（HTTP ${response.status}）`);
        const data = (await response.json()) as GeminiResponse;
        const text = data.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("") ?? "";
        if (!text.trim()) throw new Error("Gemini 沒有回傳內容");
        return text;
      } catch (error) {
        if (controller.signal.aborted) throw new Error(`Gemini 逾時（超過 ${timeoutMs / 1000} 秒）`);
        throw error;
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
