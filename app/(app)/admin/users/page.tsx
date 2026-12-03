import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { primaryButtonClass, linkClass } from "@/components/ui";
import { UserStatus } from "@/lib/enums";
import { requireRole } from "@/lib/auth/guard";
import { ROLE_LABELS, ROLES, Role } from "@/lib/auth/roles";
import { listUsers } from "@/lib/users";
import { startViewAsAction } from "./view-as-actions";
import { ViewAsForm } from "./view-as-form";

export const metadata: Metadata = {
  title: "人員管理｜每日工作成果填報系統",
};

async function UserTable() {
  const current = await requireRole(Role.admin);
  // 切換身份檢視中（正在看另一位管理員的畫面）時，「自己」是實際登入的管理員
  const selfId = current.viewAs?.adminId ?? current.id;

  // 啟用中的在前，再依姓名排序
  const users = (await listUsers()).sort(
    (a, b) => Number(a.status !== UserStatus.active) - Number(b.status !== UserStatus.active) || a.name.localeCompare(b.name, "zh-TW"),
  );

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold">人員管理</h1>
        <Link href="/admin/users/new" className={primaryButtonClass}>
          新增人員
        </Link>
      </div>
      <p className="mt-2 text-sm text-zinc-500">
        共 {users.length} 人。按「檢視」可以用該人員的身份看系統畫面（只能看、不能修改）。
      </p>

      <div className="mt-4 overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
        <table className="w-full min-w-[640px] text-left">
          <thead className="bg-zinc-50 text-sm text-zinc-600 dark:bg-zinc-900 dark:text-zinc-400">
            <tr>
              <th className="px-4 py-3 font-medium">姓名</th>
              <th className="px-4 py-3 font-medium">Email</th>
              <th className="px-4 py-3 font-medium">單位／職稱</th>
              <th className="px-4 py-3 font-medium">角色</th>
              <th className="px-4 py-3 font-medium">狀態</th>
              <th className="px-4 py-3 font-medium">
                <span className="sr-only">操作</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
            {users.map((user) => {
              const roles = ROLES.filter((role) => user.roles.includes(role));
              const active = user.status === UserStatus.active;
              return (
                <tr key={user.id} className={active ? "" : "text-zinc-400"}>
                  <td className="px-4 py-3">{user.name}</td>
                  <td className="px-4 py-3">{user.email}</td>
                  <td className="px-4 py-3">{[user.unit, user.title].filter(Boolean).join("／") || "—"}</td>
                  <td className="px-4 py-3">{roles.map((role) => ROLE_LABELS[role]).join("、")}</td>
                  <td className="px-4 py-3">{active ? "啟用" : "停用"}</td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    {active && user.id !== selfId && (
                      <span className="mr-4">
                        <ViewAsForm compact label={`以${user.name}的身份檢視`} action={startViewAsAction.bind(null, user.id)} />
                      </span>
                    )}
                    <Link href={`/admin/users/${user.id}`} className={linkClass}>
                      編輯
                    </Link>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

export default function UsersPage() {
  return (
    <section>
      <Suspense fallback={<p className="text-zinc-500">讀取中…</p>}>
        <UserTable />
      </Suspense>
    </section>
  );
}
