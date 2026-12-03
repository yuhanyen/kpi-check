import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { C } from "@/lib/db";
import { UserStatus } from "@/lib/enums";
import type { EntryDoc, ReactionDoc, ScoreHistoryDoc } from "@/lib/models";
import { Role } from "@/lib/auth/roles";
import { staffEntriesOn } from "@/lib/entries";
import { groupByDay, listOverview, parseOverviewFilter, getReviewDay } from "@/lib/overview";
import {
  addComment,
  countUnreadNotifications,
  listNotifications,
  markDayRead,
  setScore,
  toggleLike,
  toggleStar,
} from "@/lib/reviews";
import { setUserStatus } from "@/lib/users";
import { resetClock, setClock } from "@/lib/time";
import { all, count, get, insertEntry, makeUser, resetDb, taipei } from "./helpers";

/** 依建立順序（sortKey 字串）排序。 */
const byId = <T extends { id: string }>(list: T[]): T[] => [...list].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

let staffId: number;
let managerId: number;
let manager2Id: number;
let bossStaffId: number;
let entryId: number;

beforeEach(async () => {
  await resetDb();
  setClock(() => taipei("2026-12-07T10:00"));
  staffId = await makeUser("mei@example.com", [Role.staff], "王小美");
  managerId = await makeUser("boss@example.com", [Role.manager], "陳主管");
  manager2Id = await makeUser("boss2@example.com", [Role.manager], "林主管");
  // 同時是主管與同仁
  bossStaffId = await makeUser("both@example.com", [Role.staff, Role.manager], "趙主任");
  entryId = await insertEntry(staffId, "2026-12-07", "辦理採購說明會", { quantValue: 3, quantUnit: "場" });
});
afterEach(() => resetClock());

const filter = (params: Record<string, string> = {}) => parseOverviewFilter(params, true);

describe("AC-7.2 回應與分數都有紀錄；取消不通知", () => {
  it("👍 可取消；取消保留紀錄且不新增通知", async () => {
    expect(await toggleLike(managerId, entryId)).toEqual({ ok: true, message: "已按 👍" });
    expect(await count(C.notifications)).toBe(1);
    setClock(() => taipei("2026-12-07T11:00"));
    expect(await toggleLike(managerId, entryId)).toEqual({ ok: true, message: "已取消 👍" });
    const reactions = await all<ReactionDoc>(C.reactions);
    expect(reactions).toHaveLength(1);
    expect(reactions[0]).toMatchObject({ type: "like", managerId, canceledAt: taipei("2026-12-07T11:00") });
    expect(await count(C.notifications)).toBe(1);
    // 取消的回應不出現在同仁的通知列表
    expect(await listNotifications(staffId)).toHaveLength(0);
  });

  it("⭐ 為整筆成果的標記：另一位主管可以取消", async () => {
    await toggleStar(managerId, entryId);
    expect((await staffEntriesOn(staffId, "2026-12-07", "2026-12-07", false))[0].starred).toBe(true);
    expect(await toggleStar(manager2Id, entryId)).toEqual({ ok: true, message: "已取消 ⭐" });
    expect((await staffEntriesOn(staffId, "2026-12-07", "2026-12-07", false))[0].starred).toBe(false);
  });

  it("分數修改保留每次紀錄（舊分數、新分數、修改者、時間）", async () => {
    await setScore(managerId, entryId, 3);
    setClock(() => taipei("2026-12-08T09:00"));
    await setScore(manager2Id, entryId, 4);
    const history = byId(await all<ScoreHistoryDoc>(C.scoreHistory));
    expect(history.map((h) => [h.oldScore, h.newScore, h.managerId, h.source])).toEqual([
      [null, 3, managerId, "manual"],
      [3, 4, manager2Id, "manual"],
    ]);
    expect(history[1].createdAt).toEqual(taipei("2026-12-08T09:00"));
  });
});

describe("AC-7.4 每筆只有一個目前分數，以最後一次為準", () => {
  it("多位主管評分後，目前分數為最後一次", async () => {
    await setScore(managerId, entryId, 5);
    await setScore(manager2Id, entryId, 2);
    expect((await get<EntryDoc>(C.entries, entryId)).currentScore).toBe(2);
    expect((await setScore(managerId, entryId, 6)).ok).toBe(false);
  });
});

