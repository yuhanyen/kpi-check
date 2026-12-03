"use client";

import { useActionState } from "react";
import Link from "next/link";
import {
  fieldErrorClass,
  inputClass,
  linkClass,
  primaryButtonClass,
} from "@/components/ui";
import { ROLE_LABELS, ROLES } from "@/lib/auth/roles";
import type { UserFormState } from "./actions";
import type { UserInput } from "@/lib/users";
import type { DepartmentOption } from "@/lib/departments";

type Props = {
  mode: "create" | "edit";
  action: (prev: UserFormState, formData: FormData) => Promise<UserFormState>;
  initial?: UserInput;
  /** 組織架構的部門（依樹狀順序）。有設定時「單位」改用下拉選單；沒有設定時維持自由填寫 */
  departments?: DepartmentOption[];
};

const EMPTY: UserInput = { name: "", email: "", unit: "", title: "", roles: [] };

const TEXT_FIELDS: { name: "name" | "email" | "unit" | "title"; label: string; required?: boolean; type?: string }[] = [
  { name: "name", label: "姓名", required: true },
  { name: "email", label: "Email", required: true, type: "email" },
  { name: "unit", label: "單位" },
  { name: "title", label: "職稱" },
];

export function UserForm({ mode, action, initial, departments = [] }: Props) {
  const [state, formAction, pending] = useActionState(action, { values: initial });
  const values = state.values ?? initial ?? EMPTY;
  const errors = state.errors ?? {};

  return (
    <form action={formAction} className="mt-6 max-w-xl space-y-5" noValidate>
      {TEXT_FIELDS.map((field) => {
        const id = `user-${field.name}`;
        const error = errors[field.name];
        if (field.name === "unit" && departments.length > 0) {
          // 原本填的單位不在組織架構裡時仍保留為選項，避免一存檔就被清掉
          const legacy = values.unit && !departments.some((dept) => dept.name === values.unit);
          return (
            <div key={field.name}>
              <label htmlFor={id} className="block font-medium">
                部門
              </label>
              <select
                key={values.unit}
                id={id}
                name="unit"
                defaultValue={values.unit}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? `${id}-error` : undefined}
                className={`${inputClass} min-h-11`}
              >
                <option value="">（未設定）</option>
                {legacy && <option value={values.unit}>{values.unit}（不在組織架構中）</option>}
                {departments.map((dept) => (
                  <option key={dept.id} value={dept.name}>
                    {"　".repeat(dept.depth)}
                    {dept.name}
                  </option>
                ))}
              </select>
              {error && (
                <p id={`${id}-error`} className={fieldErrorClass}>
                  {error}
                </p>
              )}
            </div>
          );
        }
        return (
          <div key={field.name}>
            <label htmlFor={id} className="block font-medium">
              {field.label}
              {field.required && <span className="ml-1 text-red-700">*</span>}
            </label>
            <input
              id={id}
              name={field.name}
              type={field.type ?? "text"}
              defaultValue={values[field.name]}
              required={field.required}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? `${id}-error` : undefined}
              className={inputClass}
            />
            {error && (
              <p id={`${id}-error`} className={fieldErrorClass}>
                {error}
              </p>
            )}
          </div>
        );
      })}

      <fieldset aria-describedby={errors.roles ? "user-roles-error" : undefined}>
        <legend className="font-medium">
          角色<span className="ml-1 text-red-700">*</span>
          <span className="ml-2 text-sm font-normal text-zinc-500">可複選</span>
        </legend>
        <div className="mt-2 flex flex-wrap gap-x-6 gap-y-2">
          {ROLES.map((role) => (
            <label key={role} className="inline-flex min-h-11 items-center gap-2">
              <input
                type="checkbox"
                name="roles"
                value={role}
                defaultChecked={values.roles.includes(role)}
                className="h-5 w-5"
              />
              {ROLE_LABELS[role]}
            </label>
          ))}
        </div>
        {errors.roles && (
          <p id="user-roles-error" className={fieldErrorClass}>
            {errors.roles}
          </p>
        )}
      </fieldset>

      {mode === "create" && (
        <label className="inline-flex min-h-11 items-center gap-2">
          <input type="checkbox" name="sendWelcome" defaultChecked className="h-5 w-5" />
          寄送歡迎信（含系統網址與登入說明）
        </label>
      )}

      {state.message && (
        <p
          role={state.saved ? "status" : "alert"}
          className={
            state.saved
              ? "rounded-md bg-green-50 p-3 text-green-800 dark:bg-green-950 dark:text-green-200"
              : "rounded-md bg-red-50 p-3 text-red-800 dark:bg-red-950 dark:text-red-200"
          }
        >
          {state.message}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-4">
        <button type="submit" disabled={pending} className={primaryButtonClass}>
          {pending ? "儲存中…" : mode === "create" ? "新增人員" : "儲存變更"}
        </button>
        <Link href="/admin/users" className={linkClass}>
          回人員名單
        </Link>
      </div>
    </form>
  );
}
