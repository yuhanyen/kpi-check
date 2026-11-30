"use client";

import { useActionState } from "react";
import { dangerButtonClass, fieldErrorClass, secondaryButtonClass } from "@/components/ui";
import type { StatusFormState } from "./actions";

type Props = {
  isActive: boolean;
  action: () => Promise<StatusFormState>;
};

/** 停用／重新啟用按鈕（AC-2.4～2.6） */
export function StatusForm({ isActive, action }: Props) {
  const [state, formAction, pending] = useActionState<StatusFormState>(action, {});

  return (
    <form
      action={formAction}
      onSubmit={(event) => {
        const message = isActive
          ? "停用後此人員將無法登入，也不會再收到任何系統信件。確定要停用嗎？"
          : "確定要重新啟用此人員嗎？";
        if (!window.confirm(message)) event.preventDefault();
      }}
    >
      <button type="submit" disabled={pending} className={isActive ? dangerButtonClass : secondaryButtonClass}>
        {isActive ? "停用此人員" : "重新啟用"}
      </button>
      {state.error && (
        <p role="alert" className={fieldErrorClass}>
          {state.error}
        </p>
      )}
    </form>
  );
}
