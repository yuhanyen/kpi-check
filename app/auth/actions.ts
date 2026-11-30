"use server";

import { redirect } from "next/navigation";
import {
  consumeLoginToken,
  LOGIN_LINK_SENT_MESSAGE,
  requestLoginLink,
  resendFromToken,
} from "@/lib/auth/login";
import { createSession, destroySession } from "@/lib/auth/session";

export type LoginFormState = {
  email?: string;
  error?: string;
  message?: string;
};

/** 申請登入連結（AC-1.1、AC-1.2） */
export async function requestLoginLinkAction(
  _prev: LoginFormState,
  formData: FormData,
): Promise<LoginFormState> {
  const email = String(formData.get("email") ?? "");
  const result = await requestLoginLink(email);
  if (!result.ok) return { email, error: result.error };
  return { email, message: LOGIN_LINK_SENT_MESSAGE };
}

/** 在確認登入頁按下「登入」：消耗 token、建立登入狀態（AC-1.1、AC-1.6） */
export async function completeLoginAction(token: string): Promise<void> {
  const userId = await consumeLoginToken(token);
  if (!userId) {
    // 連結剛好在這段時間失效或已被使用，回到確認頁顯示「連結已失效」
    redirect(`/auth/verify?token=${encodeURIComponent(token)}`);
  }
  await createSession(userId);
  redirect("/");
}

export type ResendState = { message?: string };

/** 用失效的連結重新寄送（AC-1.3） */
export async function resendLoginLinkAction(token: string): Promise<ResendState> {
  await resendFromToken(token);
  return { message: LOGIN_LINK_SENT_MESSAGE };
}

/** 登出（AC-1.6） */
export async function logoutAction(): Promise<void> {
  await destroySession();
  redirect("/login");
}
