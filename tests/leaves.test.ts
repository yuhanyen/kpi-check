import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { C } from "@/lib/db";
import type { AuditLogDoc, LeaveDoc } from "@/lib/models";
import { Role } from "@/lib/auth/roles";
import { cleanCalendarInput, setCalendarDay } from "@/lib/calendar";
import { getFillRequirement } from "@/lib/fill-requirement";
import {
  adminCreateLeave,
  adminDeleteLeave,
  adminUpdateLeave,
  cleanLeaveInput,
  createOwnLeave,
  deleteOwnLeave,
} from "@/lib/leaves";
import { setUserStatus } from "@/lib/users";
import { resetClock, setClock } from "@/lib/time";
import { all, count, makeUser, resetDb, taipei } from "./helpers";

// 今天設為 2026-12-07（週一）上午；前 2 個工作日為 12/04（五）、12/03（四）
const TODAY = "2026-12-07";

let adminId: number;
let staffId: number;
let otherId: number;

beforeEach(async () => {
  await resetDb();
  setClock(() => taipei("2026-11-30T09:00"));
  adminId = await makeUser("admin@example.com", [Role.admin]);
  staffId = await makeUser("mei@example.com");
  otherId = await makeUser("lin@example.com");
  setClock(() => taipei(`${TODAY}T10:00`));
});
afterEach(resetClock);

const own = (userId: number, startDate: string, endDate = "") =>
  createOwnLeave(userId, cleanLeaveInput({ startDate, endDate }));

describe("請假區間檢查（AC-3.4）", () => {
  it("結束日早於開始日時拒絕", async () => {
    const result = await own(staffId, "2026-12-10", "2026-12-09");
    expect(result).toEqual({ ok: false, errors: { endDate: "結束日不可早於開始日" } });
    expect(await count(C.leaves)).toBe(0);
  });

  it("結束日留空視為單日請假", async () => {
    const result = await own(staffId, "2026-12-10");
    expect(result.ok).toBe(true);
    const [leave] = await all<LeaveDoc>(C.leaves);
    expect([leave.startDate, leave.endDate]).toEqual(["2026-12-10", "2026-12-10"]);
  });

  it("與既有請假重疊時拒絕；不同人不算重疊", async () => {
    await own(staffId, "2026-12-10", "2026-12-12");
    const overlap = await own(staffId, "2026-12-12", "2026-12-15");
    expect(overlap.ok).toBe(false);
    if (!overlap.ok) expect(overlap.errors.form).toContain("重疊");
    expect((await own(otherId, "2026-12-10", "2026-12-12")).ok).toBe(true);
  });

  it("同仁只能補設今天及前 2 個工作日起的請假", async () => {
    const tooEarly = await own(staffId, "2026-12-02", "2026-12-08");
    expect(tooEarly.ok).toBe(false);
    if (!tooEarly.ok) expect(tooEarly.errors.startDate).toContain("2026/12/03（四）");
    expect((await own(staffId, "2026-12-03", "2026-12-08")).ok).toBe(true);
  });

  it("往前推算時跳過放假日", async () => {
    await setCalendarDay(adminId, cleanCalendarInput({ date: "2026-12-04", type: "holiday" }));
    expect((await own(staffId, "2026-12-02")).ok).toBe(true);
    expect((await own(staffId, "2026-12-01")).ok).toBe(false);
  });
});

describe("同仁刪除請假（AC-3.5）", () => {
  it("可刪除尚未開始的請假", async () => {
    const created = await own(staffId, "2026-12-10", "2026-12-11");
    if (!created.ok) throw new Error();
    expect(await deleteOwnLeave(staffId, created.leaveId)).toEqual({ ok: true });
  });

  it("已開始的請假不能自行刪除", async () => {
    const created = await own(staffId, "2026-12-04", "2026-12-08");
    if (!created.ok) throw new Error();
    const result = await deleteOwnLeave(staffId, created.leaveId);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toContain("請洽系統管理員");
  });

  it("當天自設的當天單日請假，當天可取消", async () => {
    const created = await own(staffId, TODAY);
    if (!created.ok) throw new Error();
    expect(await deleteOwnLeave(staffId, created.leaveId)).toEqual({ ok: true });
  });

  it("前一天設定的今天單日請假，今天不能取消", async () => {
    setClock(() => taipei("2026-12-04T17:00"));
    const created = await own(staffId, TODAY);
    if (!created.ok) throw new Error();
    setClock(() => taipei(`${TODAY}T10:00`));
    expect((await deleteOwnLeave(staffId, created.leaveId)).ok).toBe(false);
  });

  it("管理員代設的今天單日請假，同仁不能取消", async () => {
    const created = await adminCreateLeave(adminId, staffId, cleanLeaveInput({ startDate: TODAY }));
    if (!created.ok) throw new Error();
    expect((await deleteOwnLeave(staffId, created.leaveId)).ok).toBe(false);
  });

  it("不能刪除別人的請假，且不透露是否存在（AC-1.5）", async () => {
    const created = await own(otherId, "2026-12-10");
    if (!created.ok) throw new Error();
    expect(await deleteOwnLeave(staffId, created.leaveId)).toEqual({ ok: false, message: "找不到這筆請假" });
    expect(await count(C.leaves)).toBe(1);
  });
});

