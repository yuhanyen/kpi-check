"use client";

import { useActionState, type ReactNode } from "react";
import { fieldErrorClass, inputClass, secondaryButtonClass } from "@/components/ui";
import type { CommentState } from "@/app/(app)/manager/actions";

type Props = {
  entryId: number;
  /** 同一頁有兩個同一筆成果的留言表單時，用來區分欄位 id */
  idSuffix?: string;
  action: (prev: CommentState, formData: FormData) => Promise<CommentState>;
  /** 額外的隱藏欄位 */
  children?: ReactNode;
};

/** 主管留言（AC-7.6）。錯誤顯示在欄位下方。 */
export function CommentForm({ entryId, action, children, idSuffix = "" }: Props) {
  const [state, formAction, pending] = useActionState(action, {});
  const id = `comment-${entryId}${idSuffix}`;
  return (
    <form action={formAction} noValidate className="space-y-2">
      <input type="hidden" name="entryId" value={entryId} />
      {children}
      <label htmlFor={id} className="block text-sm font-medium">
        留言給同仁
      </label>
      <textarea
        key={state.savedAt ?? "comment"}
        id={id}
        name="comment"
        rows={2}
        defaultValue={state.error ? state.text : ""}
        aria-invalid={state.error ? true : undefined}
        aria-describedby={state.error ? `${id}-error` : undefined}
        className={inputClass}
      />
      {state.error && (
        <p id={`${id}-error`} className={fieldErrorClass}>
          {state.error}
        </p>
      )}
      {state.message && !state.error && (
        <p role="status" className="text-sm text-green-800 dark:text-green-300">
          {state.message}
        </p>
      )}
      <button type="submit" disabled={pending} className={`${secondaryButtonClass} px-3 text-sm`}>
        {pending ? "送出中…" : "送出留言"}
      </button>
    </form>
  );
}
