// 第 2 部分：以真實瀏覽器確認需要 JavaScript 才會顯示的畫面。請在 part2.mjs 之後執行。
import { tmpdir } from "node:os";
import path from "node:path";
import { launch } from "./browser.mjs";
import { BASE, E2E_PASSWORD, addDays, check, dateLabel, loginAs, nextDow, summary, taipeiToday } from "./lib.mjs";

const shots = tmpdir();
const today = taipeiToday();

async function login(b, email) {
  // 先確定這位人員已設定密碼（還沒設定的會走收信設定），再從登入頁以密碼登入
  await loginAs(email);
  await b.goto(`${BASE}/login`);
  await b.fill("#email", email);
  await b.fill("#password", E2E_PASSWORD);
  await b.clickText("button", "登入");
  await b.waitFor(`location.pathname !== '/login'`);
}

const b = await launch();
try {
  await login(b, "admin@example.com");

  console.log("\n=== 系統設定頁（AC-13.2、AC-13.4） ===");
  await b.goto(`${BASE}/admin/settings`);
  const original = await b.evaluate(`document.querySelector('#setting-reminderTime').value`);
  await b.fill("#setting-reminderTime", "25:00");
  await b.clickText("button", "儲存設定");
  check("時間格式錯誤：錯誤訊息顯示在該欄位下方",
    await b.waitFor(`document.querySelector('#setting-reminderTime-error')?.textContent.includes('24 小時制 HH:MM')`));
  check("該欄位標示為錯誤（aria-invalid）",
    await b.evaluate(`document.querySelector('#setting-reminderTime').getAttribute('aria-invalid') === 'true'`));
  check("其他欄位沒有被標錯", await b.evaluate(`!document.querySelector('#setting-digestTime-error')`));
  await b.screenshot(path.join(shots, "shot-settings-error.png"));
  await b.fill("#setting-reminderTime", original);
  await b.clickText("button", "儲存設定");
  check("改回正確格式後可儲存", await b.waitFor(`/已儲存|沒有變更/.test(document.querySelector('[role=status]')?.textContent ?? '')`));

  await b.fill("#unit-input", "公尺");
  await b.submitFormOf("#unit-input");
  check("新增單位：清單立即出現，並清空輸入框",
    await b.waitFor(`document.querySelector('[aria-label="刪除「公尺」"]') && document.querySelector('#unit-input').value === ''`));
  await b.fill("#unit-input", "件");
  await b.submitFormOf("#unit-input");
  check("重複的單位：錯誤顯示在輸入框下方，且保留輸入內容",
    await b.waitFor(`document.querySelector('#unit-input-error')?.textContent === '已有「件」' && document.querySelector('#unit-input').value === '件'`));
  await b.click('[aria-label="刪除「公尺」"]');
  check("刪除單位：從清單消失", await b.waitFor(`!document.querySelector('[aria-label="刪除「公尺」"]')`));

  console.log("\n=== 行事曆頁 ===");
  const thu = nextDow(addDays(today, 15), 4);
  // 同月的週六（週四在月底時改用前一個週六）
  const sat = addDays(thu, 2).slice(0, 7) === thu.slice(0, 7) ? addDays(thu, 2) : addDays(thu, -5);
  await b.goto(`${BASE}/admin/calendar?month=${thu.slice(0, 7)}`);
  await b.click(`a[data-date="${thu}"]`);
  check("點選月曆上的日期：右側表單帶入該日期",
    await b.waitFor(`document.querySelector('#calendar-date')?.value === '${thu}'`));
  check("平日預設選「放假」", await b.evaluate(`document.querySelector('input[name=type][value=holiday]').checked`));
  await b.fill("#calendar-note", "瀏覽器測試");
  await b.clickText("button", "儲存");
  check("儲存後顯示訊息，月曆上該日標示放假",
    await b.waitFor(`document.querySelector('[role=status]')?.textContent.includes('設為放假') &&
      document.querySelector('a[data-date="${thu}"]')?.getAttribute('aria-label').includes('放假（瀏覽器測試）')`));
  await b.screenshot(path.join(shots, "shot-calendar.png"));

  await b.click(`a[data-date="${sat}"]`);
  await b.waitFor(`document.querySelector('#calendar-date')?.value === '${sat}'`);
  check("週末預設選「補班」", await b.evaluate(`document.querySelector('input[name=type][value=workday]').checked`));
  await b.check("input[name=type][value=holiday]");
  await b.clickText("button", "儲存");
  check("週末設為放假：錯誤顯示在「設為」欄位下方",
    await b.waitFor(`document.querySelector('#calendar-type-error')?.textContent.includes('週末本來就不是工作日')`));

  await b.goto(`${BASE}/admin/calendar?month=${thu.slice(0, 7)}`);
  await b.evaluate(`(() => { const form = [...document.querySelectorAll('form')].find((f) => f.querySelector('input[type=hidden][name=date]')?.value === '${thu}'); setTimeout(() => form.querySelector('button').click(), 0); })()`);
  check("按「恢復預設」：顯示訊息並恢復為工作日",
    await b.waitFor(`document.querySelector('[role=status]')?.textContent.includes('已恢復預設') &&
      document.querySelector('a[data-date="${thu}"]')?.getAttribute('aria-label').includes('工作日')`));

  console.log("\n=== 同仁請假頁（手機寬度 375px） ===");
  await b.clickText("button", "登出");
  await b.waitFor(`location.pathname === '/login'`);
  await login(b, "p2-lin@example.com");
  await b.setViewport(375, 800);
  await b.goto(`${BASE}/staff/leaves`);
  check("導覽列有「請假」連結", await b.evaluate(`Boolean(document.querySelector('nav a[href="/staff/leaves"]'))`));
  check("375px 寬度不需左右捲動", await b.evaluate(`document.documentElement.scrollWidth <= 375`),
    String(await b.evaluate(`document.documentElement.scrollWidth`)));

  const start = addDays(today, 10);
  await b.fill("#leave-new-startDate", start);
  await b.fill("#leave-new-endDate", addDays(today, 9));
  await b.clickText("button", "新增請假");
  check("AC-3.4 結束日早於開始日：錯誤顯示在結束日下方",
    await b.waitFor(`document.querySelector('#leave-new-endDate-error')?.textContent === '結束日不可早於開始日'`));
  check("錯誤後已填的開始日仍保留", await b.evaluate(`document.querySelector('#leave-new-startDate').value === '${start}'`));
  await b.screenshot(path.join(shots, "shot-leave-error.png"));

  await b.fill("#leave-new-endDate", addDays(today, 11));
  await b.clickText("button", "新增請假");
  const range = `${dateLabel(start)}～${dateLabel(addDays(today, 11))}`;
  check("修正後新增成功：顯示訊息、列表出現、表單清空",
    await b.waitFor(`document.querySelector('[role=status]')?.textContent.includes('已新增請假') &&
      document.body.textContent.includes('${range}') && document.querySelector('#leave-new-startDate').value === ''`));
  check("新增後仍不需左右捲動", await b.evaluate(`document.documentElement.scrollWidth <= 375`));
  await b.screenshot(path.join(shots, "shot-leave-list.png"));
  await b.click(`[aria-label="刪除 ${range} 的請假"]`);
  // 「已新增請假：…」訊息仍會顯示同一段日期，所以改看列表中的那一列是否消失
  check("AC-3.5 刪除尚未開始的請假：從列表消失",
    await b.waitFor(`![...document.querySelectorAll('main li')].some((li) => li.textContent.includes('${range}'))`));

  console.log("\n=== 瀏覽器主控台 ===");
  check("過程中沒有任何 JavaScript 錯誤", b.consoleErrors.length === 0, b.consoleErrors.join("\n     → "));
} finally {
  await b.close();
}
summary();