describe("管理員代為設定（T2-2）", () => {
  it("可新增、修改已開始的請假、刪除，且都有稽核紀錄", async () => {
    const created = await adminCreateLeave(adminId, staffId, cleanLeaveInput({ startDate: "2026-11-20", endDate: "2026-11-25" }));
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect((await adminUpdateLeave(adminId, created.leaveId, cleanLeaveInput({ startDate: "2026-11-20", endDate: "2026-11-27" }))).ok).toBe(true);
    expect((await adminDeleteLeave(adminId, created.leaveId)).ok).toBe(true);

    const logs = await all<AuditLogDoc>(C.auditLogs, { entity: "leave" });
    expect(logs.map((log) => log.action)).toEqual(["create", "update", "delete"]);
    expect(logs.every((log) => log.actorId === adminId)).toBe(true);
    expect(logs[0].targetLabel).toBe("mei（mei@example.com）的請假");
    expect(JSON.parse(logs[1].after!)).toEqual({ endDate: "2026-11-27" });
  });

  it("修改時也檢查結束日與重疊", async () => {
    const a = await adminCreateLeave(adminId, staffId, cleanLeaveInput({ startDate: "2026-12-10" }));
    await adminCreateLeave(adminId, staffId, cleanLeaveInput({ startDate: "2026-12-15" }));
    if (!a.ok) throw new Error();
    expect((await adminUpdateLeave(adminId, a.leaveId, cleanLeaveInput({ startDate: "2026-12-10", endDate: "2026-12-09" }))).ok).toBe(false);
    expect((await adminUpdateLeave(adminId, a.leaveId, cleanLeaveInput({ startDate: "2026-12-10", endDate: "2026-12-15" }))).ok).toBe(false);
  });

  it("沒有同仁角色的人不需設定請假", async () => {
    const managerId = await makeUser("boss@example.com", [Role.manager]);
    const result = await adminCreateLeave(adminId, managerId, cleanLeaveInput({ startDate: "2026-12-10" }));
    expect(result.ok).toBe(false);
  });
});

describe("某人某日是否應填（T2-1、T2-2）", () => {
  it("工作日、啟用中、未請假的同仁應填", async () => {
    expect(await getFillRequirement(staffId, "2026-12-08")).toEqual({ required: true });
  });

  it("放假日不需填；補班日要填", async () => {
    await setCalendarDay(adminId, cleanCalendarInput({ date: "2026-12-09", type: "holiday" }));
    await setCalendarDay(adminId, cleanCalendarInput({ date: "2026-12-12", type: "workday" }));
    expect(await getFillRequirement(staffId, "2026-12-09")).toEqual({ required: false, reason: "not_workday" });
    expect(await getFillRequirement(staffId, "2026-12-12")).toEqual({ required: true });
    expect(await getFillRequirement(staffId, "2026-12-13")).toEqual({ required: false, reason: "not_workday" });
  });

  it("請假區間內不需填，區間外要填", async () => {
    await own(staffId, "2026-12-08", "2026-12-09");
    expect(await getFillRequirement(staffId, "2026-12-08")).toEqual({ required: false, reason: "on_leave" });
    expect(await getFillRequirement(staffId, "2026-12-09")).toEqual({ required: false, reason: "on_leave" });
    expect(await getFillRequirement(staffId, "2026-12-10")).toEqual({ required: true });
  });

  it("停用、非同仁、啟用日之前都不需填", async () => {
    const managerId = await makeUser("boss@example.com", [Role.manager]);
    expect(await getFillRequirement(managerId, "2026-12-08")).toEqual({ required: false, reason: "not_staff" });
    // 人員在 2026-11-30 建立
    expect(await getFillRequirement(staffId, "2026-11-27")).toEqual({ required: false, reason: "before_activation" });
    await setUserStatus(staffId, "disabled", adminId);
    expect(await getFillRequirement(staffId, "2026-12-08")).toEqual({ required: false, reason: "disabled" });
  });
});
