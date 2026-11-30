import { Suspense } from "react";
import type { Metadata } from "next";
import { requireRole } from "@/lib/auth/guard";
import { Role } from "@/lib/auth/roles";

export const metadata: Metadata = {
  title: "今日填報｜每日工作成果填報系統",
};

// 同仁首頁。填報功能在 task.md 第 3 部分建置。
async function StaffHome() {
  const user = await requireRole(Role.staff);
  return (
    <>
      <h1 className="text-2xl font-semibold">今日填報</h1>
      <p className="mt-4">{user.name} 您好。</p>
      <p className="mt-2 text-zinc-600 dark:text-zinc-400">填報功能建置中。</p>
    </>
  );
}

export default function StaffHomePage() {
  return (
    <section>
      <Suspense fallback={<p className="text-zinc-500">讀取中…</p>}>
        <StaffHome />
      </Suspense>
    </section>
  );
}
