"use server";

import { refresh } from "next/cache";
import { requireWriteRole } from "@/lib/auth/guard";
import { Role } from "@/lib/auth/roles";
import { cleanRubricInput, saveRubric, type RubricErrors, type RubricLevel } from "@/lib/rubric";
import {
  addListItem,
  cleanSettingsInput,
  removeListItem,
  updateSettings,
  type AppSettings,
  type ListKind,
  type SettingsErrors,
} from "@/lib/settings";

export type SettingsFormState = {
  errors?: SettingsErrors;
  message?: string;
  saved?: boolean;
  values?: AppSettings;
};

/** 寄信時間與分數顯示（AC-13.2） */
export async function updateSettingsAction(_prev: SettingsFormState, formData: FormData): Promise<SettingsFormState> {
  const actor = await requireWriteRole(Role.admin);

  const input = cleanSettingsInput(Object.fromEntries(formData));
  const result = await updateSettings(actor.id, input);
  if (!result.ok) return { errors: result.errors, message: "有欄位格式不正確，尚未儲存", values: input };
  refresh();
  return { saved: true, message: result.changed ? "已儲存" : "沒有變更", values: input };
}

export type RubricFormState = {
  errors?: RubricErrors;
  message?: string;
  values?: RubricLevel[];
  version?: number;
};

/** 評分標準：每次儲存為新版本（AC-13.3） */
export async function saveRubricAction(_prev: RubricFormState, formData: FormData): Promise<RubricFormState> {
  const actor = await requireWriteRole(Role.admin);

  const levels = cleanRubricInput(Object.fromEntries(formData));
  const result = await saveRubric(actor.id, levels);
  if (!result.ok) return { errors: result.errors, message: "有欄位需要修正，尚未儲存", values: levels };
  refresh();
  return result.version
    ? { message: `已儲存為第 ${result.version} 版`, values: levels, version: result.version }
    : { message: "沒有變更", values: levels };
}

function isListKind(value: unknown): value is ListKind {
  return value === "unit" || value === "vague_term" || value === "title";
}

export type ListFormState = { error?: string; label?: string; added?: string };

/** 新增單位、空泛用語或職稱（AC-13.4、AC-2.8） */
export async function addListItemAction(kind: ListKind, _prev: ListFormState, formData: FormData): Promise<ListFormState> {
  const actor = await requireWriteRole(Role.admin);
  if (!isListKind(kind)) return { error: "清單類型不正確" };

  const raw = formData.get("label");
  const label = typeof raw === "string" ? raw : "";
  const result = await addListItem(kind, actor.id, label);
  if (!result.ok) return { error: result.error, label };
  refresh();
  return { added: label.trim() };
}

/** 刪除單位、空泛用語或職稱（軟刪除，AC-13.4、AC-2.8） */
export async function removeListItemAction(kind: ListKind, formData: FormData): Promise<void> {
  const actor = await requireWriteRole(Role.admin);
  if (!isListKind(kind)) return;

  const id = Number(formData.get("id"));
  if (Number.isInteger(id) && id > 0) await removeListItem(kind, actor.id, id);
  refresh();
}
