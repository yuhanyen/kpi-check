"use server";

import { refresh } from "next/cache";
import { requireWriteRole } from "@/lib/auth/guard";
import { Role } from "@/lib/auth/roles";
import {
  adminCreateLeave,
  adminDeleteLeave,
  adminUpdateLeave,
  cleanLeaveInput,
  formatLeaveRange,
  type LeaveDeleteState,
  type LeaveFormState,
} from "@/lib/leaves";

function readLeaveForm(formData: FormData) {
  return cleanLeaveInput({ startDate: formData.get("startDate"), endDate: formData.get("endDate") });
}

/** 管理員代為新增請假（T2-2） */
export async function adminCreateLeaveAction(
  userId: number,
  _prev: LeaveFormState,
  formData: FormData,
): Promise<LeaveFormState> {
  const actor = await requireWriteRole(Role.admin);

  const input = readLeaveForm(formData);
  const result = await adminCreateLeave(actor.id, userId, input);
  if (!result.ok) return { errors: result.errors, values: input };
  refresh();
  return { saved: true, message: `已新增請假：${formatLeaveRange(input)}` };
}

/** 管理員修改請假（含已開始或已過去的請假，AC-3.5） */
export async function adminUpdateLeaveAction(
  leaveId: number,
  _prev: LeaveFormState,
  formData: FormData,
): Promise<LeaveFormState> {
  const actor = await requireWriteRole(Role.admin);

  const input = readLeaveForm(formData);
  const result = await adminUpdateLeave(actor.id, leaveId, input);
  if (!result.ok) return { errors: result.errors, values: input };
  refresh();
  return { saved: true, message: "已儲存", values: input };
}

/** 管理員刪除請假 */
export async function adminDeleteLeaveAction(_prev: LeaveDeleteState, formData: FormData): Promise<LeaveDeleteState> {
  const actor = await requireWriteRole(Role.admin);

  const leaveId = Number(formData.get("leaveId"));
  if (!Number.isInteger(leaveId) || leaveId <= 0) return { error: "找不到這筆請假" };
  const result = await adminDeleteLeave(actor.id, leaveId);
  if (!result.ok) return { error: result.message };
  refresh();
  return {};
}
