import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { C, col } from "@/lib/db";
import { UserStatus } from "@/lib/enums";
import type { DayDoc, DevMailDoc, EmailLogDoc, ReactionDoc } from "@/lib/models";
import { Role } from "@/lib/auth/roles";
import { setCalendarDay } from "@/lib/calendar";
import { checkActionToken, checkFillToken, confirmActionToken, issueActionToken } from "@/lib/auth/link-tokens";
import { enqueueEvaluation, processEvaluation } from "@/lib/ai/queue";
import { dayRef, setDayStatus } from "@/lib/entries";
import { adminCreateLeave } from "@/lib/leaves";
import { dueJobs, runDueJobs, runJob } from "@/lib/jobs";
import { goodNewsCounts, sendManualReminders } from "@/lib/jobs/reminder";
import { getManagerToday } from "@/lib/manager-today";
import { isLastWorkdayOfWeek, NO_HIGHLIGHT_NOTE } from "@/lib/jobs/highlight";
import { addComment, setScore, toggleLike, toggleStar } from "@/lib/reviews";
import { cleanSettingsInput, getSettings, updateSettings } from "@/lib/settings";
import { setUserStatus } from "@/lib/users";
import { resetClock, setClock } from "@/lib/time";
import { all, count, insertEntry, makeUser, resetDb, taipei } from "./helpers";

let clock: Date;
let adminId: number;
let managerId: number;
let meiId: number;
let huaId: number;

const at = (local: string) => {
  clock = taipei(local);
};

beforeEach(async () => {
  await resetDb();
  at("2026-11-01T09:00");
  setClock(() => clock);
  adminId = await makeUser("admin@example.com", [Role.admin], "管理員");
  managerId = await makeUser("boss@example.com", [Role.manager], "陳主管");
  meiId = await makeUser("mei@example.com", [Role.staff], "王小美");
  huaId = await makeUser("hua@example.com", [Role.staff], "林小華");
});
afterEach(() => resetClock());

async function mailsTo(email: string) {
  return all<DevMailDoc>(C.devMails, { to: email });
}

async function settingsWith(overrides: Record<string, string>) {
  const current = await getSettings();
  await updateSettings(
    adminId,
    cleanSettingsInput({ ...current, showScoreToStaff: String(current.showScoreToStaff), aiEnabled: String(current.aiEnabled), ...overrides }),
  );
}

describe("AC-13.1 排程依系統設定的時間執行", () => {
  it("修改催填時間後依新時間執行，同一天只執行一次", async () => {
    await settingsWith({ reminderTime: "17:15" });
    at("2026-12-07T16:30");
    expect(await dueJobs()).not.toContain("reminder");
    at("2026-12-07T17:15");
    expect(await dueJobs()).toContain("reminder");
    const result = await runDueJobs();
    expect(result.jobs.find((j) => j.job === "reminder")).toMatchObject({ ran: true, summary: "寄出 2 封" });
    expect(await dueJobs()).not.toContain("reminder");
    expect(await runJob("reminder")).toMatchObject({ ran: false, summary: "今天已執行過" });
  });
});

