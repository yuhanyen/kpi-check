// 第 2 部分（T2-1～T2-4）端對端驗證。前提：開發資料庫有 admin@example.com（可在 part1 之後執行）。
import {
  actionState, addDays, checkDays, checkedRadio, check, dateLabel, dow, ensureUser, formWith, inputValue, loginAs,
  nextDow, redirectTarget, summary, taipeiToday, text, waitForServer,
} from "./lib.mjs";

/** 越權呼叫被擋下：導向無權限頁（303），或 Next.js 判定此頁沒有這個動作（409） */
const rejected = (res) => (res.status === 303 && res.location === "/forbidden") || res.status === 409;
const state = (res) => actionState(res.html);
const chipLabels = (html) => [...html.matchAll(/aria-label="刪除「(.+?)」"/g)].map((m) => m[1]);

await waitForServer();
const { client: admin } = await loginAs("admin@example.com");

const today = taipeiToday();
const HOL = nextDow(addDays(today, 7), 3); // 一週後的週三：設為放假
const MAKEUP = addDays(HOL, 3); // 同週週六：設為補班
const THU = addDays(HOL, 1);
const SUN = addDays(HOL, 4);
const month = HOL.slice(0, 7);
console.log(`今天 ${today}；放假測試日 ${HOL}、補班測試日 ${MAKEUP}`);

// ───────── T2-1 工作日行事曆 ─────────
console.log("\n=== T2-1 工作日行事曆 ===");

const before = await checkDays(HOL, MAKEUP);
check("設定前：週三是工作日、週六不是", before[0].workday === true && before[1].workday === false, JSON.stringify(before));

async function setDay(date, type, note = "") {
  const page = await admin.get(`/admin/calendar?month=${date.slice(0, 7)}&date=${date}`);
  return admin.post(`/admin/calendar?month=${date.slice(0, 7)}&date=${date}`, [
    ...formWith(page.html, 'name="note"'), ["date", date], ["type", type], ["note", note],
  ]);
}

const setHol = await setDay(HOL, "holiday", "E2E 放假");
check("在行事曆頁把週三設為放假：導回該月並標示日期",
  setHol.status === 303 && setHol.location === `/admin/calendar?month=${month}&date=${HOL}&saved=1`, `${setHol.status} ${setHol.location}`);
const calPage = await admin.get(setHol.location);
check("頁面顯示「已儲存」訊息", text(calPage.html).includes(`已儲存：${dateLabel(HOL)}設為放假`));
check("月曆上該日顯示「放假」與說明", calPage.html.includes(`aria-label="${dateLabel(HOL)} 放假（E2E 放假）"`));

const setMakeup = await setDay(MAKEUP, "workday", "E2E 補班");
check("把週六設為補班", setMakeup.status === 303);

const after = await checkDays(HOL, MAKEUP, THU, SUN);
check("判斷功能：該週三不是工作日", after[0].workday === false);
check("判斷功能：該週六是工作日", after[1].workday === true);
check("判斷功能：其他日子不受影響（週四是、週日不是）", after[2].workday === true && after[3].workday === false);

const sunHoliday = await setDay(SUN, "holiday");
check("週日設為放假：拒絕並說明", state(sunHoliday).includes('"type":"週末本來就不是工作日，不需設為放假"'));
const thuWorkday = await setDay(THU, "workday");
check("平日設為補班：拒絕並說明", state(thuWorkday).includes('"type":"平日本來就是工作日，不需設為補班"'));
const badDate = await setDay("2026-02-30", "holiday");
check("不存在的日期：拒絕", state(badDate).includes('"date":"日期格式不正確"'));

await setDay(THU, "holiday", "暫時");
const thuPage = await admin.get(`/admin/calendar?month=${month}`);
const cleared = await admin.post(`/admin/calendar?month=${month}`, formWith(thuPage.html, `value="${THU}"`, "恢復預設"));
check("按「恢復預設」後導回月曆並顯示訊息",
  cleared.status === 303 && text((await admin.get(cleared.location)).html).includes(`已恢復預設：${dateLabel(THU)}`));
check("恢復預設後判斷功能回到工作日", (await checkDays(THU))[0].workday === true);

