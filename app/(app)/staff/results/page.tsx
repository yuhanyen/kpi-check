import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { inputClass, primaryButtonClass, secondaryButtonClass } from "@/components/ui";
import { requireRole } from "@/lib/auth/guard";
import { Role } from "@/lib/auth/roles";
import { formatNumber, formatQuant } from "@/lib/entry-rules";
import { defaultRange, getResults, validateRange } from "@/lib/results";
import { getSettings } from "@/lib/settings";
import { datePresets, formatDateLabel } from "@/lib/time";
import { DatePresetLinks } from "@/components/date-presets";

export const metadata: Metadata = {
  title: "我的成果｜每日工作成果填報系統",
};

/** 個人成果頁（FR-10）：日期區間、統計摘要、成果與回應列表、匯出 CSV。 */
async function Results({ searchParams }: { searchParams: PageProps<"/staff/results">["searchParams"] }) {
  const user = await requireRole(Role.staff);
  const params = await searchParams;
  const fallback = defaultRange();
  const range = validateRange({
    from: typeof params.from === "string" ? params.from : fallback.from,
    to: typeof params.to === "string" ? params.to : fallback.to,
  });
  const { showScoreToStaff } = await getSettings();
  const data = range.ok ? await getResults(user.id, range, showScoreToStaff) : null;
  const exportHref = `/staff/results/export?from=${range.from}&to=${range.to}`;

  return (
    <>
      <h1 className="text-2xl font-semibold">我的成果</h1>

      <form method="get" action="/staff/results" className="mt-4 flex flex-wrap items-end gap-3">
        <div>
          <label htmlFor="r-from" className="block text-sm font-medium">開始日</label>
          <input id="r-from" name="from" type="date" defaultValue={range.from} className={inputClass} />
        </div>
        <div>
          <label htmlFor="r-to" className="block text-sm font-medium">結束日</label>
          <input id="r-to" name="to" type="date" defaultValue={range.to} className={inputClass} />
        </div>
        <button type="submit" className={primaryButtonClass}>查詢</button>
      </form>
      <p className="mt-2 text-sm text-zinc-500">區間最長一年。</p>
      <div className="mt-3">
        <DatePresetLinks
          presets={datePresets()}
          from={range.from}
          to={range.to}
          hrefFor={(preset) => `/staff/results?from=${preset.from}&to=${preset.to}`}
        />
      </div>

      {!range.ok && (
        <p role="alert" className="mt-4 rounded-md bg-red-50 p-3 text-red-800 dark:bg-red-950 dark:text-red-200">
          {range.error}
        </p>
      )}

      {data && (
        <>
          <section aria-label="統計摘要" className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4" data-testid="summary">
            <Stat label="成果筆數" value={String(data.summary.entryCount)} />
            <Stat label="⭐ 亮點" value={String(data.summary.starCount)} />
            <Stat label="👍 總數" value={String(data.summary.likeTotal)} />
            <div className="rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
              <p className="text-sm text-zinc-500">量化加總</p>
              <p className="mt-1" data-testid="quant-sum">
                {data.summary.quantByUnit.length === 0
                  ? "—"
                  : data.summary.quantByUnit.map((q) => `${q.unit}：${formatNumber(q.total)}`).join("、")}
              </p>
            </div>
          </section>

          <div className="mt-6">
            {data.entries.length === 0 ? (
              <button type="button" disabled className={secondaryButtonClass}>
                匯出 CSV
              </button>
            ) : (
              <a href={exportHref} className={secondaryButtonClass} download>
                匯出 CSV
              </a>
            )}
          </div>

          {data.entries.length === 0 ? (
            <p className="mt-6 text-zinc-500">此期間沒有填報紀錄</p>
          ) : (
            <ul className="mt-6 space-y-3" data-testid="results-list">
              {data.entries.map((entry) => {
                const quant = formatQuant(entry.quantValue, entry.quantUnit);
                return (
                  <li key={entry.id} className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800" data-entry-id={entry.id}>
                    <p className="text-sm text-zinc-500">
                      <Link href={`/staff?date=${entry.workDate}`} className="hover:underline">
                        {formatDateLabel(entry.workDate)}
                      </Link>
                    </p>
                    <p className="mt-1 break-words whitespace-pre-wrap">{entry.content}</p>
                    <div className="mt-2 flex flex-wrap gap-3 text-sm">
                      {quant && <span>{quant}</span>}
                      {entry.recommended && <span>推薦為亮點</span>}
                      <span>👍 {entry.likeCount}</span>
                      {entry.starred && <span>⭐ 亮點</span>}
                      {entry.score !== null && <span>分數：{entry.score}</span>}
                      {entry.read && <span>主管已讀</span>}
                    </div>
                    {entry.comments.length > 0 && (
                      <ul className="mt-2 space-y-1 border-l-2 border-zinc-200 pl-3 text-sm dark:border-zinc-700">
                        {entry.comments.map((c) => (
                          <li key={c.id}>
                            <span className="font-medium">{c.managerName}</span>：{c.text}
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
      <p className="text-sm text-zinc-500">{label}</p>
      <p className="mt-1 text-2xl font-semibold">{value}</p>
    </div>
  );
}

export default function ResultsPage({ searchParams }: PageProps<"/staff/results">) {
  return (
    <section>
      <Suspense fallback={<p className="text-zinc-500">讀取中…</p>}>
        <Results searchParams={searchParams} />
      </Suspense>
    </section>
  );
}
