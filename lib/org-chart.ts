/**
 * 組織圖：以部門樹（企業 → 部門 → 子部門…）為骨架，把人員依「單位」掛到同名的部門上。
 * 每個部門上層是主管、下層是同仁。單位沒有對應到任何部門的人員，另外依單位名稱分組列出。
 */
import { UserStatus } from "@/lib/enums";
import { Role } from "@/lib/auth/roles";
import type { DepartmentDoc, UserDoc } from "@/lib/models";

export type OrgPerson = { id: number; name: string; title: string; isAdmin: boolean; isOwner: boolean };

export type OrgUnit = {
  /** 部門（單位）名稱；沒有填單位的人歸在 NO_UNIT */
  name: string;
  managers: OrgPerson[];
  members: OrgPerson[];
};

export type OrgNode = OrgUnit & {
  id: number;
  children: OrgNode[];
  /** 這個部門加上底下所有子部門的人數 */
  total: number;
};

export type OrgChart = {
  /** 最上層的部門（通常只有一個：企業本身） */
  roots: OrgNode[];
  /** 單位沒有對應到部門的人員，依單位名稱分組；「未設定單位」排最後 */
  unassigned: OrgUnit[];
  /** 啟用中的人員總數 */
  total: number;
};

export const NO_UNIT = "未設定單位";

type OrgUser = Pick<UserDoc, "id" | "name" | "unit" | "title" | "status" | "roles">;
type OrgDepartment = Pick<DepartmentDoc, "id" | "name" | "parentId">;

const byName = (a: OrgPerson, b: OrgPerson) => a.name.localeCompare(b.name, "zh-TW");

/** 只列啟用中的人員。同一層的部門依建立順序排列；上層部門不存在的部門視為最上層。 */
export function buildOrgChart(departments: readonly OrgDepartment[], users: readonly OrgUser[]): OrgChart {
  const nodes = new Map<number, OrgNode>();
  const nodeByName = new Map<string, OrgNode>();
  for (const dept of [...departments].sort((a, b) => a.id - b.id)) {
    const node: OrgNode = { id: dept.id, name: dept.name, managers: [], members: [], children: [], total: 0 };
    nodes.set(dept.id, node);
    nodeByName.set(dept.name, node);
  }

  const loose = new Map<string, OrgUnit>();
  let total = 0;
  for (const user of users) {
    if (user.status !== UserStatus.active) continue;
    total += 1;
    const unitName = user.unit.trim();
    let unit: OrgUnit | undefined = nodeByName.get(unitName);
    if (!unit) {
      const name = unitName || NO_UNIT;
      unit = loose.get(name);
      if (!unit) {
        unit = { name, managers: [], members: [] };
        loose.set(name, unit);
      }
    }
    const isOwner = user.roles.includes(Role.owner);
    const person: OrgPerson = { id: user.id, name: user.name, title: user.title, isAdmin: user.roles.includes(Role.admin), isOwner };
    // 經營者與主管排在部門的上層
    (isOwner || user.roles.includes(Role.manager) ? unit.managers : unit.members).push(person);
  }
  for (const unit of [...nodes.values(), ...loose.values()]) {
    unit.managers.sort((a, b) => Number(b.isOwner) - Number(a.isOwner) || byName(a, b));
    unit.members.sort(byName);
  }

  const roots: OrgNode[] = [];
  for (const dept of departments) {
    const node = nodes.get(dept.id)!;
    const parent = dept.parentId !== null && dept.parentId !== dept.id ? nodes.get(dept.parentId) : undefined;
    (parent ? parent.children : roots).push(node);
  }
  const byId = (a: OrgNode, b: OrgNode) => a.id - b.id;
  const finish = (node: OrgNode): number => {
    node.children.sort(byId);
    node.total = node.managers.length + node.members.length + node.children.reduce((sum, child) => sum + finish(child), 0);
    return node.total;
  };
  roots.sort(byId).forEach(finish);

  const unassigned = [...loose.values()].sort(
    (a, b) => Number(a.name === NO_UNIT) - Number(b.name === NO_UNIT) || a.name.localeCompare(b.name, "zh-TW"),
  );
  return { roots, unassigned, total };
}