// ───────── T2-2 請假 ─────────
console.log("\n=== T2-2 請假設定 ===");

const linId = await ensureUser(admin, { name: "林小華", email: "p2-lin@example.com", roles: ["staff"] });
await ensureUser(admin, { name: "張小明", email: "p2-chang@example.com", roles: ["staff"] });
const bossId = await ensureUser(admin, { name: "趙主任", email: "p2-boss@example.com", roles: ["manager"] });
const { client: lin } = await loginAs("p2-lin@example.com");
const { client: chang } = await loginAs("p2-chang@example.com");

async function addOwnLeave(client, startDate, endDate = "") {
  const page = await client.get("/staff/leaves");
  return client.post("/staff/leaves", [...formWith(page.html, 'name="startDate"'), ["startDate", startDate], ["endDate", endDate]]);
}
const leaveIdsOn = (html) => [...html.matchAll(/name="leaveId" value="(\d+)"/g)].map((m) => m[1]);

const leavePage = await lin.get("/staff/leaves");
check("同仁導覽列有「請假」，可開啟請假設定頁", leavePage.status === 200 && text(leavePage.html).includes("請假設定"));

const reversed = await addOwnLeave(lin, addDays(today, 10), addDays(today, 9));
check("AC-3.4 結束日早於開始日：拒絕並提示", state(reversed).includes('"endDate":"結束日不可早於開始日"'));
check("AC-3.4 錯誤的請假沒有寫入", text((await lin.get("/staff/leaves")).html).includes("目前沒有請假紀錄"));

const tooEarly = await addOwnLeave(lin, addDays(today, -20));
check("同仁不能補設前 2 個工作日以前的請假", state(tooEarly).includes("以後的請假；更早的日期請洽系統管理員"));

await addOwnLeave(lin, today);
const withToday = await lin.get("/staff/leaves");
const todayLeaveIds = leaveIdsOn(withToday.html);
check("新增今天的單日請假", todayLeaveIds.length === 1 && text(withToday.html).includes(dateLabel(today)));
const cancelToday = await lin.post("/staff/leaves", formWith(withToday.html, `name="leaveId" value="${todayLeaveIds[0]}"`));
check("AC-3.5 當天自設的當天請假，當天可以取消",
  cancelToday.status === 200 && text((await lin.get("/staff/leaves")).html).includes("目前沒有請假紀錄"));

const FUT = nextDow(addDays(today, 14), 1); // 兩週後的週一
const FUT2 = addDays(FUT, 1);
await addOwnLeave(lin, FUT, FUT2);
const futCheck = await checkDays(`${FUT},p2-lin@example.com`, `${FUT2},p2-lin@example.com`, `${addDays(FUT2, 1)},p2-lin@example.com`);
check("設定請假後，判斷功能回傳「不需填」（請假）",
  futCheck[0].requirement?.reason === "on_leave" && futCheck[1].requirement?.reason === "on_leave", JSON.stringify(futCheck));
check("請假區間外仍要填", futCheck[2].requirement?.required === true);

const overlap = await addOwnLeave(lin, FUT2, addDays(FUT2, 2));
check("與既有請假重疊：拒絕", state(overlap).includes("重疊"));

let prevWorkday = addDays(today, -1);
while ([0, 6].includes(dow(prevWorkday))) prevWorkday = addDays(prevWorkday, -1);
await addOwnLeave(lin, prevWorkday, addDays(today, 1));
const linAdminPage = await admin.get(`/admin/users/${linId}`);
const linLeaveIds = leaveIdsOn(linAdminPage.html);
check("管理員在人員頁看得到同仁的請假", linLeaveIds.length === 2, `ids=${linLeaveIds}`);
// 列表依開始日由新到舊：第一筆是未來的請假，第二筆是已開始的請假
const [futLeaveId, startedLeaveId] = linLeaveIds;

const linPage = await lin.get("/staff/leaves");
check("AC-3.5 已開始的請假沒有刪除按鈕，標示「已開始」",
  !leaveIdsOn(linPage.html).includes(startedLeaveId) && text(linPage.html).includes("已開始"));
