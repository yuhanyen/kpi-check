"use server";

import { redirect } from "next/navigation";
import { requireWriteRole } from "@/lib/auth/guard";
import { Role } from "@/lib/auth/roles";
import {
  clearCalendarDay,
  cleanCalendarInput,
  setCalendarDay,
  type CalendarDayInput,
  type CalendarErrors,
} from "@/lib/calendar";

export type CalendarFormState = {
  errors?: CalendarErrors;
  values?: CalendarDayInput;
};

/** 設定放假或補班（AC-3.1、AC-3.2）。成功後回到該日所在月份，並標示剛設定的日期。 */
export async function setCalendarDayAction(_prev: CalendarFormState, formData: FormData): Promise<CalendarFormState> {
  const actor = await requireWriteRole(Role.admin);

  const input = cleanCalendarInput({
    date: formData.get("date"),
    type: formData.get("type"),
    note: formData.get("note"),
  });
  const result = await setCalendarDay(actor.id, input);
  if (!result.ok) return { errors: result.errors, values: input };
  redirect(`/admin/calendar?month=${input.date.slice(0, 7)}&date=${input.date}&saved=1`);
}

/** 取消某日的設定，恢復預設。 */
export async function clearCalendarDayAction(formData: FormData): Promise<void> {
  const actor = await requireWriteRole(Role.admin);

  const date = formData.get("date");
  const value = typeof date === "string" ? date : "";
  await clearCalendarDay(actor.id, value);
  redirect(`/admin/calendar?month=${value.slice(0, 7)}&cleared=${value}`);
}
