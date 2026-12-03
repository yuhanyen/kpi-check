import type { Metadata } from "next";
import Link from "next/link";
import { linkClass } from "@/components/ui";
import { LoginForm } from "./login-form";

export const metadata: Metadata = {
  title: "登入｜每日工作成果填報系統",
};

export default function LoginPage() {
  return (
    <main className="mx-auto w-full max-w-md flex-1 px-6 py-16">
      <h1 className="text-2xl font-semibold">每日工作成果填報系統</h1>
      <p className="mt-2 text-zinc-600 dark:text-zinc-400">請輸入 Email 與密碼登入。</p>
      <LoginForm />
      <p className="mt-6">
        <Link href="/login/password" className={linkClass}>
          第一次使用或忘記密碼？
        </Link>
      </p>
    </main>
  );
}
