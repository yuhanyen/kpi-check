"use client";

import { useActionState } from "react";
import Link from "next/link";
import { linkClass, primaryButtonClass } from "@/components/ui";
import type { ActionState } from "@/components/action-form";

type Props = { action: (prev: ActionState) => Promise<ActionState>; label: string };

/** 確認按鈕：以 POST 送出，完成後顯示結果（AC-6.4）。 */
export function ConfirmForm({ action, label }: Props) {
  const [state, formAction, pending] = useActionState(action, {});
  if (state.message) {
    return (
      <div className="mt-6 space-y-4">
        <p role="status" className="rounded-md bg-green-50 p-3 text-green-800 dark:bg-green-950 dark:text-green-200">
          {state.message}
        </p>
        <p>
          <Link href="/manager" className={linkClass}>
            前往系統查看其他成果
          </Link>
        </p>
      </div>
    );
  }
  return (
    <form action={formAction} className="mt-6 space-y-3">
      <button type="submit" disabled={pending} className={`${primaryButtonClass} w-full`}>
        {pending ? "處理中…" : label}
      </button>
      {state.error && (
        <p role="alert" className="rounded-md bg-red-50 p-3 text-red-800 dark:bg-red-950 dark:text-red-200">
          {state.error}
        </p>
      )}
    </form>
  );
}
