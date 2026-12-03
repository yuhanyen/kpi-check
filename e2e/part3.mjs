// 第 3～8 部分端對端驗證（HTTP，不執行 JavaScript）。請在 part1、part2 之後、於工作日執行。
// 排程信以 npm run job 指定模擬時間執行；網頁操作使用真實的「今天」。
import {
  actionState, addDays, BASE, check, checkDays, checkDb, Client, confirmTokenAfter, dow, ensureUser, entryIdByContent,
  formWith, loginAs, mailsTo, nextDow, redirectTarget, runJob, summary, taipeiToday, text, waitForServer,
} from "./lib.mjs";

const rejected = (res) => (res.status === 303 && res.location === "/forbidden") || res.status === 409;
const state = (res) => actionState(res.html);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const forbidden = (res) => redirectTarget(res) === "/forbidden";
/** 台灣時間「現在＋幾分鐘」，格式 YYYY-MM-DDTHH:MM */
const taipeiNowPlus = (minutes) =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
    .format(new Date(Date.now() + minutes * 60_000))
    .replace(" ", "T");
/** 某人最新的一封指定主旨的信 */
const latestMail = async (email, subject) => (await mailsTo(email)).find((m) => m.includes(subject)) ?? "";
const countMails = async (email, subject) => (await mailsTo(email)).filter((m) => m.includes(subject)).length;

await waitForServer();
const today = taipeiToday();
const [todayInfo] = await checkDays(today);
if (!todayInfo.workday) {
  console.log(`今天 ${today} 不是工作日；本腳本需在工作日執行。`);
  process.exit(1);
}
console.log(`今天 ${today}（星期${"日一二三四五六"[dow(today)]}）`);

const { client: admin } = await loginAs("admin@example.com");

/** 系統設定：本腳本使用催填 17:15、總集合 08:45、分數對同仁顯示 */
async function saveSettings(overrides = {}) {
  const settings = await admin.get("/admin/settings");
  const values = { reminderTime: "17:15", digestTime: "08:45", feedbackTime: "17:30", highlightTime: "16:00", showScoreToStaff: "true", aiEnabled: "true", ...overrides };
  return admin.post("/admin/settings", [...formWith(settings.html, 'name="reminderTime"'), ...Object.entries(values)]);
}
await saveSettings();

const aId = await ensureUser(admin, { name: "甲同仁", email: "p3-a@example.com", roles: ["staff"] });
const gId = await ensureUser(admin, { name: "庚同仁", email: "p3-g@example.com", roles: ["staff"] });
const gEdit = await admin.get(`/admin/users/${gId}`);
await admin.post(`/admin/users/${gId}`, formWith(gEdit.html, "停用此人員"));
await ensureUser(admin, { name: "乙同仁", email: "p3-b@example.com", roles: ["staff"] });
await ensureUser(admin, { name: "丙主管", email: "p3-boss@example.com", roles: ["manager"] });
const dId = await ensureUser(admin, { name: "丁主任", email: "p3-both@example.com", roles: ["staff", "manager"] });
await ensureUser(admin, { name: "戊同仁", email: "p3-e@example.com", roles: ["staff"] });
await ensureUser(admin, { name: "己同仁", email: "p3-f@example.com", roles: ["staff"] });
// 辛同仁始終不填報：寄信失敗測試的收件者
await ensureUser(admin, { name: "辛同仁", email: "p3-h@example.com", roles: ["staff"] });
const { client: a } = await loginAs("p3-a@example.com");
const { client: b } = await loginAs("p3-b@example.com");
const { client: boss } = await loginAs("p3-boss@example.com");
const { client: d } = await loginAs("p3-both@example.com");
const { client: e } = await loginAs("p3-e@example.com");

// ───────── T3 每日填報 ─────────
console.log("\n=== T3-1～T3-4 每日填報 ===");

let page = await a.get("/staff");
check("同仁登入後首頁為每日填報頁", page.status === 200 && text(page.html).includes("每日填報"));
const recent = await checkDays(...Array.from({ length: 12 }, (_, i) => addDays(today, -(i + 1))));
const workdays = recent.filter((r) => r.workday).map((r) => r.date);
const tabs = page.html.split('aria-label="選擇日期"')[1].split("</nav>")[0];
const tabDates = [...tabs.matchAll(/href="\/staff(?:\?date=(\d{4}-\d{2}-\d{2}))?"/g)].map((m) => m[1] ?? today);
check("AC-4.6 日期切換：今天及前 2 個工作日（跳過非工作日）",
  JSON.stringify(tabDates) === JSON.stringify([today, workdays[0], workdays[1]]), JSON.stringify(tabDates));
