import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { secondaryButtonClass } from "@/components/ui";
import { requireRole } from "@/lib/auth/guard";
import { Role } from "@/lib/auth/roles";
import { CELL_LABELS, getFillGrid, type CellState, type GridCell } from "@/lib/fill-grid";
import { addDays, formatDateLabel, isValidDateString, startOfWeek, todayInTaipei, WEEKDAYS, dayOfWeek } from "@/lib/time";

export const metadata: Metadata = {
  title: "繳交狀態｜每日工作成果填報系統",
};

const CELL_CLASSES: Record<CellState, string> = {
  filled: "bg-green-50 text-green-800 dark:bg-green-950 dark:text-green-200",
  routine: "bg-sky-50 text-sky-800 dark:bg-sky-950 dark:text-sky-200",
  out: "bg-sky-50 text-sky-800 dark:bg-sky-950 dark:text-sky-200",
  leave: "bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-200",
  off: "text-zinc-400 dark:text-zinc-600",
  missing: "bg-red-50 font-semibold text-red-700 dark:bg-red-950 dark:text-red-300",
  pending: "border border-dashed border-zinc-400 text-zinc-700 dark:border-zinc-600 dark:text-zinc-300",
  future: "text-zinc-400 dark:text-zinc-600",
  na: "text-zinc-400 dark:text-zinc-600",
};

const LEGEND: { state: CellState; text: string }[] = [
  { state: "filled", text: "當天有成果（數字為筆數）" },
  { state: "routine", text: "今日以例行事務為主" },
  { state: "out", text: "外出／出差" },
  { state: "leave", text: "請假，不需填報" },
  { state: "missing", text: "應填但沒有填" },
  { state: "pending", text: "今天還沒填（今天尚未結束）" },
  { state: "off", text: "非工作日" },
];

const cellBox = "inline-flex min-h-9 min-w-16 items-center justify-center rounded-md px-2 text-sm";
const extraBox = "inline-flex min-h-6 items-center justify-center rounded px-1.5 text-xs";

/** 一格可能有多項：主要狀態之外，同一天的快速狀態或請假也一併列出（例如「已填 2」＋「外出」）。 */
function Cell({ userId, cell }: { userId: number; cell: GridCell }) {
  const label = cell.state === "filled" ? `已填 ${cell.entryCount}` : CELL_LABELS[cell.state];
  const content = (
    <>
      <span className={`${cellBox} ${CELL_CLASSES[cell.state]}`}>{label}</span>
      {cell.extras.map((extra) => (
        <span key={extra} className={`${extraBox} ${CELL_CLASSES[extra]}`} data-extra={extra}>
          {CELL_LABELS[extra]}
        </span>
      ))}
    </>
  );
  const layout = "inline-flex flex-col items-center gap-1";
  // 有成果或快速狀態的日子可以點進明細
  if (cell.state === "filled" || cell.state === "routine" || cell.state === "out") {
    const all = [label, ...cell.extras.map((extra) => CELL_LABELS[extra])].join("、");
    return (
      <Link href={`/manager/review?user=${userId}&date=${cell.date}`} aria-label={`${all}，開啟當天明細`} className={`${layout} hover:underline`}>
        {content}
      </Link>
    );
  }
  return <span className={layout}>{content}</span>;
}

