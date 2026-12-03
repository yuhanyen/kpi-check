"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { requireWriteRole } from "@/lib/auth/guard";
import { Role } from "@/lib/auth/roles";
import {
  cleanDepartmentInput,
  createDepartment,
  deleteDepartment,
  updateDepartment,
  type DepartmentErrors,
} from "@/lib/departments";

export type DepartmentFormState = {
  errors?: DepartmentErrors;
  message?: string;
  saved?: boolean;
  /** 表單目前的值（parentId 空字串表示最上層） */
  values?: { name: string; parentId: string };
  /** 每次成功新增後加一，讓新增表單清空 */
  resetKey?: number;
};

function readForm(formData: FormData) {
  const input = cleanDepartmentInput({ name: formData.get("name"), parentId: formData.get("parentId") });
  return { input, values: { name: input.name, parentId: input.parentId === null ? "" : String(input.parentId) } };
}

/** 新增部門。成功後留在同一頁，上層部門保留原本的選擇，方便連續新增同一層的部門。 */
export async function createDepartmentAction(prev: DepartmentFormState, formData: FormData): Promise<DepartmentFormState> {
  const actor = await requireWriteRole(Role.admin);
  const { input, values } = readForm(formData);
  const result = await createDepartment(input, actor.id);
  if (!result.ok) return { errors: result.errors, message: result.message, values, resetKey: prev.resetKey };
  refresh();
  return {
    saved: true,
    message: `已新增「${input.name}」`,
    values: { name: "", parentId: values.parentId },
    resetKey: (prev.resetKey ?? 0) + 1,
  };
}

/** 改名或搬到另一個上層部門。 */
export async function updateDepartmentAction(
  id: number,
  _prev: DepartmentFormState,
  formData: FormData,
): Promise<DepartmentFormState> {
  const actor = await requireWriteRole(Role.admin);
  const { input, values } = readForm(formData);
  const result = await updateDepartment(id, input, actor.id);
  if (!result.ok) return { errors: result.errors, message: result.message, values };
  refresh();
  return { saved: true, message: "已儲存", values };
}

export type DeleteDepartmentState = { error?: string };

export async function deleteDepartmentAction(id: number): Promise<DeleteDepartmentState> {
  const actor = await requireWriteRole(Role.admin);
  const result = await deleteDepartment(id, actor.id);
  if (!result.ok) return { error: result.message };
  redirect("/admin/departments");
}
