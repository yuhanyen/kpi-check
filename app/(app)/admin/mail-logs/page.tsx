import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import type { Prisma } from "@/generated/prisma/client";
import { inputClass, primaryButtonClass, secondaryButtonClass } from "@/components/ui";
import { requireRole } from "@/lib/auth/guard";
import { Role } from "@/lib/auth/roles";
import { prisma } from "@/lib/db";
import { MAIL_TYPE_LABELS, type MailType } from "@/lib/mail/send";
import { formatTaipeiDateTime, isValidDateString, taipeiDateTime } from "@/lib/time";

export const metadata: Metadata = {
  title: "寄信紀錄｜每日工作成果填報系統",
};

const PAGE_SIZE = 50;

const STATUS_LABELS: Record<string, string> = {
  pending: "寄送中",
  sent: "成功",
  retrying: "重試中",
  failed: "失敗",
  skipped: "未寄送",
};

const STATUS_CLASS: Record<string, string> = {
  sent: "text-green-800 dark:text-green-300",
  retrying: "text-amber-800 dark:text-amber-300",
  failed: "font-semibold text-red-700 dark:text-red-400",
};

/** 寄信紀錄（AC-13.5）：類型、收件者、預定時間、實際寄出時間、狀態與失敗原因，可依日期與類型篩選。 */
async function MailLogs({ searchParams }: { searchParams: PageProps<"/admin/mail-logs">["searchParams"] }) {
  await requireRole(Role.admin);
  const params = await searchParams;
  const date = typeof params.date === "string" && isValidDateString(params.date) ? params.date : "";
  const type = typeof params.type === "string" && params.type in MAIL_TYPE_LABELS ? (params.type as MailType) : "";

  const where: Prisma.EmailLogWhereInput = {
    ...(type ? { type } : {}),
    ...(date ? { scheduledAt: { gte: taipeiDateTime(date, "00:00"), lt: new Date(taipeiDateTime(date, "00:00").getTime() + 86_400_000) } } : {}),
  };
  const total = await prisma.emailLog.count({ where });
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const requested = Number(params.page);
  const page = Number.isInteger(requested) ? Math.min(Math.max(requested, 1), pageCount) : 1;
  const logs = await prisma.emailLog.findMany({
    where,
    orderBy: { id: "desc" },
    skip: (page - 1) * PAGE_SIZE,
    take: PAGE_SIZE,
    select: { id: true, type: true, toEmail: true, scheduledAt: true, sentAt: true, status: true, attempts: true, error: true, note: true, nextRetryAt: true },
  });
  const query = (p: number) => {
    const q = new URLSearchParams();
    if (date) q.set("date", date);
    if (type) q.set("type", type);
    if (p > 1) q.set("page", String(p));
    return q.toString() ? `?${q}` : "";
  };

  return (
    <>
      <h1 className="text-2xl font-semibold">寄信紀錄</h1>
      <p className="mt-2 text-zinc-600 dark:text-zinc-400">寄送失敗的信會在 10 分鐘後自動重試一次；重試仍失敗就標示「失敗」。</p>

      <form method="get" action="/admin/mail-logs" className="mt-4 flex flex-wrap items-end gap-3">
        <div>
          <label htmlFor="l-date" className="block text-sm font-medium">預定日期</label>
          <input id="l-date" name="date" type="date" defaultValue={date} className={inputClass} />
        </div>
        <div>
          <label htmlFor="l-type" className="block text-sm font-medium">類型</label>
          <select id="l-type" name="type" defaultValue={type} className={`${inputClass} min-h-11`}>
            <option value="">全部類型</option>
            {(Object.keys(MAIL_TYPE_LABELS) as MailType[]).map((key) => (
              <option key={key} value={key}>
                {MAIL_TYPE_LABELS[key]}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className={primaryButtonClass}>篩選</button>
        <Link href="/admin/mail-logs" className={secondaryButtonClass}>清除</Link>
      </form>

      <p className="mt-4 text-sm text-zinc-500">共 {total} 筆。</p>
      {logs.length === 0 ? (
        <p className="mt-4 text-zinc-500">沒有符合條件的紀錄。</p>
      ) : (
        <div className="mt-2 overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
          <table className="w-full min-w-[860px] text-left text-sm">
            <thead className="bg-zinc-50 text-zinc-600 dark:bg-zinc-900 dark:text-zinc-400">
              <tr>
                <th className="px-3 py-3 font-medium">類型</th>
                <th className="px-3 py-3 font-medium">收件者</th>
                <th className="px-3 py-3 font-medium">預定時間</th>
                <th className="px-3 py-3 font-medium">實際寄出</th>
                <th className="px-3 py-3 font-medium">狀態</th>
                <th className="px-3 py-3 font-medium">失敗原因／備註</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 align-top dark:divide-zinc-800">
              {logs.map((log) => (
                <tr key={log.id} data-log-id={log.id} data-status={log.status}>
                  <td className="px-3 py-2 whitespace-nowrap">{MAIL_TYPE_LABELS[log.type as MailType] ?? log.type}</td>
                  <td className="px-3 py-2">{log.toEmail || "—"}</td>
                  <td className="px-3 py-2 whitespace-nowrap">{formatTaipeiDateTime(log.scheduledAt)}</td>
                  <td className="px-3 py-2 whitespace-nowrap">{log.sentAt ? formatTaipeiDateTime(log.sentAt) : "—"}</td>
                  <td className={`px-3 py-2 whitespace-nowrap ${STATUS_CLASS[log.status] ?? ""}`}>
                    {STATUS_LABELS[log.status] ?? log.status}
                    {log.status === "retrying" && log.nextRetryAt && (
                      <span className="block text-xs text-zinc-500">{formatTaipeiDateTime(log.nextRetryAt)} 重試</span>
                    )}
                  </td>
                  <td className="px-3 py-2 break-all">{log.note ?? log.error ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {pageCount > 1 && (
        <nav aria-label="分頁" className="mt-4 flex items-center gap-4">
          {page > 1 && (
            <Link href={`/admin/mail-logs${query(page - 1)}`} className={secondaryButtonClass}>
              ← 較新
            </Link>
          )}
          <span className="text-sm text-zinc-500">
            第 {page} / {pageCount} 頁
          </span>
          {page < pageCount && (
            <Link href={`/admin/mail-logs${query(page + 1)}`} className={secondaryButtonClass}>
              較舊 →
            </Link>
          )}
        </nav>
      )}
    </>
  );
}

export default function MailLogsPage({ searchParams }: PageProps<"/admin/mail-logs">) {
  return (
    <section>
      <Suspense fallback={<p className="text-zinc-500">讀取中…</p>}>
        <MailLogs searchParams={searchParams} />
      </Suspense>
    </section>
  );
}
