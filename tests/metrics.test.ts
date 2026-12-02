/**
 * 指標的手算驗證（task.md T7-3）。測試資料與手算結果：
 *
 * 期間 2026-12-07（一）～12-13（日），今天 12-13。12-09（三）放假、12-12（六）補班。
 * 期間內工作日：12/07、12/08、12/10、12/11、12/12，共 5 天。
 *
 * 王小美：一有成果、二有成果、三（放假）有成果、四選「例行事務」、五兩筆成果、六（補班）未填
 *   → 應填 5、已填 4、例行／外出 1 天
 * 林小華：12/10～12/11 請假；一選「外出」、二未填、六有成果
 *   → 應填 3（一、二、六）、已填 2、例行／外出 1 天
 * 張小明：停用（不計入應填），但一有一筆成果（計入成果類指標）
 * 陳主管：只有主管角色，不計入
 *
 * 填報率＝(4+2)/(5+3)＝6/8＝75%；例行／外出占比＝2/6＝33.3%
 * 成果 7 筆：e1(一,量化) e2(二) e3(三放假,量化) e4(五,量化) e5(五) e6(林,六) e7(張,一,量化)
 * 量化率＝4/7＝57.1%
 * 回應：e1 當天按讚（0 天）、e2 週五評分（三放假不算：四、五＝2 天）、e3 週四留言（1 天）、
 *       e4 下週一按讚（六補班＋一＝2 天）、e6 當天標 ⭐ 後取消（取消不扣除，0 天）；e5、e7 未回應
 * 回應率＝5/7＝71.4%；平均回應天數＝(0+2+1+2+0)/5＝1.0；未回應 2 筆
 * AI 一致率：e1(4,4) e2(3,AI 2) e4(5,5) → 相同 2/3＝66.7%；相差 1 分以內 3/3＝100%
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { C, col, db, sortKey } from "@/lib/db";
import { AiStatus, UserStatus } from "@/lib/enums";
import type { AiEvaluationDoc, EntryAi } from "@/lib/models";
import { setDayStatus } from "@/lib/entries";
import { Role } from "@/lib/auth/roles";
import { setCalendarDay } from "@/lib/calendar";
import { loadFillData } from "@/lib/fill-status";
import { missingReport } from "@/lib/jobs/digest";
import { adminCreateLeave } from "@/lib/leaves";
import { computeMetrics, formatRatio, getMetrics, workdaysBetween } from "@/lib/metrics";
import { addComment, setScore, toggleLike, toggleStar } from "@/lib/reviews";
import { setUserStatus } from "@/lib/users";
import { resetClock, setClock } from "@/lib/time";
import { insertEntry, makeUser, resetDb, taipei } from "./helpers";

let clock: Date;
const at = (local: string) => {
  clock = taipei(local);
};

let meiId: number;
let huaId: number;
let bossId: number;

/** 直接寫入一筆已完成的 AI 初評（初評紀錄與成果上的 ai 欄位，同 lib/ai/queue.ts 完成時的寫法）。 */
async function ai(entryId: number, score: number) {
  const id = sortKey();
  const evaluation: AiEvaluationDoc = {
    id,
    entryId,
    rubricVersion: 1,
    status: AiStatus.done,
    attempts: 1,
    nextAttemptAt: clock,
    suggestedScore: score,
    reason: "測試",
    isCandidate: false,
    flags: "[]",
    error: null,
    requestJson: null,
    isLatest: true,
    createdAt: clock,
    startedAt: clock,
    completedAt: clock,
  };
  const entryAi: EntryAi = { evaluationId: id, score, reason: "測試", isCandidate: false, flags: [], rubricVersion: 1 };
  const batch = db().batch();
  batch.create(col(C.aiEvaluations).doc(id), evaluation);
  batch.update(col(C.entries).doc(String(entryId)), { ai: entryAi, aiFlags: [], aiCandidate: false, aiStatus: AiStatus.done });
  await batch.commit();
}

/** 在指定日期選快速狀態（走正式流程，連同當天的填報摘要一起寫入）。 */
async function quickStatus(userId: number, date: string, status: "routine" | "out") {
  const saved = clock;
  at(`${date}T10:00`);
  expect(await setDayStatus(userId, date, status)).toEqual({ ok: true });
  clock = saved;
}

beforeEach(async () => {
  await resetDb();
  at("2026-11-01T09:00");
  setClock(() => clock);
  const adminId = await makeUser("admin@example.com", [Role.admin], "管理者");
  bossId = await makeUser("boss@example.com", [Role.manager], "陳主管");
  meiId = await makeUser("mei@example.com", [Role.staff], "王小美");
  huaId = await makeUser("hua@example.com", [Role.staff], "林小華");
  const zhangId = await makeUser("zhang@example.com", [Role.staff], "張小明");

  await setCalendarDay(adminId, { date: "2026-12-09", type: "holiday", note: "放假" });
  await setCalendarDay(adminId, { date: "2026-12-12", type: "workday", note: "補班" });
  await adminCreateLeave(adminId, huaId, { startDate: "2026-12-10", endDate: "2026-12-11" });

  const e1 = await insertEntry(meiId, "2026-12-07", "e1", { quantValue: 3, quantUnit: "場", createdAt: taipei("2026-12-07T10:00") });
  const e2 = await insertEntry(meiId, "2026-12-08", "e2", { createdAt: taipei("2026-12-08T10:00") });
  const e3 = await insertEntry(meiId, "2026-12-09", "e3", { quantValue: 1, quantUnit: "件", createdAt: taipei("2026-12-09T10:00") });
  await quickStatus(meiId, "2026-12-10", "routine");
  const e4 = await insertEntry(meiId, "2026-12-11", "e4", { quantValue: 2, quantUnit: "份", createdAt: taipei("2026-12-11T17:00") });
  const e5 = await insertEntry(meiId, "2026-12-11", "e5", { createdAt: taipei("2026-12-11T17:05") });
  await quickStatus(huaId, "2026-12-07", "out");
  const e6 = await insertEntry(huaId, "2026-12-12", "e6", { createdAt: taipei("2026-12-12T10:00") });
  await insertEntry(zhangId, "2026-12-07", "e7", { quantValue: 5, quantUnit: "件", createdAt: taipei("2026-12-07T10:00") });
  await setUserStatus(zhangId, UserStatus.disabled, adminId);

  at("2026-12-07T15:00");
  await toggleLike(bossId, e1);
  await setScore(bossId, e1, 4);
  await ai(e1, 4);
  await ai(e2, 2);
  at("2026-12-10T09:00");
  await addComment(bossId, e3, "辛苦了");
  at("2026-12-11T09:00");
  await setScore(bossId, e2, 3);
  await ai(e4, 5);
  await ai(e5, 3);
  at("2026-12-12T10:30");
  await toggleStar(bossId, e6);
  at("2026-12-12T11:00");
  await toggleStar(bossId, e6);
  at("2026-12-14T09:00");
  await toggleLike(bossId, e4);
  await setScore(bossId, e4, 5);
  at("2026-12-13T20:00");
});
afterEach(() => resetClock());

