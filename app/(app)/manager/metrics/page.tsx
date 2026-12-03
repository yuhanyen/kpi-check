import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { inputClass, primaryButtonClass } from "@/components/ui";
import { requireAnyRole } from "@/lib/auth/guard";
import { Role } from "@/lib/auth/roles";
import { formatRatio, getMetrics, type Ratio } from "@/lib/metrics";
import { addDays, formatDateLabel, isValidDateString, startOfWeek, todayInTaipei } from "@/lib/time";

export const metadata: Metadata = {
  title: "指標儀表板｜每日工作成果填報系統",
};

type Period = "week" | "month" | "custom";

function resolvePeriod(params: Record<string, string | string[] | undefined>, today: string) {
  const get = (key: string) => (typeof params[key] === "string" ? (params[key] as string) : "");
  const period: Period = get("period") === "month" ? "month" : get("period") === "custom" ? "custom" : "week";
  if (period === "week") return { period, from: startOfWeek(today), to: addDays(startOfWeek(today), 6), error: null };
  if (period === "month") return { period, from: `${today.slice(0, 7)}-01`, to: today, error: null };
  const from = get("from");
  const to = get("to");
  if (!isValidDateString(from) || !isValidDateString(to)) {
    return { period, from, to, error: "請選擇開始日與結束日" };
  }
  if (to < from) return { period, from, to, error: "結束日不可早於開始日" };
  return { period, from, to, error: null };
}

function MetricCard({ title, value, detail }: { title: string; value: string; detail: string }) {
  return (
    <div className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800" data-metric={title}>
      <p className="text-sm text-zinc-600 dark:text-zinc-400">{title}</p>
      <p className="mt-1 text-3xl font-semibold" data-testid="metric-value">
        {value}
      </p>
      <p className="mt-1 text-sm text-zinc-500">{detail}</p>
    </div>
  );
}

const fraction = (r: Ratio, unit: string) => `${r.numerator} / ${r.denominator} ${unit}`;

