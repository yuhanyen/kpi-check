import type { Metadata } from "next";
import Link from "next/link";
import { linkClass } from "@/components/ui";

export const metadata: Metadata = {
  title: "檢視模式不能修改｜每日工作成果填報系統",
  robots: { index: false },
};

/** 管理員切換身份檢視時嘗試修改資料，會導向這裡（AC-2.7） */
export default function ViewOnlyPage() {
  return (
    <main className="mx-auto w-full max-w-md flex-1 px-6 py-16">
      <h1 className="text-2xl font-semibold">檢視模式不能修改資料</h1>
      <p className="mt-4">
        您正在以其他人員的身份檢視，只能看畫面，剛才的操作沒有儲存。如果要修改資料，請先按畫面上方的「結束檢視」回到自己的身份。
      </p>
      <p className="mt-6">
        <Link href="/" className={linkClass}>
          回首頁
        </Link>
      </p>
    </main>
  );
}