const tamperFields = formWith(linPage.html, `name="leaveId" value="${futLeaveId}"`);
const deleteStarted = await lin.post("/staff/leaves", [...tamperFields, ["leaveId", startedLeaveId]].filter(
  ([k, v]) => !(k === "leaveId" && v === futLeaveId)));
check("AC-3.5 同仁直接呼叫刪除已開始的請假：伺服器拒絕", state(deleteStarted).includes("已開始或已過去，如需修改請洽系統管理員"));

const deleteFuture = await lin.post("/staff/leaves", tamperFields);
check("AC-3.5 同仁可刪除尚未開始的請假", deleteFuture.status === 200 && !leaveIdsOn((await lin.get("/staff/leaves")).html).includes(futLeaveId));
check("刪除後判斷功能回到「應填」", (await checkDays(`${FUT},p2-lin@example.com`))[0].requirement?.required === true);

await addOwnLeave(chang, FUT);
const changPage = await chang.get("/staff/leaves");
const changLeave = leaveIdsOn(changPage.html)[0];
const crossDelete = await chang.post("/staff/leaves", [
  ...formWith(changPage.html, `name="leaveId" value="${changLeave}"`).filter(([k]) => k !== "leaveId"), ["leaveId", startedLeaveId],
]);
check("AC-1.5 同仁刪除別人的請假：回「找不到」", state(crossDelete).includes('"error":"找不到這筆請假"'));
check("AC-1.5 別人的請假仍在", leaveIdsOn((await admin.get(`/admin/users/${linId}`)).html).includes(startedLeaveId));

const editStarted = await admin.post(`/admin/users/${linId}`, [
  ...formWith(linAdminPage.html, `id="leave-${startedLeaveId}-startDate"`), ["startDate", prevWorkday], ["endDate", addDays(today, 2)],
]);
check("管理員可修改已開始的請假", state(editStarted).includes('"saved":true'));
const linAdminPage2 = await admin.get(`/admin/users/${linId}`);
check("修改後顯示新的結束日", text(linAdminPage2.html).includes(dateLabel(addDays(today, 2))));
const adminDelete = await admin.post(`/admin/users/${linId}`, formWith(linAdminPage2.html, `name="leaveId" value="${startedLeaveId}"`));
check("管理員可刪除已開始的請假", adminDelete.status === 200 && !leaveIdsOn((await admin.get(`/admin/users/${linId}`)).html).includes(startedLeaveId));
const pastStart = addDays(today, -30);
const adminPast = await admin.post(`/admin/users/${linId}`, [
  ...formWith(linAdminPage2.html, 'id="leave-new-startDate"'), ["startDate", pastStart], ["endDate", addDays(pastStart, 2)],
]);
check("管理員可代為設定過去日期的請假", state(adminPast).includes('"saved":true') &&
  text((await lin.get("/staff/leaves")).html).includes("（系統管理員設定）"));
check("沒有同仁角色的人，人員頁不顯示請假區塊", !text((await admin.get(`/admin/users/${bossId}`)).html).includes("新增請假"));

check("同仁不能開啟管理員的人員頁", redirectTarget(await lin.get(`/admin/users/${linId}`)) === "/forbidden");
const adminLeaveFields = formWith(linAdminPage2.html, 'id="leave-new-startDate"');
for (const path of [`/admin/users/${linId}`, "/staff/leaves"]) {
  const attack = await lin.post(path, [...adminLeaveFields, ["startDate", addDays(today, -60)], ["endDate", addDays(today, -59)]]);
  check(`同仁直接呼叫「管理員代設請假」API（POST ${path}）：被拒絕`, rejected(attack), `status=${attack.status}`);
}
check("越權呼叫沒有新增請假", !text((await admin.get(`/admin/users/${linId}`)).html).includes(dateLabel(addDays(today, -60))));

// AC-2.4 停用人員不計應填
const changId = await ensureUser(admin, { name: "張小明", email: "p2-chang@example.com", roles: ["staff"] });
const changEdit = await admin.get(`/admin/users/${changId}`);
await admin.post(`/admin/users/${changId}`, formWith(changEdit.html, "停用此人員"));
const nextWorkday = nextDow(addDays(today, 1), 2);
check("AC-2.4 停用的同仁：判斷功能回傳不需填（帳號停用）",
  (await checkDays(`${nextWorkday},p2-chang@example.com`))[0].requirement?.reason === "disabled");

