import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { Role } from "@/lib/auth/roles";
import { addComment, markDayRead, setScore, toggleLike, toggleStar } from "@/lib/reviews";
import { csvColumns, getResults, resultsCsv, validateRange } from "@/lib/results";
import { resetClock, setClock } from "@/lib/time";
import { insertEntry, makeUser, resetDb, taipei } from "./helpers";

let meiId: number;
let huaId: number;
let bossId: number;
let boss2Id: number;

beforeEach(async () => {
  await resetDb();
  setClock(() => taipei("2026-12-07T10:00"));
  meiId = await makeUser("mei@example.com", [Role.staff], "王小美");
  huaId = await makeUser("hua@example.com", [Role.staff], "林小華");
  bossId = await makeUser("boss@example.com", [Role.manager], "陳主管");
  boss2Id = await makeUser("boss2@example.com", [Role.manager], "林主管");
});
afterEach(() => resetClock());

describe("AC-10.5 區間最長一年", () => {
  it("一年內可查，超過一年、起訖顛倒、格式錯誤被拒", () => {
    expect(validateRange({ from: "2026-01-01", to: "2026-12-31" }).ok).toBe(true);
    expect(validateRange({ from: "2026-01-01", to: "2027-01-01" })).toMatchObject({ ok: false, error: expect.stringContaining("最長一年") });
    expect(validateRange({ from: "2026-12-07", to: "2026-12-01" })).toMatchObject({ ok: false, error: "結束日不可早於開始日" });
    expect(validateRange({ from: "2026-13-01", to: "2026-12-01" }).ok).toBe(false);
    expect(validateRange({ from: "2024-02-29", to: "2025-02-28" }).ok).toBe(true);
    expect(validateRange({ from: "2024-02-29", to: "2025-03-01" }).ok).toBe(false);
  });
});

describe("AC-10.1、AC-10.2 成果與回應列表、統計摘要", () => {
  it("列出區間內的成果與回應；量化依單位分別加總", async () => {
    const a = await insertEntry(meiId, "2026-12-01", "辦理說明會", { quantValue: 3, quantUnit: "場" });
    const b = await insertEntry(meiId, "2026-12-03", "辦理第二梯說明會", { quantValue: 2, quantUnit: "場" });
    await insertEntry(meiId, "2026-12-04", "訪視民眾", { quantValue: 120.5, quantUnit: "人次" });
    await insertEntry(meiId, "2026-12-04", "沒有量化的成果");
    await insertEntry(meiId, "2026-11-30", "區間外的成果", { quantValue: 99, quantUnit: "場" });
    await insertEntry(huaId, "2026-12-02", "別人的成果", { quantValue: 50, quantUnit: "場" });
    await toggleLike(bossId, a);
    await toggleLike(boss2Id, a);
    await toggleStar(bossId, b);
    await addComment(bossId, b, "很好");

    const { entries, summary } = await getResults(meiId, { from: "2026-12-01", to: "2026-12-07" }, false);
    expect(entries.map((e) => e.content)).toEqual(["辦理說明會", "辦理第二梯說明會", "訪視民眾", "沒有量化的成果"]);
    expect(entries[0]).toMatchObject({ likeCount: 2, starred: false });
    expect(entries[1]).toMatchObject({ likeCount: 0, starred: true, comments: [expect.objectContaining({ text: "很好", managerName: "陳主管" })] });
    expect(summary).toEqual({
      entryCount: 4,
      starCount: 1,
      likeTotal: 2,
      quantByUnit: [
        { unit: "場", total: 5 },
        { unit: "人次", total: 120.5 },
      ],
    });
  });

  it("AC-10.4 沒有資料時列表為空", async () => {
    const { entries, summary } = await getResults(meiId, { from: "2026-12-01", to: "2026-12-07" }, false);
    expect(entries).toEqual([]);
    expect(summary.entryCount).toBe(0);
  });
});

describe("AC-10.3、AC-8.4、AC-8.6 CSV 匯出", () => {
  it("UTF-8 含 BOM，欄位與頁面一致；分數依設定；沒有 AI 欄位", async () => {
    const a = await insertEntry(meiId, "2026-12-01", '辦理說明會，含"引號"', { quantValue: 3, quantUnit: "場", recommended: true });
    await insertEntry(meiId, "2026-12-02", "=HYPERLINK(\"http://evil\")");
    await toggleLike(bossId, a);
    await addComment(bossId, a, "第一行\n第二行");
    await setScore(bossId, a, 4);
    await markDayRead(bossId, meiId, "2026-12-01");

    const hidden = await getResults(meiId, { from: "2026-12-01", to: "2026-12-07" }, false);
    const csv = resultsCsv(hidden.entries, false);
    expect(csv.startsWith("﻿")).toBe(true);
    const lines = csv.slice(1).split("\r\n");
    expect(lines[0]).toBe("日期,工作內容,數值,單位,推薦為亮點,👍 數,⭐ 亮點,主管留言,主管已讀");
    expect(csv).toContain('2026-12-01,"辦理說明會，含""引號""",3,場,是,1,,"陳主管：第一行\n第二行",已讀');
    // 以 = 開頭的文字前面加單引號，避免被 Excel 當成公式
    expect(csv).toContain(`"'=HYPERLINK(""http://evil"")"`);
    expect(csv).not.toContain("4,已讀");
    expect(csv).not.toMatch(/AI/);

    const shown = await getResults(meiId, { from: "2026-12-01", to: "2026-12-07" }, true);
    expect(csvColumns(true)).toContain("分數");
    expect(resultsCsv(shown.entries, true)).toContain(",4,已讀");
    expect(await prisma.entry.count()).toBe(2);
  });
});
