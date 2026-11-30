# 端對端驗證腳本

對照 task.md 的驗證方式，實際啟動系統後逐條檢查驗收條件。不需安裝額外套件。

| 檔案 | 用途 |
|---|---|
| `lib.mjs` | HTTP 用戶端（含 cookie）、表單送出、登入、建立人員、台灣日期計算、檢查與彙總工具 |
| `browser.mjs` | 透過 Chrome DevTools Protocol 操作背景執行的 Edge，檢查需要 JavaScript 才會顯示的畫面 |
| `check-day.ts` | 直接呼叫共用判斷功能，查詢開發資料庫中某日是否為工作日、某人是否應填 |
| `part1.mjs` | 第 1 部分（T1-2～T1-4）的 HTTP 驗證 |
| `part1-browser.mjs` | 第 1 部分的瀏覽器驗證（欄位錯誤顯示、確認視窗、主控台無錯誤） |
| `part2.mjs` | 第 2 部分（T2-1～T2-4）的 HTTP 驗證：行事曆、請假、系統設定、稽核紀錄、越權呼叫 |
| `part2-browser.mjs` | 第 2 部分的瀏覽器驗證（欄位錯誤顯示、點選月曆、手機寬度 375px 的請假頁） |

## 執行方式

腳本假設開發資料庫是「只有 T1-1 建立的第一位管理者」的乾淨狀態，**會新增測試人員、請假與設定**，請勿對有真實資料的資料庫執行。腳本不能重複執行，重跑前請重建資料庫。

1. 停止開發伺服器，刪除開發資料庫檔（`.env` 的 `DATABASE_URL` 指向的檔案）。
2. `npx prisma migrate deploy`
3. `npm run create-admin -- --name 系統管理者 --email admin@example.com`
4. `npm run dev`
5. 另開終端機，依序執行：
   `node e2e/part1.mjs`、`node e2e/part1-browser.mjs`、`node e2e/part2.mjs`、`node e2e/part2-browser.mjs`

每一項會印出 ✅ 或 ❌，最後顯示「全部通過」或失敗項目數。

**3000 埠被其他程式占用時**：改用 `npx next dev -p 3100` 啟動，並在執行腳本前設定環境變數 `E2E_BASE`（PowerShell：`$env:E2E_BASE = 'http://localhost:3100'`）。

## 已知的開發模式訊息

以無 JavaScript 方式送出表單時（`part1.mjs`、`part2.mjs`），開發伺服器會印出
`InvariantError: Received an underlying cookies object that does not match ...`。
這是 Next.js 16.4 開發模式在這條路徑上的內部錯誤（`next/dist/server/request/cookies.js` 只在開發模式做此比對），
正式環境與一般瀏覽器操作不會出現；兩個瀏覽器腳本執行期間伺服器沒有任何錯誤。

越權測試會故意把動作送到不屬於該頁的網址，伺服器因此印出 `Failed to find Server Action`，屬預期結果。
