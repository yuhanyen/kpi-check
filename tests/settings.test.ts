import { beforeEach, describe, expect, it } from "vitest";
import { C } from "@/lib/db";
import type { AuditLogDoc, ListItemDoc } from "@/lib/models";
import { Role } from "@/lib/auth/roles";
import {
  addListItem,
  cleanSettingsInput,
  getSettings,
  isValidTime,
  listItems,
  removeListItem,
  SETTING_DEFAULTS,
  updateSettings,
} from "@/lib/settings";
import { all, count, get, makeUser, resetDb } from "./helpers";

let adminId: number;
beforeEach(async () => {
  await resetDb();
  adminId = await makeUser("admin@example.com", [Role.admin]);
});

const form = (overrides: Record<string, string> = {}) =>
  cleanSettingsInput({
    reminderTime: "16:30",
    digestTime: "09:00",
    feedbackTime: "17:30",
    highlightTime: "16:00",
    showScoreToStaff: "false",
    aiEnabled: "true",
    ...overrides,
  });

describe("預設值（spec.md Q-8、Q-6、附錄 B）", () => {
  it("寄信時間、分數顯示、AI 初評開關", async () => {
    expect(await getSettings()).toEqual({
      reminderTime: "16:30",
      digestTime: "09:00",
      feedbackTime: "17:30",
      highlightTime: "16:00",
      showScoreToStaff: false,
      aiEnabled: true,
    });
  });

  it("單位清單與空泛用語清單", async () => {
    expect((await listItems("unit")).map((i) => i.label)).toEqual(["件", "場", "人次", "份", "萬元", "%", "小時"]);
    expect((await listItems("vague_term")).map((i) => i.label)).toEqual([
      "持續辦理", "研議中", "配合辦理", "處理中", "進行中", "持續追蹤", "相關業務",
    ]);
  });

  it("預設清單只建立一次", async () => {
    await listItems("unit");
    await listItems("unit");
    expect(await count(C.units)).toBe(7);
  });
});

describe("寄信時間格式（AC-13.2）", () => {
  it("只接受 24 小時制 HH:MM", () => {
    for (const ok of ["00:00", "09:05", "16:30", "23:59"]) expect(isValidTime(ok)).toBe(true);
    for (const bad of ["24:00", "25:00", "9:00", "16:3", "16:60", "4:30 PM", "abc", ""]) expect(isValidTime(bad)).toBe(false);
  });

  it("格式錯誤時拒絕儲存，並指出是哪個欄位", async () => {
    const result = await updateSettings(adminId, form({ reminderTime: "25:00", highlightTime: "4:00" }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(Object.keys(result.errors).sort()).toEqual(["highlightTime", "reminderTime"]);
    expect(await getSettings()).toEqual(SETTING_DEFAULTS);
    expect(await count(C.auditLogs, { entity: "setting" })).toBe(0);
  });
});

describe("儲存設定", () => {
  it("儲存後讀到新值，稽核紀錄只記有變動的欄位", async () => {
    const result = await updateSettings(adminId, form({ reminderTime: "17:00", showScoreToStaff: "true" }));
    expect(result).toEqual({ ok: true, changed: true });
    expect(await getSettings()).toMatchObject({ reminderTime: "17:00", showScoreToStaff: true, digestTime: "09:00" });

    const [log] = await all<AuditLogDoc>(C.auditLogs, { entity: "setting" });
    expect(log.actorId).toBe(adminId);
    expect(JSON.parse(log.before!)).toEqual({ reminderTime: "16:30", showScoreToStaff: false });
    expect(JSON.parse(log.after!)).toEqual({ reminderTime: "17:00", showScoreToStaff: true });
  });

  it("沒有變動時不寫稽核紀錄", async () => {
    expect(await updateSettings(adminId, form())).toEqual({ ok: true, changed: false });
    expect(await count(C.auditLogs, { entity: "setting" })).toBe(0);
  });
});

describe("單位與空泛用語可增刪（AC-13.4）", () => {
  it("新增與刪除後清單跟著改變", async () => {
    expect(await addListItem("unit", adminId, " 公里 ")).toEqual({ ok: true });
    const share = (await listItems("unit")).find((i) => i.label === "份")!;
    expect(await removeListItem("unit", adminId, share.id)).toEqual({ ok: true });
    expect((await listItems("unit")).map((i) => i.label)).toEqual(["件", "場", "人次", "萬元", "%", "小時", "公里"]);
  });

  it("刪除是軟刪除，資料仍在（歷史資料照常顯示）", async () => {
    const item = (await listItems("unit"))[0];
    await removeListItem("unit", adminId, item.id);
    const row = await get<ListItemDoc>(C.units, item.id);
    expect(row.label).toBe("件");
    expect(row.deletedAt).not.toBeNull();
  });

  it("空白、過長、重複、「其他」時拒絕", async () => {
    expect((await addListItem("unit", adminId, "  ")).ok).toBe(false);
    expect((await addListItem("unit", adminId, "很".repeat(11))).ok).toBe(false);
    expect(await addListItem("unit", adminId, "件")).toEqual({ ok: false, error: "已有「件」" });
    expect((await addListItem("unit", adminId, "其他")).ok).toBe(false);
    expect((await addListItem("vague_term", adminId, "研議中")).ok).toBe(false);
  });

  it("刪除後可以再加回來；刪光後不會自動補回預設值", async () => {
    for (const item of await listItems("vague_term")) await removeListItem("vague_term", adminId, item.id);
    expect(await listItems("vague_term")).toEqual([]);
    expect((await addListItem("vague_term", adminId, "研議中")).ok).toBe(true);
    expect((await listItems("vague_term")).map((i) => i.label)).toEqual(["研議中"]);
  });

  it("增刪都有稽核紀錄", async () => {
    await addListItem("vague_term", adminId, "規劃中");
    const item = (await listItems("vague_term")).find((i) => i.label === "規劃中")!;
    await removeListItem("vague_term", adminId, item.id);
    const logs = await all<AuditLogDoc>(C.auditLogs, { entity: "vague_term" });
    expect(logs.map((l) => [l.action, l.targetLabel])).toEqual([["create", "規劃中"], ["delete", "規劃中"]]);
  });
});

describe("職稱清單可增刪（AC-2.8）", () => {
  it("預設沒有職稱；新增、重複、刪除", async () => {
    expect(await listItems("title")).toEqual([]);
    expect(await addListItem("title", adminId, " 處長 ")).toEqual({ ok: true });
    expect(await addListItem("title", adminId, "專員")).toEqual({ ok: true });
    expect((await addListItem("title", adminId, "處長")).ok).toBe(false);
    const items = await listItems("title");
    expect(items.map((i) => i.label)).toEqual(["處長", "專員"]);
    expect(await removeListItem("title", adminId, items[0].id)).toEqual({ ok: true });
    expect((await listItems("title")).map((i) => i.label)).toEqual(["專員"]);
    // 與量化單位清單互不影響
    expect((await listItems("unit")).length).toBe(7);
  });
});
