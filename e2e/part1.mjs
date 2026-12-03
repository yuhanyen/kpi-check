// 第 1 部分（T1-2～T1-4）端對端驗證。前提：開發資料庫只有 T1-1 建立的 admin@example.com。
import {
  Client, E2E_PASSWORD, actionState, check, formWith, hiddenFields, latestLoginToken, loginAs, mailsTo, passwordLogin,
  redirectTarget, requestLink, setPasswordWith, summary, text, userIdByName, waitForServer,
} from "./lib.mjs";

/** 越權呼叫被擋下：導向無權限頁（303），或 Next.js 判定此頁沒有這個動作（409） */
const rejected = (res) => (res.status === 303 && res.location === "/forbidden") || res.status === 409;

const anon = new Client("anon");
await waitForServer();

// ───────── T1-2 登入 ─────────
console.log("\n=== T1-2 Email 與密碼登入；第一次使用以連結設定密碼 ===");

const before = (await mailsTo("admin@example.com")).length;
const reqAdmin = await requestLink(anon, "admin@example.com");
check("AC-1.2 已註冊 Email：顯示提示訊息", text(reqAdmin.html).includes("若此 Email 已註冊"));
check("AC-1.2 已註冊 Email：寄出設定密碼信", (await mailsTo("admin@example.com")).length === before + 1);

const reqNobody = await requestLink(anon, "nobody@example.com");
check("AC-1.2 不存在的 Email：顯示相同訊息", text(reqNobody.html).includes("若此 Email 已註冊"));
check("AC-1.2 不存在的 Email：沒有寄信", (await mailsTo("nobody@example.com")).length === 0);

const adminToken = await latestLoginToken("admin@example.com");
const verify1 = await anon.get(`/auth/verify?token=${adminToken}`);
const verify2 = await anon.get(`/auth/verify?token=${adminToken}`);
check("設定密碼頁開啟兩次都還能設定（開啟不消耗連結）",
  text(verify1.html).includes("請設定您的登入密碼") && text(verify2.html).includes("請設定您的登入密碼"));

const admin = new Client("admin");
const tooShort = await setPasswordWith(admin, adminToken, "short");
check("AC-1.7 密碼太短：顯示原因，連結仍可使用",
  actionState(tooShort.html).includes("密碼至少要 8 個字元") && !admin.cookies.has("kpi_session"));
const mismatch = await setPasswordWith(admin, adminToken, E2E_PASSWORD, "different-password");
check("兩次輸入不一致：顯示原因", actionState(mismatch.html).includes("兩次輸入的密碼不一致"));

const loginRes = await setPasswordWith(admin, adminToken);
check("AC-1.2 設定密碼：導向首頁並取得登入 cookie",
  loginRes.status === 303 && loginRes.location === "/" && admin.cookies.has("kpi_session"),
  `status=${loginRes.status} location=${loginRes.location}`);

const expires = new Date(admin.lastSetCookie.match(/Expires=([^;]+)/i)?.[1]);
const days = (expires - Date.now()) / 86400000;
check("AC-1.6 登入 cookie 有效 7 天", days > 6.99 && days <= 7.01, `剩餘 ${days.toFixed(3)} 天`);
check("AC-1.6 cookie 為 HttpOnly", /HttpOnly/i.test(admin.lastSetCookie));

const reuse = await new Client("x").post(`/auth/verify?token=${adminToken}`,
  [...hiddenFields(verify1.html), ["password", "another-password"], ["confirm", "another-password"]]);
check("AC-1.2 同一個連結第二次使用：失敗並回到設定密碼頁", reuse.status === 303 && reuse.location?.startsWith("/auth/verify"),
  `status=${reuse.status} location=${reuse.location}`);
const used = await anon.get(`/auth/verify?token=${adminToken}`);
check("AC-1.3 用過的連結顯示「連結已失效」與重新寄送按鈕",
  text(used.html).includes("連結已失效") && text(used.html).includes("重新寄送設定密碼連結"));