const old = await a.get(`/staff?date=${workdays[2]}`);
check("AC-4.6 更早的日期為唯讀（不顯示新增表單）",
  text(old.html).includes("已超過修改期限") && !old.html.includes('id="entry-new-content"'));

async function createEntry(client, fields, path = "/staff") {
  const p = await client.get(path);
  return client.post(path, [...formWith(p.html, 'id="entry-new-content"'), ...fields]);
}

const E1 = "辦理採購法說明會，共 120 人次參加";
const E2 = "持續辦理採購";
const E3 = "完成採購規格書初稿並送簽核";
let res = await createEntry(a, [["content", E1], ["quantValue", "3"], ["unitChoice", "場"], ["recommended", "on"]]);
check("AC-4.1 送出成果：顯示「已送出」", state(res).includes('"message":"已送出"'));
res = await createEntry(a, [["content", ""]]);
check("AC-4.2 工作內容空白：阻擋並提示", state(res).includes('"content":"請填寫工作內容"'));
res = await createEntry(a, [["content", "字".repeat(201)]]);
check("AC-4.2 超過 200 字：阻擋並提示", state(res).includes("工作內容不可超過 200 字"));
res = await createEntry(a, [["content", "辦理說明會"], ["quantValue", "三"], ["unitChoice", "場"]]);
check("AC-4.3 數值不是數字：阻擋", state(res).includes('"quantValue":"數值請填數字'));
res = await createEntry(a, [["content", "辦理說明會"], ["quantValue", "3"], ["unitChoice", ""]]);
check("AC-4.3 只填數值未選單位：阻擋", state(res).includes('"unit":"填了數值，請一併選擇單位"'));
res = await createEntry(a, [["content", "辦理說明會"], ["quantValue", ""], ["unitChoice", "場"]]);
check("AC-4.3 只選單位未填數值：阻擋", state(res).includes('"quantValue":"選了單位，請一併填寫數值"'));
res = await createEntry(a, [["content", E2]]);
check("AC-4.4 空泛、過短、未量化的內容仍可送出", state(res).includes('"message":"已送出"'));
// 先留一份新增表單（滿 3 筆後畫面不再顯示表單），用來確認伺服器端也會擋第 4 筆
const savedNewForm = formWith((await a.get("/staff")).html, 'id="entry-new-content"');
res = await createEntry(a, [["content", E3], ["quantValue", "1.5"], ["unitChoice", "__other__"], ["customUnit", "冊"]]);
check("「其他（自行填寫）」單位與小數可送出", state(res).includes('"message":"已送出"'));
res = await a.post("/staff", [...savedNewForm, ["content", "第四筆成果內容"]]);
check("AC-4.1 同一天第 4 筆被拒（直接送出也擋下）", state(res).includes('"form":"同一天最多 3 筆成果"'));
page = await a.get("/staff");
check("AC-4.1 已有 3 筆時「新增成果」按鈕不可用", /<button type="button" disabled=""[^>]*>新增成果<\/button>/.test(page.html));
check("成果卡片顯示量化與推薦", text(page.html).includes("3 場") && text(page.html).includes("1.5 冊") && text(page.html).includes("推薦為亮點"));
const e1 = entryIdByContent(page.html, E1);
const e2 = entryIdByContent(page.html, E2);
const e3 = entryIdByContent(page.html, E3);

const E2b = "持續辦理採購，完成廠商資格審查共 5 家";
res = await a.post("/staff", [...formWith(page.html, `id="entry-${e2}-content"`), ["content", E2b], ["quantValue", "5"], ["unitChoice", "件"]]);
check("修改成果：顯示「已儲存修改」", state(res).includes('"message":"已儲存修改"'));
res = await a.post("/staff", formWith(page.html, `name="entryId" value="${e3}"`));
page = await a.get("/staff");
check("刪除成果：從列表消失", state(res).includes('"message":"已刪除"') && !text(page.html).includes(E3) && text(page.html).includes(E2b));
const e2EditForm = formWith(page.html, `id="entry-${e2}-content"`);

// 丁主任（同仁＋主管）也填一筆
const D1 = "丁主任自己的成果：完成年度計畫審查";
await createEntry(d, [["content", D1], ["quantValue", "2"], ["unitChoice", "件"]]);
const d1 = entryIdByContent((await d.get("/staff")).html, D1);

