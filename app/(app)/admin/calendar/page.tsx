import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { linkClass, secondaryButtonClass } from "@/components/ui";
import { requireRole } from "@/lib/auth/guard";
import { Role } from "@/lib/auth/roles";
import {
  DAY_TYPE_LABELS,
  getCalendarExceptions,
  isDefaultWorkday,
  CalendarDayType,
} from "@/lib/calendar";
import {
  addDays,
  addMonths,
  dayOfWeek,
  formatDateLabel,
  isValidDateString,
  isValidMonthString,
  lastDayOfMonth,
  todayInTaipei,
  WEEKDAYS,
} from "@/lib/time";
import { clearCalendarDayAction, setCalendarDayAction } from "./actions";
import { CalendarForm } from "./calendar-form";

export const metadata: Metadata = {
  title: "行事曆｜每日工作成果填報系統",
};

function monthLabel(month: string): string {
  const [year, m] = month.split("-");
  return `${year} 年 ${Number(m)} 月`;
}

function param(value: string | string[] | undefined): string {
  return typeof value === "string" ? value : "";
}

async function CalendarContent({ searchParams }: { searchParams: PageProps<"/admin/calendar">["searchParams"] }) {
  await requireRole(Role.admin);

  const params = await searchParams;
  const today = todayInTaipei();
  const selected = isValidDateString(param(params.date)) ? param(params.date) : "";
  const requestedMonth = param(params.month);
  const month = isValidMonthString(requestedMonth) ? requestedMonth : (selected || today).slice(0, 7);
  const first = `${month}-01`;
  const last = lastDayOfMonth(month);
  const exceptions = await getCalendarExceptions(first, last);

  // 月曆格：前面補空白，讓 1 號落在正確的星期
  const cells: (string | null)[] = Array.from({ length: dayOfWeek(first) }, () => null);
  for (let date = first; date <= last; date = addDays(date, 1)) cells.push(date);
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks = Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));

  const selectedException = selected ? (await getCalendarExceptions(selected, selected)).get(selected) : undefined;
  const cleared = param(params.cleared);
  const saved = params.saved === "1" && selected && selectedException;

  return (
    <>
      <h1 className="text-2xl font-semibold">行事曆</h1>
      <p className="mt-2 text-zinc-600 dark:text-zinc-400">
        預設週一至週五為工作日。平日放假（例如國定假日）請設為「放假」；週末上班請設為「補班」。
        放假日不寄催填信、不計入應填日；補班日照常寄信並計入應填日。
      </p>

      {saved && (
        <p role="status" className="mt-4 rounded-md bg-green-50 p-3 text-green-800 dark:bg-green-950 dark:text-green-200">
          已儲存：{formatDateLabel(selected)}設為{DAY_TYPE_LABELS[selectedException.type]}
        </p>
      )}
      {isValidDateString(cleared) && (
        <p role="status" className="mt-4 rounded-md bg-green-50 p-3 text-green-800 dark:bg-green-950 dark:text-green-200">
          已恢復預設：{formatDateLabel(cleared)}
        </p>
      )}

      <div className="mt-6 grid gap-8 lg:grid-cols-[1fr_20rem]">
        <div>
          <div className="flex items-center justify-between gap-2">
            <Link href={`/admin/calendar?month=${addMonths(month, -1)}`} className={`${secondaryButtonClass} px-3`}>
              ← 上個月
            </Link>
            <h2 className="text-lg font-semibold">{monthLabel(month)}</h2>
            <Link href={`/admin/calendar?month=${addMonths(month, 1)}`} className={`${secondaryButtonClass} px-3`}>
              下個月 →
            </Link>
          </div>

          <table className="mt-4 w-full table-fixed border-collapse text-center">
            <caption className="sr-only">{monthLabel(month)}行事曆，點選日期可在右側設定</caption>
            <thead>
              <tr>
                {WEEKDAYS.map((day) => (
                  <th key={day} scope="col" className="py-2 text-sm font-medium text-zinc-500">
                    {day}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {weeks.map((week, i) => (
                <tr key={i}>
                  {week.map((date, j) => {
                    if (!date) return <td key={j} />;
                    const exception = exceptions.get(date);
                    const label = exception
                      ? DAY_TYPE_LABELS[exception.type]
                      : isDefaultWorkday(date)
                        ? "工作日"
                        : "休息";
                    const tone = exception
                      ? exception.type === CalendarDayType.holiday
                        ? "bg-red-50 text-red-800 dark:bg-red-950 dark:text-red-200"
                        : "bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-200"
                      : isDefaultWorkday(date)
                        ? ""
                        : "bg-zinc-100 text-zinc-500 dark:bg-zinc-900";
                    const ring = date === selected ? "ring-2 ring-blue-600" : "";
                    return (
                      <td key={date} className="border border-zinc-200 p-0 dark:border-zinc-800">
                        <Link
                          href={`/admin/calendar?month=${month}&date=${date}`}
                          aria-label={`${formatDateLabel(date)} ${label}${exception?.note ? `（${exception.note}）` : ""}`}
                          aria-current={date === today ? "date" : undefined}
                          data-date={date}
                          className={`flex min-h-16 flex-col items-center justify-start gap-0.5 p-1 hover:bg-blue-50 dark:hover:bg-blue-950 ${tone} ${ring}`}
                        >
                          <span className={date === today ? "rounded-full bg-blue-700 px-1.5 font-semibold text-white" : "font-medium"}>
                            {Number(date.slice(8))}
                          </span>
                          <span className="text-xs">{label}</span>
                          {exception?.note && <span className="w-full truncate text-xs">{exception.note}</span>}
                        </Link>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div>
          <h2 className="text-lg font-semibold">設定日期</h2>
          <p className="mt-1 mb-4 text-sm text-zinc-500">點選月曆上的日期，或直接選擇日期。</p>
          <CalendarForm
            key={selected}
            action={setCalendarDayAction}
            initial={{
              date: selected,
              type: selectedException?.type ?? (selected && !isDefaultWorkday(selected) ? "workday" : "holiday"),
              note: selectedException?.note ?? "",
            }}
          />
        </div>
      </div>

      <h2 className="mt-10 text-lg font-semibold">{monthLabel(month)}的特別設定</h2>
      {exceptions.size === 0 ? (
        <p className="mt-2 text-zinc-500">本月沒有放假或補班設定。</p>
      ) : (
        <ul className="mt-3 divide-y divide-zinc-200 rounded-lg border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
          {[...exceptions].map(([date, exception]) => (
            <li key={date} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2">
              <span>
                {formatDateLabel(date)}　<strong>{DAY_TYPE_LABELS[exception.type]}</strong>
                {exception.note && <span className="ml-2 text-zinc-600 dark:text-zinc-400">{exception.note}</span>}
              </span>
              <span className="flex items-center gap-4">
                <Link href={`/admin/calendar?month=${month}&date=${date}`} className={linkClass}>
                  修改說明
                </Link>
                <form action={clearCalendarDayAction}>
                  <input type="hidden" name="date" value={date} />
                  <button type="submit" className={`${secondaryButtonClass} px-3 text-sm`}>
                    恢復預設
                  </button>
                </form>
              </span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export default function CalendarPage({ searchParams }: PageProps<"/admin/calendar">) {
  return (
    <section>
      <Suspense fallback={<p className="text-zinc-500">讀取中…</p>}>
        <CalendarContent searchParams={searchParams} />
      </Suspense>
    </section>
  );
}