const beforeResend = (await mailsTo("admin@example.com")).length;
const resend = await anon.post(`/auth/verify?token=${adminToken}`, hiddenFields(used.html));
check("AC-1.3 按重新寄送：顯示訊息並寄出新連結",
  text(resend.html).includes("若此 Email 已註冊") && (await mailsTo("admin@example.com")).length === beforeResend + 1);
const newToken = await latestLoginToken("admin@example.com");
check("AC-1.3 新連結可以使用", newToken !== adminToken &&
  text((await anon.get(`/auth/verify?token=${newToken}`)).html).includes("請設定您的登入密碼"));

const garbage = await anon.get("/auth/verify?token=abc123");
check("亂打的連結顯示「連結已失效」並引導回登入頁",
  text(garbage.html).includes("連結已失效") && garbage.html.includes('href="/login"'));

const mailsBeforeLogin = (await mailsTo("admin@example.com")).length;
const pwClient = new Client("pw");
const wrong = await passwordLogin(pwClient, "admin@example.com", "wrong-password");
check("AC-1.1 密碼錯誤：顯示錯誤，沒有登入",
  actionState(wrong.html).includes("Email 或密碼不正確") && !pwClient.cookies.has("kpi_session"));
const unknown = await passwordLogin(pwClient, "nobody@example.com", E2E_PASSWORD);
check("AC-1.1 不存在的 Email：顯示相同的錯誤", actionState(unknown.html).includes("Email 或密碼不正確"));
const pwLogin = await passwordLogin(pwClient, "admin@example.com");
check("AC-1.1 Email 與密碼正確：直接登入，不寄信",
  pwLogin.status === 303 && pwLogin.location === "/" && pwClient.cookies.has("kpi_session") &&
  (await mailsTo("admin@example.com")).length === mailsBeforeLogin,
  `status=${pwLogin.status} location=${pwLogin.location}`);

check("AC-1.6 再次開啟系統不需重新登入（/ → /admin）", redirectTarget(await admin.get("/")) === "/admin");

// ───────── T1-4 人員管理（先建立測試人員，T1-3 會用到） ─────────
console.log("\n=== T1-4 人員管理頁 ===");

const newPage = await admin.get("/admin/users/new");
const createFields = formWith(newPage.html, 'name="email"');
const created = await admin.post("/admin/users/new", [
  ...createFields, ["name", "王小美"], ["email", "Mei@Example.com"], ["unit", "企劃組"], ["title", "專員"],
  ["roles", "staff"], ["sendWelcome", "on"],
]);
check("AC-2.1 新增後導回人員名單", created.status === 303 && created.location === "/admin/users",
  `status=${created.status} location=${created.location}`);
const list = text((await admin.get("/admin/users")).html);
check("AC-2.1 新人員立即出現在名單（Email 存為小寫）", list.includes("王小美") && list.includes("mei@example.com"));
const welcome = await mailsTo("mei@example.com");
check("AC-2.2 勾選後寄出歡迎信（含網址與設定密碼說明）",
  welcome.length === 1 && welcome[0].includes("歡迎使用") && welcome[0].includes("/login/password") && welcome[0].includes("設定密碼"));

await admin.post("/admin/users/new", [...createFields, ["name", "陳主管"], ["email", "chen@example.com"], ["roles", "manager"]]);
check("未勾選歡迎信：不寄信", (await mailsTo("chen@example.com")).length === 0);

const badEmail = await admin.post("/admin/users/new", [...createFields, ["name", "某人"], ["email", "mei@"], ["roles", "staff"]]);
check("AC-2.3 Email 格式錯誤：伺服器拒絕並回傳 email 欄位錯誤",
  badEmail.status === 200 && actionState(badEmail.html).includes('"errors":{"email":"Email 格式不正確"}'));
const dup = await admin.post("/admin/users/new", [...createFields, ["name", "某人"], ["email", "MEI@example.com"], ["roles", "staff"]]);
check("AC-2.3 Email 重複（不分大小寫）：伺服器拒絕並回傳 email 欄位錯誤",
  actionState(dup.html).includes('"errors":{"email":"此 Email 已有人使用"}'));
