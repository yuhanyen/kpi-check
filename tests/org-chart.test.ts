import { describe, expect, it } from "vitest";
import { Role, UserStatus } from "@/lib/enums";
import { buildOrgChart, NO_UNIT } from "@/lib/org-chart";

const user = (id: number, name: string, unit: string, roles: Role[], status: UserStatus = UserStatus.active) => ({
  id,
  name,
  unit,
  title: "",
  status,
  roles,
});
const dept = (id: number, name: string, parentId: number | null = null) => ({ id, name, parentId });

describe("組織圖", () => {
  it("依部門樹排列，人員掛在同名的部門，主管在上層", () => {
    const chart = buildOrgChart(
      [dept(1, "某某公司"), dept(2, "企劃處", 1), dept(3, "行政處", 1), dept(4, "企劃一組", 2)],
      [
        user(1, "總經理", "某某公司", [Role.manager]),
        user(2, "王處長", "企劃處", [Role.staff, Role.manager]),
        user(3, "李同仁", "企劃一組", [Role.staff]),
        user(4, "陳同仁", "企劃一組", [Role.staff]),
        user(5, "林管理", "行政處", [Role.admin]),
      ],
    );
    expect(chart.total).toBe(5);
    expect(chart.unassigned).toEqual([]);
    expect(chart.roots.map((n) => n.name)).toEqual(["某某公司"]);
    const company = chart.roots[0];
    expect(company.managers.map((p) => p.name)).toEqual(["總經理"]);
    expect(company.total).toBe(5);
    expect(company.children.map((n) => n.name)).toEqual(["企劃處", "行政處"]);
    const plan = company.children[0];
    expect(plan.managers.map((p) => p.name)).toEqual(["王處長"]);
    expect(plan.total).toBe(3);
    expect(plan.children[0].members.map((p) => p.name)).toEqual(["李同仁", "陳同仁"]);
    expect(company.children[1].members[0]).toMatchObject({ name: "林管理", isAdmin: true });
  });

  it("單位不在組織架構裡的人員另外分組；不列停用的人員", () => {
    const chart = buildOrgChart(
      [dept(1, "某某公司")],
      [
        user(1, "甲", "", [Role.staff]),
        user(2, "乙", "舊單位", [Role.manager]),
        user(3, "丙", "某某公司", [Role.staff], UserStatus.disabled),
      ],
    );
    expect(chart.total).toBe(2);
    expect(chart.roots[0].total).toBe(0);
    expect(chart.unassigned.map((u) => u.name)).toEqual(["舊單位", NO_UNIT]);
    expect(chart.unassigned[0].managers.map((p) => p.name)).toEqual(["乙"]);
  });

  it("沒有設定部門時，全部依單位分組；上層不存在的部門視為最上層", () => {
    expect(buildOrgChart([], [user(1, "甲", "企劃組", [Role.staff])]).unassigned.map((u) => u.name)).toEqual(["企劃組"]);
    expect(buildOrgChart([dept(2, "孤兒部門", 99)], []).roots.map((n) => n.name)).toEqual(["孤兒部門"]);
  });
});
