import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { linkClass } from "@/components/ui";
import { ACTION_TOKEN_DAYS, checkActionToken } from "@/lib/auth/link-tokens";
import { formatQuant } from "@/lib/entry-rules";
import { formatDateLabel } from "@/lib/time";
import { confirmLinkAction } from "./actions";
import { ConfirmForm } from "./confirm-form";

export const metadata: Metadata = {
  title: "確認回應｜每日工作成果填報系統",
  robots: { index: false },
};

const ACTION_TEXT = {
  like: { title: "按 👍", button: "確認按 👍" },
  star: { title: "選為亮點 ⭐", button: "確認選為亮點 ⭐" },
} as const;

/**
 * 信件動作確認頁（AC-6.4、AC-6.5）：開啟連結只顯示成果內容，不記錄任何回應；
 * 按下「確認」（POST）才記錄。過期或無效時顯示「連結已失效」並提供前往系統的連結。
 */
async function ConfirmContent({ searchParams }: { searchParams: PageProps<"/confirm">["searchParams"] }) {
  await connection();
  const params = await searchParams;
  const token = typeof params.token === "string" ? params.token : "";
  const check = await checkActionToken(token);

  if (!("entry" in check)) {
    return (
      <div className="mt-6">
        <p role="alert" className="rounded-md bg-amber-50 p-3 text-amber-900 dark:bg-amber-950 dark:text-amber-200">
          連結已失效。信件中的按鈕在 {ACTION_TOKEN_DAYS} 天內有效。
        </p>
        <p className="mt-6">
          <Link href="/manager" className={linkClass}>
            前往系統
          </Link>
        </p>
      </div>
    );
  }

  const { entry, action } = check;
  const quant = formatQuant(entry.quantValue, entry.quantUnit);
  return (
    <>
      <div className="mt-6 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800" data-testid="confirm-entry">
        <p className="text-sm text-zinc-500">
          {entry.userName}｜{formatDateLabel(entry.workDate)}
        </p>
        <p className="mt-2 break-words whitespace-pre-wrap">{entry.content}</p>
        {quant && <p className="mt-2 text-blue-800 dark:text-blue-300">{quant}</p>}
      </div>
      <p className="mt-4">
        要對這筆成果<strong>{ACTION_TEXT[action].title}</strong>嗎？
      </p>
      {check.status === "used" && <p className="mt-2 text-sm text-zinc-500">這個連結已確認過；再按一次不會重複記錄。</p>}
      <ConfirmForm action={confirmLinkAction.bind(null, token)} label={ACTION_TEXT[action].button} />
    </>
  );
}

export default function ConfirmPage({ searchParams }: PageProps<"/confirm">) {
  return (
    <main className="mx-auto w-full max-w-md flex-1 px-4 py-10">
      <p className="font-semibold">每日工作成果填報系統</p>
      <h1 className="mt-4 text-2xl font-semibold">確認回應</h1>
      <Suspense fallback={<p className="mt-6">確認連結中…</p>}>
        <ConfirmContent searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