res = await a.post("/staff", formWith(page.html, `name="entryId" value="${e1}"`).map(([k, v]) => [k, k === "entryId" ? String(d1) : v]));
check("AC-1.5 不能刪除他人的成果（回「找不到」）", state(res).includes('"error":"找不到這筆成果"') && text((await d.get("/staff")).html).includes(D1));

console.log("\n=== T3-3 快速狀態 ===");
let bPage = await b.get("/staff");
res = await b.post("/staff", [...formWith(bPage.html, 'value="routine"'), ["status", "routine"]]);
bPage = await b.get("/staff");
check("AC-4.5 選「今日以例行事務為主」：顯示已選擇並視為已填報", text(bPage.html).includes("已選擇：今日以例行事務為主（視為已填報）"));
let ePage = await e.get("/staff");
await e.post("/staff", [...formWith(ePage.html, 'value="leave"'), ["status", "leave"]]);
let [eDay] = await checkDays(`${today},p3-e@example.com`);
check("AC-4.5 選「請假」：當天視為請假日（不需填）", eDay.requirement.reason === "on_leave", JSON.stringify(eDay));
ePage = await e.get("/staff");
await e.post("/staff", [...formWith(ePage.html, 'value="cancel-leave"'), ["status", "cancel-leave"]]);
[eDay] = await checkDays(`${today},p3-e@example.com`);
check("AC-3.5 當天誤按「請假」可以取消", eDay.requirement.required === true);
ePage = await e.get("/staff");
await e.post("/staff", [...formWith(ePage.html, 'value="leave"'), ["status", "leave"]]);

console.log("\n=== AC-7.8 主管自己的成果（丁主任） ===");
let dOverview = await d.get("/manager");
check("AC-7.8 自己的成果不在自己的「未回應」清單", !text(dOverview.html).includes(D1) && text(dOverview.html).includes(E1));
res = await d.post("/manager", formWith(dOverview.html, `name="entryId" value="${e1}"`, "按讚").map(([k, v]) => [k, k === "entryId" ? String(d1) : v]));
check("AC-7.8 直接送出對自己成果按讚：拒絕", state(res).includes('"error":"不能回應自己的成果"'));

// ───────── T6-2 排程與總集合信 ─────────
console.log("\n=== T6-2 排程（AC-13.1）與 T6-5 主管總集合信 ===");
await sleep(1500); // 等背景 AI 初評完成
let out = await runJob("due", `${today}T08:00`);
check("AC-13.1 08:00 時沒有到時間的排程（總集合信設定為 08:45）", out.includes("沒有到時間的排程"), out);
out = await runJob("due", `${today}T08:45`);
check("AC-13.1 到 08:45 才寄出總集合信", out.includes("主管總集合信：寄出"), out);
const bossDigest = await latestMail("p3-boss@example.com", "主管每日總集合");
check("AC-6.1 總集合信含三段", ["一、未填狀況", "二、待你回應", "三、亮點候選"].every((s) => bossDigest.includes(s)));
check("AC-6.1 待回應列出成果與 AI 建議分數", bossDigest.includes(E1) && bossDigest.includes(D1) && bossDigest.includes("AI 建議"));
const dDigest = await latestMail("p3-both@example.com", "主管每日總集合");
check("AC-7.8 丁主任的總集合信不含自己的成果", dDigest.includes(E1) && !dDigest.includes(D1));

console.log("\n=== T6-4 信件動作連結與確認頁 ===");
const likeToken = confirmTokenAfter(bossDigest, E1, 0);
const starToken = confirmTokenAfter(bossDigest, D1, 1);
const anon = new Client("anon");
let confirmPage = await anon.get(`/confirm?token=${likeToken}`);
check("AC-6.4 開啟連結顯示確認頁（成果內容與確認按鈕）", text(confirmPage.html).includes(E1) && text(confirmPage.html).includes("確認按 👍"));
check("AC-6.4 只開啟連結（GET）不產生任何回應", (await checkDb("reactions", e1)) === 0);
res = await anon.post(`/confirm?token=${likeToken}`, formWith(confirmPage.html, "確認按 👍"));
check("AC-6.4 按下「確認」才記錄 👍", state(res).includes('"message":"已按 👍"') && (await checkDb("reactions", e1)) === 1);
confirmPage = await anon.get(`/confirm?token=${starToken}`);
res = await anon.post(`/confirm?token=${starToken}`, formWith(confirmPage.html, "確認選為亮點"));
check("⭐ 連結只對指定成果執行指定動作", state(res).includes('"message":"已標為亮點 ⭐"') && (await checkDb("reactions", d1)) === 1);
const badConfirm = await anon.get("/confirm?token=not-a-real-token");
check("AC-6.5 無效或過期的連結：顯示「連結已失效」並提供前往系統的連結",
  text(badConfirm.html).includes("連結已失效") && badConfirm.html.includes('href="/manager"'));

