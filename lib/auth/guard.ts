import "server-only";
import { redirect } from "next/navigation";
import { getCurrentUser, type CurrentUser } from "@/lib/auth/session";
import type { Role } from "@/lib/auth/roles";

/**
 * 權限檢查（AC-1.4）。每個受保護的頁面與 Server Action 開頭都要呼叫。
 * 未登入 → 登入頁；角色不符 → 無權限頁。
 */
export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

export async function requireRole(role: Role): Promise<CurrentUser> {
  const user = await requireUser();
  if (!user.roles.includes(role)) redirect("/forbidden");
  return user;
}
