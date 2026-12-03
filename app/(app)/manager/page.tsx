import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ReviewCard, reviewDayHref } from "@/components/review/review-card";
import { inputClass, linkClass, primaryButtonClass, secondaryButtonClass } from "@/components/ui";
import { AI_FLAG_LABELS, AI_FLAGS } from "@/lib/ai/types";
import { requireRole } from "@/lib/auth/guard";
import { Role } from "@/lib/auth/roles";
import {
  groupByDay,
  listOverview,
  overviewQuery,
  parseOverviewFilter,
  RESPONSE_FILTER_LABELS,
  staffOptions,
  type ResponseFilter,
} from "@/lib/overview";
import { readKeepIds } from "@/lib/overview-keep";
import { getSettings } from "@/lib/settings";
import { datePresets, formatDateLabel } from "@/lib/time";
import { DatePresetLinks } from "@/components/date-presets";
import { clearKeepAction } from "./actions";

export const metadata: Metadata = {
  title: "填報總覽｜每日工作成果填報系統",
};

/** 填報總覽（FR-7、AC-7.1）：預設只顯示「未回應」，依送出時間由舊到新，每頁 50 筆。 */
async function Overview({ searchParams }: { searchParams: PageProps<"/manager">["searchParams"] }) {
  const manager = await requireRole(Role.manager);
  const { aiEnabled } = await getSettings();
  const filter = parseOverviewFilter(await searchParams, aiEnabled);
  const query = overviewQuery(filter);
  // 「未回應」清單中剛回應過的成果暫時留在原位，方便接著評分或留言
  const view = `/manager${query}`;
  const keepIds = filter.status === "unresponded" ? await readKeepIds(view) : [];
  const [result, users] = await Promise.all([listOverview(manager.id, filter, aiEnabled, keepIds), staffOptions()]);
  const keep = filter.status === "unresponded" ? { view, ids: keepIds } : undefined;
  const keptCount = result.entries.filter((entry) => entry.responded).length;

  return (
    <>
      <h1 className="text-2xl font-semibold">填報總覽</h1>

      <div className="mt-4">
        <DatePresetLinks
          presets={datePresets()}
          from={filter.from}
          to={filter.to}
          hrefFor={(preset) => `/manager${overviewQuery(filter, { from: preset.from, to: preset.to, page: 1 })}`}
        />
      </div>

      <form method="get" action="/manager" className="mt-4 grid gap-3 rounded-lg border border-zinc-200 p-4 sm:grid-cols-3 lg:grid-cols-6 dark:border-zinc-800">
        <div>
          <label htmlFor="f-from" className="block text-sm font-medium">開始日</label>
          <input id="f-from" name="from" type="date" defaultValue={filter.from} className={inputClass} />
        </div>
        <div>
          <label htmlFor="f-to" className="block text-sm font-medium">結束日</label>
          <input id="f-to" name="to" type="date" defaultValue={filter.to} className={inputClass} />
        </div>
        <div>
          <label htmlFor="f-user" className="block text-sm font-medium">同仁</label>
          <select id="f-user" name="user" defaultValue={filter.userId ?? ""} className={`${inputClass} min-h-11`}>
            <option value="">全部同仁</option>
            {users.map((user) => (
              <option key={user.id} value={user.id}>
                {user.name}
                {user.status === "disabled" ? "（已停用）" : ""}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="f-status" className="block text-sm font-medium">回應狀態</label>
          <select id="f-status" name="status" defaultValue={filter.status} className={`${inputClass} min-h-11`}>
            {(Object.keys(RESPONSE_FILTER_LABELS) as ResponseFilter[]).map((key) => (
              <option key={key} value={key}>
                {RESPONSE_FILTER_LABELS[key]}
              </option>
            ))}
          </select>
        </div>
        {aiEnabled && (
          <div>
            <label htmlFor="f-ai" className="block text-sm font-medium">AI 標記</label>
            <select id="f-ai" name="ai" defaultValue={filter.ai} className={`${inputClass} min-h-11`}>
              <option value="">不限</option>
              {AI_FLAGS.map((flag) => (
                <option key={flag} value={flag}>
                  {AI_FLAG_LABELS[flag]}
                </option>
              ))}
              <option value="candidate">AI 亮點候選</option>
            </select>
          </div>
        )}
        <div className="flex items-end gap-2">
          <button type="submit" className={primaryButtonClass}>篩選</button>
          <Link href="/manager" className={secondaryButtonClass}>清除</Link>
        </div>
      </form>

      <p className="mt-4 text-zinc-600 dark:text-zinc-400" data-testid="overview-total">
        共 {result.total} 筆{filter.status === "unresponded" ? "未回應的成果（不含你自己的）" : "成果"}，依送出時間由舊到新排列。
      </p>
      {keep && keptCount > 0 && (
        <form action={clearKeepAction} className="mt-2 flex flex-wrap items-center gap-3 text-sm text-zinc-600 dark:text-zinc-400" data-testid="kept-note">
          <span>另有 {keptCount} 筆你剛回應過，先留在原位（標示「✓ 已回應」），方便接著評分或留言。</span>
          <button type="submit" className={`${secondaryButtonClass} px-3 text-sm`}>
            從清單移除
          </button>
        </form>
      )}

      {result.entries.length === 0 ? (
        <p className="mt-6 text-zinc-500">沒有符合條件的成果。</p>
      ) : (
        <div className="mt-4 space-y-4">
          {/* 同一位同仁、同一天的成果放在同一個區塊；區塊內每一筆各自評分、👍、⭐ */}
          {groupByDay(result.entries).map((group) => (
            <section
              key={group.key}
              aria-label={`${group.userName} ${formatDateLabel(group.workDate)} 的成果`}
              data-group={group.key}
              className="rounded-lg border border-zinc-200 dark:border-zinc-800"
            >
              <header className="flex flex-wrap items-baseline justify-between gap-2 rounded-t-lg bg-zinc-50 px-4 py-3 dark:bg-zinc-900">
                <h2 className="flex flex-wrap items-baseline gap-2 font-semibold">
                  {group.userName}
                  {group.userDisabled && (
                    <span className="rounded bg-zinc-200 px-2 py-0.5 text-sm font-normal text-zinc-700 dark:bg-zinc-700 dark:text-zinc-200">已停用</span>
                  )}
                  <span className="text-sm font-normal text-zinc-500">
                    {formatDateLabel(group.workDate)}｜{group.entries.length} 筆
                  </span>
                </h2>
                <Link href={reviewDayHref(group.userId, group.workDate, query)} className={`${linkClass} text-sm`}>
                  明細
                </Link>
              </header>
              <div className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {group.entries.map((entry) => (
                  <ReviewCard key={entry.id} entry={entry} keep={keep} backQuery={query} grouped />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      {result.pageCount > 1 && (
        <nav aria-label="分頁" className="mt-6 flex items-center gap-4">
          {result.page > 1 && (
            <Link href={`/manager${overviewQuery(filter, { page: result.page - 1 })}`} className={secondaryButtonClass}>
              ← 上一頁
            </Link>
          )}
          <span className="text-sm text-zinc-500">
            第 {result.page} / {result.pageCount} 頁
          </span>
          {result.page < result.pageCount && (
            <Link href={`/manager${overviewQuery(filter, { page: result.page + 1 })}`} className={secondaryButtonClass}>
              下一頁 →
            </Link>
          )}
        </nav>
      )}
    </>
  );
}

export default function ManagerHomePage({ searchParams }: PageProps<"/manager">) {
  return (
    <section>
      <Suspense fallback={<p className="text-zinc-500">讀取中…</p>}>
        <Overview searchParams={searchParams} />
      </Suspense>
    </section>
  );
}
