"use client";

import { useActionState } from "react";
import Link from "next/link";
import {
  fieldErrorClass,
  inputClass,
  linkClass,
  primaryButtonClass,
} from "@/components/ui";
import { Role, ROLE_LABELS, ROLES } from "@/lib/auth/roles";
import type { UserFormState } from "./actions";
import type { UserInput } from "@/lib/users";
import type { DepartmentOption } from "@/lib/departments";

type Props = {
  mode: "create" | "edit";
  action: (prev: UserFormState, formData: FormData) => Promise<UserFormState>;
  initial?: UserInput;
  /** 組織架構的部門（依樹狀順序）。有設定時「單位」改用下拉選單；沒有設定時維持自由填寫 */
  departments?: DepartmentOption[];
  /** 職稱清單（系統管理員在組織架構頁維護）。有設定時「職稱」改用下拉選單 */
  titles?: string[];
  /** 「經營者」不能在這裡勾選或取消時的原因（例如已有經營者而操作者不是經營者）；可以變更時不傳 */
  ownerLock?: string;
  /** 勾選「經營者」會發生什麼事的說明（例如會從誰移轉過來） */
  ownerHint?: string;
};

const EMPTY: UserInput = { name: "", email: "", unit: "", title: "", roles: [] };

const TEXT_FIELDS: { name: "name" | "email" | "unit" | "title"; label: string; required?: boolean; type?: string }[] = [
  { name: "name", label: "姓名", required: true },
  { name: "email", label: "Email", required: true, type: "email" },
  { name: "unit", label: "單位" },
  { name: "title", label: "職稱" },
];

export function UserForm({ mode, action, initial, departments = [], titles = [], ownerLock, ownerHint }: Props) {
  const [state, formAction, pending] = useActionState(action, { values: initial });
  const values = state.values ?? initial ?? EMPTY;
  const errors = state.errors ?? {};

  return (
    <form action={formAction} className="mt-6 max-w-xl space-y-5" noValidate>
      {TEXT_FIELDS.map((field) => {
        const id = `user-${field.name}`;
        const error = errors[field.name];
        // 單位、職稱由系統管理員在「組織架構」維護：有清單時用下拉選單，還沒建立清單時維持自由填寫
        const options =
          field.name === "unit"
            ? departments.map((dept) => ({ value: dept.name, label: `${"　".repeat(dept.depth)}${dept.name}` }))
            : field.name === "title"
              ? titles.map((title) => ({ value: title, label: title }))
              : [];
        if (options.length > 0) {
          const value = values[field.name];
          // 原本填的值不在清單裡時仍保留為選項，避免一存檔就被清掉
          const legacy = value && !options.some((option) => option.value === value);
          return (
            <div key={field.name}>
              <label htmlFor={id} className="block font-medium">
                {field.name === "unit" ? "部門" : field.label}
              </label>
              <select
                key={value}
                id={id}
                name={field.name}
                defaultValue={value}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? `${id}-error` : undefined}
                className={`${inputClass} min-h-11`}
              >
                <option value="">（未設定）</option>
                {legacy && (
                  <option value={value}>
                    {value}（{field.name === "unit" ? "不在組織架構中" : "不在職稱清單中"}）
                  </option>
                )}
                {options.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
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
          {ROLES.map((role) => {
            const locked = role === Role.owner && Boolean(ownerLock);
            const checked = values.roles.includes(role);
            return (
              <label key={role} className={`inline-flex min-h-11 items-center gap-2 ${locked ? "text-zinc-500" : ""}`}>
                <input
                  type="checkbox"
                  name={locked ? undefined : "roles"}
                  value={role}
                  defaultChecked={checked}
                  disabled={locked}
                  className="h-5 w-5"
                />
                {/* 停用的核取方塊不會送出，鎖定時用隱藏欄位保留原本的值 */}
                {locked && checked && <input type="hidden" name="roles" value={role} />}
                {ROLE_LABELS[role]}
              </label>
            );
          })}
        </div>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400" data-testid="owner-note">
          經營者是最高權限，全系統只有一位，可使用主管與系統管理的所有功能。{ownerLock ?? ownerHint}
        </p>
        {errors.roles && (
          <p id="user-roles-error" className={fieldErrorClass}>
            {errors.roles}
          </p>
        )}
      </fieldset>

      {mode === "create" && (
        <div>
          <label htmlFor="user-password" className="block font-medium">
            初始密碼<span className="ml-2 text-sm font-normal text-zinc-500">可不填</span>
          </label>
          <input
            id="user-password"
            name="password"
            type="text"
            autoComplete="off"
            spellCheck={false}
            aria-invalid={state.passwordError ? true : undefined}
            aria-describedby={state.passwordError ? "user-password-hint user-password-error" : "user-password-hint"}
            className={inputClass}
          />
          <p id="user-password-hint" className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            至少 8 個字元。有填的話，這位人員可以直接用 Email 與這組密碼登入，請自行把密碼告訴本人（信件不會包含密碼）；不填的話，由本人在登入頁按「第一次使用或忘記密碼？」收信設定。
          </p>
          {state.passwordError && (
            <p id="user-password-error" className={fieldErrorClass}>
              {state.passwordError}
            </p>
          )}
        </div>
      )}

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