// ───────── T4 評分標準與主管評分 ─────────
console.log("\n=== T4-1 評分標準 ===");
let rubric = await a.get("/rubric");
check("AC-7.5 同仁可開啟評分標準頁，預設為第 1 版（附錄 A）",
  text(rubric.html).includes("第 1 版") && text(rubric.html).includes("成果明確，有量化或具體產出"));
async function rubricForm(overrides) {
  const settings = await admin.get("/admin/settings");
  const values = Object.fromEntries(
    [...settings.html.matchAll(/<textarea[^>]*name="(score\d(?:Meaning|Example))"[^>]*>([\s\S]*?)<\/textarea>/g)].map((m) => [m[1], m[2].replace(/&quot;/g, '"').replace(/&amp;/g, "&")]),
  );
  return admin.post("/admin/settings", [...formWith(settings.html, 'name="score5Meaning"'), ...Object.entries({ ...values, ...overrides })]);
}
res = await rubricForm({ score3Meaning: "" });
check("評分標準意義空白：拒絕並標在欄位", state(res).includes('"score3Meaning":"請填寫 3 分的意義"'));
res = await rubricForm({ score4Meaning: "成果明確，有量化數字或具體產出" });
check("管理員編輯評分標準：存為第 2 版", state(res).includes("已儲存為第 2 版"));
res = await rubricForm({ score1Example: "「持續辦理相關業務中」" });
check("再次編輯：存為第 3 版", state(res).includes("已儲存為第 3 版"));
check("AC-13.3 資料庫保留 3 個版本", (await checkDb("rubric-versions")) === 3);
rubric = await a.get("/rubric");
check("AC-7.5 評分標準頁顯示最新版本", text(rubric.html).includes("第 3 版") && text(rubric.html).includes("「持續辦理相關業務中」"));

console.log("\n=== T4-2～T4-4 填報總覽、評分、已讀 ===");
let overview = await boss.get("/manager");
check("AC-7.1 預設只顯示未回應（已按讚、已標 ⭐ 的不列入）",
  overview.html.includes(`data-entry-id="${e2}"`) && !overview.html.includes(`data-entry-id="${e1}"`) && !overview.html.includes(`data-entry-id="${d1}"`));
const allView = (await boss.get("/manager?status=all")).html;
const pos = (id) => allView.indexOf(`data-entry-id="${id}"`);
check("AC-7.1 依送出時間由舊到新排序", pos(e1) > 0 && pos(e1) < pos(e2) && pos(e2) < pos(d1));
let filtered = await boss.get(`/manager?status=responded`);
check("AC-7.1 篩選「已回應」", filtered.html.includes(`data-entry-id="${e1}"`) && !filtered.html.includes(`data-entry-id="${e2}"`));
filtered = await boss.get(`/manager?status=all&user=${dId}`);
check("AC-7.1 依同仁篩選", filtered.html.includes(`data-entry-id="${d1}"`) && !filtered.html.includes(`data-entry-id="${e1}"`));
filtered = await boss.get(`/manager?status=all&from=${today}&to=${today}`);
check("AC-7.1 依日期區間篩選", filtered.html.includes(`data-entry-id="${e1}"`) && filtered.html.includes(`data-entry-id="${d1}"`));

res = await boss.post("/manager", [...formWith(overview.html, `name="entryId" value="${e2}"`, 'aria-label="評 1 分"'), ["score", "3"]]);
check("評分：顯示「已評 3 分」", state(res).includes('"message":"已評 3 分"'));
overview = await boss.get("/manager?status=all");
res = await boss.post("/manager?status=all", [...formWith(overview.html, `name="entryId" value="${e2}"`, 'aria-label="評 1 分"'), ["score", "4"]]);
check("AC-7.4 再評一次以最後一次為準", state(res).includes('"message":"已評 4 分"'));
res = await boss.post("/manager?status=all", formWith(overview.html, `name="entryId" value="${e1}"`, "選為亮點"));
check("標 ⭐", state(res).includes('"message":"已標為亮點 ⭐"'));

