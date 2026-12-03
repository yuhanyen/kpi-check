import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { requireRole } from "@/lib/auth/guard";
import { Role } from "@/lib/auth/roles";
import { listOwners } from "@/lib/users";

export const metadata: Metadata = {
  title: "系統管理｜每日工作成果填報系統",
};

const ITEMS = [
  { href: "/admin/users", label: "人員管理", description: "新增、編輯、停用人員，設定角色與代為設定請假" },
  { href: "/admin/departments", label: "組織架構", description: "建立企業與各層部門、職稱清單，供組織圖與人員的部門、職稱選單使用" },
  { href: "/admin/calendar", label: "行事曆", description: "設定放假日與補班日" },
  { href: "/admin/settings", label: "系統設定", description: "寄信時間、分數顯示、AI 初評、單位與空泛用語清單、評分標準" },
  { href: "/admin/mail-logs", label: "寄信紀錄", description: "每封信的寄送時間、狀態與失敗原因" },
  { href: "/admin/audit", label: "稽核紀錄", description: "查看管理員對人員、行事曆、系統設定的變更" },
];

async function AdminMenu() {
  await requireRole(Role.admin);
  const hasOwner = (await listOwners()).length > 0;
  return (
    <>
      <h1 className="text-2xl font-semibold">系統管理</h1>
      {!hasOwner && (
        <p className="mt-4 rounded-md bg-amber-50 p-3 text-amber-900 dark:bg-amber-950 dark:text-amber-100" data-testid="no-owner">
          還沒有指定經營者（最高權限者）。請到
          <Link href="/admin/users" className="mx-1 underline">
            人員管理
          </Link>
          編輯一位人員，勾選「經營者」。
        </p>
      )}
      <ul className="mt-6 grid gap-4 sm:grid-cols-2">
        {ITEMS.map((item) => (
          <li key={item.href}>
            <Link
              href={item.href}
              className="block rounded-lg border border-zinc-200 p-5 hover:border-blue-600 dark:border-zinc-800"
            >
              <span className="text-lg font-medium">{item.label}</span>
              <span className="mt-1 block text-sm text-zinc-600 dark:text-zinc-400">{item.description}</span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

export default function AdminHomePage() {
  return (
    <section>
      <Suspense fallback={<p className="text-zinc-500">讀取中…</p>}>
        <AdminMenu />
      </Suspense>
    </section>
  );
}