/** 繳交狀態（AC-12.6）：預設本週，可切換前後週。 */
async function StatusGrid({ searchParams }: { searchParams: PageProps<"/manager/status">["searchParams"] }) {
  await requireRole(Role.manager);
  const today = todayInTaipei();
  const week = (await searchParams).week;
  // 未來的週沒有資料可看：網址指定未來的日期時，一律顯示本週
  const anchor = typeof week === "string" && isValidDateString(week) && week <= today ? week : today;
  const grid = await getFillGrid(anchor, today);
  const thisWeek = startOfWeek(today);
  const summary = grid.todaySummary;

  return (
    <>
      <h1 className="text-2xl font-semibold">繳交狀態</h1>

      <nav aria-label="切換週次" className="mt-4 flex flex-wrap items-center gap-3">
        <Link href={`/manager/status?week=${addDays(grid.from, -7)}`} className={secondaryButtonClass}>
          ← 上一週
        </Link>
        {grid.from !== thisWeek && (
          <Link href="/manager/status" className={secondaryButtonClass}>
            回本週
          </Link>
        )}
        {grid.from < thisWeek && (
          <Link href={`/manager/status?week=${addDays(grid.from, 7)}`} className={secondaryButtonClass}>
            下一週 →
          </Link>
        )}
        <span className="text-zinc-600 dark:text-zinc-400" data-testid="status-range">
          {formatDateLabel(grid.from)}～{formatDateLabel(grid.to)}
        </span>
      </nav>

      {summary && (
        <div className="mt-4 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800" data-testid="today-summary">
          <h2 className="font-semibold">今日（{formatDateLabel(today)}）</h2>
          {summary.required === 0 ? (
            <p className="mt-1 text-zinc-600 dark:text-zinc-400">
              今天沒有人需要填報{summary.onLeave > 0 ? `（${summary.onLeave} 人請假）` : ""}。
            </p>
          ) : (
            <>
              <p className="mt-1">
                應填 {summary.required} 人，已填 {summary.filled} 人，尚未填 {summary.pending.length} 人
                {summary.onLeave > 0 ? `；請假 ${summary.onLeave} 人` : ""}。
              </p>
              {summary.pending.length > 0 && (
                <p className="mt-1 text-zinc-600 dark:text-zinc-400">尚未填：{summary.pending.map((p) => p.name).join("、")}</p>
              )}
            </>
          )}
        </div>
      )}

      {grid.rows.length === 0 ? (
        <p className="mt-6 text-zinc-500">目前沒有啟用中的同仁。</p>
      ) : (
        <div className="mt-4 overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
          <table className="w-full min-w-[720px] text-left">
            <thead className="bg-zinc-50 text-sm text-zinc-600 dark:bg-zinc-900 dark:text-zinc-400">
              <tr>
                <th scope="col" className="px-4 py-3 font-medium">姓名</th>
                {grid.days.map((day) => (
                  <th
                    key={day.date}
                    scope="col"
                    aria-current={day.isToday ? "date" : undefined}
                    className={`px-2 py-3 text-center font-medium ${day.isToday ? "text-blue-700 dark:text-blue-400" : ""}`}
                  >
                    {day.date.slice(5).replace("-", "/")}（{WEEKDAYS[dayOfWeek(day.date)]}）
                    {day.isToday && <span className="block text-xs">今天</span>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
              {grid.rows.map((row) => (
                <tr key={row.userId} data-user-id={row.userId}>
                  <th scope="row" className="px-4 py-2 font-normal">
                    {row.name}
                    {row.unit && <span className="block text-sm text-zinc-500">{row.unit}</span>}
                  </th>
                  {row.cells.map((cell) => (
                    <td key={cell.date} className="px-2 py-2 text-center" data-date={cell.date} data-state={cell.state}>
                      <Cell userId={row.userId} cell={cell} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-sm text-zinc-600 dark:text-zinc-400">
        {LEGEND.map((item) => (
          <li key={item.state} className="inline-flex items-center gap-2">
            <span className={`${cellBox} min-h-7 min-w-12 ${CELL_CLASSES[item.state]}`}>{CELL_LABELS[item.state]}</span>
            {item.text}
          </li>
        ))}
      </ul>
      <p className="mt-2 text-sm text-zinc-500">
        依姓名排序，只列啟用中的同仁。同一天有多項時會一併列出，例如「已填 2」加「外出」。點「已填」「例行」「外出」可開啟當天明細。
      </p>
    </>
  );
}

export default function StatusPage({ searchParams }: PageProps<"/manager/status">) {
  return (
    <section>
      <Suspense fallback={<p className="text-zinc-500">讀取中…</p>}>
        <StatusGrid searchParams={searchParams} />
      </Suspense>
    </section>
  );
}
