import { Suspense } from "react";
import { redirect } from "next/navigation";
import { homePathFor } from "@/lib/auth/roles";
import { getCurrentUser } from "@/lib/auth/session";

/** 首頁：未登入 → 登入頁；已登入 → 依角色前往各自的首頁。 */
async function HomeRedirect(): Promise<never> {
  const user = await getCurrentUser();
  redirect(user ? homePathFor(user.roles) : "/login");
}

export default function Home() {
  return (
    <Suspense fallback={<p className="p-6">讀取中…</p>}>
      <HomeRedirect />
    </Suspense>
  );
}
