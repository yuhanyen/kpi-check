/**
 * 依 .env 的 AI_PROVIDER 選擇 AI 供應商（spec.md 第 7 節：供應商可在設定中切換，不寫死在程式中）。
 * - mock：模擬模式，不需金鑰
 * - gemini：Google Gemini，需要 AI_API_KEY；模型由 AI_MODEL 指定
 */
import { geminiProvider } from "@/lib/ai/gemini";
import { mockProvider } from "@/lib/ai/mock";
import type { AiProvider } from "@/lib/ai/types";

let override: AiProvider | null = null;

/** 只給測試使用：替換 AI 供應商。傳 null 還原。 */
export function setAiProviderForTest(provider: AiProvider | null): void {
  override = provider;
}

export function getAiProvider(): AiProvider {
  if (override) return override;
  const name = (process.env.AI_PROVIDER ?? "mock").trim() || "mock";
  if (name === "mock") return mockProvider;
  if (name === "gemini") {
    const apiKey = process.env.AI_API_KEY?.trim();
    if (!apiKey) throw new Error("缺少 AI_API_KEY 設定，請參考 .env.example");
    return geminiProvider({ apiKey, model: process.env.AI_MODEL?.trim() });
  }
  throw new Error(`AI_PROVIDER 設定錯誤：「${name}」，只能是 mock 或 gemini`);
}
