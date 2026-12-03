import { afterEach, describe, expect, it } from "vitest";
import {
  formatTaipeiDateTime,
  now,
  resetClock,
  setClock,
  toTaipeiDateString,
} from "../lib/time";

describe("台灣時區換算", () => {
  it("UTC 16:30 已是台灣隔天 00:30", () => {
    const date = new Date("2026-11-24T16:30:00Z");
    expect(toTaipeiDateString(date)).toBe("2026-11-25");
    expect(formatTaipeiDateTime(date)).toBe("2026/11/25（三）00:30");
  });

  it("UTC 15:59 仍是台灣當天 23:59", () => {
    const date = new Date("2026-11-24T15:59:00Z");
    expect(toTaipeiDateString(date)).toBe("2026-11-24");
    expect(formatTaipeiDateTime(date)).toBe("2026/11/24（二）23:59");
  });
});

describe("可替換的時鐘", () => {
  afterEach(() => resetClock());

  it("setClock 後 now() 回傳指定時間", () => {
    const fixed = new Date("2026-12-05T08:30:00Z");
    setClock(() => fixed);
    expect(now()).toBe(fixed);
    expect(formatTaipeiDateTime(now())).toBe("2026/12/05（六）16:30");
  });
});

describe("日期區間的快捷選項", () => {
  it("今天、本週（週一起）、本月、今年，結束日都是今天", async () => {
    const { datePresets } = await import("../lib/time");
    // 2026-12-03 是週四
    expect(datePresets("2026-12-03").map((p) => [p.label, p.from, p.to])).toEqual([
      ["今天", "2026-12-03", "2026-12-03"],
      ["本週", "2026-11-30", "2026-12-03"],
      ["本月", "2026-12-01", "2026-12-03"],
      ["今年", "2026-01-01", "2026-12-03"],
    ]);
  });
});

describe("導覽列：目前所在的連結", () => {
  it("取最長的相符連結；子頁面歸在上層連結；不相符時沒有", async () => {
    const { activeHref } = await import("../lib/nav");
    const hrefs = ["/staff", "/staff/results", "/manager", "/manager/status", "/admin", "/rubric"];
    expect(activeHref("/staff", hrefs)).toBe("/staff");
    expect(activeHref("/staff/results", hrefs)).toBe("/staff/results");
    expect(activeHref("/manager/status", hrefs)).toBe("/manager/status");
    expect(activeHref("/manager/review", hrefs)).toBe("/manager");
    expect(activeHref("/admin/users/3", hrefs)).toBe("/admin");
    expect(activeHref("/staffing", hrefs)).toBeNull();
  });
});

describe("新增表單：留白的格子", () => {
  it("四個欄位都沒填才算留白；只勾推薦也算留白", async () => {
    const { isBlankEntryInput, EMPTY_ENTRY_INPUT } = await import("../lib/entry-rules");
    expect(isBlankEntryInput(EMPTY_ENTRY_INPUT)).toBe(true);
    expect(isBlankEntryInput({ ...EMPTY_ENTRY_INPUT, recommended: true })).toBe(true);
    expect(isBlankEntryInput({ ...EMPTY_ENTRY_INPUT, quantValue: "3" })).toBe(false);
    expect(isBlankEntryInput({ ...EMPTY_ENTRY_INPUT, content: "完成初稿" })).toBe(false);
  });
});
