import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { FillDayView } from "@/components/fill/fill-day";
import { linkClass } from "@/components/ui";
import { checkFillToken } from "@/lib/auth/link-tokens";
import { getFillDay } from "@/lib/entries";
import { getSettings, listItems } from "@/lib/settings";
import { formatDateLabel } from "@/lib/time";

export const metadata: Metadata = {
  title: "填寫工作成果｜每日工作成果填報系統",
  robots: { index: false },
};

/**
 * 免登入填報頁（催填信的連結，AC-5.3）：只能填寫連結指定的那一天，不會建立登入狀態，
 * 所以無法開啟其他頁面。連結有效至隔天 23:59。
 */
async function FillContent({ searchParams }: { searchParams: PageProps<"/fill">["searchParams"] }) {
  await connection();
  const params = await searchParams;
  const token = typeof params.token === "string" ? params.token : "";
  const check = await checkFillToken(token);

  if (check.status !== "valid") {
    return (
      <div className="mt-6">
        <p role="alert" className="rounded-md bg-amber-50 p-3 text-amber-900 dark:bg-amber-950 dark:text-amber-200">
          連結已失效。催填信中的填報連結有效至隔天 23:59。
        </p>
        <p className="mt-6">
          <Link href="/login" className={linkClass}>
            登入系統填寫
          </Link>
        </p>
      </div>
    );
  }

  const [settings, units, vagueTerms] = await Promise.all([getSettings(), listItems("unit"), listItems("vague_term")]);
  const day = await getFillDay(check.userId, check.date, settings.showScoreToStaff);

  return (
    <>
      <p className="mt-2 text-zinc-600 dark:text-zinc-400">
        {check.userName} 您好，這是 {formatDateLabel(check.date)} 的免登入填報頁，只能填寫這一天的成果。
      </p>
      {!day.editable && (
        <p role="note" className="mt-4 rounded-md bg-zinc-100 p-3 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
          {formatDateLabel(check.date)} 已超過修改期限，以下僅供檢視。
        </p>
      )}
      <div className="mt-6">
        <FillDayView day={day} token={token} units={units.map((u) => u.label)} vagueTerms={vagueTerms.map((v) => v.label)} />
      </div>
      <p className="mt-10 text-sm text-zinc-500">
        要查看其他日期、通知或個人成果，請
        <Link href="/login" className={linkClass}>
          登入系統
        </Link>
        。
      </p>
    </>
  );
}

export default function FillPage({ searchParams }: PageProps<"/fill">) {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-8">
      <p className="font-semibold">每日工作成果填報系統</p>
      <h1 className="mt-4 text-2xl font-semibold">填寫工作成果</h1>
      <Suspense fallback={<p className="mt-6 text-zinc-500">讀取中…</p>}>
        <FillContent searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
