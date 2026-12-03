/**
 * 管理員「切換身份檢視」的規則（AC-2.7）。純判斷，不查資料庫。
 * 檢視是唯讀的：只能看畫面，不能修改資料（見 lib/auth/guard.ts 的 requireWrite…）。
 */
import { UserStatus } from "@/lib/enums";
import { Role } from "@/lib/auth/roles";

/** 這位管理員能不能以 target 的身份檢視；可以時回傳 null，否則回傳原因。 */
export function viewAsError(
  admin: { id: number; roles: readonly Role[] },
  target: { id: number; status: UserStatus },
): string | null {
  if (!admin.roles.includes(Role.admin)) return "只有系統管理員可以切換身份檢視";
  if (target.id === admin.id) return "不能切換成自己";
  if (target.status !== UserStatus.active) return "這位人員已停用，無法切換身份檢視";
  return null;
}
