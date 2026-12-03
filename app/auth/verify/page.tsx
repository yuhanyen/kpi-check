import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { resendLoginLinkAction, setPasswordAction } from "@/app/auth/actions";
import { linkClass } from "@/components/ui";
import { inspectLoginToken, LOGIN_TOKEN_MINUTES } from "@/lib/auth/login";
import { PASSWORD_MIN_LENGTH } from "@/lib/auth/password";
import { ResendForm } from "./resend-form";
import { SetPasswordForm } from "./set-password-form";

export const metadata: Metadata = {
  title: "設定密碼｜每日工作成果填報系統",
};

/**
 * 設定密碼頁（信中連結）：開啟連結不會消耗 token，送出新密碼才會（見 lib/auth/login.ts 說明）。
 */
async function VerifyContent({ searchParams }: { searchParams: PageProps<"/auth/verify">["searchParams"] }) {
  // 連結是否過期要以「請求當下」的時間判斷，不能預先產生
  await connection();
  const params = await searchParams;
  const token = typeof params.token === "string" ? params.token : "";
  const status = await inspectLoginToken(token);

  if (status === "valid") {
    return <SetPasswordForm action={setPasswordAction.bind(null, token)} minLength={PASSWORD_MIN_LENGTH} />;
  }

  return (
    <div className="mt-6">
      <p role="alert" className="rounded-md bg-amber-50 p-3 text-amber-900 dark:bg-amber-950 dark:text-amber-200">
        連結已失效。設定密碼的連結在 {LOGIN_TOKEN_MINUTES} 分鐘內有效，而且只能使用一次。
      </p>
      {status === "invalid" ? (
        <p className="mt-6">
          <Link href="/login/password" className={linkClass}>
            重新申請設定密碼連結
          </Link>
        </p>
      ) : (
        <ResendForm action={resendLoginLinkAction.bind(null, token)} />
      )}
      <p className="mt-6">
        <Link href="/login" className={linkClass}>
          回登入頁
        </Link>
      </p>
    </div>
  );
}

export default function VerifyPage({ searchParams }: PageProps<"/auth/verify">) {
  return (
    <main className="mx-auto w-full max-w-md flex-1 px-6 py-16">
      <h1 className="text-2xl font-semibold">設定密碼</h1>
      <Suspense fallback={<p className="mt-6">確認連結中…</p>}>
        <VerifyContent searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