// ───────── T2-3 系統設定 ─────────
console.log("\n=== T2-3 系統設定頁 ===");

let settings = await admin.get("/admin/settings");
check("預設寄信時間：催填 16:30、總集合 09:00、回饋 17:30、週亮點 16:00（Q-8）",
  inputValue(settings.html, "reminderTime") === "16:30" && inputValue(settings.html, "digestTime") === "09:00" &&
  inputValue(settings.html, "feedbackTime") === "17:30" && inputValue(settings.html, "highlightTime") === "16:00");
check("預設分數不對同仁顯示（Q-6）", checkedRadio(settings.html, "showScoreToStaff") === "false");
check("預設開啟 AI 初評", checkedRadio(settings.html, "aiEnabled") === "true");
const defaults = chipLabels(settings.html);
check("預設單位清單與附錄 B 一致", defaults.slice(0, 7).join("、") === "件、場、人次、份、萬元、%、小時", defaults.join("、"));
check("預設空泛用語清單與附錄 B 一致",
  defaults.slice(7).join("、") === "持續辦理、研議中、配合辦理、處理中、進行中、持續追蹤、相關業務", defaults.join("、"));

const settingsFields = () => formWith(settings.html, 'name="reminderTime"');
const timeForm = (overrides) => {
  const values = { reminderTime: "16:30", digestTime: "09:00", feedbackTime: "17:30", highlightTime: "16:00", showScoreToStaff: "false", aiEnabled: "true", ...overrides };
  return [...settingsFields(), ...Object.entries(values)];
};
const badTime = await admin.post("/admin/settings", timeForm({ reminderTime: "25:00", digestTime: "9:00", highlightTime: "16:3" }));
const badState = state(badTime);
check("AC-13.2 25:00、9:00、16:3 都被拒絕，錯誤標在各自欄位",
  ["reminderTime", "digestTime", "highlightTime"].every((key) => badState.includes(`"${key}":"請用 24 小時制 HH:MM`)) &&
  !badState.includes('"feedbackTime":"請用'));
check("AC-13.2 格式錯誤時沒有儲存", inputValue((await admin.get("/admin/settings")).html, "reminderTime") === "16:30");

const goodTime = await admin.post("/admin/settings", timeForm({ reminderTime: "17:15", showScoreToStaff: "true" }));
settings = await admin.get("/admin/settings");
check("正確格式可儲存，重新開啟顯示新值", state(goodTime).includes('"message":"已儲存"') &&
  inputValue(settings.html, "reminderTime") === "17:15" && checkedRadio(settings.html, "showScoreToStaff") === "true");

async function addItem(kind, label) {
  const page = await admin.get("/admin/settings");
  return admin.post("/admin/settings", [...formWith(page.html, `id="${kind}-input"`), ["label", label]]);
}
async function removeItem(label) {
  const page = await admin.get("/admin/settings");
  return admin.post("/admin/settings", formWith(page.html, `刪除「${label}」`));
}
await addItem("unit", "公里");
await removeItem("份");
let labels = chipLabels((await admin.get("/admin/settings")).html);
check("AC-13.4 單位可新增（公里）與刪除（份）", labels.includes("公里") && !labels.includes("份"), labels.join("、"));
check("AC-13.4 重複的單位：拒絕", state(await addItem("unit", "件")).includes('"error":"已有「件」"'));
check("「其他」是固定選項，不能加入清單", state(await addItem("unit", "其他")).includes("固定選項"));
check("空白：拒絕", state(await addItem("unit", "  ")).includes('"error":"請輸入單位"'));
await addItem("vague_term", "規劃中");
await removeItem("研議中");
labels = chipLabels((await admin.get("/admin/settings")).html);
check("AC-13.4 空泛用語可新增（規劃中）與刪除（研議中）", labels.includes("規劃中") && !labels.includes("研議中"), labels.join("、"));

