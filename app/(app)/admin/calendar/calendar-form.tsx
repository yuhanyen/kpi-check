"use client";

import { useActionState } from "react";
import { fieldErrorClass, inputClass, primaryButtonClass } from "@/components/ui";
import type { CalendarDayInput } from "@/lib/calendar";
import type { CalendarFormState } from "./actions";

type Props = {
  action: (prev: CalendarFormState, formData: FormData) => Promise<CalendarFormState>;
  initial: CalendarDayInput;
};

const TYPES = [
  { value: "holiday", label: "放假", hint: "平日不上班，例如國定假日" },
  { value: "workday", label: "補班", hint: "週末上班" },
];

/** 設定某日為放假或補班（FR-3）。 */
export function CalendarForm({ action, initial }: Props) {
  const [state, formAction, pending] = useActionState(action, { values: initial });
  const values = state.values ?? initial;
  const errors = state.errors ?? {};

  return (
    <form action={formAction} className="space-y-4" noValidate>
      <div>
        <label htmlFor="calendar-date" className="block font-medium">
          日期<span className="ml-1 text-red-700">*</span>
        </label>
        <input
          id="calendar-date"
          name="date"
          type="date"
          defaultValue={values.date}
          aria-invalid={errors.date ? true : undefined}
          aria-describedby={errors.date ? "calendar-date-error" : undefined}
          className={inputClass}
        />
        {errors.date && (
          <p id="calendar-date-error" className={fieldErrorClass}>
            {errors.date}
          </p>
        )}
      </div>

      <fieldset aria-describedby={errors.type ? "calendar-type-error" : undefined}>
        <legend className="font-medium">
          設為<span className="ml-1 text-red-700">*</span>
        </legend>
        <div className="mt-1 space-y-1">
          {TYPES.map((type) => (
            <label key={type.value} className="flex min-h-11 items-center gap-2">
              <input
                type="radio"
                name="type"
                value={type.value}
                defaultChecked={values.type === type.value}
                className="h-5 w-5"
              />
              <span>
                {type.label}
                <span className="ml-2 text-sm text-zinc-500">{type.hint}</span>
              </span>
            </label>
          ))}
        </div>
        {errors.type && (
          <p id="calendar-type-error" className={fieldErrorClass}>
            {errors.type}
          </p>
        )}
      </fieldset>

      <div>
        <label htmlFor="calendar-note" className="block font-medium">
          說明<span className="ml-2 text-sm font-normal text-zinc-500">選填，例如「國慶日」</span>
        </label>
        <input
          id="calendar-note"
          name="note"
          type="text"
          defaultValue={values.note}
          aria-invalid={errors.note ? true : undefined}
          aria-describedby={errors.note ? "calendar-note-error" : undefined}
          className={inputClass}
        />
        {errors.note && (
          <p id="calendar-note-error" className={fieldErrorClass}>
            {errors.note}
          </p>
        )}
      </div>

      <button type="submit" disabled={pending} className={primaryButtonClass}>
        {pending ? "儲存中…" : "儲存"}
      </button>
    </form>
  );
}
