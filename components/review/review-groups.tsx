import Link from "next/link";
import { ReviewCard, reviewDayHref } from "@/components/review/review-card";
import { linkClass } from "@/components/ui";
import { groupByDay, type ReviewEntry } from "@/lib/overview";
import { formatDateLabel } from "@/lib/time";

/**
 * 成果清單：同一位同仁、同一天的成果放在同一個區塊，區塊內每一筆各自評分、👍、⭐、留言。
 * 填報總覽與今日待辦共用。
 */
export function ReviewGroups({
  entries,
  keep,
  backQuery = "",
  idSuffix = "",
}: {
  entries: readonly ReviewEntry[];
  /** 回應後把成果暫留在原位（見 ReviewCard） */
  keep?: { view: string; ids: number[] };
  /** 從明細返回時要回到哪裡（見 reviewDayHref） */
  backQuery?: string;
  /** 同一頁有兩份清單可能列到同一筆成果時，用來區分欄位 id */
  idSuffix?: string;
}) {
  return (
    <div className="space-y-4">
      {groupByDay(entries).map((group) => (
        <section
          key={group.key}
          aria-label={`${group.userName} ${formatDateLabel(group.workDate)} 的成果`}
          data-group={group.key}
          className="rounded-lg border border-zinc-200 dark:border-zinc-800"
        >
          <header className="flex flex-wrap items-baseline justify-between gap-2 rounded-t-lg bg-zinc-50 px-4 py-3 dark:bg-zinc-900">
            <h3 className="flex flex-wrap items-baseline gap-2 font-semibold">
              {group.userName}
              {group.userDisabled && (
                <span className="rounded bg-zinc-200 px-2 py-0.5 text-sm font-normal text-zinc-700 dark:bg-zinc-700 dark:text-zinc-200">已停用</span>
              )}
              <span className="text-sm font-normal text-zinc-500">
                {formatDateLabel(group.workDate)}｜{group.entries.length} 筆
              </span>
            </h3>
            <Link href={reviewDayHref(group.userId, group.workDate, backQuery)} className={`${linkClass} text-sm`}>
              明細
            </Link>
          </header>
          <div className="divide-y divide-zinc-200 dark:divide-zinc-800">
            {group.entries.map((entry) => (
              <ReviewCard key={entry.id} entry={entry} keep={keep} backQuery={backQuery} idSuffix={idSuffix} grouped />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