describe("AC-12.1 六項指標與手算一致", () => {
  it("填報率、量化率、回應率、平均回應天數、AI 一致率、例行／外出占比", async () => {
    const m = await getMetrics("2026-12-07", "2026-12-13", "2026-12-13");
    expect(m.fillRate).toMatchObject({ numerator: 6, denominator: 8 });
    expect(formatRatio(m.fillRate)).toBe("75%");
    expect(m.quantRate).toMatchObject({ numerator: 4, denominator: 7 });
    expect(formatRatio(m.quantRate)).toBe("57.1%");
    expect(m.responseRate).toMatchObject({ numerator: 5, denominator: 7 });
    expect(formatRatio(m.responseRate)).toBe("71.4%");
    expect(m.avgResponseDays).toEqual({ value: 1, respondedCount: 5, unrespondedCount: 2 });
    expect(m.aiAgreement.exact).toMatchObject({ numerator: 2, denominator: 3 });
    expect(formatRatio(m.aiAgreement.exact)).toBe("66.7%");
    expect(formatRatio(m.aiAgreement.withinOne)).toBe("100%");
    expect(m.routineShare).toMatchObject({ numerator: 2, denominator: 6 });
    expect(formatRatio(m.routineShare)).toBe("33.3%");
  });
});

describe("AC-12.2 分母為 0 時顯示「—」", () => {
  it("期間內沒有任何成果與應填日", async () => {
    const m = await getMetrics("2026-12-19", "2026-12-20", "2026-12-20");
    expect(formatRatio(m.quantRate)).toBe("—");
    expect(formatRatio(m.responseRate)).toBe("—");
    expect(formatRatio(m.fillRate)).toBe("—");
    expect(formatRatio(m.aiAgreement.exact)).toBe("—");
    expect(formatRatio(m.routineShare)).toBe("—");
    expect(m.avgResponseDays.value).toBeNull();
  });
});

describe("AC-12.5 平均回應天數排除非工作日", () => {
  it("週五送出、下週一回應計為 1 個工作日；同一天為 0", async () => {
    const data = await loadFillData("2026-11-30", "2026-12-14");
    expect(workdaysBetween(data, "2026-12-04", "2026-12-07")).toBe(1);
    expect(workdaysBetween(data, "2026-12-07", "2026-12-07")).toBe(0);
    // 12/09 放假不算
    expect(workdaysBetween(data, "2026-12-08", "2026-12-10")).toBe(1);
  });
});

describe("AC-3.1～AC-3.3 應填日", () => {
  it("放假日不計、補班日計入、請假日不計", async () => {
    const m = await getMetrics("2026-12-07", "2026-12-13", "2026-12-13");
    const mei = m.statusTable.find((r) => r.name === "王小美")!;
    const hua = m.statusTable.find((r) => r.name === "林小華")!;
    expect([mei.requiredDays, mei.filledDays]).toEqual([5, 4]);
    expect([hua.requiredDays, hua.filledDays]).toEqual([3, 2]);
  });
});

describe("AC-12.3 同仁填報狀況表", () => {
  it("只列啟用中的同仁，依姓名排序；連續未填天數與總集合信一致", async () => {
    const m = await getMetrics("2026-12-07", "2026-12-13", "2026-12-14");
    const names = m.statusTable.map((r) => r.name);
    expect(names).toEqual(["王小美", "林小華"].sort((a, b) => a.localeCompare(b, "zh-TW")));
    expect(names).not.toContain("張小明");
    const mei = m.statusTable.find((r) => r.name === "王小美")!;
    expect(mei.streak).toBe(1);

    // 12/14（一）早上的總集合信：上一個工作日為 12/12（六，補班）
    const report = await missingReport("2026-12-12");
    expect(report).toEqual([{ userId: meiId, name: "王小美", streak: 1 }]);
    expect(m.statusTable.find((r) => r.name === "林小華")!.streak).toBe(0);
  });
});

describe("computeMetrics 為純函式", () => {
  it("相同資料重算結果相同", async () => {
    const data = await loadFillData("2026-08-01", "2026-12-13");
    const args = { from: "2026-12-07", to: "2026-12-13", today: "2026-12-13", users: [], data, entries: [] };
    expect(computeMetrics(args)).toEqual(computeMetrics(args));
    expect(bossId).toBeGreaterThan(0);
    expect(huaId).toBeGreaterThan(0);
  });
});
