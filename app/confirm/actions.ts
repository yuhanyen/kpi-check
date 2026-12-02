"use server";

import type { ActionState } from "@/components/action-form";
import { confirmActionToken } from "@/lib/auth/link-tokens";

/** 在確認頁按下「確認」才記錄 👍／⭐（AC-6.4）。連結本身限定主管、成果與動作（AC-6.5）。 */
export async function confirmLinkAction(token: string): Promise<ActionState> {
  const result = await confirmActionToken(token);
  if (!result.ok) return { error: result.message };
  return { message: result.message ?? "已完成" };
}