const noRole = await admin.post("/admin/users/new", [...createFields, ["name", "某人"], ["email", "x@example.com"]]);
check("至少要選一個角色：伺服器回傳 roles 欄位錯誤", actionState(noRole.html).includes('"roles":"請至少選擇一個角色"'));
check("錯誤的新增都沒有寫入", !text((await admin.get("/admin/users")).html).includes("某人"));

// ───────── T1-3 角色權限 ─────────
console.log("\n=== T1-3 角色權限控管 ===");

const { client: mei, res: meiLogin } = await loginAs("mei@example.com");
check("同仁登入成功", meiLogin.status === 303);
check("同仁首頁導向 /staff", redirectTarget(await mei.get("/")) === "/staff");
check("同仁可開啟 /staff", text((await mei.get("/staff")).html).includes("王小美 您好"));
for (const path of ["/admin", "/admin/users", "/admin/users/new", "/manager"]) {
  const res = await mei.get(path);
  const visible = text(res.html);
  check(`AC-1.4 同仁直接輸入網址 ${path}：導向無權限頁，且看不到任何管理介面`,
    redirectTarget(res) === "/forbidden" && !/人員管理|新增人員|系統管理|主管總覽|填報總覽|編輯人員/.test(visible.replace(/<nav[\s\S]*?<\/nav>/, "")),
    visible.slice(0, 200));
}
check("無權限頁顯示說明", text((await mei.get("/forbidden")).html).includes("您沒有權限開啟這個頁面"));

const countBefore = (text((await admin.get("/admin/users")).html).match(/編輯/g) ?? []).length;
for (const path of ["/admin/users/new", "/staff"]) {
  const attack = await mei.post(path, [...createFields, ["name", "越權者"], ["email", "hack@example.com"], ["roles", "admin"]]);
  check(`AC-1.4 同仁直接呼叫「新增人員」API（POST ${path}）：被拒絕`,
    rejected(attack), `status=${attack.status} location=${attack.location}`);
}
const countAfter = (text((await admin.get("/admin/users")).html).match(/編輯/g) ?? []).length;
check("AC-1.4 越權呼叫沒有新增任何人員", countBefore === countAfter && !text((await admin.get("/admin/users")).html).includes("越權者"));

const adminId = await userIdByName(admin, "系統管理員");
const adminEdit = await admin.get(`/admin/users/${adminId}`);
const statusFields = formWith(adminEdit.html, "停用此人員");
for (const path of [`/admin/users/${adminId}`, "/staff"]) {
  const attackStatus = await mei.post(path, statusFields);
  check(`AC-1.4 同仁直接呼叫「停用人員」API（POST ${path}）：被拒絕`, rejected(attackStatus),
    `status=${attackStatus.status} location=${attackStatus.location}`);
}
check("AC-1.4 越權停用沒有生效（管理員仍為啟用）", text((await admin.get(`/admin/users/${adminId}`)).html).includes("狀態：啟用"));

const { client: chen } = await loginAs("chen@example.com");
check("主管首頁導向 /manager/today（今日待辦）", redirectTarget(await chen.get("/")) === "/manager/today");
check("主管可開啟今日待辦", text((await chen.get("/manager/today")).html).includes("今日待辦"));
check("主管可開啟 /manager", text((await chen.get("/manager")).html).includes("填報總覽"));
check("主管（無同仁、管理員角色）不能開 /staff、/admin",
  redirectTarget(await chen.get("/staff")) === "/forbidden" && redirectTarget(await chen.get("/admin")) === "/forbidden");

for (const path of ["/staff", "/manager", "/admin/users"]) {
  check(`未登入開啟 ${path}：導向登入頁`, redirectTarget(await anon.get(path)) === "/login");
}