/** 指標儀表板（FR-12）。只有主管與管理員可以開啟（AC-12.4）。 */
async function Dashboard({ searchParams }: { searchParams: PageProps<"/manager/metrics">["searchParams"] }) {
  await requireAnyRole([Role.manager, Role.admin]);
  const today = todayInTaipei();
  const { period, from, to, error } = resolvePeriod(await searchParams, today);
  const metrics = error ? null : await getMetrics(from, to, today);

  const yearStart = `${today.slice(0, 4)}-01-01`;
  const isThisYear = period === "custom" && from === yearStart && to === today;
  const tabs: { key: string; label: string; href: string; active: boolean }[] = [
    { key: "week", label: "本週", href: "/manager/metrics", active: period === "week" },
    { key: "month", label: "本月", href: "/manager/metrics?period=month", active: period === "month" },
    { key: "year", label: "今年", href: `/manager/metrics?period=custom&from=${yearStart}&to=${today}`, active: isThisYear },
  ];

  return (
    <>
      <h1 className="text-2xl font-semibold">指標儀表板</h1>

      <div className="mt-4 flex flex-wrap items-end gap-3">
        {tabs.map((tab) => (
          <Link
            key={tab.key}
            href={tab.href}
            aria-current={tab.active ? "page" : undefined}
            className={`inline-flex min-h-11 items-center rounded-md border px-4 ${
              tab.active ? "border-blue-700 bg-blue-700 text-white" : "border-zinc-300 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
            }`}
          >
            {tab.label}
          </Link>
        ))}
        <form method="get" action="/manager/metrics" className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="period" value="custom" />
          <div>
            <label htmlFor="m-from" className="block text-sm font-medium">開始日</label>
            <input id="m-from" name="from" type="date" defaultValue={period === "custom" ? from : ""} className={inputClass} />
          </div>
          <div>
            <label htmlFor="m-to" className="block text-sm font-medium">結束日</label>
            <input id="m-to" name="to" type="date" defaultValue={period === "custom" ? to : ""} className={inputClass} />
          </div>
          <button type="submit" className={primaryButtonClass}>查詢自訂區間</button>
        </form>
      </div>

      {error && (
        <p role="alert" className="mt-4 rounded-md bg-red-50 p-3 text-red-800 dark:bg-red-950 dark:text-red-200">
          {error}
        </p>
      )}

      {metrics && (
        <>
          <p className="mt-4 text-zinc-600 dark:text-zinc-400" data-testid="metrics-range">
            統計期間：{formatDateLabel(metrics.from)}～{formatDateLabel(metrics.to)}
            {metrics.countedTo < metrics.to && `（應填日計算到 ${formatDateLabel(metrics.countedTo)}）`}
          </p>
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <MetricCard title="填報率" value={formatRatio(metrics.fillRate)} detail={`已填報 ${fraction(metrics.fillRate, "應填日")}`} />
            <MetricCard title="量化率" value={formatRatio(metrics.quantRate)} detail={`有量化 ${fraction(metrics.quantRate, "筆成果")}`} />
            <MetricCard title="主管回應率" value={formatRatio(metrics.responseRate)} detail={`已回應 ${fraction(metrics.responseRate, "筆成果")}`} />
            <MetricCard
              title="平均回應天數"
              value={metrics.avgResponseDays.value === null ? "—" : `${Math.round(metrics.avgResponseDays.value * 10) / 10} 個工作日`}
              detail={`已回應 ${metrics.avgResponseDays.respondedCount} 筆；目前未回應 ${metrics.avgResponseDays.unrespondedCount} 筆`}
            />
            <MetricCard
              title="AI 分數一致率"
              value={formatRatio(metrics.aiAgreement.exact)}
              detail={`相同 ${fraction(metrics.aiAgreement.exact, "筆")}；相差 1 分以內 ${formatRatio(metrics.aiAgreement.withinOne)}`}
            />
            <MetricCard title="例行／外出占比" value={formatRatio(metrics.routineShare)} detail={`${fraction(metrics.routineShare, "已填報日")}`} />
          </div>

          <h2 className="mt-10 text-lg font-semibold">同仁填報狀況</h2>
          <p className="mt-1 text-sm text-zinc-500">依姓名排序，供關心追蹤，不做排名。連續未填天數只計工作日，請假日跳過。</p>
          <div className="mt-3 overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
            <table className="w-full min-w-[560px] text-left">
              <thead className="bg-zinc-50 text-sm text-zinc-600 dark:bg-zinc-900 dark:text-zinc-400">
                <tr>
                  <th className="px-4 py-3 font-medium">姓名</th>
                  <th className="px-4 py-3 font-medium">單位</th>
                  <th className="px-4 py-3 font-medium">已填報／應填日</th>
                  <th className="px-4 py-3 font-medium">填報率</th>
                  <th className="px-4 py-3 font-medium">目前連續未填</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {metrics.statusTable.map((row) => (
                  <tr key={row.userId} data-user-id={row.userId}>
                    <td className="px-4 py-3">{row.name}</td>
                    <td className="px-4 py-3">{row.unit}</td>
                    <td className="px-4 py-3">
                      {row.filledDays} / {row.requiredDays}
                    </td>
                    <td className="px-4 py-3">{formatRatio(row.fillRate)}</td>
                    <td className={`px-4 py-3 ${row.streak >= 3 ? "font-semibold text-red-700 dark:text-red-400" : ""}`} data-testid="streak">
                      {row.streak} 個工作日
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}

export default function MetricsPage({ searchParams }: PageProps<"/manager/metrics">) {
  return (
    <section>
      <Suspense fallback={<p className="text-zinc-500">讀取中…</p>}>
        <Dashboard searchParams={searchParams} />
      </Suspense>
    </section>
  );
}
