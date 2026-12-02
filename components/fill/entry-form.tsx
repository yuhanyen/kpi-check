"use client";

import { useActionState, useState } from "react";
import { fieldErrorClass, inputClass, primaryButtonClass, secondaryButtonClass } from "@/components/ui";
import type { EntryFormState } from "@/app/(app)/staff/fill-actions";
import {
  entryHints,
  HINTS,
  MAX_CONTENT_LENGTH,
  OTHER_UNIT,
  textLength,
  type EntryInput,
} from "@/lib/entry-rules";

type Props = {
  /** 欄位 id 前綴，同一頁有多個表單時用來區分 */
  id: string;
  action: (prev: EntryFormState, formData: FormData) => Promise<EntryFormState>;
  units: string[];
  vagueTerms: string[];
  initial?: EntryInput;
  submitLabel: string;
  /** 新增表單：送出成功後清空 */
  resetOnSave?: boolean;
};

const EMPTY: EntryInput = { content: "", quantValue: "", unitChoice: "", customUnit: "", recommended: false };

/** 一筆成果的表單（FR-4）：工作內容、數值＋單位、推薦為亮點，以及輸入時的即時提示（AC-4.4）。 */
export function EntryForm({ id, action, units, vagueTerms, initial, submitLabel, resetOnSave }: Props) {
  const [state, formAction, pending] = useActionState(action, {});
  // 新增成功後換一個 key，讓欄位回到空白
  const fieldsKey = resetOnSave && state.savedAt ? `saved-${state.savedAt}` : "fields";
  const values = state.errors ? (state.values ?? initial ?? EMPTY) : resetOnSave ? EMPTY : (state.values ?? initial ?? EMPTY);

  return (
    <form action={formAction} noValidate className="space-y-4">
      <EntryFields key={fieldsKey} id={id} values={values} units={units} vagueTerms={vagueTerms} errors={state.errors ?? {}} />

      {state.errors?.form && (
        <p role="alert" className="rounded-md bg-red-50 p-3 text-red-800 dark:bg-red-950 dark:text-red-200">
          {state.errors.form}
        </p>
      )}
      {state.message && !state.errors && (
        <p role="status" className="rounded-md bg-green-50 p-3 text-green-800 dark:bg-green-950 dark:text-green-200">
          {state.message}
        </p>
      )}
      <button type="submit" disabled={pending} className={resetOnSave ? primaryButtonClass : secondaryButtonClass}>
        {pending ? "送出中…" : submitLabel}
      </button>
    </form>
  );
}

function EntryFields({
  id,
  values,
  units,
  vagueTerms,
  errors,
}: {
  id: string;
  values: EntryInput;
  units: string[];
  vagueTerms: string[];
  errors: NonNullable<EntryFormState["errors"]>;
}) {
  const [content, setContent] = useState(values.content);
  const [quantValue, setQuantValue] = useState(values.quantValue);
  // 已刪除的單位不在清單中：仍放進選項，修改時不會遺失（AC-13.4）
  const knownUnit = values.unitChoice === "" || values.unitChoice === OTHER_UNIT || units.includes(values.unitChoice);
  const [unitChoice, setUnitChoice] = useState(values.unitChoice);
  const unitOptions = knownUnit ? units : [...units, values.unitChoice];

  const length = textLength(content);
  const hints = entryHints(content, quantValue, vagueTerms);
  const field = (name: string) => `${id}-${name}`;
  const describe = (name: string, extra?: string) =>
    [errors[name as keyof typeof errors] ? `${field(name)}-error` : "", extra ?? ""].filter(Boolean).join(" ") || undefined;

  return (
    <>
      <div>
        <label htmlFor={field("content")} className="block font-medium">
          工作內容<span className="ml-1 text-red-700">*</span>
        </label>
        <textarea
          id={field("content")}
          name="content"
          rows={3}
          value={content}
          onChange={(event) => setContent(event.target.value)}
          aria-invalid={errors.content ? true : undefined}
          aria-describedby={describe("content", `${field("content")}-count`)}
          className={inputClass}
        />
        <p id={`${field("content")}-count`} className={`mt-1 text-right text-sm ${length > MAX_CONTENT_LENGTH ? "text-red-700" : "text-zinc-500"}`}>
          {length} / {MAX_CONTENT_LENGTH} 字
        </p>
        {errors.content && (
          <p id={`${field("content")}-error`} className={fieldErrorClass}>
            {errors.content}
          </p>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 sm:max-w-md">
        <div>
          <label htmlFor={field("quantValue")} className="block font-medium">
            數值<span className="ml-1 text-sm font-normal text-zinc-500">選填</span>
          </label>
          <input
            id={field("quantValue")}
            name="quantValue"
            type="text"
            inputMode="decimal"
            value={quantValue}
            onChange={(event) => setQuantValue(event.target.value)}
            aria-invalid={errors.quantValue ? true : undefined}
            aria-describedby={describe("quantValue")}
            className={inputClass}
          />
          {errors.quantValue && (
            <p id={`${field("quantValue")}-error`} className={fieldErrorClass}>
              {errors.quantValue}
            </p>
          )}
        </div>
        <div>
          <label htmlFor={field("unitChoice")} className="block font-medium">
            單位
          </label>
          <select
            id={field("unitChoice")}
            name="unitChoice"
            value={unitChoice}
            onChange={(event) => setUnitChoice(event.target.value)}
            aria-invalid={errors.unit ? true : undefined}
            aria-describedby={describe("unit")}
            className={`${inputClass} min-h-11`}
          >
            <option value="">（不填）</option>
            {unitOptions.map((unit) => (
              <option key={unit} value={unit}>
                {unit}
              </option>
            ))}
            <option value={OTHER_UNIT}>其他（自行填寫）</option>
          </select>
          {unitChoice === OTHER_UNIT && (
            <>
              <label htmlFor={field("customUnit")} className="sr-only">
                自行填寫單位
              </label>
              <input
                id={field("customUnit")}
                name="customUnit"
                type="text"
                placeholder="請填寫單位"
                defaultValue={values.customUnit}
                aria-invalid={errors.unit ? true : undefined}
                aria-describedby={describe("unit")}
                className={inputClass}
              />
            </>
          )}
          {errors.unit && (
            <p id={`${field("unit")}-error`} className={fieldErrorClass}>
              {errors.unit}
            </p>
          )}
        </div>
      </div>

      <label className="flex min-h-11 items-center gap-2">
        <input type="checkbox" name="recommended" defaultChecked={values.recommended} className="h-5 w-5" />
        推薦為亮點
      </label>

      <div aria-live="polite">
        {hints.length > 0 && (
          <ul className="space-y-1 rounded-md bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200" data-testid={`${id}-hints`}>
            {hints.map((hint) => (
              <li key={hint}>💡 {HINTS[hint]}</li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
