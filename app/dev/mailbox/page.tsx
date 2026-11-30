import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { prisma } from "@/lib/db";
import { formatTaipeiDateTime } from "@/lib/time";

// 開發信箱：MAIL_MODE=dev 時系統寄出的信都在這裡。正式環境不提供此頁（plan.md 第 5 節）。

export const metadata: Metadata = {
  title: "開發信箱｜每日工作成果填報系統",
};

async function MailList() {
  await connection();
  const mails = await prisma.devMail.findMany({
    orderBy: { createdAt: "desc" },
    take: 100,
  });

  if (mails.length === 0) {
    return <p className="text-zinc-600 dark:text-zinc-400">目前沒有信件。</p>;
  }

  return (
    <ul className="space-y-3">
      {mails.map((mail) => (
        <li key={mail.id} className="rounded-lg border border-zinc-200 dark:border-zinc-800">
          <details>
            <summary className="cursor-pointer px-4 py-3">
              <span className="font-medium">{mail.subject}</span>
              <span className="mt-1 block text-sm text-zinc-500">
                收件者：{mail.to}｜{formatTaipeiDateTime(mail.createdAt)}
              </span>
            </summary>
            {/* sandbox 不允許信件內容執行任何程式 */}
            <iframe
              title={mail.subject}
              srcDoc={mail.html}
              sandbox=""
              className="h-96 w-full rounded-b-lg border-t border-zinc-200 bg-white dark:border-zinc-800"
            />
          </details>
        </li>
      ))}
    </ul>
  );
}

export default function DevMailboxPage() {
  if (process.env.NODE_ENV === "production") {
    notFound();
  }

  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-12">
      <h1 className="text-2xl font-semibold">開發信箱</h1>
      <p className="mt-2 mb-6 text-zinc-600 dark:text-zinc-400">
        MAIL_MODE=dev 時，系統寄出的信都會出現在這裡，不會寄到真實信箱。
      </p>
      <Suspense fallback={<p>讀取中…</p>}>
        <MailList />
      </Suspense>
    </main>
  );
}
