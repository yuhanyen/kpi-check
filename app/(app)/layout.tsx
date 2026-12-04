import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { logoutAction } from "@/app/auth/actions";
import { NavLinks, type NavGroup } from "@/components/nav-links";
import { secondaryButtonClass } from "@/components/ui";
import { stopViewAsAction } from "@/app/(app)/admin/users/view-as-actions";
import { Role, ROLE_LABELS, ROLES } from "@/lib/auth/roles";
import { getCurrentUser } from "@/lib/auth/session";
import { countUnreadNotifications } from "@/lib/reviews";

/** 登入後各頁共用的版面：上方導覽列依角色顯示連結。 */

type NavItem = { roles: Role[] | "all"; label: string; href: string };

/** 依角色分組：同仁、主管、管理、共用。同時有多個角色的人會看到多組；畫面上每個連結之間都有分隔線。 */
const NAV_GROUPS: { name: string; items: NavItem[] }[] = [
  {
    name: "同仁",
    items: [
      { roles: [Role.staff], label: "每日填報", href: "/staff" },
      { roles: [Role.staff], label: "我的成果", href: "/staff/results" },
      { roles: [Role.staff], label: "通知", href: "/staff/notifications" },
      { roles: [Role.staff], label: "請假", href: "/staff/leaves" },
    ],
  },
  {
    name: "主管",
    items: [
      { roles: [Role.manager], label: "今日待辦", href: "/manager/today" },
      { roles: [Role.manager], label: "填報總覽", href: "/manager" },
      { roles: [Role.manager], label: "繳交狀態", href: "/manager/status" },
      { roles: [Role.manager, Role.admin], label: "指標儀表板", href: "/manager/metrics" },
      { roles: [Role.manager, Role.admin], label: "組織圖", href: "/manager/org" },
    ],
  },
  { name: "管理", items: [{ roles: [Role.admin], label: "系統管理", href: "/admin" }] },
  { name: "共用", items: [{ roles: "all", label: "評分標準", href: "/rubric" }] },
];

/**
 * 主選單。桌機在頁首；手機（寬度小於 640px）固定在畫面底部，可左右滑動，
 * 連結再多也不會把頁首折成好幾行。
 */
async function MainNav() {
  const user = await getCurrentUser();
  if (!user) return null;
  const unread = user.roles.includes(Role.staff) ? await countUnreadNotifications(user.id) : 0;
  const groups: NavGroup[] = NAV_GROUPS.map((group) => ({
    name: group.name,
    items: group.items
      .filter((item) => item.roles === "all" || item.roles.some((role) => user.roles.includes(role)))
      .map((item) => ({ label: item.label, href: item.href, badge: item.href === "/staff/notifications" ? unread : undefined })),
  })).filter((group) => group.items.length > 0);

  return (
    <nav
      aria-label="主選單"
      className="fixed inset-x-0 bottom-0 z-20 flex items-center gap-1 overflow-x-auto border-t border-zinc-200 bg-background px-2 py-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] sm:static sm:z-auto sm:order-3 sm:basis-full sm:flex-wrap sm:overflow-visible sm:border-0 sm:bg-transparent sm:p-0 dark:border-zinc-800"
    >
      <NavLinks groups={groups} />
    </nav>
  );
}

async function UserMenu() {
  const user = await getCurrentUser();
  if (!user) return null;
  return (
    <div className="flex items-center gap-3">
      <span className="text-sm text-zinc-500">{user.name}</span>
      <form action={logoutAction}>
        <button type="submit" className={`${secondaryButtonClass} px-3 text-sm`}>
          登出
        </button>
      </form>
    </div>
  );
}

/** 管理員切換身份檢視時，每一頁最上方的提示列（AC-2.7）。 */
async function ViewAsBanner() {
  const user = await getCurrentUser();
  if (!user?.viewAs) return null;
  const roles = ROLES.filter((role) => user.roles.includes(role)).map((role) => ROLE_LABELS[role]).join("、");

  return (
    <div role="status" className="border-b border-amber-300 bg-amber-100 text-amber-950 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100" data-testid="view-as-banner">
      <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2">
        <p>
          <strong>檢視模式</strong>：{user.viewAs.adminName}，您正在以「{user.name}」（{roles}）的身份檢視，只能看、不能修改資料。
        </p>
        <form action={stopViewAsAction}>
          <button type="submit" className={`${secondaryButtonClass} bg-white px-3 text-sm dark:bg-zinc-900`}>
            結束檢視
          </button>
        </form>
      </div>
    </div>
  );
}

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <Suspense fallback={null}>
        <ViewAsBanner />
      </Suspense>
      <header className="border-b border-zinc-200 dark:border-zinc-800">
        <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-2">
          <Link href="/" className="py-2 font-semibold">
            每日工作成果填報系統
          </Link>
          <Suspense fallback={null}>
            <UserMenu />
          </Suspense>
          <Suspense fallback={null}>
            <MainNav />
          </Suspense>
        </div>
      </header>
      {/* 手機底部有固定的主選單，內容下方多留空間才不會被遮住 */}
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 pt-8 pb-24 sm:pb-8">{children}</main>
    </>
  );
}
