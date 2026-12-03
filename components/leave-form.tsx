"use client";

import { useActionState } from "react";
import { fieldErrorClass, inputClass, primaryButtonClass, secondaryButtonClass } from "@/components/ui";
import type { LeaveFormState, LeaveInput } from "@/lib/leaves";

type Props = {
  /** 欄位 id 前綴，同一頁有多個表單時用來區分 */
  id: string;
  action: (prev: LeaveFormState, formData: FormData) => Promise<LeaveFormState>;
  initial?: LeaveInput;
  submitLabel: string;
  /** 精簡版：用在列表中的每一列（管理員修改請假） */
  compact?: boolean;
};

/** 請假區間表單（FR-3）。結束日留空表示單日請假。 */
export function LeaveForm({ id, action, initial, submitLabel, compact }: Props) {
  const [state, formAction, pending] = useActionState(action, { values: initial });
  const values = state.values ?? initial ?? { startDate: "", endDate: "" };
  const errors = state.errors ?? {};

  const fields = [
    { name: "startDate" as const, label: "開始日", required: true },
    { name: "endDate" as const, label: "結束日", hint: "單日請假可留空" },
  ];

  return (
    <form action={formAction} noValidate className={compact ? "flex flex-wrap items-start gap-3" : "space-y-4"}>
      <div className={compact ? "flex flex-wrap gap-3" : "grid gap-4 sm:grid-cols-2"}>
        {fields.map((field) => {
          const fieldId = `${id}-${field.name}`;
          const error = errors[field.name];
          return (
            <div key={field.name}>
              <label htmlFor={fieldId} className={compact ? "sr-only" : "block font-medium"}>
                {field.label}
                {field.required && !compact && <span className="ml-1 text-red-700">*</span>}
                {field.hint && !compact && <span className="ml-2 text-sm font-normal text-zinc-500">{field.hint}</span>}
              </label>
              <input
                id={fieldId}
                name={field.name}
                type="date"
                defaultValue={values[field.name]}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? `${fieldId}-error` : undefined}
                className={`${inputClass} ${compact ? "mt-0 w-auto" : ""}`}
              />
              {error && (
                <p id={`${fieldId}-error`} className={fieldErrorClass}>
                  {error}
                </p>
              )}
            </div>
          );
        })}
      </div>

      <button type="submit" disabled={pending} className={compact ? secondaryButtonClass : primaryButtonClass}>
        {pending ? "儲存中…" : submitLabel}
      </button>

      {(errors.form || state.message) && (
        <p
          role={errors.form ? "alert" : "status"}
          className={`${compact ? "basis-full text-sm" : ""} ${
            errors.form
              ? "rounded-md bg-red-50 p-3 text-red-800 dark:bg-red-950 dark:text-red-200"
              : "rounded-md bg-green-50 p-3 text-green-800 dark:bg-green-950 dark:text-green-200"
          }`}
        >
          {errors.form ?? state.message}
        </p>
      )}
    </form>
  );
}
