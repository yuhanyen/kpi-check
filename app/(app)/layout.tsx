import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { logoutAction } from "@/app/auth/actions";
import { secondaryButtonClass } from "@/components/ui";
import { Role } from "@/lib/auth/roles";
import { getCurrentUser } from "@/lib/auth/session";
import { countUnreadNotifications } from "@/lib/reviews";

/** 登入後各頁共用的版面：上方導覽列依角色顯示連結。 */

type NavItem = { roles: Role[] | "all"; label: string; href: string };

const NAV_ITEMS: NavItem[] = [
  { roles: [Role.staff], label: "每日填報", href: "/staff" },
  { roles: [Role.staff], label: "我的成果", href: "/staff/results" },
  { roles: [Role.staff], label: "通知", href: "/staff/notifications" },
  { roles: [Role.staff], label: "請假", href: "/staff/leaves" },
  { roles: [Role.manager], label: "填報總覽", href: "/manager" },
  { roles: [Role.manager], label: "繳交狀態", href: "/manager/status" },
  { roles: [Role.manager, Role.admin], label: "指標", href: "/manager/metrics" },
  { roles: [Role.admin], label: "系統管理", href: "/admin" },
  { roles: "all", label: "評分標準", href: "/rubric" },
];

async function UserNav() {
  const user = await getCurrentUser();
  if (!user) return null;
  const unread = user.roles.includes(Role.staff) ? await countUnreadNotifications(user.id) : 0;
  const items = NAV_ITEMS.filter((item) => item.roles === "all" || item.roles.some((role) => user.roles.includes(role)));

  return (
    <nav aria-label="主選單" className="flex flex-wrap items-center gap-x-4 gap-y-1">
      {items.map((item) => (
        <Link key={item.href} href={item.href} className="py-2 font-medium hover:underline">
          {item.label}
          {item.href === "/staff/notifications" && unread > 0 && (
            <span className="ml-1 rounded-full bg-red-600 px-1.5 text-xs text-white" aria-label={`${unread} 則未讀`}>
              {unread}
            </span>
          )}
        </Link>
      ))}
      <span className="text-sm text-zinc-500">{user.name}</span>
      <form action={logoutAction}>
        <button type="submit" className={`${secondaryButtonClass} px-3 text-sm`}>
          登出
        </button>
      </form>
    </nav>
  );
}

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <header className="border-b border-zinc-200 dark:border-zinc-800">
        <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-2">
          <Link href="/" className="py-2 font-semibold">
            每日工作成果填報系統
          </Link>
          <Suspense fallback={null}>
            <UserNav />
          </Suspense>
        </div>
      </header>
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8">{children}</main>
    </>
  );
}