const review = await boss.get(`/manager/review?user=${aId}&date=${today}`);
check("明細頁列出該同仁當日成果與評分歷程", text(review.html).includes(E1) && text(review.html).includes("回應與評分歷程"));
check("AC-7.2 歷程含評分修改（舊→新）", text(review.html).includes("丙主管 評分：— → 3 分") && text(review.html).includes("丙主管 評分：3 → 4 分"));
check("AC-7.2 歷程標示從信件按的 👍", text(review.html).includes("按 👍（從信件）"));
res = await boss.post(`/manager/review?user=${aId}&date=${today}`, [...formWith(review.html, `id="comment-${e1}"`), ["comment", "  "]]);
check("AC-7.6 留言空白：阻擋", state(res).includes('"error":"請輸入留言"'));
res = await boss.post(`/manager/review?user=${aId}&date=${today}`, [...formWith(review.html, `id="comment-${e1}"`), ["comment", "好".repeat(201)]]);
check("AC-7.6 留言超過 200 字：阻擋", state(res).includes("留言不可超過 200 字"));
res = await boss.post(`/manager/review?user=${aId}&date=${today}`, [...formWith(review.html, `id="comment-${e1}"`), ["comment", "說明會辦得很好，辛苦了"]]);
check("留言送出", state(res).includes('"message":"已送出留言"'));

page = await a.get("/staff");
check("AC-7.3、AC-8.5 主管開啟明細後，同仁看到「主管已讀」", (text(page.html).match(/主管已讀/g) ?? []).length >= 2);
check("AC-4.7 已評分的成果顯示「已評分，無法修改」且沒有修改表單",
  text(page.html).includes("已評分，無法修改") && !page.html.includes(`id="entry-${e2}-content"`));
res = await a.post("/staff", [...e2EditForm, ["content", "評分後想偷偷修改"]]);
check("AC-4.7 已評分後送出修改：被拒", state(res).includes("已評分，無法修改"));
check("同仁畫面顯示主管的 👍、⭐、留言", text(page.html).includes("👍 1") && text(page.html).includes("⭐ 主管選為亮點") && text(page.html).includes("說明會辦得很好"));

console.log("\n=== 越權（AC-1.4） ===");
for (const path of ["/manager", `/manager/review?user=${aId}&date=${today}`, "/admin/mail-logs"]) {
  check(`同仁開啟 ${path}：導向無權限頁`, forbidden(await a.get(path)));
}
res = await a.post("/manager?status=all", formWith(overview.html, `name="entryId" value="${e1}"`, "按讚"));
check("同仁直接呼叫主管的按讚動作：拒絕", rejected(res), `${res.status} ${res.location}`);

// ───────── T5 AI 初評 ─────────
console.log("\n=== T5 AI 初評 ===");
const ai1 = await checkDb("ai", e1);
check("AC-11.1 送出後完成 AI 初評（背景處理，不需等待）", ai1?.status === "done", JSON.stringify(ai1));
check("AC-11.5 送給 AI 的欄位只有內容、量化、日期、近期內容、評分標準",
  JSON.stringify(Object.keys(ai1.request).sort()) === JSON.stringify(["content", "quantUnit", "quantValue", "recentContents", "rubric", "workDate"]));
check("AC-11.5 送出的資料不含姓名與 Email", !JSON.stringify(ai1.request).includes("甲同仁") && !JSON.stringify(ai1.request).includes("p3-a@example.com"));
overview = await boss.get(`/manager?status=all&user=${aId}`);
check("AC-11.2 主管畫面顯示 AI 建議分數、理由、候選", text(overview.html).includes("AI 建議 4 分") && text(overview.html).includes("AI 亮點候選"));
res = await boss.post(`/manager?status=all&user=${aId}`, formWith(overview.html, `name="entryId" value="${e1}"`, "同意（評"));
check("AC-11.2 按「同意」：分數等於 AI 建議", state(res).includes('"message":"已採用 AI 建議：4 分"'));
check("AC-11.2 歷程標示「採用 AI 建議」", text((await boss.get(`/manager/review?user=${aId}&date=${today}`)).html).includes("（採用 AI 建議）"));
check("AC-11.9 初評保存評分標準版本", (await checkDb("ai", e1)).rubricVersion === 1);

