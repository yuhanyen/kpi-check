import { beforeEach, describe, expect, it } from "vitest";
import { C } from "@/lib/db";
import type { AuditLogDoc, DepartmentDoc, UserDoc } from "@/lib/models";
import { Role } from "@/lib/auth/roles";
import {
  cleanDepartmentInput,
  createDepartment,
  deleteDepartment,
  departmentOptions,
  listDepartments,
  updateDepartment,
} from "@/lib/departments";
import { cleanUserInput, createUser } from "@/lib/users";
import { all, get, makeUser, resetDb } from "./helpers";

let adminId: number;
beforeEach(async () => {
  await resetDb();
  adminId = await makeUser("admin@example.com", [Role.admin]);
});

async function add(name: string, parentId: number | null = null): Promise<number> {
  const result = await createDepartment({ name, parentId }, adminId);
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.id;
}

async function addMember(email: string, unit: string): Promise<number> {
  const result = await createUser(cleanUserInput({ name: email.split("@")[0], email, unit, roles: [Role.staff] }), null);
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.userId;
}

describe("部門：新增", () => {
  it("建立企業與各層部門，並依樹狀順序列出", async () => {
    const company = await add("某某公司");
    const plan = await add("企劃處", company);
    await add("行政處", company);
    await add("企劃一組", plan);

    expect(departmentOptions(await listDepartments()).map((o) => `${o.depth}:${o.name}`)).toEqual([
      "0:某某公司",
      "1:企劃處",
      "2:企劃一組",
      "1:行政處",
    ]);
    const logs = await all<AuditLogDoc>(C.auditLogs, { entity: "department" });
    expect(logs).toHaveLength(4);
    expect(JSON.parse(logs[1].after!)).toEqual({ label: "企劃處", parent: "某某公司" });
  });

  it("名稱必填、不可重複，上層部門必須存在", async () => {
    await add("某某公司");
    expect(await createDepartment(cleanDepartmentInput({ name: "  " }), adminId)).toMatchObject({ ok: false, errors: { name: "請填寫部門名稱" } });
    expect(await createDepartment(cleanDepartmentInput({ name: " 某某公司 " }), adminId)).toMatchObject({
      ok: false,
      errors: { name: "已有「某某公司」這個部門" },
    });
    expect(await createDepartment({ name: "企劃處", parentId: 999 }, adminId)).toMatchObject({
      ok: false,
      errors: { parentId: "找不到上層部門，可能已被刪除" },
    });
    expect(await listDepartments()).toHaveLength(1);
  });
});

describe("部門：修改", () => {
  it("改名時，該部門的人員一併改成新名稱", async () => {
    const id = await add("企劃處");
    const member = await addMember("a@example.com", "企劃處");
    const other = await addMember("b@example.com", "行政處");

    expect(await updateDepartment(id, { name: "策略處", parentId: null }, adminId)).toEqual({ ok: true, id });
    expect((await get<DepartmentDoc>(C.departments, id)).name).toBe("策略處");
    expect((await get<UserDoc>(C.users, member)).unit).toBe("策略處");
    expect((await get<UserDoc>(C.users, other)).unit).toBe("行政處");
  });

  it("不能把上層部門設成自己或自己底下的部門", async () => {
    const company = await add("某某公司");
    const plan = await add("企劃處", company);
    const team = await add("企劃一組", plan);
    const message = "上層部門不能是自己或自己底下的部門";

    expect(await updateDepartment(plan, { name: "企劃處", parentId: plan }, adminId)).toMatchObject({ ok: false, errors: { parentId: message } });
    expect(await updateDepartment(company, { name: "某某公司", parentId: team }, adminId)).toMatchObject({ ok: false, errors: { parentId: message } });
    // 搬到別的上層是可以的
    expect(await updateDepartment(team, { name: "企劃一組", parentId: company }, adminId)).toEqual({ ok: true, id: team });
    expect((await get<DepartmentDoc>(C.departments, team)).parentId).toBe(company);
  });

  it("沒有變更時不寫稽核紀錄", async () => {
    const id = await add("某某公司");
    await updateDepartment(id, { name: "某某公司", parentId: null }, adminId);
    expect(await all(C.auditLogs, { entity: "department", action: "update" })).toHaveLength(0);
  });
});

describe("部門：刪除", () => {
  it("底下還有子部門或人員時不能刪", async () => {
    const company = await add("某某公司");
    const plan = await add("企劃處", company);
    await addMember("a@example.com", "企劃處");

    expect(await deleteDepartment(company, adminId)).toMatchObject({ ok: false });
    expect(await deleteDepartment(plan, adminId)).toMatchObject({ ok: false });
    expect(await listDepartments()).toHaveLength(2);
  });

  it("空的部門可以刪除", async () => {
    const company = await add("某某公司");
    const plan = await add("企劃處", company);
    expect(await deleteDepartment(plan, adminId)).toEqual({ ok: true });
    expect((await listDepartments()).map((d) => d.name)).toEqual(["某某公司"]);
    expect(await deleteDepartment(plan, adminId)).toMatchObject({ ok: false });
  });
});
