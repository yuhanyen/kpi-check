"use server";

import { refresh } from "next/cache";
import { requireWriteRole } from "@/lib/auth/guard";
import { Role } from "@/lib/auth/roles";
import {
  cleanLeaveInput,
  createOwnLeave,
  deleteOwnLeave,
  formatLeaveRange,
  type LeaveDeleteState,
  type LeaveFormState,
} from "@/lib/leaves";

/** 同仁新增自己的請假（AC-3.4） */
export async function createOwnLeaveAction(_prev: LeaveFormState, formData: FormData): Promise<LeaveFormState> {
  const user = await requireWriteRole(Role.staff);

  const input = cleanLeaveInput({ startDate: formData.get("startDate"), endDate: formData.get("endDate") });
  const result = await createOwnLeave(user.id, input);
  if (!result.ok) return { errors: result.errors, values: input };
  refresh();
  return { saved: true, message: `已新增請假：${formatLeaveRange(input)}` };
}

/** 同仁刪除自己的請假（AC-3.5）。只能刪自己的，伺服器端檢查。 */
export async function deleteOwnLeaveAction(_prev: LeaveDeleteState, formData: FormData): Promise<LeaveDeleteState> {
  const user = await requireWriteRole(Role.staff);

  const leaveId = Number(formData.get("leaveId"));
  if (!Number.isInteger(leaveId) || leaveId <= 0) return { error: "找不到這筆請假" };
  const result = await deleteOwnLeave(user.id, leaveId);
  if (!result.ok) return { error: result.message };
  refresh();
  return {};
}
