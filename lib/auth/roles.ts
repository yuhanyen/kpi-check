import { Role } from "@/lib/enums";

export { Role };

/** 角色顯示順序：一般同仁 → 主管 → 系統管理員 → 經營者 */
export const ROLES: Role[] = [Role.staff, Role.manager, Role.admin, Role.owner];

export const ROLE_LABELS: Record<Role, string> = {
  staff: "一般同仁",
  manager: "主管",
  admin: "系統管理員",
  owner: "經營者",
};

/** 各角色的首頁 */
export const ROLE_HOME: Record<Role, string> = {
  staff: "/staff",
  manager: "/manager/today",
  admin: "/admin",
  owner: "/manager/today",
};

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as string[]).includes(value);
}

/**
 * 實際擁有的權限：經營者是最高權限，自動具備主管與系統管理員的權限（不含一般同仁，經營者不必填報）。
 * 登入後的權限檢查與導覽列都用這個結果；人員資料裡存的仍是勾選的角色。
 */
export function effectiveRoles(roles: readonly Role[]): Role[] {
  if (!roles.includes(Role.owner)) return [...roles];
  return ROLES.filter((role) => roles.includes(role) || role === Role.manager || role === Role.admin);
}

/** 登入後要去的首頁：有同仁角色先去填報頁，其次主管、管理員。 */
export function homePathFor(roles: readonly Role[]): string {
  const first = ROLES.find((role) => roles.includes(role));
  return first ? ROLE_HOME[first] : "/forbidden";
}
