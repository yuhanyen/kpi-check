"use server";

import { redirect } from "next/navigation";
import {
  LOGIN_LINK_SENT_MESSAGE,
  requestLoginLink,
  resendFromToken,
  setPasswordWithToken,
} from "@/lib/auth/login";
import { loginWithPassword } from "@/lib/auth/password";
import { createSession, destroySession } from "@/lib/auth/session";

export type LoginFormState = {
  email?: string;
  error?: string;
};

/** 以 Email 與密碼登入（AC-1.1、AC-1.6） */
export async function loginAction(_prev: LoginFormState, formData: FormData): Promise<LoginFormState> {
  const email = String(formData.get("email") ?? "");
  const password = String(formData.get("password") ?? "");
  const result = await loginWithPassword(email, password);
  if (!result.ok) return { email, error: result.error };
  await createSession(result.userId);
  redirect("/");
}

export type RequestLinkState = {
  email?: string;
  error?: string;
  message?: string;
};

/** 申請設定密碼的連結：第一次使用或忘記密碼（AC-1.2） */
export async function requestLoginLinkAction(
  _prev: RequestLinkState,
  formData: FormData,
): Promise<RequestLinkState> {
  const email = String(formData.get("email") ?? "");
  const result = await requestLoginLink(email);
  if (!result.ok) return { email, error: result.error };
  return { email, message: LOGIN_LINK_SENT_MESSAGE };
}

export type SetPasswordState = { error?: string };

/** 在設定密碼頁送出新密碼：消耗 token、儲存密碼並登入（AC-1.2、AC-1.7） */
export async function setPasswordAction(
  token: string,
  _prev: SetPasswordState,
  formData: FormData,
): Promise<SetPasswordState> {
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirm") ?? "");
  if (password !== confirm) return { error: "兩次輸入的密碼不一致" };

  const result = await setPasswordWithToken(token, password);
  if (!result.ok) {
    if (result.error) return { error: result.error };
    // 連結剛好在這段時間失效或已被使用，回到同一頁顯示「連結已失效」
    redirect(`/auth/verify?token=${encodeURIComponent(token)}`);
  }
  await createSession(result.userId);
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
