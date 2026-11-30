"use client";

import { useActionState } from "react";
import { dangerButtonClass, fieldErrorClass } from "@/components/ui";
import type { LeaveDeleteState } from "@/lib/leaves";

type Props = {
  leaveId: number;
  label: string;
  action: (prev: LeaveDeleteState, formData: FormData) => Promise<LeaveDeleteState>;
};

/** 刪除一筆請假。請假編號以表單欄位送出，伺服器端再確認權限（AC-1.5、AC-3.5）。 */
export function DeleteLeaveButton({ leaveId, label, action }: Props) {
  const [state, formAction, pending] = useActionState(action, {});

  return (
    <form action={formAction}>
      <input type="hidden" name="leaveId" value={leaveId} />
      <button type="submit" disabled={pending} aria-label={label} className={`${dangerButtonClass} px-3 text-sm`}>
        刪除
      </button>
      {state.error && (
        <p role="alert" className={fieldErrorClass}>
          {state.error}
        </p>
      )}
    </form>
  );
}
