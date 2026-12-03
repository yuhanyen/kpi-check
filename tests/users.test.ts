import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { C, col } from "@/lib/db";
import type { UserDoc } from "@/lib/models";
import { effectiveRoles, homePathFor, Role } from "@/lib/auth/roles";
import { cleanUserInput, createUser, listOwners, setUserStatus, updateUser, validateUserInput } from "@/lib/users";
import { resetClock, setClock } from "@/lib/time";
import { count, get, resetDb } from "./helpers";

const base = { name: "王小明", email: "ming@example.com", unit: "", title: "", roles: [Role.staff] as Role[] };

async function create(overrides: Partial<typeof base> = {}) {
  const result = await createUser(cleanUserInput({ ...base, ...overrides }), null);
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.userId;
}

beforeEach(resetDb);
afterEach(resetClock);

describe("欄位檢查（AC-2.3）", () => {
  it("姓名、Email、角色缺漏時回報對應欄位", () => {
    const errors = validateUserInput(cleanUserInput({ name: " ", email: "", roles: [] }));
    expect(errors.name).toBeDefined();
    expect(errors.email).toBeDefined();
    expect(errors.roles).toBeDefined();
  });

  it("Email 格式錯誤", () => {
    expect(validateUserInput(cleanUserInput({ ...base, email: "abc@" })).email).toBe("Email 格式不正確");
  });

  it("不合法的角色值會被排除", () => {
    expect(cleanUserInput({ ...base, roles: ["staff", "boss", "staff"] }).roles).toEqual(["staff"]);
  });
});

describe("新增人員（T1-1、AC-2.1、AC-2.3）", () => {
  it("新增後 Email 存成小寫、啟用日為現在時間", async () => {
    setClock(() => new Date("2026-12-01T01:00:00Z"));
    const id = await create({ email: "Ming@Example.COM" });
    const user = await get<UserDoc>(C.users, id);
    expect(user.email).toBe("ming@example.com");
    expect(user.activatedAt.toISOString()).toBe("2026-12-01T01:00:00.000Z");
    expect(user.roles).toEqual(["staff"]);
  });

  it("Email 重複（不分大小寫）時拒絕", async () => {
    await create();
    const result = await createUser(cleanUserInput({ ...base, name: "另一人", email: "MING@example.com" }), null);
    expect(result).toEqual({ ok: false, errors: { email: "此 Email 已有人使用" } });
  });
});

describe("編輯人員", () => {
  it("可修改資料與角色", async () => {
    const id = await create();
    const result = await updateUser(id, cleanUserInput({ ...base, name: "王大明", roles: ["staff", "manager"] }), null);
    expect(result.ok).toBe(true);
    const user = await get<UserDoc>(C.users, id);
    expect(user.name).toBe("王大明");
    expect([...user.roles].sort()).toEqual(["manager", "staff"]);
  });

  it("改成別人的 Email 時拒絕", async () => {
    await create({ email: "other@example.com" });
    const id = await create();
    const result = await updateUser(id, cleanUserInput({ ...base, email: "OTHER@example.com" }), null);
    expect(result.ok).toBe(false);
  });
});

describe("最後一位管理員保護（AC-2.6）", () => {
  it("不能停用最後一位管理員", async () => {
    const adminId = await create({ roles: [Role.admin] });
    const result = await setUserStatus(adminId, "disabled", null);
    expect(result.ok).toBe(false);
  });

  it("不能移除最後一位管理員的管理員角色", async () => {
    const adminId = await create({ roles: [Role.admin] });
    const result = await updateUser(adminId, cleanUserInput({ ...base, roles: [Role.staff] }), null);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.roles).toContain("最後一位系統管理員");
  });

  it("停用的管理員不算數", async () => {
    const adminA = await create({ roles: [Role.admin] });
    const adminB = await create({ email: "b@example.com", roles: [Role.admin] });
    expect((await setUserStatus(adminB, "disabled", null)).ok).toBe(true);
    expect((await setUserStatus(adminA, "disabled", null)).ok).toBe(false);
  });

  it("還有其他啟用中的管理員時可以停用", async () => {
    const adminA = await create({ roles: [Role.admin] });
    await create({ email: "b@example.com", roles: [Role.admin] });
    expect((await setUserStatus(adminA, "disabled", null)).ok).toBe(true);
  });
});

