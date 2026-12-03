"use client";

import { useActionState } from "react";
import { loginAction, type LoginFormState } from "@/app/auth/actions";
import { fieldErrorClass, inputClass, primaryButtonClass } from "@/components/ui";

const initialState: LoginFormState = {};

export function LoginForm() {
  const [state, formAction, pending] = useActionState(loginAction, initialState);
  const describedBy = state.error ? "login-error" : undefined;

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
          aria-describedby={describedBy}
          className={inputClass}
        />
      </div>
      <div>
        <label htmlFor="password" className="block font-medium">
          密碼
        </label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          aria-invalid={state.error ? true : undefined}
          aria-describedby={describedBy}
          className={inputClass}
        />
        {state.error && (
          <p id="login-error" role="alert" className={fieldErrorClass}>
            {state.error}
          </p>
        )}
      </div>
      <button type="submit" disabled={pending} className={`${primaryButtonClass} w-full`}>
        {pending ? "登入中…" : "登入"}
      </button>
    </form>
  );
}
