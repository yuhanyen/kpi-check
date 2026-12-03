// 第 3～8 部分：以真實瀏覽器確認即時提示、欄位錯誤、手機寬度與主控台。請在 part3.mjs 之後執行。
import { tmpdir } from "node:os";
import path from "node:path";
import { launch } from "./browser.mjs";
import { BASE, E2E_PASSWORD, check, loginAs, mailsTo, summary } from "./lib.mjs";

const shots = tmpdir();

async function login(b, email) {
  // 先確定這位人員已設定密碼（還沒設定的會走收信設定），再從登入頁以密碼登入
  await loginAs(email);
  await b.goto(`${BASE}/login`);
  await b.fill("#email", email);
  await b.fill("#password", E2E_PASSWORD);
  await b.clickText("button", "登入");
  await b.waitFor(`location.pathname !== '/login'`);
}
async function logout(b) {
  await b.clickText("button", "登出");
  await b.waitFor(`location.pathname === '/login'`);
}
const noHorizontalScroll = (b) => b.evaluate(`document.documentElement.scrollWidth <= window.innerWidth`);

const b = await launch({ width: 375, height: 800 });
try {
  console.log("\n=== 每日填報頁（手機寬度 375px，AC-4.8） ===");
  await login(b, "p3-b@example.com");
  await b.goto(`${BASE}/staff`);
  check("AC-4.8 375px 寬度不需左右捲動", await noHorizontalScroll(b), String(await b.evaluate(`document.documentElement.scrollWidth`)));
  check("AC-4.8 主要按鈕高度至少 44px",
    await b.evaluate(`[...document.querySelectorAll('main button')].filter((x) => x.offsetParent).every((x) => x.getBoundingClientRect().height >= 44)`));

  await b.fill("#entry-new-content", "持續辦理");
  check("AC-4.4 輸入時即時顯示三種提示（未量化、過短、空泛用語）",
    await b.waitFor(`(() => { const t = document.querySelector('[data-testid="entry-new-hints"]')?.textContent ?? ''; return t.includes('有可以量化的結果嗎') && t.includes('再多寫一點') && t.includes('這筆看不出成果'); })()`));
  await b.fill("#entry-new-quantValue", "3");
  check("填了數值後「未量化」提示消失", await b.waitFor(`!document.querySelector('[data-testid="entry-new-hints"]')?.textContent.includes('有可以量化的結果嗎')`));
  check("字數計數即時更新", (await b.text("#entry-new-content-count"))?.includes("4 / 200"));
  await b.screenshot(path.join(shots, "shot-fill-hints.png"));

  await b.clickText("button", "送出成果");
  check("AC-4.3 只填數值未選單位：錯誤顯示在單位欄位下方",
    await b.waitFor(`document.querySelector('#entry-new-unit-error')?.textContent === '填了數值，請一併選擇單位'`));
  check("錯誤後已輸入的內容保留", await b.evaluate(`document.querySelector('#entry-new-content').value === '持續辦理'`));

  await b.evaluate(`(() => { const s = document.querySelector('#entry-new-unitChoice'); const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set; setter.call(s, '__other__'); s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  check("選「其他（自行填寫）」時出現單位輸入欄", await b.waitFor(`Boolean(document.querySelector('#entry-new-customUnit'))`));
  await b.fill("#entry-new-customUnit", "梯次");
  await b.fill("#entry-new-content", "字".repeat(201));
  await b.clickText("button", "送出成果");
  check("AC-4.2 超過 200 字：錯誤顯示在工作內容下方",
    await b.waitFor(`document.querySelector('#entry-new-content-error')?.textContent.includes('不可超過 200 字')`));

  await b.fill("#entry-new-content", "辦理新進人員訓練，共兩梯次");
  await b.clickText("button", "送出成果");
  check("AC-4.4 有提示仍可送出；送出後顯示「已送出」並清空表單",
    await b.waitFor(`document.querySelector('[role=status]')?.textContent.includes('已送出') && document.querySelector('#entry-new-content')?.value === ''`));
  check("新成果出現在列表", await b.waitFor(`document.body.textContent.includes('3 梯次')`));
  check("送出後仍不需左右捲動", await noHorizontalScroll(b));
  await b.screenshot(path.join(shots, "shot-fill-mobile.png"));

  // 另建一筆暫時的成果來測試刪除
  await b.fill("#entry-new-content", "暫時的成果，稍後刪除");
  await b.clickText("button", "送出成果");
  await b.waitFor(`document.body.textContent.includes('暫時的成果，稍後刪除') && document.querySelector('#entry-new-content')?.value === ''`);
  const before = b.dialogs.length;
  await b.evaluate(`(() => { const li = [...document.querySelectorAll('li[data-entry-id]')].find((x) => x.textContent.includes('暫時的成果')); const btn = [...li.querySelectorAll('button')].find((x) => x.textContent.trim() === '刪除'); setTimeout(() => btn.click(), 0); })()`);
  check("刪除前跳出確認視窗", await b.waitFor(`true`) && (await (async () => { for (let i = 0; i < 30 && b.dialogs.length === before; i++) await new Promise((r) => setTimeout(r, 100)); return b.dialogs.length > before; })()));
  check("確認後成果從列表消失，其他成果仍在",
    await b.waitFor(`!document.body.textContent.includes('暫時的成果，稍後刪除') && document.body.textContent.includes('3 梯次')`));

  for (const page of ["/staff/results", "/staff/notifications", "/staff/leaves", "/rubric"]) {
    await b.goto(`${BASE}${page}`);
    check(`AC-4.8／T8-2 ${page} 在 375px 不需左右捲動`, await noHorizontalScroll(b), String(await b.evaluate(`document.documentElement.scrollWidth`)));
  }
  await logout(b);

  console.log("\n=== 免登入填報頁與信件確認頁（375px） ===");
  const fMail = (await mailsTo("p3-f@example.com")).find((m) => m.includes("提醒您填寫今日工作成果"));
  const fillToken = fMail.match(/\/fill\?token=([A-Za-z0-9_-]+)/)[1];
  await b.goto(`${BASE}/fill?token=${fillToken}`);
  check("免登入填報頁在 375px 不需左右捲動", await noHorizontalScroll(b));
  check("免登入填報頁沒有導覽列（不能前往其他頁面）", await b.evaluate(`!document.querySelector('nav[aria-label="主選單"]')`));
  const digest = (await mailsTo("p3-boss@example.com")).find((m) => m.includes("主管每日總集合"));
  const confirmToken = digest.match(/\/confirm\?token=([A-Za-z0-9_-]+)/)[1];
  await b.goto(`${BASE}/confirm?token=${confirmToken}`);
  check("信件確認頁在 375px 不需左右捲動，確認按鈕可點（高度 ≥ 44px）",
    (await noHorizontalScroll(b)) && (await b.evaluate(`[...document.querySelectorAll('button')].some((x) => x.textContent.includes('確認') && x.getBoundingClientRect().height >= 44)`)));
  await b.screenshot(path.join(shots, "shot-confirm-mobile.png"));

  console.log("\n=== 主管總覽（桌機寬度） ===");
  await b.setViewport(1280, 900);
  await login(b, "p3-boss@example.com");
  await b.goto(`${BASE}/manager`);
  const target = await b.evaluate(`[...document.querySelectorAll('article[data-entry-id]')].find((x) => x.textContent.includes('辦理新進人員訓練'))?.getAttribute('data-entry-id')`);
  check("總覽頁的「未回應」清單出現乙同仁剛送出的成果", Boolean(target));
  await b.goto(`${BASE}/manager?status=all`);
  await b.evaluate(`(() => { const art = document.querySelector('article[data-entry-id="${target}"]'); const btn = [...art.querySelectorAll('button')].find((x) => x.textContent.includes('按讚')); setTimeout(() => btn.click(), 0); })()`);
  check("按 👍 後按鈕立即顯示「已按讚」",
    await b.waitFor(`document.querySelector('article[data-entry-id="${target}"] button[aria-pressed="true"]')?.textContent.includes('已按讚')`));
  await b.evaluate(`(() => { const art = document.querySelector('article[data-entry-id="${target}"]'); const btn = art.querySelector('button[aria-label="評 3 分"]'); setTimeout(() => btn.click(), 0); })()`);
  check("按分數按鈕後顯示目前分數",
    await b.waitFor(`document.querySelector('article[data-entry-id="${target}"]')?.textContent.includes('目前 3 分')`));
  await b.screenshot(path.join(shots, "shot-overview.png"));
  await b.goto(`${BASE}/manager`);
  check("回應後該筆從「未回應」清單移除", await b.evaluate(`!document.querySelector('article[data-entry-id="${target}"]')`));

  console.log("\n=== 錯誤畫面（T8-1） ===");
  await b.goto(`${BASE}/manager/review?user=999999&date=2026-01-01`);
  check("開啟不存在的成果明細：畫面顯示「找不到這個頁面」",
    await b.waitFor(`document.body.innerText.includes('找不到這個頁面')`));
  check("錯誤畫面不顯示堆疊追蹤或 SQL", await b.evaluate(`!/prisma|SELECT |\\bat .+\\.(ts|js):\\d+/i.test(document.body.innerText)`));

  console.log("\n=== 瀏覽器主控台 ===");
  check("過程中沒有任何 JavaScript 錯誤", b.consoleErrors.length === 0, b.consoleErrors.join("\n     → "));
} finally {
  await b.close();
}
summary();
