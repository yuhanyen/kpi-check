import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { logoutAction } from "@/app/auth/actions";
import { secondaryButtonClass } from "@/components/ui";
import { Role } from "@/lib/auth/roles";
import { getCurrentUser } from "@/lib/auth/session";

/** 登入後各頁共用的版面：上方導覽列依角色顯示連結。 */

const NAV_ITEMS: { role: Role; label: string; href: string }[] = [
  { role: Role.staff, label: "今日填報", href: "/staff" },
  { role: Role.staff, label: "請假", href: "/staff/leaves" },
  { role: Role.manager, label: "主管總覽", href: "/manager" },
  { role: Role.admin, label: "系統管理", href: "/admin" },
];

async function UserNav() {
  const user = await getCurrentUser();
  if (!user) return null;

  return (
    <nav aria-label="主選單" className="flex flex-wrap items-center gap-x-5 gap-y-2">
      {NAV_ITEMS.filter((item) => user.roles.includes(item.role)).map((item) => (
        <Link key={item.href} href={item.href} className="py-2 font-medium hover:underline">
          {item.label}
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
