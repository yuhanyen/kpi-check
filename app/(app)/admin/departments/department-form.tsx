"use client";

import { useActionState } from "react";
import { dangerButtonClass, fieldErrorClass, inputClass, primaryButtonClass } from "@/components/ui";
import type { DepartmentOption } from "@/lib/departments";
import type { DeleteDepartmentState, DepartmentFormState } from "./actions";

type Props = {
  mode: "create" | "edit";
  action: (prev: DepartmentFormState, formData: FormData) => Promise<DepartmentFormState>;
  /** 可以選的上層部門（編輯時已排除自己與自己底下的部門） */
  parents: DepartmentOption[];
  initial?: { name: string; parentId: string };
};

/** 下拉選單中以全形空白縮排表示層級 */
export const indent = (depth: number) => "　".repeat(depth);

/** 新增或編輯部門：名稱與上層部門。 */
export function DepartmentForm({ mode, action, parents, initial }: Props) {
  const [state, formAction, pending] = useActionState(action, { values: initial });
  const values = state.values ?? initial ?? { name: "", parentId: "" };
  const errors = state.errors ?? {};
  const prefix = `dept-${mode}`;

  return (
    <form action={formAction} className="max-w-xl space-y-4" noValidate>
      <div>
        <label htmlFor={`${prefix}-name`} className="block font-medium">
          部門名稱<span className="ml-1 text-red-700">*</span>
        </label>
        <input
          key={state.resetKey ?? 0}
          id={`${prefix}-name`}
          name="name"
          defaultValue={values.name}
          required
          aria-invalid={errors.name ? true : undefined}
          aria-describedby={errors.name ? `${prefix}-name-error` : undefined}
          className={inputClass}
        />
        {errors.name && (
          <p id={`${prefix}-name-error`} className={fieldErrorClass}>
            {errors.name}
          </p>
        )}
      </div>

      <div>
        <label htmlFor={`${prefix}-parent`} className="block font-medium">
          上層部門
        </label>
        <select
          key={`${state.resetKey ?? 0}-${values.parentId}`}
          id={`${prefix}-parent`}
          name="parentId"
          defaultValue={values.parentId}
          aria-invalid={errors.parentId ? true : undefined}
          aria-describedby={errors.parentId ? `${prefix}-parent-error` : undefined}
          className={`${inputClass} min-h-11`}
        >
          <option value="">（無，這是最上層：企業本身）</option>
          {parents.map((option) => (
            <option key={option.id} value={option.id}>
              {indent(option.depth)}
              {option.name}
            </option>
          ))}
        </select>
        {errors.parentId && (
          <p id={`${prefix}-parent-error`} className={fieldErrorClass}>
            {errors.parentId}
          </p>
        )}
      </div>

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

      <button type="submit" disabled={pending} className={primaryButtonClass}>
        {pending ? "儲存中…" : mode === "create" ? "新增部門" : "儲存變更"}
      </button>
    </form>
  );
}

/** 刪除部門按鈕；底下還有子部門或人員時伺服器會拒絕並顯示原因。 */
export function DeleteDepartmentForm({ name, action }: { name: string; action: () => Promise<DeleteDepartmentState> }) {
  const [state, formAction, pending] = useActionState<DeleteDepartmentState>(action, {});
  return (
    <form
      action={formAction}
      onSubmit={(event) => {
        if (!window.confirm(`確定要刪除「${name}」嗎？`)) event.preventDefault();
      }}
    >
      <button type="submit" disabled={pending} className={dangerButtonClass}>
        刪除此部門
      </button>
      {state.error && (
        <p role="alert" className={fieldErrorClass}>
          {state.error}
        </p>
      )}
    </form>
  );
}
