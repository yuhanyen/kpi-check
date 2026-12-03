import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { inputClass, linkClass, primaryButtonClass, secondaryButtonClass } from "@/components/ui";
import { UserStatus } from "@/lib/enums";
import { requireRole } from "@/lib/auth/guard";
import { isRole, ROLE_LABELS, ROLES, Role } from "@/lib/auth/roles";
import { listUsers } from "@/lib/users";
import { startViewAsAction } from "./view-as-actions";
import { ViewAsForm } from "./view-as-form";

export const metadata: Metadata = {
  title: "人員管理｜每日工作成果填報系統",
};

const STATUS_OPTIONS = [
  { value: "", label: "全部狀態" },
  { value: "active", label: "啟用" },
  { value: "disabled", label: "停用" },
];

async function UserTable({ searchParams }: { searchParams: PageProps<"/admin/users">["searchParams"] }) {
  const current = await requireRole(Role.admin);
  // 切換身份檢視中（正在看另一位管理員的畫面）時，「自己」是實際登入的管理員
  const selfId = current.viewAs?.adminId ?? current.id;

  const params = await searchParams;
  const keyword = (typeof params.q === "string" ? params.q : "").trim().slice(0, 50);
  const status = params.status === "active" || params.status === "disabled" ? params.status : "";
  const role = isRole(params.role) ? params.role : "";

  // 啟用中的在前，再依姓名排序
  const allUsers = (await listUsers()).sort(
    (a, b) => Number(a.status !== UserStatus.active) - Number(b.status !== UserStatus.active) || a.name.localeCompare(b.name, "zh-TW"),
  );
  // 搜尋：姓名、Email、單位、職稱任一欄包含關鍵字（不分大小寫）
  const needle = keyword.toLowerCase();
  const users = allUsers.filter(
    (user) =>
      (!needle || [user.name, user.email, user.unit, user.title].some((value) => (value ?? "").toLowerCase().includes(needle))) &&
      (!status || (status === "active") === (user.status === UserStatus.active)) &&
      (!role || user.roles.includes(role)),
  );
  const filtered = Boolean(keyword || status || role);

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold">人員管理</h1>
        <Link href="/admin/users/new" className={primaryButtonClass}>
          新增人員
        </Link>
      </div>

      <form method="get" action="/admin/users" role="search" className="mt-4 flex flex-wrap items-end gap-3">
        <div className="min-w-48 flex-1 sm:max-w-xs">
          <label htmlFor="u-q" className="block text-sm font-medium">搜尋</label>
          <input id="u-q" name="q" type="search" defaultValue={keyword} placeholder="姓名、Email、單位或職稱" className={inputClass} />
        </div>
        <div>
          <label htmlFor="u-role" className="block text-sm font-medium">角色</label>
          <select id="u-role" name="role" defaultValue={role} className={`${inputClass} min-h-11`}>
            <option value="">全部角色</option>
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABELS[r]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="u-status" className="block text-sm font-medium">狀態</label>
          <select id="u-status" name="status" defaultValue={status} className={`${inputClass} min-h-11`}>
            {STATUS_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className={primaryButtonClass}>搜尋</button>
        {filtered && (
          <Link href="/admin/users" className={secondaryButtonClass}>
            清除
          </Link>
        )}
      </form>

      <p className="mt-3 text-sm text-zinc-500" data-testid="user-count">
        {filtered ? `符合 ${users.length} 人（共 ${allUsers.length} 人）。` : `共 ${allUsers.length} 人。`}
        按「檢視」可以用該人員的身份看系統畫面（只能看、不能修改）。
      </p>

      {users.length === 0 && <p className="mt-6 text-zinc-500">沒有符合條件的人員。</p>}

      <div className={`mt-4 overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800 ${users.length === 0 ? "hidden" : ""}`}>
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

export default function UsersPage({ searchParams }: PageProps<"/admin/users">) {
  return (
    <section>
      <Suspense fallback={<p className="text-zinc-500">讀取中…</p>}>
        <UserTable searchParams={searchParams} />
      </Suspense>
    </section>
  );
}
