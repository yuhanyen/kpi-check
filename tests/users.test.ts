import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { Role } from "@/lib/auth/roles";
import { cleanUserInput, createUser, setUserStatus, updateUser, validateUserInput } from "@/lib/users";
import { resetClock, setClock } from "@/lib/time";
import { resetDb } from "./helpers";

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
    const user = await prisma.user.findUniqueOrThrow({ where: { id }, include: { roles: true } });
    expect(user.email).toBe("ming@example.com");
    expect(user.activatedAt.toISOString()).toBe("2026-12-01T01:00:00.000Z");
    expect(user.roles.map((r) => r.role)).toEqual(["staff"]);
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
    const user = await prisma.user.findUniqueOrThrow({ where: { id }, include: { roles: true } });
    expect(user.name).toBe("王大明");
    expect(user.roles.map((r) => r.role).sort()).toEqual(["manager", "staff"]);
  });

  it("改成別人的 Email 時拒絕", async () => {
    await create({ email: "other@example.com" });
    const id = await create();
    const result = await updateUser(id, cleanUserInput({ ...base, email: "OTHER@example.com" }), null);
    expect(result.ok).toBe(false);
  });
});

describe("最後一位管理者保護（AC-2.6）", () => {
  it("不能停用最後一位管理者", async () => {
    const adminId = await create({ roles: [Role.admin] });
    const result = await setUserStatus(adminId, "disabled", null);
    expect(result.ok).toBe(false);
  });

  it("不能移除最後一位管理者的管理者角色", async () => {
    const adminId = await create({ roles: [Role.admin] });
    const result = await updateUser(adminId, cleanUserInput({ ...base, roles: [Role.staff] }), null);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.roles).toContain("最後一位系統管理者");
  });

  it("停用的管理者不算數", async () => {
    const adminA = await create({ roles: [Role.admin] });
    const adminB = await create({ email: "b@example.com", roles: [Role.admin] });
    expect((await setUserStatus(adminB, "disabled", null)).ok).toBe(true);
    expect((await setUserStatus(adminA, "disabled", null)).ok).toBe(false);
  });

  it("還有其他啟用中的管理者時可以停用", async () => {
    const adminA = await create({ roles: [Role.admin] });
    await create({ email: "b@example.com", roles: [Role.admin] });
    expect((await setUserStatus(adminA, "disabled", null)).ok).toBe(true);
  });
});

describe("停用與重新啟用（AC-2.4、AC-2.5）", () => {
  it("停用時刪除該人員所有登入狀態", async () => {
    const id = await create();
    await prisma.session.create({
      data: { userId: id, tokenHash: "x", expiresAt: new Date("2030-01-01T00:00:00Z") },
    });
    await setUserStatus(id, "disabled", null);
    expect(await prisma.session.count({ where: { userId: id } })).toBe(0);
    expect((await prisma.user.findUniqueOrThrow({ where: { id } })).status).toBe("disabled");
  });

  it("重新啟用時把啟用日改為現在", async () => {
    setClock(() => new Date("2026-12-01T01:00:00Z"));
    const id = await create();
    await setUserStatus(id, "disabled", null);
    setClock(() => new Date("2026-12-10T02:00:00Z"));
    await setUserStatus(id, "active", null);
    const user = await prisma.user.findUniqueOrThrow({ where: { id } });
    expect(user.status).toBe("active");
    expect(user.activatedAt.toISOString()).toBe("2026-12-10T02:00:00.000Z");
  });
});
