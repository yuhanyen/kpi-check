"use client";

import { useActionState } from "react";
import { fieldErrorClass, inputClass, primaryButtonClass } from "@/components/ui";
import { MAX_RUBRIC_TEXT, type RubricLevel } from "@/lib/rubric-config";
import type { RubricFormState } from "./actions";

type Props = {
  action: (prev: RubricFormState, formData: FormData) => Promise<RubricFormState>;
  initial: RubricLevel[];
  version: number;
};

/** 評分標準編輯（FR-13、AC-13.3）：每次儲存為新版本，舊版本保留。 */
export function RubricForm({ action, initial, version }: Props) {
  const [state, formAction, pending] = useActionState(action, {});
  const levels = state.values ?? initial;
  const errors = state.errors ?? {};

  return (
    <form action={formAction} noValidate className="space-y-5">
      <p className="text-sm text-zinc-500">目前為第 {state.version ?? version} 版。儲存後成為新版本，之後的 AI 初評使用新版本。</p>
      {levels.map((level) => (
        <fieldset key={level.score} className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
          <legend className="px-1 font-semibold">{level.score} 分</legend>
          {(["Meaning", "Example"] as const).map((part) => {
            const name = `score${level.score}${part}`;
            const id = `rubric-${name}`;
            const error = errors[name];
            return (
              <div key={part} className="mt-2">
                <label htmlFor={id} className="block text-sm font-medium">
                  {part === "Meaning" ? "意義" : "例子"}
                  {part === "Meaning" && <span className="ml-1 text-red-700">*</span>}
                </label>
                <textarea
                  id={id}
                  name={name}
                  rows={2}
                  maxLength={MAX_RUBRIC_TEXT * 2}
                  defaultValue={part === "Meaning" ? level.meaning : level.example}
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
        </fieldset>
      ))}

      {state.message && (
        <p
          role={state.errors ? "alert" : "status"}
          className={
            state.errors
              ? "rounded-md bg-red-50 p-3 text-red-800 dark:bg-red-950 dark:text-red-200"
              : "rounded-md bg-green-50 p-3 text-green-800 dark:bg-green-950 dark:text-green-200"
          }
        >
          {state.message}
        </p>
      )}
      <button type="submit" disabled={pending} className={primaryButtonClass}>
        {pending ? "儲存中…" : "儲存評分標準"}
      </button>
    </form>
  );
}
