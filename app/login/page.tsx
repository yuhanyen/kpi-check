import type { Metadata } from "next";
import Link from "next/link";
import { linkClass } from "@/components/ui";
import { LoginForm } from "./login-form";

export const metadata: Metadata = {
  title: "登入｜每日工作成果填報系統",
};

export default function LoginPage() {
  const isDev = process.env.NODE_ENV !== "production";

  return (
    <main className="mx-auto w-full max-w-md flex-1 px-6 py-16">
      <h1 className="text-2xl font-semibold">每日工作成果填報系統</h1>
      <p className="mt-2 text-zinc-600 dark:text-zinc-400">
        輸入您的 Email，系統會寄一封登入連結給您，不需要密碼。
      </p>
      <LoginForm />
      {isDev && (
        <p className="mt-10 text-sm text-zinc-500">
          開發模式：登入信會出現在
          <Link href="/dev/mailbox" className={linkClass}>
            開發信箱
          </Link>
          。
        </p>
      )}
    </main>
  );
}
