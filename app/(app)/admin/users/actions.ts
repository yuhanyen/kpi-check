"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { UserStatus } from "@/generated/prisma/enums";
import { requireRole } from "@/lib/auth/guard";
import { Role } from "@/lib/auth/roles";
import { sendMail } from "@/lib/mail/send";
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
  const actor = await requireRole(Role.admin);

  const input = readUserForm(formData);
  const result = await createUser(input, actor.id);
  if (!result.ok) return { errors: result.errors, message: result.message, values: input };

  if (formData.get("sendWelcome") === "on") {
    try {
      await sendMail(welcomeMail({ to: input.email, name: input.name }));
    } catch (error) {
      // 寄信失敗不影響人員建立；寄信紀錄與重試在 task.md T6-1 加上
      console.error("歡迎信寄送失敗", error);
    }
  }
  redirect("/admin/users");
}

/** 編輯人員（AC-2.3、AC-2.6） */
export async function updateUserAction(
  userId: number,
  _prev: UserFormState,
  formData: FormData,
): Promise<UserFormState> {
  const actor = await requireRole(Role.admin);

  const input = readUserForm(formData);
  const result = await updateUser(userId, input, actor.id);
  if (!result.ok) return { errors: result.errors, message: result.message, values: input };
  refresh();
  return { saved: true, message: "已儲存", values: input };
}

export type StatusFormState = { error?: string };

/** 停用或重新啟用（AC-2.4～2.6） */
export async function setUserStatusAction(userId: number, status: string): Promise<StatusFormState> {
  const actor = await requireRole(Role.admin);

  if (status !== UserStatus.active && status !== UserStatus.disabled) {
    return { error: "狀態不正確" };
  }
  const result = await setUserStatus(userId, status, actor.id);
  if (!result.ok) return { error: result.message };
  redirect(`/admin/users/${userId}`);
}
