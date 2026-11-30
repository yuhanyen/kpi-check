import { Role } from "@/generated/prisma/enums";

export { Role };

/** 角色顯示順序：同仁 → 主管 → 系統管理者 */
export const ROLES: Role[] = [Role.staff, Role.manager, Role.admin];

export const ROLE_LABELS: Record<Role, string> = {
  staff: "同仁",
  manager: "主管",
  admin: "系統管理者",
};

/** 各角色的首頁 */
export const ROLE_HOME: Record<Role, string> = {
  staff: "/staff",
  manager: "/manager",
  admin: "/admin",
};

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as string[]).includes(value);
}

/** 登入後要去的首頁：有同仁角色先去填報頁，其次主管、管理者。 */
export function homePathFor(roles: readonly Role[]): string {
  const first = ROLES.find((role) => roles.includes(role));
  return first ? ROLE_HOME[first] : "/forbidden";
}