// AC-1.6 登出
const staffPage = await mei.get("/staff");
const oldCookie = mei.cookieHeader();
const logout = await mei.post("/staff", formWith(staffPage.html, "登出"));
check("AC-1.6 登出：導向登入頁並清除 cookie", logout.status === 303 && logout.location === "/login" && !mei.cookies.has("kpi_session"));
const replay = new Client("replay");
replay.cookies.set("kpi_session", oldCookie.split("=")[1]);
check("AC-1.6 登出後，舊 cookie 也不能再用", redirectTarget(await replay.get("/staff")) === "/login");

// ───────── T1-4 停用、重新啟用、最後一位管理員 ─────────
console.log("\n=== T1-4 停用與重新啟用 ===");

const { client: mei2 } = await loginAs("mei@example.com");
check("（再次登入王小美）", text((await mei2.get("/staff")).html).includes("王小美 您好"));

const meiId = await userIdByName(admin, "王小美");
const meiEdit = await admin.get(`/admin/users/${meiId}`);
const disable = await admin.post(`/admin/users/${meiId}`, formWith(meiEdit.html, "停用此人員"));
check("AC-2.4 停用成功", disable.status === 303 && text((await admin.get(`/admin/users/${meiId}`)).html).includes("狀態：停用"));
check("AC-2.4 停用後，已登入的裝置立即失效", redirectTarget(await mei2.get("/staff")) === "/login");
const mailsBefore = (await mailsTo("mei@example.com")).length;
await requestLink(anon, "mei@example.com");
check("AC-2.4 停用後申請設定密碼連結：不寄信", (await mailsTo("mei@example.com")).length === mailsBefore);
check("AC-2.4 停用後用密碼也不能登入", (await passwordLogin(new Client("off"), "mei@example.com")).status !== 303);
check("AC-2.4 名單仍保留此人員（顯示停用）", /王小美.*停用/.test(text((await admin.get("/admin/users")).html)));

const meiEdit2 = await admin.get(`/admin/users/${meiId}`);
const enable = await admin.post(`/admin/users/${meiId}`, formWith(meiEdit2.html, "重新啟用"));
check("AC-2.5 重新啟用成功", enable.status === 303 && text((await admin.get(`/admin/users/${meiId}`)).html).includes("狀態：啟用"));
const { res: meiRelogin } = await loginAs("mei@example.com");
check("AC-2.5 重新啟用後可以登入", meiRelogin.status === 303 && meiRelogin.location === "/");

const selfDisable = await admin.post(`/admin/users/${adminId}`, formWith(adminEdit.html, "停用此人員"));
check("AC-2.6 不能停用最後一位管理員：伺服器回傳錯誤", actionState(selfDisable.html).includes('"error":"這是最後一位系統管理員'));
const removeRole = await admin.post(`/admin/users/${adminId}`, [
  ...formWith(adminEdit.html, 'name="email"'), ["name", "系統管理員"], ["email", "admin@example.com"], ["roles", "staff"],
]);
check("AC-2.6 不能移除最後一位管理員的管理員角色：伺服器回傳錯誤",
  actionState(removeRole.html).includes('"roles":"這是最後一位系統管理員'));
check("AC-2.6 管理員仍為啟用且保有管理員角色", /系統管理員.*admin@example\.com.*系統管理員.*啟用/.test(text((await admin.get("/admin/users")).html)));
check("管理員仍可正常使用", text((await admin.get("/admin/users")).html).includes("人員管理"));

const editOk = await admin.post(`/admin/users/${meiId}`, [
  ...formWith(meiEdit2.html, 'name="email"'), ["name", "王小美"], ["email", "mei@example.com"], ["unit", "企劃組"], ["title", "組長"],
  ["roles", "staff"], ["roles", "manager"],
]);
check("編輯人員：伺服器回傳「已儲存」", actionState(editOk.html).includes('"saved":true'));
check("編輯人員：名單顯示新職稱與角色", /王小美.*組長.*一般同仁、主管/.test(text((await admin.get("/admin/users")).html)));

summary();
