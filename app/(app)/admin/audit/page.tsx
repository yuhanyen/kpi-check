import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { secondaryButtonClass } from "@/components/ui";
import { ACTION_LABELS, countAuditLogs, describeChanges, ENTITY_LABELS, listAuditLogs } from "@/lib/audit";
import { requireRole } from "@/lib/auth/guard";
import { Role } from "@/lib/auth/roles";
import { userNames } from "@/lib/users";
import { formatTaipeiDateTime } from "@/lib/time";

export const metadata: Metadata = {
  title: "稽核紀錄｜每日工作成果填報系統",
};

const PAGE_SIZE = 50;

async function AuditTable({ searchParams }: { searchParams: PageProps<"/admin/audit">["searchParams"] }) {
  await requireRole(Role.admin);

  const { page: rawPage } = await searchParams;
  const total = await countAuditLogs();
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const requested = Number(typeof rawPage === "string" ? rawPage : 1);
  const page = Number.isInteger(requested) ? Math.min(Math.max(requested, 1), pageCount) : 1;

  const [logs, names] = await Promise.all([listAuditLogs({ offset: (page - 1) * PAGE_SIZE, limit: PAGE_SIZE }), userNames()]);

  return (
    <>
      <h1 className="text-2xl font-semibold">稽核紀錄</h1>
      <p className="mt-2 text-zinc-600 dark:text-zinc-400">
        管理者對人員、請假、行事曆、系統設定的每次變更，最新的在最上面。共 {total} 筆。
      </p>

      {logs.length === 0 ? (
        <p className="mt-6 text-zinc-500">目前沒有任何紀錄。</p>
      ) : (
        <div className="mt-4 overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
          <table className="w-full min-w-[760px] text-left">
            <thead className="bg-zinc-50 text-sm text-zinc-600 dark:bg-zinc-900 dark:text-zinc-400">
              <tr>
                <th className="px-4 py-3 font-medium">時間</th>
                <th className="px-4 py-3 font-medium">操作者</th>
                <th className="px-4 py-3 font-medium">項目</th>
                <th className="px-4 py-3 font-medium">對象</th>
                <th className="px-4 py-3 font-medium">動作</th>
                <th className="px-4 py-3 font-medium">變更內容</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 align-top dark:divide-zinc-800">
              {logs.map((log) => (
                <tr key={log.id} data-audit-id={log.id}>
                  <td className="px-4 py-3 whitespace-nowrap">{formatTaipeiDateTime(log.createdAt)}</td>
                  <td className="px-4 py-3">{log.actorId === null ? "系統指令" : (names.get(log.actorId) ?? "")}</td>
                  <td className="px-4 py-3 whitespace-nowrap">{ENTITY_LABELS[log.entity] ?? log.entity}</td>
                  <td className="px-4 py-3">{log.targetLabel}</td>
                  <td className="px-4 py-3 whitespace-nowrap">{ACTION_LABELS[log.action] ?? log.action}</td>
                  <td className="px-4 py-3">
                    <ul className="space-y-0.5 text-sm">
                      {describeChanges(log).map((change) => (
                        <li key={change.field}>
                          <span className="text-zinc-500">{change.field}：</span>
                          {change.before !== undefined && change.after !== undefined
                            ? `${change.before} → ${change.after}`
                            : (change.after ?? change.before)}
                        </li>
                      ))}
                    </ul>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {pageCount > 1 && (
        <nav aria-label="分頁" className="mt-4 flex items-center gap-4">
          {page > 1 && (
            <Link href={`/admin/audit?page=${page - 1}`} className={secondaryButtonClass}>
              ← 較新
            </Link>
          )}
          <span className="text-sm text-zinc-500">
            第 {page} / {pageCount} 頁
          </span>
          {page < pageCount && (
            <Link href={`/admin/audit?page=${page + 1}`} className={secondaryButtonClass}>
              較舊 →
            </Link>
          )}
        </nav>
      )}
    </>
  );
}

export default function AuditPage({ searchParams }: PageProps<"/admin/audit">) {
  return (
    <section>
      <Suspense fallback={<p className="text-zinc-500">讀取中…</p>}>
        <AuditTable searchParams={searchParams} />
      </Suspense>
    </section>
  );
}
