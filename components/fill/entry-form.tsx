"use client";

import { useActionState, useState } from "react";
import { fieldErrorClass, inputClass, primaryButtonClass, secondaryButtonClass } from "@/components/ui";
import type { EntryFormState, NewEntriesState } from "@/app/(app)/staff/fill-actions";
import {
  EMPTY_ENTRY_INPUT,
  ENTRY_SLOT_SUFFIXES,
  entryHints,
  HINTS,
  MAX_CONTENT_LENGTH,
  OTHER_UNIT,
  textLength,
  type EntryErrors,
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
};

const formErrorClass = "rounded-md bg-red-50 p-3 text-red-800 dark:bg-red-950 dark:text-red-200";
const formMessageClass = "rounded-md bg-green-50 p-3 text-green-800 dark:bg-green-950 dark:text-green-200";

/** 修改一筆成果的表單（FR-4）：工作內容、數值＋單位、推薦為亮點，以及輸入時的即時提示（AC-4.4）。 */
export function EntryForm({ id, action, units, vagueTerms, initial, submitLabel }: Props) {
  const [state, formAction, pending] = useActionState(action, {});
  const values = state.values ?? initial ?? EMPTY_ENTRY_INPUT;

  return (
    <form action={formAction} noValidate className="space-y-4">
      <EntryFields id={id} values={values} units={units} vagueTerms={vagueTerms} errors={state.errors ?? {}} />

      {state.errors?.form && (
        <p role="alert" className={formErrorClass}>
          {state.errors.form}
        </p>
      )}
      {state.message && !state.errors && (
        <p role="status" className={formMessageClass}>
          {state.message}
        </p>
      )}
      <button type="submit" disabled={pending} className={secondaryButtonClass}>
        {pending ? "送出中…" : submitLabel}
      </button>
    </form>
  );
}

type NewEntriesProps = {
  action: (prev: NewEntriesState, formData: FormData) => Promise<NewEntriesState>;
  /** 這一天已有幾筆成果；剩下的名額就是畫面上的格數 */
  existing: number;
  units: string[];
  vagueTerms: string[];
};

/**
 * 新增成果的表單：把當天剩下的名額一次列出來，填幾件就送出幾件，留白的格子略過。
 * 第 1 格的欄位 id 以 entry-new 開頭，其餘為 entry-new-2、entry-new-3。
 */
export function NewEntriesForm({ action, existing, units, vagueTerms }: NewEntriesProps) {
  const [state, formAction, pending] = useActionState(action, {});
  const slotCount = Math.max(0, ENTRY_SLOT_SUFFIXES.length - existing);
  const formError = state.slots?.find((slot) => slot.errors?.form)?.errors?.form;
  // 有成果存進去之後換一個 key，讓欄位回到伺服器回傳的值（存好的格子清空）
  const fieldsKey = state.savedAt ? `saved-${state.savedAt}` : "fields";

  return (
    <form action={formAction} noValidate className="space-y-4">
      {ENTRY_SLOT_SUFFIXES.slice(0, slotCount).map((suffix, index) => {
        const slot = state.slots?.[index];
        return (
          <fieldset key={`${fieldsKey}-${suffix}`} className="space-y-4 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
            <legend className="px-1 font-medium">
              第 {existing + index + 1} 件
              {index > 0 && <span className="ml-2 text-sm font-normal text-zinc-500">沒有就留白</span>}
            </legend>
            <EntryFields
              id={index === 0 ? "entry-new" : `entry-new-${index + 1}`}
              suffix={suffix}
              rows={2}
              required={index === 0}
              values={slot?.values ?? EMPTY_ENTRY_INPUT}
              units={units}
              vagueTerms={vagueTerms}
              errors={slot?.errors ?? {}}
            />
          </fieldset>
        );
      })}

      {formError && (
        <p role="alert" className={formErrorClass}>
          {formError}
        </p>
      )}
      {state.message && (
        <p role="status" className={formMessageClass}>
          {state.message}
        </p>
      )}
      <button type="submit" disabled={pending} className={primaryButtonClass}>
        {pending ? "送出中…" : "送出成果"}
      </button>
    </form>
  );
}

function EntryFields({
  id,
  suffix = "",
  rows = 3,
  required = true,
  values,
  units,
  vagueTerms,
  errors,
}: {
  id: string;
  /** 欄位名稱的後綴：新增表單的第 2、3 格用來區分 */
  suffix?: string;
  rows?: number;
  required?: boolean;
  values: EntryInput;
  units: string[];
  vagueTerms: string[];
  errors: EntryErrors;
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
          工作內容{required && <span className="ml-1 text-red-700">*</span>}
        </label>
        <textarea
          id={field("content")}
          name={`content${suffix}`}
          rows={rows}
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
            name={`quantValue${suffix}`}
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
            name={`unitChoice${suffix}`}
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
                name={`customUnit${suffix}`}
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
        <input type="checkbox" name={`recommended${suffix}`} defaultChecked={values.recommended} className="h-5 w-5" />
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