describe("停用與重新啟用（AC-2.4、AC-2.5）", () => {
  it("停用時刪除該人員所有登入狀態", async () => {
    const id = await create();
    await col(C.sessions).doc("x").create({ userId: id, expiresAt: new Date("2030-01-01T00:00:00Z"), createdAt: new Date() });
    await setUserStatus(id, "disabled", null);
    expect(await count(C.sessions, { userId: id })).toBe(0);
    expect((await get<UserDoc>(C.users, id)).status).toBe("disabled");
  });

  it("重新啟用時把啟用日改為現在", async () => {
    setClock(() => new Date("2026-12-01T01:00:00Z"));
    const id = await create();
    await setUserStatus(id, "disabled", null);
    setClock(() => new Date("2026-12-10T02:00:00Z"));
    await setUserStatus(id, "active", null);
    const user = await get<UserDoc>(C.users, id);
    expect(user.status).toBe("active");
    expect(user.activatedAt.toISOString()).toBe("2026-12-10T02:00:00.000Z");
  });
});

describe("經營者：最高權限，全系統一位（AC-2.9）", () => {
  const input = (overrides: Partial<typeof base>) => cleanUserInput({ ...base, ...overrides });
  const rolesOf = async (id: number) => (await get<UserDoc>(C.users, id)).roles;

  it("經營者自動具備主管與系統管理員的權限，不含一般同仁", () => {
    expect(effectiveRoles([Role.owner])).toEqual(["manager", "admin", "owner"]);
    expect(effectiveRoles([Role.staff, Role.owner])).toEqual(["staff", "manager", "admin", "owner"]);
    expect(effectiveRoles([Role.staff])).toEqual(["staff"]);
    expect(homePathFor([Role.owner])).toBe("/manager/today");
  });

  it("還沒有經營者時，管理員可以指定第一位；之後管理員不能再指定或修改經營者", async () => {
    const adminId = await create({ email: "admin@example.com", roles: [Role.admin] });
    const bossId = await create({ email: "boss@example.com", name: "老闆", roles: [Role.manager] });
    const otherId = await create({ email: "other@example.com", roles: [Role.staff] });

    expect((await updateUser(bossId, input({ email: "boss@example.com", name: "老闆", roles: ["manager", "owner"] }), adminId)).ok).toBe(true);
    expect((await listOwners()).map((u) => u.id)).toEqual([bossId]);

    const grant = await updateUser(otherId, input({ email: "other@example.com", roles: ["staff", "owner"] }), adminId);
    expect(grant).toMatchObject({ ok: false, errors: { roles: "只有經營者可以把經營者移轉給其他人" } });
    const edit = await updateUser(bossId, input({ email: "boss@example.com", name: "改名", roles: ["manager", "owner"] }), adminId);
    expect(edit).toMatchObject({ ok: false, message: "只有經營者本人可以修改經營者的資料" });
    expect((await get<UserDoc>(C.users, bossId)).name).toBe("老闆");
  });

  it("已有經營者時，不能直接新增另一位經營者", async () => {
    await create({ email: "boss@example.com", roles: [Role.owner] });
    const result = await createUser(input({ email: "b@example.com", roles: ["owner"] }), null);
    expect(result.ok).toBe(false);
    expect(await count(C.users)).toBe(1);
  });

  it("經營者把權限移轉給別人：原經營者卸下，沒有其他角色時改為主管與系統管理員，並留下稽核紀錄", async () => {
    const bossId = await create({ email: "boss@example.com", roles: [Role.owner] });
    const nextId = await create({ email: "next@example.com", roles: [Role.staff] });
    const audits = await count(C.auditLogs);

    expect((await updateUser(nextId, input({ email: "next@example.com", roles: ["staff", "owner"] }), bossId)).ok).toBe(true);
    expect(await rolesOf(nextId)).toEqual(["staff", "owner"]);
    expect(await rolesOf(bossId)).toEqual(["manager", "admin"]);
    expect((await listOwners()).map((u) => u.id)).toEqual([nextId]);
    expect(await count(C.auditLogs)).toBe(audits + 2);
  });

  it("經營者不能直接移除自己的經營者角色，也不能被停用", async () => {
    const bossId = await create({ email: "boss@example.com", roles: [Role.manager, Role.owner] });
    const remove = await updateUser(bossId, input({ email: "boss@example.com", roles: ["manager"] }), bossId);
    expect(remove.ok).toBe(false);
    expect(await setUserStatus(bossId, "disabled", bossId)).toMatchObject({ ok: false });
    expect(await rolesOf(bossId)).toEqual(["manager", "owner"]);
    // 自己的其他資料可以改
    expect((await updateUser(bossId, input({ email: "boss@example.com", name: "新名字", roles: ["manager", "owner"] }), bossId)).ok).toBe(true);
  });

  it("停用中的人員不能擔任經營者", async () => {
    const id = await create();
    await setUserStatus(id, "disabled", null);
    expect((await updateUser(id, input({ roles: ["staff", "owner"] }), null)).ok).toBe(false);
  });
});
