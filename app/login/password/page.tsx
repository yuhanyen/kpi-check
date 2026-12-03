import type { Metadata } from "next";
import Link from "next/link";
import { linkClass } from "@/components/ui";
import { RequestLinkForm } from "./request-link-form";

export const metadata: Metadata = {
  title: "設定密碼｜每日工作成果填報系統",
};

/** 第一次使用或忘記密碼：輸入 Email，收信後設定密碼（AC-1.2）。 */
export default function RequestPasswordLinkPage() {
  const isDev = process.env.NODE_ENV !== "production";

  return (
    <main className="mx-auto w-full max-w-md flex-1 px-6 py-16">
      <h1 className="text-2xl font-semibold">設定密碼</h1>
      <p className="mt-2 text-zinc-600 dark:text-zinc-400">
        第一次使用或忘記密碼時，請輸入您的 Email，系統會寄一封設定密碼的連結給您。設定完成後，之後直接用 Email
        與密碼登入即可。
      </p>
      <RequestLinkForm />
      <p className="mt-6">
        <Link href="/login" className={linkClass}>
          回登入頁
        </Link>
      </p>
      {isDev && (
        <p className="mt-10 text-sm text-zinc-500">
          開發模式：設定密碼的信會出現在
          <Link href="/dev/mailbox" className={linkClass}>
            開發信箱
          </Link>
          。
        </p>
      )}
    </main>
  );
}
