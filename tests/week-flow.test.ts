/**
 * T8-3 一週全流程驗收：以模擬日期跑完一週（含一個放假日），依序執行 spec.md 第 4 節的四個情境。
 *
 * 時間軸（2026 年 12 月）：
 * - 前一週 12/09～12/11：王小美的成果被按讚 2 筆、選為亮點 1 筆；周小傑 12/10 起未填
 * - 12/14（一）16:30 催填信 → 情境一：王小美從信中連結免登入填寫三件成果
 * - 12/15（二）09:00 總集合信 → 情境二：陳主管在信中按 ⭐ 並確認，進系統同意 10 筆、修改 2 筆；17:30 王小美收到回饋信
 * - 12/16（三）放假：不寄催填信
 * - 12/18（五）16:00 週亮點信 → 情境三；年底王小美匯出全年 CSV
 * - 情境四：管理員新增同仁並寄歡迎信，設定下個月的國定假日與補班日，系統自動調整寄信
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { C } from "@/lib/db";
import type { AiEvaluationDoc, DevMailDoc, EntryDoc } from "@/lib/models";
import { Role } from "@/lib/auth/roles";
import { checkActionToken, checkFillToken, confirmActionToken } from "@/lib/auth/link-tokens";
import { setCalendarDay } from "@/lib/calendar";
import { enqueueEvaluation, processAiQueue } from "@/lib/ai/queue";
import { createEntry, entryHints, getFillDay, updateEntry } from "@/lib/entries";
import { runJob } from "@/lib/jobs";
import { sendLoggedMail } from "@/lib/mail/send";
import { welcomeMail } from "@/lib/mail/templates";
import { getMetrics } from "@/lib/metrics";
import { getResults, resultsCsv, validateRange } from "@/lib/results";
import { acceptAiSuggestion, setScore, toggleLike, toggleStar } from "@/lib/reviews";
import { listItems } from "@/lib/settings";
import { cleanUserInput, createUser } from "@/lib/users";
import { resetClock, setClock } from "@/lib/time";
import { all, count, entryInput, insertEntry, makeUser, resetDb, taipei } from "./helpers";

let clock: Date;
const at = (local: string) => {
  clock = taipei(local);
};
/** 寄給某人、主旨含指定文字的最新一封信（開發信箱）；沒有時為 undefined。 */
const mailTo = async (email: string, subject: string): Promise<DevMailDoc> =>
  (await all<DevMailDoc>(C.devMails, { to: email }))
    .filter((mail) => mail.subject.includes(subject))
    .sort((a, b) => (a.id < b.id ? 1 : a.id > b.id ? -1 : 0))[0];

let adminId: number;
let bossId: number;
let meiId: number;
let jieId: number;
let linId: number;
let fangId: number;
let meiTalkId: number;

beforeAll(async () => {
  await resetDb();
  at("2026-11-02T09:00");
  setClock(() => clock);
  adminId = await makeUser("admin@example.com", [Role.admin], "管理員");
  bossId = await makeUser("boss@example.com", [Role.manager], "陳主管");
  meiId = await makeUser("mei@example.com", [Role.staff], "王小美");
  jieId = await makeUser("jie@example.com", [Role.staff], "周小傑");
  linId = await makeUser("lin@example.com", [Role.staff], "林小華");
  fangId = await makeUser("fang@example.com", [Role.staff], "方小芳");
  const liId = await makeUser("li@example.com", [Role.staff], "李小明");
  await setCalendarDay(adminId, { date: "2026-12-16", type: "holiday", note: "放假測試日" });

  // 前一週：王小美收到 2 個讚、1 個 ⭐；周小傑 12/09 之後沒有填報
  at("2026-12-09T10:00");
  const old1 = await insertEntry(meiId, "2026-12-09", "完成年度預算初編");
  const old2 = await insertEntry(meiId, "2026-12-10", "辦理廠商說明會", { quantValue: 1, quantUnit: "場" });
  await insertEntry(meiId, "2026-12-11", "整理採購案件清冊");
  await insertEntry(jieId, "2026-12-09", "周小傑最後一次填報");
  await insertEntry(linId, "2026-12-10", "林小華的成果");
  await insertEntry(linId, "2026-12-11", "林小華的成果二");
  // 李小明：上週五有填（已被按讚），週一沒填 → 週二的總集合信列為未填，但不是連續 3 天
  const liFriday = await insertEntry(liId, "2026-12-11", "李小明的成果");
  at("2026-12-11T15:00");
  await toggleLike(bossId, old1);
  await toggleLike(bossId, old2);
  await toggleStar(bossId, old2);
  await toggleLike(bossId, liFriday);
  for (const id of [old1, old2]) await setScore(bossId, id, 4);
  // 方小芳：上週五兩筆尚未有人回應，週一的兩筆勾選推薦
  for (let i = 0; i < 2; i++) await insertEntry(fangId, "2026-12-11", `方小芳 12/11 成果 ${i + 1}`, { createdAt: new Date(taipei("2026-12-11T09:00").getTime() + i * 60_000) });
  at("2026-12-14T09:00");
  await insertEntry(fangId, "2026-12-14", "方小芳完成跨單位資料整合", { quantValue: 3, quantUnit: "單位", recommended: true });
  await insertEntry(fangId, "2026-12-14", "方小芳辦理新人訓練", { quantValue: 2, quantUnit: "場", recommended: true });
  await insertEntry(linId, "2026-12-14", "林小華週一的成果");
  // 已有的成果都先完成 AI 初評
  for (const entry of await all<EntryDoc>(C.entries)) await enqueueEvaluation(entry.id);
  await processAiQueue();
});
afterEach(() => undefined);

