import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { requireRole } from "@/lib/auth/guard";
import { Role } from "@/lib/auth/roles";
import { listNotifications, markNotificationsRead, REACTION_LABELS } from "@/lib/reviews";
import { formatDateLabel, formatTaipeiDateTime } from "@/lib/time";

export const metadata: Metadata = {
  title: "通知｜每日工作成果填報系統",
};

/** 通知列表（AC-8.1）：主管的 👍、⭐、留言；點擊前往該筆成果。開啟後標為已讀。 */
async function Notifications() {
  const user = await requireRole(Role.staff);
  const notifications = await listNotifications(user.id);
  // 管理員切換身份檢視時不把通知標為已讀（AC-2.7）
  if (!user.viewAs) await markNotificationsRead(user.id);

  return (
    <>
      <h1 className="text-2xl font-semibold">通知</h1>
      <p className="mt-1 text-zinc-600 dark:text-zinc-400">主管對你的成果按讚、選為亮點或留言時，會出現在這裡。</p>
      {notifications.length === 0 ? (
        <p className="mt-6 text-zinc-500">目前沒有通知。</p>
      ) : (
        <ul className="mt-6 divide-y divide-zinc-200 rounded-lg border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
          {notifications.map((n) => (
            <li key={n.id} data-notification-id={n.id}>
              <Link href={`/staff?date=${n.workDate}#entry-${n.entryId}`} className="block px-4 py-3 hover:bg-zinc-50 dark:hover:bg-zinc-900">
                <p>
                  {n.unread && (
                    <span className="mr-2 rounded bg-blue-700 px-1.5 py-0.5 text-xs text-white">新</span>
                  )}
                  <span className="font-medium">{n.managerName}</span> {REACTION_LABELS[n.type]}
                  {n.type === "comment" && n.comment ? `：「${n.comment}」` : ""}
                </p>
                <p className="mt-1 truncate text-sm text-zinc-600 dark:text-zinc-400">
                  {formatDateLabel(n.workDate)}｜{n.content}
                </p>
                <p className="text-xs text-zinc-500">{formatTaipeiDateTime(n.createdAt)}</p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export default function NotificationsPage() {
  return (
    <section>
      <Suspense fallback={<p className="text-zinc-500">讀取中…</p>}>
        <Notifications />
      </Suspense>
    </section>
  );
}
