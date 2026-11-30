import type { Metadata } from "next";
import Link from "next/link";
import { linkClass } from "@/components/ui";

export const metadata: Metadata = {
  title: "沒有權限｜每日工作成果填報系統",
  robots: { index: false },
};

/** 角色不符時導向這裡（AC-1.4） */
export default function ForbiddenPage() {
  return (
    <main className="mx-auto w-full max-w-md flex-1 px-6 py-16">
      <h1 className="text-2xl font-semibold">沒有權限</h1>
      <p className="mt-4">您沒有權限開啟這個頁面。如果您認為這是錯誤，請聯絡系統管理者。</p>
      <p className="mt-6">
        <Link href="/" className={linkClass}>
          回首頁
        </Link>
      </p>
    </main>
  );
}