const E4 = "測試逾時的成果內容[模擬逾時]";
await createEntry(a, [["content", E4]]);
await sleep(1500);
page = await a.get("/staff");
const e4 = entryIdByContent(page.html, E4);
overview = await boss.get(`/manager?status=all&user=${aId}`);
check("AC-11.4 AI 失敗時先顯示「初評中」（等待重試）", text(overview.html).includes("AI 初評中"));
check("AC-11.4 第一次失敗後排定重試", (await checkDb("ai", e4)).attempts === 1);
await runJob("ai", taipeiNowPlus(2));
await runJob("ai", taipeiNowPlus(4));
const ai4 = await checkDb("ai", e4);
check("AC-11.4 重試 2 次仍失敗：標示失敗", ai4.status === "failed" && ai4.attempts === 3, JSON.stringify(ai4));
overview = await boss.get(`/manager?status=all&user=${aId}`);
check("AC-11.4 主管畫面顯示「AI 初評未完成」與「重新初評」", text(overview.html).includes("AI 初評未完成") && overview.html.includes("重新初評"));
res = await boss.post(`/manager?status=all&user=${aId}`, [...formWith(overview.html, `name="entryId" value="${e4}"`, 'aria-label="評 1 分"'), ["score", "2"]]);
check("AC-11.4 AI 失敗不影響評分", state(res).includes('"message":"已評 2 分"'));

await saveSettings({ aiEnabled: "false" });
overview = await boss.get("/manager?status=all");
check("AC-11.8 關閉 AI：主管畫面不顯示 AI 欄位與 AI 篩選", !overview.html.includes('data-testid="ai-box"') && !overview.html.includes('id="f-ai"'));
check("AC-11.8 關閉 AI：其他功能正常（總覽照常顯示）", overview.html.includes(`data-entry-id="${e1}"`));
await saveSettings({ aiEnabled: "true" });

for (const [label, html] of [["每日填報頁", (await a.get("/staff")).html], ["我的成果頁", (await a.get(`/staff/results?from=${today}&to=${today}`)).html]]) {
  check(`AC-8.6 同仁的${label}看不到 AI 初評`, !html.includes("AI 建議") && !html.includes("ai-box") && !html.includes("🤖") && !text(html).includes("AI"));
}

// ───────── T6-3 催填信與免登入填報 ─────────
console.log("\n=== T6-3 催填信 ===");
out = await runJob("due", `${today}T17:15`);
check("排程到 17:15 寄出催填信", out.includes("催填信：寄出"), out);
const REMINDER = "提醒您填寫今日工作成果";
check("AC-5.1 未填報的同仁收到催填信", (await countMails("p3-f@example.com", REMINDER)) === 1);
check("AC-5.1 已填報（有成果）的同仁沒收到", (await countMails("p3-a@example.com", REMINDER)) === 0);
check("AC-4.5 選了例行事務的同仁沒收到", (await countMails("p3-b@example.com", REMINDER)) === 0);
check("AC-3.3 請假的同仁沒收到", (await countMails("p3-e@example.com", REMINDER)) === 0);
check("AC-2.4 停用的同仁沒收到", (await countMails("p3-g@example.com", REMINDER)) === 0);
check("只有主管角色的人沒收到", (await countMails("p3-boss@example.com", REMINDER)) === 0);
const fMail = await latestMail("p3-f@example.com", REMINDER);
check("AC-5.4 沒有回饋時不顯示好消息區塊", !fMail.includes("近期好消息") && !fMail.includes("0 筆"));
const fillToken = fMail.match(/\/fill\?token=([A-Za-z0-9_-]+)/)?.[1];
const fAnon = new Client("f-anon");
const fillPage = await fAnon.get(`/fill?token=${fillToken}`);
check("AC-5.3 免登入開啟本人當天的填報頁", text(fillPage.html).includes("己同仁 您好") && fillPage.html.includes('id="entry-new-content"'));
res = await fAnon.post(`/fill?token=${fillToken}`, [...formWith(fillPage.html, 'id="entry-new-content"'), ["content", "透過催填信連結填寫的成果"]]);
check("AC-5.3 不需登入即可送出", state(res).includes('"message":"已送出"'));
check("AC-5.3 連結不能開啟其他頁面（沒有登入狀態）", redirectTarget(await fAnon.get("/staff")) === "/login");
check("AC-5.3 竄改的連結：連結已失效", text((await fAnon.get(`/fill?token=${fillToken}x`)).html).includes("連結已失效"));
const tokenRow = await checkDb("token", fillToken);
check("T8-1 資料庫只存 token 的雜湊值", tokenRow.raw === 0 && tokenRow.hashed === 1);

