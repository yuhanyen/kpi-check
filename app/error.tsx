"use client";

import Link from "next/link";
import { linkClass, primaryButtonClass } from "@/components/ui";

/**
 * 錯誤頁：不顯示任何系統內部資訊（堆疊追蹤、SQL 等，spec.md 第 7 節）。
 * 詳細原因只記在伺服器紀錄中。
 */
export default function ErrorPage({ retry }: { error: unknown; retry: () => void }) {
  return (
    <main className="mx-auto w-full max-w-md flex-1 px-6 py-16">
      <h1 className="text-2xl font-semibold">系統發生錯誤</h1>
      <p className="mt-4">很抱歉，處理您的要求時發生問題，請稍後再試。若持續發生，請聯絡系統管理員。</p>
      <div className="mt-6 flex flex-wrap items-center gap-4">
        <button type="button" onClick={() => retry()} className={primaryButtonClass}>
          重新整理
        </button>
        <Link href="/" className={linkClass}>
          回首頁
        </Link>
      </div>
    </main>
  );
}
