import { Suspense, type ReactNode } from "react";
import { NavLinks, type NavGroup } from "@/components/nav-links";
import { Role } from "@/lib/auth/roles";
import { getCurrentUser } from "@/lib/auth/session";

/**
 * 系統管理各頁共用的第二層選單：不必每次回「系統管理」首頁再點進另一頁。
 * 只是連結；權限仍由每一頁自己檢查（requireRole）。
 */
const ADMIN_NAV: NavGroup[] = [
  {
    name: "系統管理",
    items: [
      { label: "人員管理", href: "/admin/users" },
      { label: "組織架構", href: "/admin/departments" },
      { label: "行事曆", href: "/admin/calendar" },
      { label: "系統設定", href: "/admin/settings" },
      { label: "寄信紀錄", href: "/admin/mail-logs" },
      { label: "稽核紀錄", href: "/admin/audit" },
    ],
  },
];

/** 只有管理員看得到選單：沒有權限的人直接輸入網址時，不該看到任何管理介面（AC-1.4）。 */
async function AdminNav() {
  const user = await getCurrentUser();
  if (!user?.roles.includes(Role.admin)) return null;
  return (
    <nav aria-label="系統管理選單" className="-mt-4 mb-6 flex items-center gap-1 overflow-x-auto border-b border-zinc-200 pb-2 dark:border-zinc-800">
      <NavLinks groups={ADMIN_NAV} />
    </nav>
  );
}

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <>
      {/* 要先知道登入者與目前網址，預先產生頁面時還不知道，所以包在 Suspense 裡；先留高度避免畫面跳動 */}
      <Suspense fallback={<div className="-mt-4 mb-6 min-h-11 border-b border-zinc-200 pb-2 dark:border-zinc-800" />}>
        <AdminNav />
      </Suspense>
      {children}
    </>
  );
}
