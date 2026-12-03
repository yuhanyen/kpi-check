import { Suspense, type ReactNode } from "react";
import { NavLinks, type NavGroup } from "@/components/nav-links";

/**
 * 系統管理各頁共用的第二層選單：不必每次回「系統管理」首頁再點進另一頁。
 * 只是連結；權限仍由每一頁自己檢查（requireRole）。
 */
const ADMIN_NAV: NavGroup[] = [
  {
    name: "系統管理",
    items: [
      { label: "人員管理", href: "/admin/users" },
      { label: "行事曆", href: "/admin/calendar" },
      { label: "系統設定", href: "/admin/settings" },
      { label: "寄信紀錄", href: "/admin/mail-logs" },
      { label: "稽核紀錄", href: "/admin/audit" },
    ],
  },
];

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <nav aria-label="系統管理選單" className="-mt-4 mb-6 flex items-center gap-1 overflow-x-auto border-b border-zinc-200 pb-2 dark:border-zinc-800">
        {/* 人員編輯頁的網址含編號，預先產生頁面時還不知道目前網址，所以要包在 Suspense 裡 */}
        <Suspense fallback={<span className="min-h-11" />}>
          <NavLinks groups={ADMIN_NAV} />
        </Suspense>
      </nav>
      {children}
    </>
  );
}
