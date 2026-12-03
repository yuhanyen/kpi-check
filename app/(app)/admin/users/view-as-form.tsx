"use client";

import { useActionState } from "react";
import { fieldErrorClass, linkClass, secondaryButtonClass } from "@/components/ui";
import type { ViewAsState } from "./view-as-actions";

type Props = {
  action: () => Promise<ViewAsState>;
  /** 精簡版：用在人員名單的每一列，外觀與「編輯」連結一致 */
  compact?: boolean;
  /** 給螢幕報讀軟體的完整說明，例如「以王雅婷的身份檢視」 */
  label?: string;
};

/** 「以此身份檢視」按鈕（AC-2.7） */
export function ViewAsForm({ action, compact, label }: Props) {
  const [state, formAction, pending] = useActionState<ViewAsState>(action, {});

  return (
    <form action={formAction} className={compact ? "inline" : undefined}>
      <button
        type="submit"
        disabled={pending}
        aria-label={label}
        className={compact ? `${linkClass} cursor-pointer` : secondaryButtonClass}
      >
        {pending ? "切換中…" : compact ? "檢視" : "以此身份檢視"}
      </button>
      {state.error && (
        <p role="alert" className={fieldErrorClass}>
          {state.error}
        </p>
      )}
    </form>
  );
}
