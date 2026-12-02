import Link from "next/link";
import { linkClass } from "@/components/ui";

/** 找不到頁面（例如開啟不存在的成果編號）。 */
export default function NotFound() {
  return (
    <main className="mx-auto w-full max-w-md flex-1 px-6 py-16">
      <h1 className="text-2xl font-semibold">找不到這個頁面</h1>
      <p className="mt-4">網址可能有誤，或資料已不存在。</p>
      <p className="mt-6">
        <Link href="/" className={linkClass}>
          回首頁
        </Link>
      </p>
    </main>
  );
}
