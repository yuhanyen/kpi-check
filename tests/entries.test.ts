import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { C, col, db } from "@/lib/db";
import { Role } from "@/lib/auth/roles";
import { setCalendarDay } from "@/lib/calendar";
import {
  clearDayStatus,
  createEntry,
  deleteEntry,
  entryHints,
  fillableDates,
  getFillDay,
  HINTS,
  LOCKED_MESSAGE,
  OTHER_UNIT,
  setDayStatus,
  setQuickLeave,
  cancelLeaveOn,
  updateEntry,
  validateEntryInput,
} from "@/lib/entries";
import { getFillRequirement } from "@/lib/fill-requirement";
import { addListItem, listItems, removeListItem } from "@/lib/settings";
import { setScore } from "@/lib/reviews";
import { resetClock, setClock } from "@/lib/time";
import { count, entryInput, makeUser, resetDb, taipei } from "./helpers";

/** 更新某集合的所有文件（測試準備資料用）。 */
async function patchAll(collection: string, fields: Record<string, unknown>): Promise<void> {
  const snaps = await col(collection).get();
  const batch = db().batch();
  for (const doc of snaps.docs) batch.update(doc.ref, fields);
  await batch.commit();
}

let staffId: number;
let otherId: number;
let adminId: number;
let managerId: number;

beforeEach(async () => {
  await resetDb();
  // 2026-12-07 是週一
  setClock(() => taipei("2026-12-07T10:00"));
  adminId = await makeUser("admin@example.com", [Role.admin]);
  managerId = await makeUser("boss@example.com", [Role.manager]);
  staffId = await makeUser("mei@example.com", [Role.staff]);
  otherId = await makeUser("hua@example.com", [Role.staff]);
  // 讓啟用日早於測試日期
  await patchAll(C.users, { activatedAt: taipei("2026-11-01T09:00") });
});
afterEach(() => resetClock());

describe("AC-4.1 送出成果；同日最多 3 筆", () => {
  it("送出後儲存；第 4 筆被拒", async () => {
    for (let i = 1; i <= 3; i++) {
      const result = await createEntry(staffId, "2026-12-07", entryInput(`完成第 ${i} 項工作的報告初稿`));
      expect(result.ok).toBe(true);
    }
    const fourth = await createEntry(staffId, "2026-12-07", entryInput("第四筆不應成功的工作內容"));
    expect(fourth).toEqual({ ok: false, errors: { form: "同一天最多 3 筆成果" } });
    expect(await count(C.entries, { userId: staffId })).toBe(3);
    const day = await getFillDay(staffId, "2026-12-07", false);
    expect(day.entries).toHaveLength(3);
  });
});

describe("AC-4.2 內容空白或超過 200 字", () => {
  it("空白與 201 字被拒，200 字可送出", async () => {
    expect(validateEntryInput(entryInput("")).errors.content).toBe("請填寫工作內容");
    expect(validateEntryInput(entryInput("字".repeat(201))).errors.content).toBe("工作內容不可超過 200 字（目前 201 字）");
    expect(validateEntryInput(entryInput("字".repeat(200))).errors).toEqual({});
    const result = await createEntry(staffId, "2026-12-07", entryInput("   "));
    expect(result.ok).toBe(false);
  });
});

describe("AC-4.3 數值與單位", () => {
  it("只填數值、只選單位、非數字都被拒", () => {
    expect(validateEntryInput(entryInput("辦理說明會共三場", "3", "")).errors.unit).toBe("填了數值，請一併選擇單位");
    expect(validateEntryInput(entryInput("辦理說明會共三場", "", "場")).errors.quantValue).toBe("選了單位，請一併填寫數值");
    expect(validateEntryInput(entryInput("辦理說明會共三場", "三", "場")).errors.quantValue).toBe("數值請填數字，例如 3 或 1.5");
    expect(validateEntryInput(entryInput("辦理說明會共三場", "1,200", "場")).errors.quantValue).toBeDefined();
  });

  it("小數、其他（自行填寫）可送出", () => {
    expect(validateEntryInput(entryInput("協助處理預算", "1.5", "萬元")).values).toMatchObject({ quantValue: 1.5, quantUnit: "萬元" });
    const custom = validateEntryInput({ ...entryInput("巡查道路", "12", OTHER_UNIT), customUnit: "公里" });
    expect(custom.values).toMatchObject({ quantValue: 12, quantUnit: "公里" });
    expect(validateEntryInput({ ...entryInput("巡查道路", "12", OTHER_UNIT), customUnit: "" }).errors.unit).toBe("請填寫單位");
  });
});

