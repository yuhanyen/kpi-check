"use client";

import { useActionState } from "react";
import { fieldErrorClass, inputClass, primaryButtonClass } from "@/components/ui";
import { MAIL_TIME_FIELDS, type AppSettings } from "@/lib/settings-config";
import type { SettingsFormState } from "./actions";

type Props = {
  action: (prev: SettingsFormState, formData: FormData) => Promise<SettingsFormState>;
  initial: AppSettings;
};

/** 寄信時間與分數顯示設定（FR-13） */
export function SettingsForm({ action, initial }: Props) {
  const [state, formAction, pending] = useActionState(action, { values: initial });
  const values = state.values ?? initial;
  const errors = state.errors ?? {};

  return (
    <form action={formAction} className="space-y-6" noValidate>
      <fieldset>
        <legend className="text-lg font-semibold">寄信時間</legend>
        <p className="mt-1 text-sm text-zinc-500">24 小時制 HH:MM，例如 09:00、16:30。修改後，下一次排程即依新時間寄出。</p>
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          {MAIL_TIME_FIELDS.map((field) => {
            const id = `setting-${field.key}`;
            const error = errors[field.key];
            return (
              <div key={field.key}>
                <label htmlFor={id} className="block font-medium">
                  {field.label}
                </label>
                <p id={`${id}-hint`} className="text-sm text-zinc-500">
                  {field.hint}
                </p>
                <input
                  id={id}
                  name={field.key}
                  type="text"
                  inputMode="numeric"
                  placeholder="HH:MM"
                  maxLength={5}
                  defaultValue={values[field.key]}
                  aria-invalid={error ? true : undefined}
                  aria-describedby={error ? `${id}-hint ${id}-error` : `${id}-hint`}
                  className={`${inputClass} max-w-32`}
                />
                {error && (
                  <p id={`${id}-error`} className={fieldErrorClass}>
                    {error}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </fieldset>

      <fieldset>
        <legend className="text-lg font-semibold">分數是否對同仁顯示</legend>
        <p className="mt-1 text-sm text-zinc-500">影響同仁的成果頁、通知、回饋信與匯出檔。</p>
        <div className="mt-2 space-y-1">
          {[
            { value: "false", label: "不顯示（同仁只看到 👍、⭐、留言）" },
            { value: "true", label: "顯示" },
          ].map((option) => (
            <label key={option.value} className="flex min-h-11 items-center gap-2">
              <input
                type="radio"
                name="showScoreToStaff"
                value={option.value}
                defaultChecked={String(values.showScoreToStaff) === option.value}
                className="h-5 w-5"
              />
              {option.label}
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className="text-lg font-semibold">AI 初評</legend>
        <p className="mt-1 text-sm text-zinc-500">
          關閉後不再送出新的初評請求；主管畫面與總集合信不顯示 AI 欄位，亮點候選只列同仁推薦的項目。
        </p>
        <div className="mt-2 space-y-1">
          {[
            { value: "true", label: "開啟" },
            { value: "false", label: "關閉" },
          ].map((option) => (
            <label key={option.value} className="flex min-h-11 items-center gap-2">
              <input
                type="radio"
                name="aiEnabled"
                value={option.value}
                defaultChecked={String(values.aiEnabled) === option.value}
                className="h-5 w-5"
              />
              {option.label}
            </label>
          ))}
        </div>
      </fieldset>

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
        {pending ? "儲存中…" : "儲存設定"}
      </button>
    </form>
  );
}