describe("AC-7.6 留言空白或超過 200 字時阻擋", () => {
  it("空白與 201 字被拒，200 字可送出", async () => {
    expect(await addComment(managerId, entryId, "  ")).toEqual({ ok: false, message: "請輸入留言" });
    expect(await addComment(managerId, entryId, "好".repeat(201))).toEqual({ ok: false, message: "留言不可超過 200 字（目前 201 字）" });
    expect((await addComment(managerId, entryId, "好".repeat(200))).ok).toBe(true);
  });
});

describe("AC-7.8 主管不能回應自己的成果", () => {
  it("評分、⭐、👍、留言都被拒，也不列入他的未回應清單", async () => {
    const own = await insertEntry(bossStaffId, "2026-12-07", "主任自己的成果");
    const refused = { ok: false, message: "不能回應自己的成果" };
    expect(await setScore(bossStaffId, own, 4)).toEqual(refused);
    expect(await toggleStar(bossStaffId, own)).toEqual(refused);
    expect(await toggleLike(bossStaffId, own)).toEqual(refused);
    expect(await addComment(bossStaffId, own, "讚")).toEqual(refused);

    const mine = await listOverview(bossStaffId, filter(), true);
    expect(mine.entries.map((e) => e.id)).toEqual([entryId]);
    // 其他主管的未回應清單仍看得到主任的成果
    const others = await listOverview(managerId, filter(), true);
    expect(others.entries.map((e) => e.id)).toEqual([entryId, own]);
  });
});

describe("AC-7.1 總覽頁", () => {
  it("預設只顯示未回應，依送出時間由舊到新；可依同仁、日期、回應狀態篩選", async () => {
    const otherStaff = await makeUser("hua@example.com", [Role.staff], "林小華");
    const early = await insertEntry(otherStaff, "2026-12-04", "較早送出的成果", { createdAt: taipei("2026-12-04T09:00") });
    const late = await insertEntry(otherStaff, "2026-12-07", "較晚送出的成果", { createdAt: taipei("2026-12-07T15:00") });
    await toggleLike(managerId, late);

    expect((await listOverview(managerId, filter(), true)).entries.map((e) => e.id)).toEqual([early, entryId]);
    expect((await listOverview(managerId, filter({ status: "responded" }), true)).entries.map((e) => e.id)).toEqual([late]);
    expect((await listOverview(managerId, filter({ status: "all", user: String(otherStaff) }), true)).entries.map((e) => e.id)).toEqual([early, late]);
    expect((await listOverview(managerId, filter({ status: "all", from: "2026-12-05", to: "2026-12-07" }), true)).entries.map((e) => e.id)).toEqual([entryId, late]);
  });

  it("未回應清單：剛回應過的成果可暫留在原位，總數不含暫留的", async () => {
    const otherStaff = await makeUser("hua@example.com", [Role.staff], "林小華");
    const early = await insertEntry(otherStaff, "2026-12-04", "較早送出的成果", { createdAt: taipei("2026-12-04T09:00") });
    const never = await insertEntry(otherStaff, "2026-12-04", "從未回應的成果", { createdAt: taipei("2026-12-04T10:00") });
    await toggleLike(managerId, early);

    // 沒有暫留名單：回應後就從未回應清單消失
    expect((await listOverview(managerId, filter(), true)).entries.map((e) => e.id)).toEqual([never, entryId]);
    // 有暫留名單：留在原本的位置（依送出時間），並標示已回應
    const kept = await listOverview(managerId, filter(), true, [early]);
    expect(kept.entries.map((e) => [e.id, e.responded])).toEqual([[early, true], [never, false], [entryId, false]]);
    expect(kept.total).toBe(2);
    // 暫留名單仍須符合其他篩選條件；不存在的編號略過
    expect((await listOverview(managerId, filter({ user: String(staffId) }), true, [early, 99999])).entries.map((e) => e.id)).toEqual([entryId]);
    // 只對「未回應」清單有作用
    expect((await listOverview(managerId, filter({ status: "responded" }), true, [never])).entries.map((e) => e.id)).toEqual([early]);
  });

  it("顯示分組：同一人同一天的成果在同一個區塊，區塊依最早送出的那一筆排序", async () => {
    const otherStaff = await makeUser("hua@example.com", [Role.staff], "林小華");
    // 林小華 12/04 的兩筆中間，夾著別的日期的一筆
    const first = await insertEntry(otherStaff, "2026-12-04", "同一天第一筆", { createdAt: taipei("2026-12-04T09:00") });
    const otherDay = await insertEntry(otherStaff, "2026-12-03", "補填前一天", { createdAt: taipei("2026-12-04T09:30") });
    const second = await insertEntry(otherStaff, "2026-12-04", "同一天第二筆", { createdAt: taipei("2026-12-04T10:00") });

    const groups = groupByDay((await listOverview(managerId, filter(), true)).entries);
    expect(groups.map((g) => [g.userName, g.workDate, g.entries.map((e) => e.id)])).toEqual([
      ["林小華", "2026-12-04", [first, second]],
      ["林小華", "2026-12-03", [otherDay]],
      [groups[2].userName, "2026-12-07", [entryId]],
    ]);
  });

  it("暫留名單不會把主管自己的成果帶進他的未回應清單", async () => {
    const own = await insertEntry(bossStaffId, "2026-12-07", "主任自己的成果");
    await toggleLike(managerId, own);
    expect((await listOverview(bossStaffId, filter(), true, [own])).entries.map((e) => e.id)).toEqual([entryId]);
  });

  it("每頁 50 筆", async () => {
    // 同一天最多 3 筆，所以每 3 筆往前一天；送出時間仍依序遞增
    const dayOf = (i: number) => new Date(Date.UTC(2026, 11, 4 - Math.floor(i / 3))).toISOString().slice(0, 10);
    for (let i = 0; i < 55; i++) await insertEntry(staffId, dayOf(i), `成果 ${i}`, { createdAt: new Date(taipei("2026-12-04T08:00").getTime() + i * 1000) });
    const page1 = await listOverview(managerId, filter(), true);
    expect(page1).toMatchObject({ total: 56, pageCount: 2, page: 1 });
    expect(page1.entries).toHaveLength(50);
    const page2 = await listOverview(managerId, filter({ page: "2" }), true);
    expect(page2.entries).toHaveLength(6);
  });
});

