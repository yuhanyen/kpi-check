import { Suspense } from "react";
import type { Metadata } from "next";
import { requireRole } from "@/lib/auth/guard";
import { Role } from "@/lib/auth/roles";

export const metadata: Metadata = {
  title: "主管總覽｜每日工作成果填報系統",
};

// 主管首頁。填報總覽在 task.md 第 4 部分建置。
async function ManagerHome() {
  const user = await requireRole(Role.manager);
  return (
    <>
      <h1 className="text-2xl font-semibold">主管總覽</h1>
      <p className="mt-4">{user.name} 您好。</p>
      <p className="mt-2 text-zinc-600 dark:text-zinc-400">填報總覽建置中。</p>
    </>
  );
}

export default function ManagerHomePage() {
  return (
    <section>
      <Suspense fallback={<p className="text-zinc-500">讀取中…</p>}>
        <ManagerHome />
      </Suspense>
    </section>
  );
}