// ───────── T6-1 寄信紀錄與失敗重試 ─────────
console.log("\n=== T6-1 寄信紀錄與失敗重試 ===");
const broken = { MAIL_MODE: "smtp", SMTP_HOST: "127.0.0.1", SMTP_PORT: "9", SMTP_USER: "", MAIL_FROM: "kpi@example.com" };
out = await runJob("reminder", `${today}T17:20`, { force: true, env: broken });
check("SMTP 設定錯誤時寄送失敗，指令回報失敗封數", out.includes("封失敗"), out);
let logs = await admin.get(`/admin/mail-logs?type=reminder&date=${today}`);
check("AC-5.5 寄信紀錄記下失敗原因，狀態為「重試中」", logs.html.includes('data-status="retrying"') && text(logs.html).includes("ECONNREFUSED"));
await runJob("retry", `${today}T17:31`, { env: broken });
logs = await admin.get(`/admin/mail-logs?type=reminder&date=${today}`);
check("AC-5.5 10 分鐘後重試仍失敗：標示「失敗」", logs.html.includes('data-status="failed"'));
await runJob("reminder", `${today}T17:40`, { force: true, env: broken });
out = await runJob("retry", `${today}T17:51`);
logs = await admin.get(`/admin/mail-logs?type=reminder&date=${today}`);
check("AC-5.5 修正設定後，重試成功", out.includes("寄信重試：處理") && !logs.html.includes('data-status="retrying"'));
check("AC-13.5 寄信紀錄有類型、收件者、預定時間、實際寄出時間、狀態",
  ["類型", "收件者", "預定時間", "實際寄出", "狀態", "失敗原因"].every((h) => logs.html.includes(`>${h}`)) && text(logs.html).includes("催填信"));
const allLogs = await admin.get(`/admin/mail-logs?type=login`);
const loginRows = allLogs.html.split("<tbody")[1] ?? "";
check("AC-13.5 可依類型篩選", loginRows.includes("登入信") && !loginRows.includes("催填信"));

// ───────── T6-6 回饋信與通知 ─────────
console.log("\n=== T6-6 系統內通知與回饋信 ===");
page = await a.get("/staff");
check("導覽列顯示未讀通知數", /aria-label="\d+ 則未讀"/.test(page.html));
const notes = await a.get("/staff/notifications");
check("AC-8.1 通知列表看到 👍、⭐、留言，並可前往該筆成果",
  ["丙主管 按了 👍", "丙主管 選為亮點 ⭐", "丙主管 留言"].every((s) => text(notes.html).includes(s)) && notes.html.includes(`#entry-${e1}`));
out = await runJob("feedback", `${today}T17:30`, { force: true });
const fb = await latestMail("p3-a@example.com", "主管回應了你的工作成果");
check("AC-8.2 回饋信列出成果與收到的回應", fb.includes(E1) && fb.includes("按了 👍") && fb.includes("選為亮點 ⭐") && fb.includes("說明會辦得很好"));
check("AC-8.4 分數設定為顯示時，回饋信顯示分數", fb.includes("目前分數 4 分"));
check("AC-8.6 回饋信不含 AI 初評", !fb.includes("AI"));
check("AC-8.3 沒有新回應的同仁沒收到回饋信", (await countMails("p3-b@example.com", "主管回應了你的工作成果")) === 0);
out = await runJob("feedback", `${today}T17:45`);
check("AC-8.2 同一天不再寄第二封", out.includes("今天已執行過"));

// ───────── T6-7 週亮點信 ─────────
console.log("\n=== T6-7 週亮點信 ===");
const friday = nextDow(today, 5);
out = await runJob("highlight", `${friday}T16:00`, { force: true });
check("週五寄出週亮點信", out.includes("寄出"), out);
const hl = await latestMail("p3-b@example.com", "本週亮點");
check("AC-9.1 寄給全體（含沒有亮點的同仁），列出本週 ⭐ 成果", hl.includes(E1) && hl.includes(D1) && hl.includes("甲同仁"));
check("AC-9.4 亮點信不含分數、留言、AI", !hl.includes("分數") && !hl.includes("說明會辦得很好") && !hl.includes("AI"));
out = await runJob("highlight", `${addDays(friday, 14)}T16:00`, { force: true });
check("AC-9.1 已寄過的亮點不再出現；AC-9.3 沒有亮點時不寄", out.includes("本週無亮點，未寄送"), out);
logs = await admin.get("/admin/mail-logs?type=highlight");
check("AC-9.3 寄信紀錄註記「本週無亮點，未寄送」", text(logs.html).includes("本週無亮點，未寄送"));

