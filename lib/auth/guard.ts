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

/** 具備其中任一角色即可（例如指標儀表板：主管或管理員，AC-12.4）。 */
export async function requireAnyRole(roles: Role[]): Promise<CurrentUser> {
  const user = await requireUser();
  if (!roles.some((role) => user.roles.includes(role))) redirect("/forbidden");
  return user;
}

/**
 * 會修改資料的 Server Action 專用（AC-2.7）：管理員正在「切換身份檢視」時一律拒絕，導向說明頁。
 * 新增任何會寫入資料的動作都要用這個，不要用上面的 requireRole。
 */
export async function requireWriteRole(role: Role): Promise<CurrentUser> {
  const user = await requireRole(role);
  if (user.viewAs) redirect("/view-only");
  return user;
}
