"use client";

import { useActionState } from "react";
import type { ResendState } from "@/app/auth/actions";
import { secondaryButtonClass } from "@/components/ui";

export function ResendForm({ action }: { action: () => Promise<ResendState> }) {
  const [state, formAction, pending] = useActionState<ResendState>(action, {});

  return (
    <form action={formAction} className="mt-6 space-y-4">
      <button type="submit" disabled={pending} className={secondaryButtonClass}>
        {pending ? "寄送中…" : "重新寄送設定密碼連結"}
      </button>
      {state.message && (
        <p role="status" className="rounded-md bg-green-50 p-3 text-green-800 dark:bg-green-950 dark:text-green-200">
          {state.message}
        </p>
      )}
    </form>
  );
}