// ───────── T7 個人成果與指標 ─────────
console.log("\n=== T7-1、T7-2 個人成果頁與匯出 ===");
const results = await a.get(`/staff/results?from=${addDays(today, -6)}&to=${today}`);
check("AC-10.1 列出成果與回應", text(results.html).includes(E1) && text(results.html).includes("👍 1") && text(results.html).includes("說明會辦得很好"));
check("AC-10.2 統計摘要與量化依單位分別加總", text(results.html).includes("場：3") && text(results.html).includes("件：5"));
check("AC-8.4 分數設定為顯示時，成果頁顯示分數", text(results.html).includes("分數：4"));
const csvRes = await fetch(`${BASE}/staff/results/export?from=${addDays(today, -6)}&to=${today}`, { headers: { cookie: a.cookieHeader() } });
const csvBytes = new Uint8Array(await csvRes.arrayBuffer());
const csv = new TextDecoder("utf-8", { ignoreBOM: true }).decode(csvBytes);
check("AC-10.3 下載 CSV：UTF-8 含 BOM", csvRes.headers.get("content-type")?.startsWith("text/csv") && csvBytes[0] === 0xef && csvBytes[1] === 0xbb && csvBytes[2] === 0xbf);
check("AC-10.3 欄位與頁面一致（含分數）", csv.includes("日期,工作內容,數值,單位,推薦為亮點,👍 數,⭐ 亮點,主管留言,分數,主管已讀") && csv.includes(E1));
check("AC-8.6 匯出檔不含 AI 內容", !csv.includes("AI"));
const tooLong = await a.get(`/staff/results?from=${addDays(today, -400)}&to=${today}`);
check("AC-10.5 區間超過一年：提示並拒絕", text(tooLong.html).includes("查詢區間最長一年"));
const empty = await a.get("/staff/results?from=2020-01-01&to=2020-01-31");
check("AC-10.4 沒有資料：顯示提示且匯出按鈕不可用",
  text(empty.html).includes("此期間沒有填報紀錄") && /<button type="button" disabled=""[^>]*>匯出 CSV<\/button>/.test(empty.html));
const bCsv = await fetch(`${BASE}/staff/results/export?from=${today}&to=${today}`, { headers: { cookie: b.cookieHeader() } });
check("只能匯出自己的成果（乙沒有成果，取得 404）", bCsv.status === 404);
check("未登入不能匯出", (await fetch(`${BASE}/staff/results/export?from=${today}&to=${today}`)).status === 401);

console.log("\n=== T7-3、T7-4 指標儀表板 ===");
const metrics = await boss.get("/manager/metrics");
check("AC-12.1 主管可開啟儀表板，顯示六項指標",
  ["填報率", "量化率", "主管回應率", "平均回應天數", "AI 分數一致率", "例行／外出占比"].every((t) => metrics.html.includes(`data-metric="${t}"`)));
const names = [...metrics.html.matchAll(/<tr data-user-id="\d+"><td[^>]*>([^<]+)<\/td>/g)].map((m) => m[1]);
check("AC-12.3 同仁填報狀況表依姓名排序", names.length >= 5 && JSON.stringify(names) === JSON.stringify([...names].sort((x, y) => x.localeCompare(y, "zh-TW"))), names.join("、"));
check("AC-12.3 不提供依填報率排名的排序（沒有排序連結）", !metrics.html.includes("sort=") && !/<th[^>]*>\s*<a/.test(metrics.html));
check("AC-12.4 同仁不能開啟儀表板", forbidden(await a.get("/manager/metrics")));
check("管理員可以開啟儀表板", text((await admin.get("/manager/metrics?period=month")).html).includes("指標儀表板"));
const badPeriod = await boss.get("/manager/metrics?period=custom&from=2026-12-10&to=2026-12-01");
check("自訂區間起訖顛倒：提示", text(badPeriod.html).includes("結束日不可早於開始日"));

// ───────── T8-1 資安 ─────────
console.log("\n=== T8-1 資安與隱私 ===");
// notFound() 發生在串流開始之後，「找不到」的畫面在串流資料中送出（畫面上看得到的文字在瀏覽器腳本中檢查）
const missing = await boss.get(`/manager/review?user=999999&date=${today}`);
check("開啟不存在的成果明細：顯示找不到頁面，畫面不顯示內部資訊",
  missing.html.includes("找不到這個頁面") && !/prisma|\bat .+\.(ts|js):\d+/i.test(text(missing.html)));
const weird = await boss.get("/manager/review?user=abc&date=xyz");
check("網址參數不合法：顯示找不到頁面", weird.html.includes("找不到這個頁面"));
for (const path of ["/staff", "/staff/results", "/staff/notifications"]) {
  check(`主管（非同仁）開啟 ${path}：導向無權限頁`, forbidden(await boss.get(path)));
}

summary();
