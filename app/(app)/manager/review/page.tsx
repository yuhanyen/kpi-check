import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ReviewCard } from "@/components/review/review-card";
import { linkClass } from "@/components/ui";
import { requireRole } from "@/lib/auth/guard";
import { Role } from "@/lib/auth/roles";
import { DAY_STATUS_LABELS } from "@/lib/entry-rules";
import { getReviewDay, overviewQuery, parseOverviewFilter } from "@/lib/overview";
import { markDayRead } from "@/lib/reviews";
import { getSettings } from "@/lib/settings";
import { formatDateLabel, isValidDateString } from "@/lib/time";

export const metadata: Metadata = {
  title: "填報明細｜每日工作成果填報系統",
};

/** 某同仁某日的填報明細與評分面板（FR-7）。開啟即標記這天的成果為「主管已讀」（AC-7.3）。 */
async function ReviewDay({ searchParams }: { searchParams: PageProps<"/manager/review">["searchParams"] }) {
  const manager = await requireRole(Role.manager);
  const params = await searchParams;
  const userId = Number(params.user);
  const date = typeof params.date === "string" ? params.date : "";
  if (!Number.isInteger(userId) || userId <= 0 || !isValidDateString(date)) notFound();

  const { aiEnabled } = await getSettings();
  // 管理員切換身份檢視時不留下「主管已讀」（AC-2.7）
  if (!manager.viewAs) await markDayRead(manager.id, userId, date);
  const day = await getReviewDay(manager.id, userId, date, aiEnabled);
  if (!day) notFound();

  // 從總覽頁點進來時帶著當時的篩選條件（back）；重新解析後再組回網址，不直接使用傳入的字串
  const back = typeof params.back === "string" ? params.back : "";
  const backFilter = parseOverviewFilter(Object.fromEntries(new URLSearchParams(back)), aiEnabled);

  return (
    <>
      <p>
        {back === "today" ? (
          <Link href="/manager/today" className={linkClass}>
            ← 回今日待辦
          </Link>
        ) : (
          <Link href={`/manager${overviewQuery(backFilter)}`} className={linkClass}>
            ← 回填報總覽
          </Link>
        )}
      </p>
      <h1 className="mt-4 text-2xl font-semibold">
        {day.user.name}｜{formatDateLabel(date)}
      </h1>
      {(day.onLeave || day.dayStatus) && (
        <p className="mt-2 text-zinc-600 dark:text-zinc-400">
          {day.onLeave ? "這一天請假" : `快速狀態：${DAY_STATUS_LABELS[day.dayStatus!]}`}
        </p>
      )}
      {day.entries.length === 0 ? (
        <p className="mt-6 text-zinc-500">這一天沒有填寫成果。</p>
      ) : (
        <div className="mt-6 space-y-4">
          {day.entries.map((entry) => (
            <ReviewCard key={entry.id} entry={entry} detail />
          ))}
        </div>
      )}
    </>
  );
}

export default function ReviewPage({ searchParams }: PageProps<"/manager/review">) {
  return (
    <section>
      <Suspense fallback={<p className="text-zinc-500">讀取中…</p>}>
        <ReviewDay searchParams={searchParams} />
      </Suspense>
    </section>
  );
}
