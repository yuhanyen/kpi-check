"use client";

import { useActionState } from "react";
import { fieldErrorClass, secondaryButtonClass } from "@/components/ui";
import type { ViewAsState } from "./view-as-actions";

/** 「以此身份檢視」按鈕（AC-2.7） */
export function ViewAsForm({ action }: { action: () => Promise<ViewAsState> }) {
  const [state, formAction, pending] = useActionState<ViewAsState>(action, {});

  return (
    <form action={formAction}>
      <button type="submit" disabled={pending} className={secondaryButtonClass}>
        {pending ? "切換中…" : "以此身份檢視"}
      </button>
      {state.error && (
        <p role="alert" className={fieldErrorClass}>
          {state.error}
        </p>
      )}
    </form>
  );
}