describe("情境一：同仁兩分鐘完成填報（12/14 週一）", () => {
  let fillToken: string;

  it("16:30 收到催填信，信中顯示近 7 天的好消息與免登入連結", async () => {
    at("2026-12-14T16:30");
    const outcome = await runJob("reminder");
    expect(outcome.summary).toBe("寄出 3 封"); // 王小美、周小傑、李小明
    const mail = await mailTo("mei@example.com", "提醒您填寫今日工作成果");
    expect(mail.html).toContain("你過去 7 天有2 筆成果被主管按讚 👍、1 筆被選為亮點 ⭐");
    fillToken = decodeURIComponent(mail.html.match(/\/fill\?token=([^"&]+)/)![1]);
    // 已填報的林小華、方小芳沒收到
    expect(await mailTo("lin@example.com", "提醒您填寫")).toBeUndefined();
  });

  it("不用登入就進到今日填報頁，填了三件成果；空泛用語出現提示後改寫", async () => {
    at("2026-12-14T16:35");
    const check = await checkFillToken(fillToken);
    expect(check).toMatchObject({ status: "valid", userId: meiId, date: "2026-12-14" });
    const userId = check.status === "valid" ? check.userId : 0;

    const first = await createEntry(userId, "2026-12-14", entryInput("辦理採購說明會", "3", "場", true));
    expect(first.ok).toBe(true);
    meiTalkId = first.ok ? first.entryId : 0;

    const vagueTerms = (await listItems("vague_term")).map((t) => t.label);
    expect(entryHints("持續辦理採購", "", vagueTerms)).toContain("vague");
    const second = await createEntry(userId, "2026-12-14", entryInput("持續辦理採購"));
    const secondId = second.ok ? second.entryId : 0;
    expect(entryHints("完成採購規格書初稿，送簽核", "", vagueTerms)).not.toContain("vague");
    expect((await updateEntry(userId, secondId, entryInput("完成採購規格書初稿，送簽核"))).ok).toBe(true);
    expect((await createEntry(userId, "2026-12-14", entryInput("回覆廠商規格疑義", "5", "件"))).ok).toBe(true);

    const day = await getFillDay(userId, "2026-12-14", false);
    expect(day.entries.map((e) => e.content)).toEqual(["辦理採購說明會", "完成採購規格書初稿，送簽核", "回覆廠商規格疑義"]);
    await processAiQueue();
  });
});

describe("情境二：主管每天早上十分鐘處理完（12/15 週二）", () => {
  let digestHtml: string;

  it("09:00 收到總集合信：2 人未填（1 人連續 3 個工作日）、待回應 12 筆、亮點候選 3 筆", async () => {
    at("2026-12-15T09:00");
    expect((await runJob("digest")).summary).toBe("寄出 1 封");
    digestHtml = (await mailTo("boss@example.com", "主管每日總集合")).html;
    expect(digestHtml).toContain("共 2 人未填報");
    expect(digestHtml).toMatch(/周小傑 <strong[^>]*>（已連續 3 個工作日未填）/);
    expect(digestHtml).toMatch(/<li>李小明<\/li>/);
    expect(digestHtml).toContain("共 12 筆成果尚未有主管回應");
    const candidates = digestHtml.split("三、亮點候選")[1];
    for (const content of ["辦理採購說明會", "方小芳完成跨單位資料整合", "方小芳辦理新人訓練"]) expect(candidates).toContain(content);
  });

  it("在信中對候選按 ⭐：先開確認頁，按「確認」才完成", async () => {
    at("2026-12-15T09:05");
    const candidates = digestHtml.split("三、亮點候選")[1];
    const index = candidates.indexOf("辦理採購說明會");
    const starToken = decodeURIComponent([...candidates.slice(index).matchAll(/\/confirm\?token=([^"&]+)/g)][1][1]);
    expect(await checkActionToken(starToken)).toMatchObject({ status: "valid", action: "star", entry: { id: meiTalkId } });
    expect(await count(C.reactions, { entryId: meiTalkId })).toBe(0);
    expect(await confirmActionToken(starToken)).toEqual({ ok: true, message: "已標為亮點 ⭐" });
  });

  it("進系統逐筆查看 AI 建議，同意 10 筆、修改 2 筆", async () => {
    at("2026-12-15T09:10");
    // 沒有任何回應與評分紀錄的成果（成果上的 responded 欄位），依送出時間由舊到新
    const pending = (await all<EntryDoc>(C.entries, { responded: false })).sort(
      (a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id - b.id,
    );
    expect(pending).toHaveLength(11); // 12 筆中，⭐ 的那筆已回應
    for (const entry of pending) {
      expect(await count(C.reactions, { entryId: entry.id })).toBe(0);
      expect(await count(C.scoreHistory, { entryId: entry.id })).toBe(0);
    }
    const ids = [meiTalkId, ...pending.map((p) => p.id)];
    for (const id of ids.slice(0, 10)) expect((await acceptAiSuggestion(bossId, id)).ok).toBe(true);
    for (const id of ids.slice(10)) {
      const [latest] = await all<AiEvaluationDoc>(C.aiEvaluations, { entryId: id, isLatest: true });
      const ai = latest.suggestedScore!;
      expect((await setScore(bossId, id, ai === 5 ? 4 : ai + 1)).ok).toBe(true);
    }
    // 另有上週 2 筆主管自行評的 4 分與 AI 不同，所以一致率為 10 / 14
    const metrics = await getMetrics("2026-12-07", "2026-12-15", "2026-12-15");
    expect(metrics.aiAgreement.exact).toMatchObject({ numerator: 10, denominator: 14 });
  });

  it("17:30 王小美收到回饋信：主管把「辦理採購說明會 3 場」選為亮點", async () => {
    at("2026-12-15T17:30");
    await runJob("feedback");
    const mail = await mailTo("mei@example.com", "主管回應了你的工作成果");
    expect(mail.html).toContain("辦理採購說明會<span");
    expect(mail.html).toContain("（3 場）");
    expect(mail.html).toContain("陳主管 把這筆選為亮點 ⭐");
  });
});

describe("放假日（12/16 週三）", () => {
  it("不寄催填信、總集合信、回饋信", async () => {
    at("2026-12-16T09:00");
    expect((await runJob("digest")).summary).toBe("非工作日，未寄送");
    at("2026-12-16T16:30");
    expect((await runJob("reminder")).summary).toBe("非工作日，未寄送");
    at("2026-12-16T17:30");
    expect((await runJob("feedback")).summary).toBe("非工作日，未寄送");
  });

  it("隔天的總集合信以放假前的工作日為「昨日」，連續未填天數跳過放假日", async () => {
    at("2026-12-17T09:00");
    await runJob("digest");
    const html = (await mailTo("boss@example.com", "主管每日總集合")).html;
    expect(html).toContain("2026/12/15（二）");
    // 12/10、12/11、12/14、12/15，放假的 12/16 不計
    expect(html).toMatch(/周小傑 <strong[^>]*>（已連續 4 個工作日未填）/);
  });
});

describe("情境三：成果被看見，年底用得上", () => {
  it("12/18 週五 16:00 全體收到本週亮點信", async () => {
    at("2026-12-18T16:00");
    expect((await runJob("highlight")).summary).toContain("列出 2 筆亮點");
    for (const email of ["mei@example.com", "jie@example.com", "boss@example.com", "admin@example.com"]) {
      const mail = await mailTo(email, "本週亮點");
      expect(mail.html).toContain("王小美");
      expect(mail.html).toContain("辦理採購說明會");
    }
  });

  it("年底選擇全年區間匯出 CSV，可作為考核自評素材", async () => {
    at("2026-12-31T15:00");
    const range = validateRange({ from: "2026-01-01", to: "2026-12-31" });
    expect(range.ok).toBe(true);
    const { entries, summary } = await getResults(meiId, { from: "2026-01-01", to: "2026-12-31" }, false);
    expect(summary.entryCount).toBe(6);
    expect(summary.starCount).toBe(2);
    const csv = resultsCsv(entries, false);
    expect(csv.startsWith("﻿")).toBe(true);
    expect(csv).toContain("2026-12-14,辦理採購說明會,3,場,是,0,⭐");
  });
});

describe("情境四：管理員維護名單與假日", () => {
  it("新增同仁並寄送歡迎信", async () => {
    at("2026-12-21T10:00");
    const result = await createUser(cleanUserInput({ name: "新同仁", email: "new@example.com", roles: [Role.staff] }), adminId);
    expect(result.ok).toBe(true);
    await sendLoggedMail({ type: "welcome", toUserId: result.ok ? result.userId : null, message: welcomeMail({ to: "new@example.com", name: "新同仁" }) });
    const mail = await mailTo("new@example.com", "歡迎使用");
    expect(mail.html).toContain("/login");
  });

  it("設定下個月的國定假日與補班日，系統自動調整寄信", async () => {
    await setCalendarDay(adminId, { date: "2027-01-01", type: "holiday", note: "元旦" });
    await setCalendarDay(adminId, { date: "2027-01-09", type: "workday", note: "補班" });
    at("2027-01-01T16:30");
    expect((await runJob("reminder")).summary).toBe("非工作日，未寄送");
    at("2027-01-09T16:30");
    expect((await runJob("reminder")).summary).toMatch(/^寄出 \d+ 封/);
    expect(await mailTo("new@example.com", "提醒您填寫")).toBeDefined();
    resetClock();
  });
});
