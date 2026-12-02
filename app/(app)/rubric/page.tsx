import { Suspense } from "react";
import type { Metadata } from "next";
import { requireUser } from "@/lib/auth/guard";
import { getLatestRubric } from "@/lib/rubric";
import { formatTaipeiDateTime } from "@/lib/time";

export const metadata: Metadata = {
  title: "評分標準｜每日工作成果填報系統",
};

/** 評分標準頁（AC-7.5）：任何已登入的使用者都能查看最新版本。 */
async function Rubric() {
  await requireUser();
  const rubric = await getLatestRubric();
  return (
    <>
      <h1 className="text-2xl font-semibold">評分標準</h1>
      <p className="mt-1 text-sm text-zinc-500" data-testid="rubric-version">
        第 {rubric.version} 版｜{rubric.createdByName ? `${rubric.createdByName} 更新於` : "系統預設，建立於"} {formatTaipeiDateTime(rubric.createdAt)}
      </p>
      <div className="mt-6 overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
        <table className="w-full min-w-[480px] text-left">
          <thead className="bg-zinc-50 text-sm text-zinc-600 dark:bg-zinc-900 dark:text-zinc-400">
            <tr>
              <th className="w-16 px-4 py-3 font-medium">分數</th>
              <th className="px-4 py-3 font-medium">意義</th>
              <th className="px-4 py-3 font-medium">例子</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-200 align-top dark:divide-zinc-800">
            {rubric.levels.map((level) => (
              <tr key={level.score} data-score={level.score}>
                <td className="px-4 py-3 text-xl font-semibold">{level.score}</td>
                <td className="px-4 py-3">{level.meaning}</td>
                <td className="px-4 py-3 text-zinc-600 dark:text-zinc-400">{level.example}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

export default function RubricPage() {
  return (
    <section>
      <Suspense fallback={<p className="text-zinc-500">讀取中…</p>}>
        <Rubric />
      </Suspense>
    </section>
  );
}
