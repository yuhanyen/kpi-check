import { beforeEach, describe, expect, it } from "vitest";
import { C } from "@/lib/db";
import type { AuditLogDoc, CalendarExceptionDoc } from "@/lib/models";
import { Role } from "@/lib/auth/roles";
import {
  clearCalendarDay,
  cleanCalendarInput,
  isWorkday,
  listWorkdays,
  previousWorkdays,
  setCalendarDay,
} from "@/lib/calendar";
import { addDays, dayOfWeek, daysBetween, formatDateLabel, isValidDateString } from "@/lib/time";
import { all, count, get, makeUser, resetDb } from "./helpers";

// 2026-12-02 為週三、2026-12-05 為週六
const WED = "2026-12-02";
const SAT = "2026-12-05";

let adminId: number;
beforeEach(async () => {
  await resetDb();
  adminId = await makeUser("admin@example.com", [Role.admin]);
});

const set = (date: string, type: string, note = "") => setCalendarDay(adminId, cleanCalendarInput({ date, type, note }));

describe("日期工具", () => {
  it("星期、加減天數、跨月與閏年", () => {
    expect(dayOfWeek(WED)).toBe(3);
    expect(dayOfWeek(SAT)).toBe(6);
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2028-03-01", -1)).toBe("2028-02-29");
    expect(daysBetween("2026-12-01", "2026-12-08")).toBe(7);
    expect(formatDateLabel(WED)).toBe("2026/12/02（三）");
  });

  it("檢查日期是否存在", () => {
    expect(isValidDateString("2026-02-28")).toBe(true);
    expect(isValidDateString("2026-02-30")).toBe(false);
    expect(isValidDateString("2026/12/02")).toBe(false);
    expect(isValidDateString("")).toBe(false);
  });
});

describe("工作日判斷（T2-1）", () => {
  it("預設週一至週五為工作日", async () => {
    expect(await isWorkday(WED)).toBe(true);
    expect(await isWorkday(SAT)).toBe(false);
    expect(await isWorkday("2026-12-06")).toBe(false);
  });

  it("週三設為放假、週六設為補班後，判斷結果跟著改變", async () => {
    expect((await set(WED, "holiday", "測試放假")).ok).toBe(true);
    expect((await set(SAT, "workday", "補班")).ok).toBe(true);
    expect(await isWorkday(WED)).toBe(false);
    expect(await isWorkday(SAT)).toBe(true);
  });

  it("列出期間內的工作日（含放假與補班）", async () => {
    await set(WED, "holiday");
    await set(SAT, "workday");
    expect(await listWorkdays("2026-11-30", "2026-12-07")).toEqual([
      "2026-11-30", "2026-12-01", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-07",
    ]);
  });

  it("往前找工作日時跳過週末與放假日", async () => {
    await set("2026-12-04", "holiday");
    expect(await previousWorkdays("2026-12-07", 2)).toEqual(["2026-12-03", "2026-12-02"]);
  });

  it("取消設定後恢復預設", async () => {
    await set(WED, "holiday");
    expect((await clearCalendarDay(adminId, WED)).ok).toBe(true);
    expect(await isWorkday(WED)).toBe(true);
    expect((await clearCalendarDay(adminId, WED)).ok).toBe(false);
  });
});

describe("設定檢查", () => {
  it("週末不能設為放假、平日不能設為補班", async () => {
    const holidayOnSat = await set(SAT, "holiday");
    expect(holidayOnSat.ok).toBe(false);
    if (!holidayOnSat.ok) expect(holidayOnSat.errors.type).toContain("週末本來就不是工作日");

    const workdayOnWed = await set(WED, "workday");
    expect(workdayOnWed.ok).toBe(false);
    if (!workdayOnWed.ok) expect(workdayOnWed.errors.type).toContain("平日本來就是工作日");
  });

  it("日期、類型、說明長度錯誤時拒絕", async () => {
    const result = await set("2026-13-01", "other", "長".repeat(31));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.date).toBeDefined();
      expect(result.errors.type).toBeDefined();
      expect(result.errors.note).toBe("說明不可超過 30 字");
    }
    expect(await count(C.calendar)).toBe(0);
  });

  it("同一天再次設定時更新說明，內容相同時不重複記錄", async () => {
    await set(WED, "holiday", "原說明");
    await set(WED, "holiday", "新說明");
    await set(WED, "holiday", "新說明");
    expect((await get<CalendarExceptionDoc>(C.calendar, WED)).note).toBe("新說明");
    const logs = await all<AuditLogDoc>(C.auditLogs, { entity: "calendar" });
    expect(logs.map((log) => log.action)).toEqual(["create", "update"]);
  });
});
