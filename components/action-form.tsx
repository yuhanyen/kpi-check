"use client";

import { useActionState, type ReactNode } from "react";

export type ActionState = { error?: string; message?: string };

type Props = {
  action: (prev: ActionState, formData: FormData) => Promise<ActionState>;
  children: ReactNode;
  className?: string;
  /** 送出前先跳出確認視窗（例如刪除） */
  confirmMessage?: string;
  /** 成功訊息是否顯示（按鈕本身已能看出結果時可關閉） */
  showMessage?: boolean;
};

/**
 * 通用的小型表單：送出 Server Action，失敗時在表單下方顯示原因。
 * 按鈕與隱藏欄位由呼叫端放在 children；送出中會停用所有按鈕，避免重複送出。
 */
export function ActionForm({ action, children, className, confirmMessage, showMessage = true }: Props) {
  const [state, formAction, pending] = useActionState(action, {});
  return (
    <form
      action={formAction}
      className={className}
      onSubmit={(event) => {
        if (confirmMessage && !window.confirm(confirmMessage)) event.preventDefault();
      }}
    >
      <fieldset disabled={pending} className="contents">
        {children}
      </fieldset>
      {state.error && (
        <p role="alert" className="mt-1 basis-full text-sm text-red-700 dark:text-red-400">
          {state.error}
        </p>
      )}
      {showMessage && state.message && !state.error && (
        <p role="status" className="mt-1 basis-full text-sm text-green-800 dark:text-green-300">
          {state.message}
        </p>
      )}
    </form>
  );
}