describe("AC-7.7 停用同仁的填報仍可檢視與評分", () => {
  it("停用後仍出現在總覽，且可以評分", async () => {
    await setUserStatus(staffId, UserStatus.disabled, null);
    const overview = await listOverview(managerId, filter(), true);
    expect(overview.entries[0]).toMatchObject({ id: entryId, userDisabled: true });
    expect((await setScore(managerId, entryId, 4)).ok).toBe(true);
  });
});

describe("AC-7.3、AC-8.5 已讀", () => {
  it("開啟明細後標記已讀，同仁看到「主管已讀」", async () => {
    expect((await staffEntriesOn(staffId, "2026-12-07", "2026-12-07", false))[0].read).toBe(false);
    await markDayRead(managerId, staffId, "2026-12-07");
    await markDayRead(managerId, staffId, "2026-12-07");
    // 重複開啟只記錄一次
    expect((await get<EntryDoc>(C.entries, entryId)).readBy).toEqual([managerId]);
    expect((await staffEntriesOn(staffId, "2026-12-07", "2026-12-07", false))[0].read).toBe(true);
    const day = await getReviewDay(managerId, staffId, "2026-12-07", true);
    expect(day!.entries[0].readByMe).toBe(true);
  });
});

describe("AC-8.1 同仁的通知列表", () => {
  it("👍、⭐、留言都出現在通知列表，可連到該筆成果", async () => {
    await toggleLike(managerId, entryId);
    await toggleStar(managerId, entryId);
    await addComment(manager2Id, entryId, "做得很好");
    expect(await countUnreadNotifications(staffId)).toBe(3);
    const list = await listNotifications(staffId);
    expect(list.map((n) => [n.type, n.managerName, n.entryId, n.workDate])).toEqual([
      ["comment", "林主管", entryId, "2026-12-07"],
      ["star", "陳主管", entryId, "2026-12-07"],
      ["like", "陳主管", entryId, "2026-12-07"],
    ]);
    expect(list[0].comment).toBe("做得很好");
  });
});

describe("AC-11.3 分數只在主管動作時寫入", () => {
  it("沒有主管動作前，目前分數為空、沒有 ⭐", async () => {
    const entry = await get<EntryDoc>(C.entries, entryId);
    expect(entry.currentScore).toBeNull();
    expect(entry.starred).toBe(false);
    expect(await all<ReactionDoc>(C.reactions, { entryId })).toHaveLength(0);
    expect(await count(C.scoreHistory, { entryId })).toBe(0);
  });
});