describe("AC-4.4 即時提示（只提示，不阻擋）", () => {
  const vague = ["持續辦理", "研議中"];
  it("未量化、少於 10 字、空泛用語各有提示", () => {
    expect(entryHints("持續辦理採購", "", vague)).toEqual(["noQuant", "short", "vague"]);
    expect(entryHints("完成採購規格書初稿，送簽核", "", vague)).toEqual(["noQuant"]);
    expect(entryHints("辦理採購說明會", "3", vague)).toEqual(["short"]);
    expect(entryHints("", "", vague)).toEqual([]);
    expect(HINTS.vague).toBe("這筆看不出成果，要不要補上具體進度？");
  });

  it("有提示的內容仍可送出", async () => {
    expect((await createEntry(staffId, "2026-12-07", entryInput("持續辦理"))).ok).toBe(true);
  });

  it("新增空泛用語後依新清單提示", async () => {
    await addListItem("vague_term", adminId, "規劃中");
    const terms = (await listItems("vague_term")).map((t) => t.label);
    expect(entryHints("系統改版規劃中，持續研究", "", terms)).toContain("vague");
  });
});

describe("AC-4.5 快速狀態", () => {
  it("例行事務、外出出差視為已填報；請假視為請假日", async () => {
    await setDayStatus(staffId, "2026-12-07", "routine");
    const day = await getFillDay(staffId, "2026-12-07", false);
    expect(day.dayStatus).toBe("routine");
    await setDayStatus(staffId, "2026-12-07", "out");
    expect((await getFillDay(staffId, "2026-12-07", false)).dayStatus).toBe("out");
    await clearDayStatus(staffId, "2026-12-07");
    expect((await getFillDay(staffId, "2026-12-07", false)).dayStatus).toBeNull();

    expect(await setQuickLeave(staffId, "2026-12-07")).toEqual({ ok: true });
    expect(await getFillRequirement(staffId, "2026-12-07")).toEqual({ required: false, reason: "on_leave" });
    // 當天才設定的單日請假，當天可以取消（AC-3.5）
    expect(await cancelLeaveOn(staffId, "2026-12-07")).toEqual({ ok: true });
    expect(await getFillRequirement(staffId, "2026-12-07")).toEqual({ required: true });
  });
});

describe("AC-4.6 只能補填今天及前 2 個工作日", () => {
  it("週一可選週一、上週五、上週四", async () => {
    expect(await fillableDates("2026-12-07")).toEqual(["2026-12-07", "2026-12-04", "2026-12-03"]);
  });

  it("遇放假日再往前推", async () => {
    await setCalendarDay(adminId, { date: "2026-12-04", type: "holiday", note: "測試放假" });
    expect(await fillableDates("2026-12-07")).toEqual(["2026-12-07", "2026-12-03", "2026-12-02"]);
  });

  it("更早的日期不能新增、修改、刪除", async () => {
    const old = await createEntry(staffId, "2026-12-02", entryInput("超過期限的成果內容"));
    expect(old).toEqual({ ok: false, errors: { form: "這一天已超過修改期限（只能填寫今天及前 2 個工作日）" } });

    const created = await createEntry(staffId, "2026-12-03", entryInput("上週四的成果內容補填"));
    expect(created.ok).toBe(true);
    const entryId = created.ok ? created.entryId : 0;
    // 過了兩個工作日後（週三）變成唯讀
    setClock(() => taipei("2026-12-09T10:00"));
    expect((await updateEntry(staffId, entryId, entryInput("想修改但已過期"))).ok).toBe(false);
    expect((await deleteEntry(staffId, entryId)).ok).toBe(false);
    expect((await getFillDay(staffId, "2026-12-03", false)).editable).toBe(false);
  });
});

describe("AC-4.7 已評分的成果鎖定", () => {
  it("評分後不能修改或刪除", async () => {
    const created = await createEntry(staffId, "2026-12-07", entryInput("完成年度報告初稿彙整"));
    const entryId = created.ok ? created.entryId : 0;
    await setScore(managerId, entryId, 4);
    expect(await updateEntry(staffId, entryId, entryInput("修改內容"))).toEqual({ ok: false, errors: { form: LOCKED_MESSAGE } });
    expect(await deleteEntry(staffId, entryId)).toEqual({ ok: false, message: LOCKED_MESSAGE });
    const day = await getFillDay(staffId, "2026-12-07", false);
    expect(day.entries[0].locked).toBe(true);
  });
});

describe("AC-1.5 不能修改他人的成果", () => {
  it("他人的成果一律回「找不到」", async () => {
    const created = await createEntry(otherId, "2026-12-07", entryInput("別人的工作成果內容"));
    const entryId = created.ok ? created.entryId : 0;
    expect(await updateEntry(staffId, entryId, entryInput("竄改"))).toEqual({ ok: false, errors: { form: "找不到這筆成果" } });
    expect(await deleteEntry(staffId, entryId)).toEqual({ ok: false, message: "找不到這筆成果" });
  });
});

describe("AC-13.4 刪除單位後歷史資料照常顯示", () => {
  it("已使用的單位刪除後，成果仍顯示原單位", async () => {
    const created = await createEntry(staffId, "2026-12-07", entryInput("辦理教育訓練課程", "2", "場"));
    expect(created.ok).toBe(true);
    const unit = (await listItems("unit")).find((u) => u.label === "場")!;
    await removeListItem("unit", adminId, unit.id);
    expect((await listItems("unit")).map((u) => u.label)).not.toContain("場");
    const day = await getFillDay(staffId, "2026-12-07", false);
    expect(day.entries[0]).toMatchObject({ quantValue: 2, quantUnit: "場" });
  });
});
