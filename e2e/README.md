# 端對端驗證腳本

對照 task.md 的驗證方式，實際啟動系統後逐條檢查驗收條件。不需安裝額外套件。

| 檔案 | 用途 |
|---|---|
| `lib.mjs` | HTTP 用戶端（含 cookie）、表單送出、登入、建立人員、台灣日期計算、執行排程指令、檢查與彙總工具 |
| `browser.mjs` | 透過 Chrome DevTools Protocol 操作背景執行的 Edge，檢查需要 JavaScript 才會顯示的畫面 |
| `check-day.ts` | 直接呼叫共用判斷功能，查詢開發資料庫中某日是否為工作日、某人是否應填 |
| `check-db.ts` | 唯讀查詢開發資料庫：AI 初評實際送出的資料、評分標準版本數、token 是否只存雜湊值、回應筆數 |
| `part1.mjs` | 第 1 部分（T1-2～T1-4）的 HTTP 驗證 |
| `part1-browser.mjs` | 第 1 部分的瀏覽器驗證（欄位錯誤顯示、確認視窗、主控台無錯誤） |
| `part2.mjs` | 第 2 部分（T2-1～T2-4）的 HTTP 驗證：行事曆、請假、系統設定、稽核紀錄、越權呼叫 |
| `part2-browser.mjs` | 第 2 部分的瀏覽器驗證（欄位錯誤顯示、點選月曆、手機寬度 375px 的請假頁） |
| `part3.mjs` | 第 3～8 部分的 HTTP 驗證：每日填報、評分標準、主管評分與已讀、AI 初評、四種排程信、信件動作連結、寄信失敗重試、個人成果與匯出、指標、資安 |
| `part3-browser.mjs` | 第 3～8 部分的瀏覽器驗證（即時提示、欄位錯誤、375px 的同仁頁面與信件確認頁、主管一鍵回應、錯誤畫面） |

一週全流程（spec.md 第 4 節四個情境）用模擬日期執行，寫成單元測試 `tests/week-flow.test.ts`，隨 `npm test` 一起跑。

## 執行方式

腳本假設開發資料庫是「只有 T1-1 建立的第一位管理員」的乾淨狀態，**會新增測試人員、成果、請假、設定與信件**，請勿對有真實資料的資料庫執行。腳本不能重複執行，重跑前請重建資料庫。

建議在模擬器中用**另一個專案**（例如 `demo-kpi-check-e2e`）執行，不會清掉開發用專案 `demo-kpi-check` 的資料；並強制使用模擬模式 AI 與開發信箱，避免把測試內容送到 Gemini 或寄出真實信件（腳本也依賴模擬模式的「[模擬逾時]」）。以下每個終端機都要先設定這三個環境變數（PowerShell）：

```powershell
$env:FIREBASE_PROJECT_ID = 'demo-kpi-check-e2e'; $env:AI_PROVIDER = 'mock'; $env:MAIL_MODE = 'dev'
```

1. 確認 `.env` 連的是本機模擬器（有設定 `FIRESTORE_EMULATOR_HOST`），並開著 `npm run emulators`。
2. `npm run db:reset`（清空模擬器中上面指定的專案；只對模擬器有效）
3. `npm run create-admin -- --name 系統管理員 --email admin@example.com`
4. `npm run dev`（不需啟動 worker；腳本以 `npm run job` 指定模擬時間執行排程）
5. 另開終端機（同樣先設定三個環境變數），依序執行：
   `node e2e/part1.mjs`、`node e2e/part1-browser.mjs`、`node e2e/part2.mjs`、`node e2e/part2-browser.mjs`、`node e2e/part3.mjs`、`node e2e/part3-browser.mjs`

`part3.mjs` 可以接在 part1、part2 之後，也可以在乾淨的資料庫上單獨執行（它會自己設定系統設定與測試人員）。`part3.mjs` 需在**工作日**執行，因為填報頁使用真實的「今天」。

每一項會印出 ✅ 或 ❌，最後顯示「全部通過」或失敗項目數。

**3000 埠被其他程式占用時**：改用 `npx next dev -p 3100` 啟動，並在執行腳本前設定環境變數 `E2E_BASE`（PowerShell：`$env:E2E_BASE = 'http://localhost:3100'`）。注意信件中的連結使用 `.env` 的 `APP_BASE_URL`。

## 已知的開發模式訊息

以無 JavaScript 方式送出表單時（`part1.mjs`、`part2.mjs`、`part3.mjs`），開發伺服器會印出
`InvariantError: Received an underlying cookies object that does not match ...`。
這是 Next.js 16.4 開發模式在這條路徑上的內部錯誤（`next/dist/server/request/cookies.js` 只在開發模式做此比對），
正式環境與一般瀏覽器操作不會出現；瀏覽器腳本執行期間伺服器沒有任何錯誤。

越權測試會故意把動作送到不屬於該頁的網址，伺服器因此印出 `Failed to find Server Action`，屬預期結果。

`part3.mjs` 會以錯誤的 SMTP 設定（127.0.0.1:9）執行一次催填排程來製造寄送失敗，指令輸出中的「寄信失敗」訊息屬預期結果。

在串流開始後才判定「找不到」的頁面（例如不存在的成果明細），「找不到這個頁面」的內容在串流資料中送出，HTTP 狀態仍為 200；瀏覽器會正常顯示該畫面。
