"use client";

import { useActionState } from "react";
import type { SetPasswordState } from "@/app/auth/actions";
import { fieldErrorClass, inputClass, primaryButtonClass } from "@/components/ui";

export function SetPasswordForm({
  action,
  minLength,
}: {
  action: (prev: SetPasswordState, formData: FormData) => Promise<SetPasswordState>;
  minLength: number;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  const describedBy = state.error ? "password-hint password-error" : "password-hint";

  return (
    <form action={formAction} className="mt-6 space-y-4" noValidate>
      <p>請設定您的登入密碼，之後用 Email 與這組密碼登入。</p>
      <div>
        <label htmlFor="password" className="block font-medium">
          新密碼
        </label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete="new-password"
          required
          minLength={minLength}
          aria-invalid={state.error ? true : undefined}
          aria-describedby={describedBy}
          className={inputClass}
        />
        <p id="password-hint" className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          至少 {minLength} 個字元。
        </p>
      </div>
      <div>
        <label htmlFor="confirm" className="block font-medium">
          再輸入一次
        </label>
        <input
          id="confirm"
          name="confirm"
          type="password"
          autoComplete="new-password"
          required
          aria-invalid={state.error ? true : undefined}
          className={inputClass}
        />
        {state.error && (
          <p id="password-error" role="alert" className={fieldErrorClass}>
            {state.error}
          </p>
        )}
      </div>
      <button type="submit" disabled={pending} className={`${primaryButtonClass} w-full`}>
        {pending ? "設定中…" : "設定密碼並登入"}
      </button>
    </form>
  );
}
