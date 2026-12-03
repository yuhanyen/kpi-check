import "server-only";
import { cookies } from "next/headers";
import { cleanKeepIds } from "@/lib/overview";
import { now } from "@/lib/time";

/**
 * 填報總覽「未回應」清單的暫留名單：主管剛回應過的成果先留在原位，方便接著評分或留言。
 * 記在 cookie（只在 /manager 底下送出），並綁定當時的篩選條件（view）：
 * 換了篩選或頁碼、超過 15 分鐘、或主管按「從清單移除」之後就不再保留。
 * 這只影響畫面上列出哪些成果，不影響任何權限。
 */
const COOKIE_NAME = "kpi_overview_keep";
const KEEP_MINUTES = 15;

type KeepCookie = { view: string; ids: number[]; at: number };

/** 目前這個畫面（view＝網址路徑加篩選條件）暫留的成果編號。 */
export async function readKeepIds(view: string): Promise<number[]> {
  const raw = (await cookies()).get(COOKIE_NAME)?.value;
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as Partial<KeepCookie>;
    if (parsed.view !== view || !Array.isArray(parsed.ids) || typeof parsed.at !== "number") return [];
    if (now().getTime() - parsed.at > KEEP_MINUTES * 60 * 1000) return [];
    return cleanKeepIds(parsed.ids);
  } catch {
    return [];
  }
}

/** 只能在 Server Action 呼叫。 */
export async function writeKeepIds(view: string, ids: readonly unknown[]): Promise<void> {
  const value: KeepCookie = { view, ids: cleanKeepIds(ids), at: now().getTime() };
  (await cookies()).set(COOKIE_NAME, JSON.stringify(value), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/manager",
    maxAge: KEEP_MINUTES * 60,
  });
}

/** 只能在 Server Action 呼叫。 */
export async function clearKeepIds(): Promise<void> {
  (await cookies()).set(COOKIE_NAME, "", { path: "/manager", maxAge: 0 });
}
