"use client";

import { useActionState } from "react";
import { requestLoginLinkAction, type RequestLinkState } from "@/app/auth/actions";
import { fieldErrorClass, inputClass, primaryButtonClass } from "@/components/ui";

const initialState: RequestLinkState = {};

export function RequestLinkForm() {
  const [state, formAction, pending] = useActionState(requestLoginLinkAction, initialState);

  return (
    <form action={formAction} className="mt-8 space-y-4" noValidate>
      <div>
        <label htmlFor="email" className="block font-medium">
          Email
        </label>
        <input
          id="email"
          name="email"
          type="email"
          autoComplete="username"
          required
          defaultValue={state.email}
          aria-invalid={state.error ? true : undefined}
          aria-describedby={state.error ? "email-error" : undefined}
          className={inputClass}
        />
        {state.error && (
          <p id="email-error" className={fieldErrorClass}>
            {state.error}
          </p>
        )}
      </div>
      <button type="submit" disabled={pending} className={`${primaryButtonClass} w-full`}>
        {pending ? "寄送中…" : "寄送設定密碼連結"}
      </button>
      {state.message && (
        <p role="status" className="rounded-md bg-green-50 p-3 text-green-800 dark:bg-green-950 dark:text-green-200">
          {state.message}
        </p>
      )}
    </form>
  );
}
