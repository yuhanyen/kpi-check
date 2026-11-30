"use client";

import { useActionState } from "react";
import { fieldErrorClass, inputClass, secondaryButtonClass } from "@/components/ui";
import type { ListItem } from "@/lib/settings-config";
import type { ListFormState } from "./actions";

type Props = {
  id: string;
  itemName: string;
  items: ListItem[];
  addAction: (prev: ListFormState, formData: FormData) => Promise<ListFormState>;
  removeAction: (formData: FormData) => Promise<void>;
};

/** 單位清單、空泛用語清單的增刪（AC-13.4） */
export function ListEditor({ id, itemName, items, addAction, removeAction }: Props) {
  const [state, formAction, pending] = useActionState(addAction, {});
  const inputId = `${id}-input`;

  return (
    <div>
      {items.length === 0 ? (
        <p className="text-zinc-500">目前沒有任何{itemName}。</p>
      ) : (
        <ul className="flex flex-wrap gap-2" aria-label={`目前的${itemName}`}>
          {items.map((item) => (
            <li
              key={item.id}
              className="inline-flex items-center gap-1 rounded-full border border-zinc-300 pl-3 dark:border-zinc-700"
            >
              <span>{item.label}</span>
              <form action={removeAction}>
                <input type="hidden" name="id" value={item.id} />
                <button
                  type="submit"
                  aria-label={`刪除「${item.label}」`}
                  className="inline-flex h-11 w-11 items-center justify-center rounded-full text-zinc-500 hover:bg-red-50 hover:text-red-700 dark:hover:bg-red-950"
                >
                  ×
                </button>
              </form>
            </li>
          ))}
        </ul>
      )}

      <form action={formAction} className="mt-4 flex flex-wrap items-start gap-2" noValidate>
        <div className="min-w-48 flex-1 sm:max-w-xs">
          <label htmlFor={inputId} className="sr-only">
            新增{itemName}
          </label>
          <input
            id={inputId}
            name="label"
            type="text"
            placeholder={`新增${itemName}`}
            defaultValue={state.label}
            aria-invalid={state.error ? true : undefined}
            aria-describedby={state.error ? `${inputId}-error` : undefined}
            className={`${inputClass} mt-0`}
          />
          {state.error && (
            <p id={`${inputId}-error`} className={fieldErrorClass}>
              {state.error}
            </p>
          )}
        </div>
        <button type="submit" disabled={pending} className={secondaryButtonClass}>
          新增
        </button>
      </form>
      {state.added && (
        <p role="status" className="mt-2 text-sm text-green-800 dark:text-green-300">
          已新增「{state.added}」
        </p>
      )}
    </div>
  );
}