describe("T6-3 催填信", () => {
  it("AC-5.2 週六（非工作日）不寄", async () => {
    at("2026-12-12T16:30");
    expect(await runJob("reminder")).toMatchObject({ ran: true, summary: "非工作日，未寄送" });
    expect(await count(C.devMails)).toBe(0);
  });

  it("AC-3.1 放假的平日不寄；AC-3.2 補班的週六照寄", async () => {
    await setCalendarDay(adminId, { date: "2026-12-09", type: "holiday", note: "放假" });
    await setCalendarDay(adminId, { date: "2026-12-12", type: "workday", note: "補班" });
    at("2026-12-09T16:30");
    expect((await runJob("reminder")).summary).toBe("非工作日，未寄送");
    at("2026-12-12T16:30");
    expect((await runJob("reminder")).summary).toBe("寄出 2 封");
  });

  it("AC-5.1、AC-3.3、AC-4.5 只寄給未填、未選快速狀態、未請假、啟用中的同仁", async () => {
    const outId = await makeUser("out@example.com", [Role.staff], "外出者");
    const leaveId = await makeUser("leave@example.com", [Role.staff], "請假者");
    const offId = await makeUser("off@example.com", [Role.staff], "停用者");
    await makeUser("boss2@example.com", [Role.manager], "只有主管角色");
    at("2026-12-07T09:00");
    await insertEntry(meiId, "2026-12-07", "已填寫的成果");
    await setDayStatus(outId, "2026-12-07", "out");
    await adminCreateLeave(adminId, leaveId, { startDate: "2026-12-07", endDate: "2026-12-08" });
    await setUserStatus(offId, UserStatus.disabled, adminId);

    at("2026-12-07T16:30");
    expect((await runJob("reminder")).summary).toBe("寄出 1 封");
    const mails = await all<DevMailDoc>(C.devMails);
    expect(mails.map((m) => m.to)).toEqual(["hua@example.com"]);
  });

  it("AC-5.3 免登入連結限本人當天，有效至隔天 23:59", async () => {
    at("2026-12-07T16:30");
    await runJob("reminder");
    const [mail] = await mailsTo("hua@example.com");
    const token = decodeURIComponent(mail.html.match(/\/fill\?token=([^"&]+)/)![1]);
    expect(await checkFillToken(token)).toMatchObject({ status: "valid", userId: huaId, date: "2026-12-07" });
    at("2026-12-08T23:59");
    expect((await checkFillToken(token)).status).toBe("valid");
    clock = taipei("2026-12-09T00:00");
    expect((await checkFillToken(token)).status).toBe("expired");
    // 資料庫只存雜湊值
    expect((await col(C.authTokens).doc(token).get()).exists).toBe(false);
    expect(await count(C.authTokens)).toBeGreaterThan(0);
  });

  it("AC-5.4 有回饋才顯示好消息，且不顯示 0 筆", async () => {
    at("2026-12-03T10:00");
    const liked = await insertEntry(huaId, "2026-12-03", "辦理說明會");
    const commented = await insertEntry(huaId, "2026-12-03", "完成報告");
    await toggleLike(managerId, liked);
    await addComment(managerId, commented, "辛苦了");

    at("2026-12-07T16:30");
    expect(await goodNewsCounts(huaId)).toEqual({ likes: 1, stars: 0, comments: 1 });
    await runJob("reminder");
    const [huaMail] = await mailsTo("hua@example.com");
    expect(huaMail.html).toContain("近期好消息");
    expect(huaMail.html).toContain("1 筆成果被主管按讚");
    expect(huaMail.html).toContain("1 筆收到主管留言");
    expect(huaMail.html).not.toContain("0 筆");
    const [meiMail] = await mailsTo("mei@example.com");
    expect(meiMail.html).not.toContain("近期好消息");
  });
});

describe("今日待辦：主管手動補寄催填信", () => {
  it("對象與排程催填信相同；60 分鐘內已收過的人略過；非工作日不寄", async () => {
    at("2026-12-07T09:00");
    await insertEntry(meiId, "2026-12-07", "已填寫的成果");

    // 上午補寄：只有還沒填的林小華
    at("2026-12-07T11:00");
    expect(await sendManualReminders("2026-12-07")).toEqual({ workday: true, sent: 1, failed: 0, skipped: 0 });
    expect((await all<DevMailDoc>(C.devMails)).map((m) => m.to)).toEqual(["hua@example.com"]);
    expect((await all<EmailLogDoc>(C.emailLogs)).map((log) => log.type)).toEqual(["reminder"]);

    // 30 分鐘後再按一次：略過，不重複寄
    at("2026-12-07T11:30");
    expect(await sendManualReminders("2026-12-07")).toEqual({ workday: true, sent: 0, failed: 0, skipped: 1 });
    expect(await count(C.devMails)).toBe(1);

    // 超過 60 分鐘後可以再寄；排程催填信剛寄過也算在 60 分鐘內
    at("2026-12-07T12:01");
    expect(await sendManualReminders("2026-12-07")).toMatchObject({ sent: 1, skipped: 0 });
    at("2026-12-07T16:30");
    expect((await runJob("reminder")).summary).toBe("寄出 1 封");
    at("2026-12-07T16:45");
    expect(await sendManualReminders("2026-12-07")).toMatchObject({ sent: 0, skipped: 1 });
    expect(await count(C.devMails)).toBe(3);

    // 週六不是工作日
    at("2026-12-05T10:00");
    expect(await sendManualReminders("2026-12-05")).toEqual({ workday: false, sent: 0, failed: 0, skipped: 0 });
  });
});

describe("今日待辦：頁面資料與主管總集合信一致", () => {
  it("今天的填報狀況、上一個工作日未填與連續天數、待回應、亮點候選", async () => {
    const bossStaffId = await makeUser("both@example.com", [Role.staff, Role.manager], "丁主任");
    // 上一個工作日 12/04（五）：王小美填了兩筆（一筆推薦、一筆已被標 ⭐），林小華沒填；丁主任自己也推薦了一筆
    at("2026-12-04T10:00");
    const recommended = await insertEntry(meiId, "2026-12-04", "推薦的成果", { recommended: true });
    at("2026-12-04T10:05");
    const starred = await insertEntry(meiId, "2026-12-04", "已被選為亮點的成果", { recommended: true });
    at("2026-12-04T10:10");
    const own = await insertEntry(bossStaffId, "2026-12-04", "主任自己的成果", { recommended: true });
    at("2026-12-04T17:00");
    await toggleStar(managerId, starred);
    // 今天 12/07（一）：只有王小美填了
    at("2026-12-07T09:30");
    const todayEntry = await insertEntry(meiId, "2026-12-07", "今天的成果");
    at("2026-12-07T10:00");

    const data = await getManagerToday({ managerId: bossStaffId, aiEnabled: false, today: "2026-12-07" });
    expect(data.fill).toMatchObject({ required: 3, filled: 1 });
    expect(data.fill.pending.map((p) => p.name).sort()).toEqual(["丁主任", "林小華"].sort());
    expect(data.previous).toMatchObject({ date: "2026-12-04" });
    expect(data.previous!.missing.map((m) => [m.name, m.alert])).toEqual([["林小華", true]]);
    // 待回應：不含主任自己的、也不含已回應（已標 ⭐）的
    expect(data.pending.total).toBe(2);
    expect(data.pending.entries.map((e) => e.id)).toEqual([recommended, todayEntry]);
    // 亮點候選：上一個工作日同仁推薦的，不含主任自己的；已標 ⭐ 的仍列出但不算「尚未標」
    expect(data.candidates).toMatchObject({ date: "2026-12-04", open: 1 });
    expect(data.candidates!.entries.map((e) => [e.id, e.starred])).toEqual([[recommended, false], [starred, true]]);
    expect(data.candidates!.entries.some((e) => e.id === own)).toBe(false);

    // 回應後帶暫留名單：留在原位並標示已回應，總數少一筆
    await toggleLike(bossStaffId, recommended);
    const after = await getManagerToday({ managerId: bossStaffId, aiEnabled: false, today: "2026-12-07", keepIds: [recommended] });
    expect(after.pending.total).toBe(1);
    expect(after.pending.entries.map((e) => [e.id, e.responded])).toEqual([[recommended, true], [todayEntry, false]]);
  });

  it("待回應只列最早的 5 筆，總數為全部", async () => {
    for (let i = 0; i < 7; i++) {
      at(`2026-12-0${1 + Math.floor(i / 3)}T10:0${i}`);
      await insertEntry(meiId, `2026-12-0${1 + Math.floor(i / 3)}`, `成果 ${i}`);
    }
    at("2026-12-07T10:00");
    const data = await getManagerToday({ managerId, aiEnabled: false, today: "2026-12-07" });
    expect(data.pending.total).toBe(7);
    expect(data.pending.entries.map((e) => e.content)).toEqual(["成果 0", "成果 1", "成果 2", "成果 3", "成果 4"]);
  });
});

describe("T6-4 信件動作連結", () => {
  it("AC-6.4 開啟（GET 對應的檢查）不產生回應，按確認才記錄", async () => {
    at("2026-12-07T09:00");
    const entryId = await insertEntry(meiId, "2026-12-04", "辦理說明會");
    const token = await issueActionToken(managerId, entryId, "star");
    const check = await checkActionToken(token);
    expect(check).toMatchObject({ status: "valid", action: "star", entry: { id: entryId, userName: "王小美" } });
    expect(await count(C.reactions)).toBe(0);

    expect(await confirmActionToken(token)).toEqual({ ok: true, message: "已標為亮點 ⭐" });
    expect((await all<ReactionDoc>(C.reactions))[0]).toMatchObject({ entryId, managerId, type: "star", viaEmail: true });
    // 再按一次不會重複記錄
    expect(await confirmActionToken(token)).toEqual({ ok: true, message: "這筆成果已是亮點 ⭐" });
    expect(await count(C.reactions)).toBe(1);
  });

  it("AC-6.5 7 天有效；只能對指定成果執行指定動作", async () => {
    at("2026-12-07T09:00");
    const entryId = await insertEntry(meiId, "2026-12-04", "辦理說明會");
    const other = await insertEntry(huaId, "2026-12-04", "其他成果");
    const token = await issueActionToken(managerId, entryId, "like");
    at("2026-12-14T08:59");
    expect((await checkActionToken(token)).status).toBe("valid");
    expect(await confirmActionToken(token)).toMatchObject({ ok: true });
    const reactions = await all<ReactionDoc>(C.reactions);
    expect(reactions.map((r) => [r.entryId, r.type])).toEqual([[entryId, "like"]]);
    expect(reactions.some((r) => r.entryId === other)).toBe(false);
    at("2026-12-14T09:01");
    expect((await checkActionToken(token)).status).toBe("expired");
    expect(await confirmActionToken(token)).toMatchObject({ ok: false, message: "連結已失效" });
  });
});

describe("T6-5 主管總集合信", () => {
  it("經營者不必勾選主管也會收到，信中的動作連結可以使用（Q-32）", async () => {
    const ownerId = await makeUser("owner@example.com", [Role.owner], "許董事長");
    at("2026-12-07T10:00");
    const entryId = await insertEntry(meiId, "2026-12-07", "辦理說明會", { recommended: true });
    at("2026-12-08T09:00");
    expect((await runJob("digest")).summary).toBe("寄出 2 封");
    expect((await mailsTo("owner@example.com")).length).toBe(1);
    expect((await mailsTo("admin@example.com")).length).toBe(0);

    const token = await issueActionToken(ownerId, entryId, "star");
    expect((await checkActionToken(token)).status).toBe("valid");
    expect(await confirmActionToken(token)).toMatchObject({ ok: true });
  });

  it("AC-6.1、AC-6.2 三段內容；連續 3 個工作日未填（跨週末、含一天請假）另外標註", async () => {
    // 林小華：12/02（三）未填、12/03（四）請假、12/04（五）未填、週末、12/07（一）未填 → 截至 12/07 連續 3 個工作日
    at("2026-12-01T10:00");
    await insertEntry(huaId, "2026-12-01", "週二的成果");
    await adminCreateLeave(adminId, huaId, { startDate: "2026-12-03", endDate: "2026-12-03" });
    for (const date of ["2026-12-02", "2026-12-03", "2026-12-04", "2026-12-07"]) {
      await insertEntry(meiId, date, `王小美 ${date} 的成果`, { recommended: date === "2026-12-07" });
    }
    at("2026-12-08T09:00");
    expect((await runJob("digest")).summary).toBe("寄出 1 封");
    const [mail] = await mailsTo("boss@example.com");
    expect(mail.subject).toContain("2026/12/07（一）");
    expect(mail.html).toContain("一、未填狀況");
    expect(mail.html).toContain("共 1 人未填報");
    expect(mail.html).toMatch(/林小華 <strong[^>]*>（已連續 3 個工作日未填）/);
    expect(mail.html).not.toMatch(/<li>王小美/);
    expect(mail.html).toContain("二、待你回應");
    expect(mail.html).toContain("共 5 筆成果尚未有主管回應");
    expect(mail.html).toContain("三、亮點候選");
    expect(mail.html).toContain("王小美 2026-12-07 的成果");
    expect(mail.html.match(/\/confirm\?token=/g)!.length).toBe(12);
  });

  it("AC-6.2 請假與停用的人員不列入未填名單", async () => {
    await adminCreateLeave(adminId, huaId, { startDate: "2026-12-07", endDate: "2026-12-07" });
    await setUserStatus(meiId, UserStatus.disabled, adminId);
    at("2026-12-08T09:00");
    await runJob("digest");
    const [mail] = await mailsTo("boss@example.com");
    expect(mail.html).not.toContain("林小華");
    expect(mail.html).not.toContain("王小美");
  });

  it("AC-6.3 待回應超過 20 筆時顯示總數並附「查看全部」", async () => {
    // 同一天最多 3 筆，所以每 3 筆往前一天；送出時間仍依序遞增
    const dayOf = (i: number) => new Date(Date.UTC(2026, 11, 7 - Math.floor(i / 3))).toISOString().slice(0, 10);
    for (let i = 0; i < 23; i++) await insertEntry(meiId, dayOf(i), `成果 ${i}`, { createdAt: new Date(taipei("2026-12-07T10:00").getTime() + i * 1000) });
    at("2026-12-08T09:00");
    await runJob("digest");
    const [mail] = await mailsTo("boss@example.com");
    expect(mail.html).toContain("共 23 筆成果尚未有主管回應，以下列出最早的 20 筆");
    expect(mail.html).toContain("查看全部 23 筆");
    expect(mail.html).toContain("/manager?status=unresponded");
    expect(mail.html).toContain("成果 19");
    expect(mail.html).not.toContain("成果 20<");
  });

  it("AC-6.6 三段都沒有內容時寄簡短信件；非工作日不寄", async () => {
    const entryId = await insertEntry(meiId, "2026-12-07", "已填");
    // 直接寫入當天的填報摘要（快速狀態「例行事務」），不經過填報期限檢查
    const day: DayDoc = { userId: huaId, workDate: "2026-12-07", entryCount: 0, status: "routine", updatedAt: taipei("2026-12-07T10:00") };
    await dayRef(huaId, "2026-12-07").set(day);
    await setScore(managerId, entryId, 3);
    at("2026-12-08T09:00");
    await runJob("digest");
    const [mail] = await mailsTo("boss@example.com");
    expect(mail.html).toContain("昨日全員已填報，目前沒有待回應項目");
    at("2026-12-13T09:00");
    expect((await runJob("digest")).summary).toBe("非工作日，未寄送");
  });

  it("AC-7.8 主管自己的成果不列入他的「待你回應」；AC-11.8 AI 關閉時只列同仁推薦", async () => {
    const both = await makeUser("both@example.com", [Role.staff, Role.manager], "趙主任");
    at("2026-12-07T10:00");
    await insertEntry(both, "2026-12-07", "主任自己的成果");
    const aiCandidate = await insertEntry(meiId, "2026-12-07", "辦理採購法說明會三場次活動", { quantValue: 3, quantUnit: "場" });
    await processEvaluation((await enqueueEvaluation(aiCandidate))!);
    await insertEntry(huaId, "2026-12-07", "同仁推薦的成果", { recommended: true });

    at("2026-12-08T09:00");
    await runJob("digest");
    const [bothMail] = await mailsTo("both@example.com");
    expect(bothMail.html).not.toContain("主任自己的成果");
    expect(bothMail.html).toContain("共 2 筆成果尚未有主管回應");
    const [bossMail] = await mailsTo("boss@example.com");
    expect(bossMail.html).toContain("主任自己的成果");
    expect(bossMail.html).toContain("AI 建議 4 分");

    await settingsWith({ aiEnabled: "false" });
    at("2026-12-09T09:00");
    await insertEntry(meiId, "2026-12-08", "AI 候選但同仁未推薦", { quantValue: 5, quantUnit: "件" });
    await runJob("digest");
    const mails = await mailsTo("boss@example.com");
    const latest = mails.at(-1)!;
    expect(latest.html).not.toContain("AI 建議");
  });
});

describe("T6-6 回饋信", () => {
  it("AC-8.2、AC-8.3 有新回應才寄，每天最多一封；非工作日的回應併入下一個工作日", async () => {
    at("2026-12-07T10:00");
    const entryId = await insertEntry(meiId, "2026-12-07", "辦理說明會");
    await toggleLike(managerId, entryId);
    await addComment(managerId, entryId, "很好");
    at("2026-12-07T17:30");
    expect((await runJob("feedback")).summary).toBe("寄出 1 封");
    const [mail] = await mailsTo("mei@example.com");
    expect(mail.html).toContain("陳主管 按了 👍");
    expect(mail.html).toContain("陳主管 留言：「很好」");
    expect(await mailsTo("hua@example.com")).toHaveLength(0);
    expect((await runJob("feedback")).ran).toBe(false);

    // 週六的回應不寄，週一才寄
    at("2026-12-12T10:00");
    await toggleStar(managerId, entryId);
    at("2026-12-12T17:30");
    expect((await runJob("feedback")).summary).toBe("非工作日，未寄送");
    at("2026-12-14T17:30");
    expect((await runJob("feedback")).summary).toBe("寄出 1 封");
    const mails = await mailsTo("mei@example.com");
    expect(mails).toHaveLength(2);
    expect(mails[1].html).toContain("把這筆選為亮點 ⭐");
    expect(mails[1].html).not.toContain("按了 👍");
  });

  it("AC-8.4、AC-8.6 分數依設定顯示；不含 AI 初評", async () => {
    at("2026-12-07T10:00");
    const entryId = await insertEntry(meiId, "2026-12-07", "辦理說明會三場", { quantValue: 3, quantUnit: "場" });
    await processEvaluation((await enqueueEvaluation(entryId))!);
    await setScore(managerId, entryId, 4);
    await toggleLike(managerId, entryId);
    at("2026-12-07T17:30");
    await runJob("feedback");
    const [hidden] = await mailsTo("mei@example.com");
    expect(hidden.html).not.toContain("分數");
    expect(hidden.html).not.toContain("AI");

    await settingsWith({ showScoreToStaff: "true" });
    at("2026-12-08T10:00");
    await addComment(managerId, entryId, "繼續加油");
    at("2026-12-08T17:30");
    await runJob("feedback");
    const shown = (await mailsTo("mei@example.com"))[1];
    expect(shown.html).toContain("目前分數 4 分");
    expect(shown.html).not.toContain("AI");
  });

  it("AC-8.7 停用的同仁不收回饋信", async () => {
    at("2026-12-07T10:00");
    const entryId = await insertEntry(meiId, "2026-12-07", "辦理說明會");
    await toggleLike(managerId, entryId);
    await setUserStatus(meiId, UserStatus.disabled, adminId);
    at("2026-12-07T17:30");
    expect((await runJob("feedback")).summary).toBe("寄出 0 封");
    expect(await mailsTo("mei@example.com")).toHaveLength(0);
  });
});

describe("T6-7 週亮點信", () => {
  it("AC-9.1、AC-9.4 週五寄給全體啟用者；每筆只出現一次；不含分數、留言、AI", async () => {
    at("2026-12-08T10:00");
    const starred = await insertEntry(meiId, "2026-12-08", "完成跨 3 單位資料整合", { quantValue: 3, quantUnit: "單位" });
    await processEvaluation((await enqueueEvaluation(starred))!);
    await toggleStar(managerId, starred);
    await setScore(managerId, starred, 5);
    await addComment(managerId, starred, "主管的私下留言");
    await setUserStatus(huaId, UserStatus.disabled, adminId);

    at("2026-12-10T16:00");
    expect((await runJob("highlight")).summary).toBe("不是本週最後一個工作日，未寄送");
    at("2026-12-11T16:00");
    expect((await runJob("highlight")).summary).toBe("列出 1 筆亮點，寄出 3 封");
    const recipients = (await all<DevMailDoc>(C.devMails)).map((m) => m.to).sort();
    expect(recipients).toEqual(["admin@example.com", "boss@example.com", "mei@example.com"]);
    const [mail] = await mailsTo("mei@example.com");
    expect(mail.html).toContain("完成跨 3 單位資料整合");
    expect(mail.html).toContain("3 單位");
    for (const hidden of ["5 分", "分數", "主管的私下留言", "AI"]) expect(mail.html).not.toContain(hidden);

    // 下週不會再出現
    at("2026-12-18T16:00");
    expect((await runJob("highlight")).summary).toBe(NO_HIGHLIGHT_NOTE);
  });

  it("AC-9.2 週五放假時改在週四寄；整週沒有工作日則不寄", async () => {
    await setCalendarDay(adminId, { date: "2026-12-11", type: "holiday", note: "放假" });
    expect(await isLastWorkdayOfWeek("2026-12-10")).toBe(true);
    expect(await isLastWorkdayOfWeek("2026-12-11")).toBe(false);
    for (const date of ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18"]) {
      await setCalendarDay(adminId, { date, type: "holiday", note: "連假" });
    }
    for (const date of ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19", "2026-12-20"]) {
      expect(await isLastWorkdayOfWeek(date)).toBe(false);
    }
    // 週六補班：該週最後一個工作日是週六
    await setCalendarDay(adminId, { date: "2026-12-26", type: "workday", note: "補班" });
    expect(await isLastWorkdayOfWeek("2026-12-25")).toBe(false);
    expect(await isLastWorkdayOfWeek("2026-12-26")).toBe(true);
  });

  it("AC-9.3 沒有亮點時不寄，並在寄信紀錄註記", async () => {
    at("2026-12-11T16:00");
    expect((await runJob("highlight")).summary).toBe(NO_HIGHLIGHT_NOTE);
    expect(await count(C.devMails)).toBe(0);
    expect((await all<EmailLogDoc>(C.emailLogs))[0]).toMatchObject({ type: "highlight", status: "skipped", note: "本週無亮點，未寄送" });
  });

  it("AC-9.5 寄出前取消 ⭐ 的成果不列入", async () => {
    at("2026-12-08T10:00");
    const kept = await insertEntry(meiId, "2026-12-08", "保留的亮點");
    const canceled = await insertEntry(meiId, "2026-12-08", "被取消的亮點");
    await toggleStar(managerId, kept);
    await toggleStar(managerId, canceled);
    await toggleStar(managerId, canceled);
    at("2026-12-11T16:00");
    await runJob("highlight");
    const [mail] = await mailsTo("mei@example.com");
    expect(mail.html).toContain("保留的亮點");
    expect(mail.html).not.toContain("被取消的亮點");
  });
});
