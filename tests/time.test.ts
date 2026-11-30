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
