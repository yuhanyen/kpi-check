// 第 1 部分：以真實瀏覽器確認需要 JavaScript 才會顯示的畫面
import { tmpdir } from "node:os";
import path from "node:path";
import { launch } from "./browser.mjs";
import { BASE, Client, E2E_PASSWORD, check, summary } from "./lib.mjs";

// 截圖放在系統暫存資料夾，不進專案
const here = tmpdir();
const anon = new Client("anon");

async function latestLoginToken(email) {
  const { html } = await anon.get("/dev/mailbox");
  const chunk = html.split("<li").slice(1).map((c) => c.replace(/<!-- -->/g, "")).find((c) => c.includes(`收件者：${email}`));
  return chunk?.match(/\/auth\/verify\?token=([A-Za-z0-9_-]+)/)?.[1];
}

const b = await launch();
try {
  console.log("\n=== 登入頁 ===");
  await b.goto(`${BASE}/login`);
  await b.fill("#email", "admin@example.com");
  await b.fill("#password", "wrong-password");
  await b.clickText("button", "登入");
  check("AC-1.1 密碼錯誤：密碼欄位下方顯示錯誤", await b.waitFor(`document.querySelector('#login-error')?.textContent.includes('Email 或密碼不正確')`));
  check("錯誤後已填的 Email 仍保留", await b.evaluate(`document.querySelector('#email').value === 'admin@example.com'`));

  console.log("\n=== 第一次使用或忘記密碼 ===");
  await b.clickText("a", "第一次使用或忘記密碼？");
  check("登入頁可前往設定密碼頁", await b.waitFor(`location.pathname === '/login/password'`));
  await b.fill("#email", "abc");
  await b.clickText("button", "寄送設定密碼連結");
  check("Email 格式錯誤：欄位下方顯示錯誤", await b.waitFor(`document.querySelector('#email-error')?.textContent === 'Email 格式不正確'`));
  check("Email 欄位標示為錯誤（aria-invalid）", await b.evaluate(`document.querySelector('#email').getAttribute('aria-invalid') === 'true'`));

  await b.fill("#email", "admin@example.com");
  await b.clickText("button", "寄送設定密碼連結");
  check("AC-1.2 送出後顯示提示訊息", await b.waitFor(`document.querySelector('[role=status]')?.textContent.includes('若此 Email 已註冊')`));

  const token = await latestLoginToken("admin@example.com");
  await b.goto(`${BASE}/auth/verify?token=${token}`);
  await b.fill("#password", E2E_PASSWORD);
  await b.fill("#confirm", "different-password");
  await b.clickText("button", "設定密碼並登入");
  check("兩次輸入不一致：欄位下方顯示錯誤", await b.waitFor(`document.querySelector('#password-error')?.textContent === '兩次輸入的密碼不一致'`));
  await b.fill("#password", E2E_PASSWORD);
  await b.fill("#confirm", E2E_PASSWORD);
  await b.clickText("button", "設定密碼並登入");
  check("AC-1.2 設定密碼後進入系統管理頁", await b.waitFor(`location.pathname === '/admin'`));
  check("導覽列顯示姓名與登出按鈕", await b.waitFor(`document.querySelector('nav')?.textContent.includes('系統管理員') && document.querySelector('nav')?.textContent.includes('登出')`));

  console.log("\n=== 新增人員：欄位錯誤顯示在欄位旁（AC-2.3） ===");
  await b.goto(`${BASE}/admin/users/new`);
  await b.fill("#user-name", "測試者");
  await b.fill("#user-email", "test@");
  await b.check('input[name=roles][value=staff]');
  await b.clickText("button", "新增人員");
  check("Email 格式錯誤顯示在 Email 欄位下方", await b.waitFor(`document.querySelector('#user-email-error')?.textContent === 'Email 格式不正確'`));
  check("錯誤後已填的姓名仍保留", await b.evaluate(`document.querySelector('#user-name').value === '測試者'`));
  await b.screenshot(path.join(here, "shot-new-user-error.png"));

  await b.fill("#user-email", "ADMIN@example.com");
  await b.clickText("button", "新增人員");
  check("Email 重複顯示在 Email 欄位下方", await b.waitFor(`document.querySelector('#user-email-error')?.textContent === '此 Email 已有人使用'`));

  await b.fill("#user-email", "test@example.com");
  await b.check('input[name=roles][value=staff]', false);
  await b.clickText("button", "新增人員");
  check("未選角色顯示在角色欄位下方", await b.waitFor(`document.querySelector('#user-roles-error')?.textContent === '請至少選擇一個角色'`));

  await b.check('input[name=roles][value=staff]');
  await b.clickText("button", "新增人員");
  check("修正後新增成功並回到名單", await b.waitFor(`location.pathname === '/admin/users' && document.body.textContent.includes('測試者')`));
  await b.screenshot(path.join(here, "shot-user-list.png"));

  console.log("\n=== 編輯人員與最後一位管理員（AC-2.6） ===");
  await b.goto(`${BASE}/admin/users/1`);
  await b.check('input[name=roles][value=admin]', false);
  await b.check('input[name=roles][value=staff]');
  await b.clickText("button", "儲存變更");
  check("移除最後一位管理員角色：角色欄位下方顯示原因",
    await b.waitFor(`document.querySelector('#user-roles-error')?.textContent.includes('最後一位系統管理員')`));

  await b.goto(`${BASE}/admin/users/1`);
  await b.clickText("button", "停用此人員");
  check("停用前跳出確認視窗", await b.waitFor(`true`) && (await new Promise((r) => setTimeout(r, 800)), b.dialogs.some((m) => m.includes("確定要停用嗎"))));
  check("停用最後一位管理員：按鈕下方顯示原因",
    await b.waitFor(`[...document.querySelectorAll('[role=alert]')].some((e) => e.textContent.includes('最後一位系統管理員'))`));

  await b.goto(`${BASE}/admin/users/1`);
  await b.fill("#user-title", "資訊室主任");
  await b.clickText("button", "儲存變更");
  check("編輯成功顯示「已儲存」", await b.waitFor(`document.querySelector('[role=status]')?.textContent === '已儲存'`));
  await b.screenshot(path.join(here, "shot-edit-user.png"));

  console.log("\n=== 瀏覽器主控台 ===");
  check("過程中沒有任何 JavaScript 錯誤", b.consoleErrors.length === 0, b.consoleErrors.join("\n     → "));
} finally {
  await b.close();
}
summary();
