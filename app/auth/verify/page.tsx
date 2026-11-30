import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { completeLoginAction, resendLoginLinkAction } from "@/app/auth/actions";
import { linkClass, primaryButtonClass } from "@/components/ui";
import { inspectLoginToken, LOGIN_TOKEN_MINUTES } from "@/lib/auth/login";
import { ResendForm } from "./resend-form";

export const metadata: Metadata = {
  title: "確認登入｜每日工作成果填報系統",
};

/**
 * 確認登入頁：開啟連結不會消耗 token，按下「登入」才會（見 lib/auth/login.ts 說明）。
 */
async function VerifyContent({ searchParams }: { searchParams: PageProps<"/auth/verify">["searchParams"] }) {
  // 連結是否過期要以「請求當下」的時間判斷，不能預先產生
  await connection();
  const params = await searchParams;
  const token = typeof params.token === "string" ? params.token : "";
  const status = await inspectLoginToken(token);

  if (status === "valid") {
    return (
      <form action={completeLoginAction.bind(null, token)} className="mt-6 space-y-4">
        <p>請按下按鈕完成登入。</p>
        <button type="submit" className={`${primaryButtonClass} w-full`}>
          登入
        </button>
      </form>
    );
  }

  return (
    <div className="mt-6">
      <p role="alert" className="rounded-md bg-amber-50 p-3 text-amber-900 dark:bg-amber-950 dark:text-amber-200">
        連結已失效。登入連結在 {LOGIN_TOKEN_MINUTES} 分鐘內有效，而且只能使用一次。
      </p>
      {status === "invalid" ? (
        <p className="mt-6">
          <Link href="/login" className={linkClass}>
            回登入頁重新申請
          </Link>
        </p>
      ) : (
        <ResendForm action={resendLoginLinkAction.bind(null, token)} />
      )}
    </div>
  );
}

export default function VerifyPage({ searchParams }: PageProps<"/auth/verify">) {
  return (
    <main className="mx-auto w-full max-w-md flex-1 px-6 py-16">
      <h1 className="text-2xl font-semibold">確認登入</h1>
      <Suspense fallback={<p className="mt-6">確認連結中…</p>}>
        <VerifyContent searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
