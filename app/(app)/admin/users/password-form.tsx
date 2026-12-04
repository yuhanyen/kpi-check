"use client";

import { useActionState } from "react";
import { fieldErrorClass, inputClass, secondaryButtonClass } from "@/components/ui";
import type { PasswordFormState } from "./actions";

type Props = {
  action: (prev: PasswordFormState, formData: FormData) => Promise<PasswordFormState>;
};

/** 系統管理員替人員設定或重設密碼（AC-2.10）。 */
export function PasswordForm({ action }: Props) {
  const [state, formAction, pending] = useActionState(action, {});
  return (
    <form action={formAction} noValidate className="space-y-3">
      <div>
        <label htmlFor="new-password" className="block font-medium">
          新密碼
        </label>
        <input
          key={state.savedAt ?? "password"}
          id="new-password"
          name="password"
          type="text"
          autoComplete="off"
          spellCheck={false}
          aria-invalid={state.error ? true : undefined}
          aria-describedby={state.error ? "new-password-hint new-password-error" : "new-password-hint"}
          className={inputClass}
        />
        <p id="new-password-hint" className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          至少 8 個字元。
        </p>
        {state.error && (
          <p id="new-password-error" role="alert" className={fieldErrorClass}>
            {state.error}
          </p>
        )}
      </div>
      <button type="submit" disabled={pending} className={secondaryButtonClass}>
        {pending ? "設定中…" : "設定密碼"}
      </button>
      {state.message && !state.error && (
        <p role="status" className="rounded-md bg-green-50 p-3 text-green-800 dark:bg-green-950 dark:text-green-200">
          {state.message}
        </p>
      )}
    </form>
  );
}
