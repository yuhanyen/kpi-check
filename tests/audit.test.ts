import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { Role } from "@/lib/auth/roles";
import { describeChanges } from "@/lib/audit";
import { cleanCalendarInput, setCalendarDay } from "@/lib/calendar";
import { cleanSettingsInput, updateSettings } from "@/lib/settings";
import { cleanUserInput, setUserStatus, updateUser } from "@/lib/users";
import { makeUser, resetDb } from "./helpers";

let adminId: number;
beforeEach(async () => {
  await resetDb();
  adminId = await makeUser("admin@example.com", [Role.admin], "管理者");
});

describe("人員變更的稽核紀錄", () => {
  it("建立人員時記錄；系統指令建立的操作者為 null", async () => {
    const log = await prisma.auditLog.findFirstOrThrow({ where: { entity: "user", entityId: String(adminId) } });
    expect(log.action).toBe("create");
    expect(log.actorId).toBeNull();
    expect(log.targetLabel).toBe("管理者（admin@example.com）");
  });

  it("編輯只記有變動的欄位；沒有變動不記錄", async () => {
    const id = await makeUser("mei@example.com", [Role.staff], "王小美");
    const input = { name: "王小美", email: "mei@example.com", unit: "企劃組", title: "", roles: ["staff", "manager"] };
    await updateUser(id, cleanUserInput(input), adminId);
    await updateUser(id, cleanUserInput(input), adminId);

    const logs = await prisma.auditLog.findMany({ where: { entity: "user", entityId: String(id), action: "update" } });
    expect(logs).toHaveLength(1);
    expect(logs[0].actorId).toBe(adminId);
    expect(describeChanges(logs[0])).toEqual([
      { field: "單位", before: "（空白）", after: "企劃組" },
      { field: "角色", before: "同仁", after: "同仁、主管" },
    ]);
  });

  it("停用與重新啟用", async () => {
    const id = await makeUser("mei@example.com");
    await setUserStatus(id, "disabled", adminId);
    await setUserStatus(id, "active", adminId);
    const logs = await prisma.auditLog.findMany({ where: { entityId: String(id) }, orderBy: { id: "asc" } });
    expect(logs.map((l) => l.action)).toEqual(["create", "disable", "enable"]);
    expect(describeChanges(logs[1])).toEqual([{ field: "狀態", before: "啟用", after: "停用" }]);
  });
});

describe("AC-13.6 修改一位人員、一天行事曆、一項設定", () => {
  it("產生三筆紀錄，含操作者、時間與變更內容", async () => {
    const id = await makeUser("mei@example.com", [Role.staff], "王小美");
    const since = await prisma.auditLog.count();

    await updateUser(id, cleanUserInput({ name: "王小美", email: "mei@example.com", title: "組長", roles: ["staff"] }), adminId);
    await setCalendarDay(adminId, cleanCalendarInput({ date: "2026-12-02", type: "holiday", note: "測試放假" }));
    await updateSettings(adminId, cleanSettingsInput({
      reminderTime: "17:00", digestTime: "09:00", feedbackTime: "17:30", highlightTime: "16:00", showScoreToStaff: "false", aiEnabled: "true",
    }));

    const logs = await prisma.auditLog.findMany({ orderBy: { id: "asc" }, skip: since, include: { actor: true } });
    expect(logs.map((l) => l.entity)).toEqual(["user", "calendar", "setting"]);
    expect(logs.every((l) => l.actor?.name === "管理者" && l.createdAt instanceof Date)).toBe(true);
    expect(logs.map((l) => describeChanges(l))).toEqual([
      [{ field: "職稱", before: "（空白）", after: "組長" }],
      [{ field: "類型", after: "放假" }, { field: "說明", after: "測試放假" }],
      [{ field: "催填信時間", before: "16:30", after: "17:00" }],
    ]);
  });
});
