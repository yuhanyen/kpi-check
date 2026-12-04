"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { UserStatus } from "@/lib/enums";
import { requireWriteRole } from "@/lib/auth/guard";
import { Role } from "@/lib/auth/roles";
import { adminSetPassword } from "@/lib/auth/login";
import { validatePassword } from "@/lib/auth/password";
import { sendLoggedMail } from "@/lib/mail/send";
import { welcomeMail } from "@/lib/mail/templates";
import {
  cleanUserInput,
  createUser,
  setUserStatus,
  updateUser,
  type FieldErrors,
  type UserInput,
} from "@/lib/users";

export type UserFormState = {
  errors?: FieldErrors;
  message?: string;
  saved?: boolean;
  values?: UserInput;
  /** 新增人員時「初始密碼」欄位的錯誤 */
  passwordError?: string;
};

function readUserForm(formData: FormData): UserInput {
  return cleanUserInput({
    name: formData.get("name"),
    email: formData.get("email"),
    unit: formData.get("unit"),
    title: formData.get("title"),
    roles: formData.getAll("roles"),
  });
}

/** 新增人員（AC-2.1～2.3） */
export async function createUserAction(_prev: UserFormState, formData: FormData): Promise<UserFormState> {
  const actor = await requireWriteRole(Role.admin);

  const input = readUserForm(formData);
  // 初始密碼可以不填（本人之後自己用 Email 連結設定）；有填就先檢查，不合規定時不建立人員（AC-2.10）
  const password = String(formData.get("password") ?? "");
  const passwordError = password ? validatePassword(password) : null;
  if (passwordError) return { passwordError, message: "初始密碼不符合規定，人員尚未建立。", values: input };

  const result = await createUser(input, actor.id);
  if (!result.ok) return { errors: result.errors, message: result.message, values: input };
  if (password) {
    const set = await adminSetPassword(actor.id, result.userId, password);
    if (!set.ok) redirect(`/admin/users/${result.userId}`);
  }

  if (formData.get("sendWelcome") === "on") {
    // 寄送失敗不影響人員建立：記入寄信紀錄，10 分鐘後自動重試（AC-13.7）
    await sendLoggedMail({
      type: "welcome",
      toUserId: result.userId,
      message: welcomeMail({ to: input.email, name: input.name, passwordSet: Boolean(password) }),
    });
  }
  redirect("/admin/users");
}

/** 編輯人員（AC-2.3、AC-2.6） */
export async function updateUserAction(
  userId: number,
  _prev: UserFormState,
  formData: FormData,
): Promise<UserFormState> {
  const actor = await requireWriteRole(Role.admin);

  const input = readUserForm(formData);
  const result = await updateUser(userId, input, actor.id);
  if (!result.ok) return { errors: result.errors, message: result.message, values: input };
  refresh();
  return { saved: true, message: "已儲存", values: input };
}

export type StatusFormState = { error?: string };

/** 停用或重新啟用（AC-2.4～2.6） */
export async function setUserStatusAction(userId: number, status: string): Promise<StatusFormState> {
  const actor = await requireWriteRole(Role.admin);

  if (status !== UserStatus.active && status !== UserStatus.disabled) {
    return { error: "狀態不正確" };
  }
  const result = await setUserStatus(userId, status, actor.id);
  if (!result.ok) return { error: result.message };
  redirect(`/admin/users/${userId}`);
}

export type PasswordFormState = { error?: string; message?: string; savedAt?: number };

/** 替人員設定或重設密碼（AC-2.10） */
export async function setUserPasswordAction(userId: number, _prev: PasswordFormState, formData: FormData): Promise<PasswordFormState> {
  const actor = await requireWriteRole(Role.admin);
  const result = await adminSetPassword(actor.id, userId, String(formData.get("password") ?? ""));
  if (!result.ok) return { error: result.error };
  refresh();
  return { message: actor.id === userId ? "已設定新密碼。" : "已設定新密碼，這位人員在其他裝置的登入已全部登出。請把密碼告訴本人。", savedAt: Date.now() };
}