check("同仁不能開啟系統設定頁", redirectTarget(await lin.get("/admin/settings")) === "/forbidden");
for (const path of ["/admin/settings", "/staff/leaves"]) {
  const attack = await lin.post(path, timeForm({ reminderTime: "06:00" }));
  check(`同仁直接呼叫「儲存設定」API（POST ${path}）：被拒絕`, rejected(attack), `status=${attack.status}`);
}
check("越權呼叫沒有改到設定", inputValue((await admin.get("/admin/settings")).html, "reminderTime") === "17:15");
check("同仁不能開啟行事曆頁", redirectTarget(await lin.get("/admin/calendar")) === "/forbidden");
const calFields = formWith((await admin.get(`/admin/calendar?month=${month}`)).html, 'name="note"');
const calAttack = await lin.post(`/admin/calendar?month=${month}`, [...calFields, ["date", THU], ["type", "holiday"], ["note", "越權"]]);
check("同仁直接呼叫「設定放假」API：被拒絕，且沒有生效", rejected(calAttack) && (await checkDays(THU))[0].workday === true);

// ───────── T2-4 稽核紀錄 ─────────
console.log("\n=== T2-4 稽核紀錄（AC-13.6） ===");

const linEdit = await admin.get(`/admin/users/${linId}`);
await admin.post(`/admin/users/${linId}`, [
  ...formWith(linEdit.html, 'name="email"'), ["name", "林小華"], ["email", "p2-lin@example.com"], ["unit", ""], ["title", "研究員"], ["roles", "staff"],
]);
await setDay(HOL, "holiday", "E2E 修改說明");
settings = await admin.get("/admin/settings");
await admin.post("/admin/settings", timeForm({ reminderTime: "17:15", digestTime: "08:45", showScoreToStaff: "true" }));

/** 稽核紀錄每一列的文字（欄位名稱在獨立的標籤中，去掉「：」後的空白） */
const auditRows = (html) =>
  html.split("<tr data-audit-id").slice(1).map((row) => text(`<tr${row.split("</tr>")[0]}`).replace(/：\s+/g, "："));
const auditPage = await admin.get("/admin/audit");
const rows = auditRows(auditPage.html);
const todayText = dateLabel(today);
check("修改設定：一筆紀錄，含操作者、時間、變更內容",
  /^.*系統管理員.*系統設定.*修改.*主管總集合信時間：09:00 → 08:45/.test(rows[0]) && rows[0].includes(todayText), rows[0]);
check("修改行事曆：一筆紀錄，含操作者、時間、變更內容",
  rows[1]?.includes("系統管理員") && rows[1].includes("行事曆") && rows[1].includes(dateLabel(HOL)) &&
  rows[1].includes("說明：E2E 放假 → E2E 修改說明") && rows[1].includes(todayText), rows[1]);
check("修改人員：一筆紀錄，含操作者、時間、變更內容",
  rows[2]?.includes("系統管理員") && rows[2].includes("人員") && rows[2].includes("林小華（p2-lin@example.com）") &&
  rows[2].includes("職稱：（空白） → 研究員") && rows[2].includes(todayText), rows[2]);

let allRows = [];
for (let page = 1; page <= 10; page++) {
  const { html } = await admin.get(`/admin/audit?page=${page}`);
  allRows.push(...auditRows(html));
  if (!html.includes("較舊 →")) break;
}
const has = (...parts) => allRows.some((row) => parts.every((p) => row.includes(p)));
check("也記錄：管理員代設、修改、刪除請假", has("請假", "林小華", "新增") && has("請假", "修改", "結束日") && has("請假", "刪除"));
check("也記錄：停用人員", has("人員", "張小明", "停用", "狀態：啟用 → 停用"));
check("也記錄：單位與空泛用語的增刪", has("單位清單", "公里", "新增") && has("單位清單", "份", "刪除") && has("空泛用語清單", "研議中", "刪除"));
check("也記錄：恢復預設的行事曆", has("行事曆", dateLabel(THU), "刪除"));
check("同仁自己的請假變更不列入（只記管理員的變更）", !has("請假", "林小華", "新增", "開始日：" + FUT));
check("同仁不能開啟稽核紀錄頁", redirectTarget(await lin.get("/admin/audit")) === "/forbidden");

summary();
