import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { FillDayView } from "@/components/fill/fill-day";
import { requireRole } from "@/lib/auth/guard";
import { Role } from "@/lib/auth/roles";
import { fillableDates, getFillDay } from "@/lib/entries";
import { getSettings, listItems } from "@/lib/settings";
import { formatDateLabel, isValidDateString, todayInTaipei } from "@/lib/time";

export const metadata: Metadata = {
  title: "每日填報｜每日工作成果填報系統",
};

/** 今日填報頁（同仁登入後的首頁，FR-4）。可切換今天與前 2 個工作日（AC-4.6）。 */
async function StaffHome({ searchParams }: { searchParams: PageProps<"/staff">["searchParams"] }) {
  const user = await requireRole(Role.staff);
  const params = await searchParams;

  const today = todayInTaipei();
  const dates = await fillableDates(today);
  const requested = typeof params.date === "string" ? params.date : "";
  // 未來的日期不能填；更早的日期只能檢視（例如從通知點進來）
  const date = isValidDateString(requested) && requested <= today ? requested : today;

  const [settings, units, vagueTerms] = await Promise.all([getSettings(), listItems("unit"), listItems("vague_term")]);
  const day = await getFillDay(user.id, date, settings.showScoreToStaff);

  return (
    <>
      <h1 className="text-2xl font-semibold">每日填報</h1>
      <p className="mt-1 text-zinc-600 dark:text-zinc-400">{user.name} 您好，花兩分鐘記下最重要的一到三件成果。</p>

      <nav aria-label="選擇日期" className="mt-6 flex flex-wrap gap-2">
        {dates.map((d) => (
          <Link
            key={d}
            href={d === today ? "/staff" : `/staff?date=${d}`}
            aria-current={d === date ? "page" : undefined}
            className={`inline-flex min-h-11 items-center rounded-md border px-4 ${
              d === date
                ? "border-blue-700 bg-blue-700 text-white"
                : "border-zinc-300 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
            }`}
          >
            {d === today ? `今天 ${formatDateLabel(d).slice(5)}` : formatDateLabel(d).slice(5)}
          </Link>
        ))}
      </nav>

      {!day.editable && (
        <p role="note" className="mt-4 rounded-md bg-zinc-100 p-3 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
          {formatDateLabel(date)} 已超過修改期限（只能填寫今天及前 2 個工作日），以下僅供檢視。
        </p>
      )}

      <div className="mt-6">
        <FillDayView day={day} token="" units={units.map((u) => u.label)} vagueTerms={vagueTerms.map((v) => v.label)} />
      </div>
    </>
  );
}

export default function StaffHomePage({ searchParams }: PageProps<"/staff">) {
  return (
    <section>
      <Suspense fallback={<p className="text-zinc-500">讀取中…</p>}>
        <StaffHome searchParams={searchParams} />
      </Suspense>
    </section>
  );
}
