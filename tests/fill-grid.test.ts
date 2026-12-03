/**
 * 繳交狀態格狀表（AC-12.6）。測試資料：
 * 週 2026-12-07（一）～12-13（日），今天 12-11（五）。12-09（三）放假、12-12（六）補班。
 *
 * 王小美：一 1 筆、二未填、三（放假）1 筆、四選「例行事務」、五 2 筆
 *   → 已填1、未填、已填1、例行、已填2、（六，未來）—、休
 * 林小華：一選「外出」、二未填、四～五請假
 *   → 外出、未填、休、請假、請假、—、休
 * 吳新人：12-10（四）才啟用，今天還沒填
 *   → —、—、—（啟用前一律不標示）、未填、尚未填、—、休
 * 張小明：停用，不列入；陳主管：只有主管角色，不列入
 * 今日摘要：應填 2 人（王、吳），已填 1，尚未填 1（吳新人），請假 1
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { UserStatus } from "@/lib/enums";
import { setDayStatus } from "@/lib/entries";
import { Role } from "@/lib/auth/roles";
import { setCalendarDay } from "@/lib/calendar";
import { getFillGrid } from "@/lib/fill-grid";
import { adminCreateLeave } from "@/lib/leaves";
import { setUserStatus } from "@/lib/users";
import { resetClock, setClock } from "@/lib/time";
import { insertEntry, makeUser, resetDb, taipei } from "./helpers";

let clock: Date;
const at = (local: string) => {
  clock = taipei(local);
};

beforeEach(async () => {
  await resetDb();
  at("2026-11-01T09:00");
  setClock(() => clock);
  const adminId = await makeUser("admin@example.com", [Role.admin], "管理員");
  await makeUser("boss@example.com", [Role.manager], "陳主管");
  const meiId = await makeUser("mei@example.com", [Role.staff], "王小美");
  const huaId = await makeUser("hua@example.com", [Role.staff], "林小華");
  const zhangId = await makeUser("zhang@example.com", [Role.staff], "張小明");

  await setCalendarDay(adminId, { date: "2026-12-09", type: "holiday", note: "放假" });
  await setCalendarDay(adminId, { date: "2026-12-12", type: "workday", note: "補班" });
  await adminCreateLeave(adminId, huaId, { startDate: "2026-12-10", endDate: "2026-12-11" });

  await insertEntry(meiId, "2026-12-07", "e1");
  await insertEntry(meiId, "2026-12-09", "e2");
  at("2026-12-10T10:00");
  expect(await setDayStatus(meiId, "2026-12-10", "routine")).toEqual({ ok: true });
  await makeUser("wu@example.com", [Role.staff], "吳新人");
  await insertEntry(meiId, "2026-12-11", "e3");
  await insertEntry(meiId, "2026-12-11", "e4");
  at("2026-12-07T10:00");
  expect(await setDayStatus(huaId, "2026-12-07", "out")).toEqual({ ok: true });
  await insertEntry(zhangId, "2026-12-07", "e5");
  await setUserStatus(zhangId, UserStatus.disabled, adminId);
  at("2026-12-11T15:00");
});
afterEach(() => resetClock());

describe("AC-12.6 繳交狀態格狀表", () => {
  it("每位啟用中的同仁一列，週一至週日每天一格", async () => {
    const grid = await getFillGrid("2026-12-10", "2026-12-11");
    expect([grid.from, grid.to]).toEqual(["2026-12-07", "2026-12-13"]);
    expect(grid.days.map((d) => d.workday)).toEqual([true, true, false, true, true, true, false]);
    expect(grid.rows.map((r) => r.name)).toEqual(["王小美", "林小華", "吳新人"].sort((a, b) => a.localeCompare(b, "zh-TW")));

    const states = (name: string) => grid.rows.find((r) => r.name === name)!.cells.map((c) => c.state);
    expect(states("王小美")).toEqual(["filled", "missing", "filled", "routine", "filled", "future", "off"]);
    expect(states("林小華")).toEqual(["out", "missing", "off", "leave", "leave", "future", "off"]);
    expect(states("吳新人")).toEqual(["na", "na", "na", "missing", "pending", "future", "off"]);
    expect(grid.rows.find((r) => r.name === "王小美")!.cells.map((c) => c.entryCount)).toEqual([1, 0, 1, 0, 2, 0, 0]);
  });

  it("同一天有多項時一併列出：成果＋快速狀態、請假日仍有成果", async () => {
    const mei = (await getFillGrid("2026-12-10", "2026-12-11")).rows.find((r) => r.name === "王小美")!;
    const hua = (await getFillGrid("2026-12-10", "2026-12-11")).rows.find((r) => r.name === "林小華")!;
    // 只有一項的日子沒有額外項目
    expect(mei.cells.map((c) => c.extras)).toEqual([[], [], [], [], [], [], []]);
    expect(hua.cells[3]).toMatchObject({ state: "leave", extras: [] });

    // 王小美週四已選「例行事務」，再補一筆成果；林小華週五請假但仍填了一筆
    await insertEntry(mei.userId, "2026-12-10", "補寫的成果");
    await insertEntry(hua.userId, "2026-12-11", "請假日處理的急件");
    const grid = await getFillGrid("2026-12-10", "2026-12-11");
    const cell = (name: string, index: number) => grid.rows.find((r) => r.name === name)!.cells[index];
    expect(cell("王小美", 3)).toMatchObject({ state: "filled", entryCount: 1, extras: ["routine"] });
    expect(cell("林小華", 4)).toMatchObject({ state: "filled", entryCount: 1, extras: ["leave"] });
  });

  it("今日摘要：應填、已填、尚未填名單、請假人數", async () => {
    const grid = await getFillGrid("2026-12-11", "2026-12-11");
    expect(grid.todaySummary).toMatchObject({ required: 2, filled: 1, onLeave: 1 });
    expect(grid.todaySummary!.pending.map((p) => p.name)).toEqual(["吳新人"]);
  });

  it("看其他週時沒有今日摘要；過去的應填日都算未填", async () => {
    const grid = await getFillGrid("2026-11-30", "2026-12-11");
    expect(grid.todaySummary).toBeNull();
    expect(grid.rows.find((r) => r.name === "王小美")!.cells.map((c) => c.state)).toEqual([
      "missing", "missing", "missing", "missing", "missing", "off", "off",
    ]);
  });
});
