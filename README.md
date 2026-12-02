# kpi-check｜每日工作成果填報系統

同仁每天花兩分鐘記下最多三件工作成果，主管在 AI 初評協助下快速回應，系統再把回應送回同仁手上。
功能與驗收條件見 [spec.md](spec.md)，技術設計見 [plan.md](plan.md)，任務與驗收紀錄見 [task.md](task.md)。

## 系統需求

- Node.js 24、npm 11
- 資料庫為 Google Cloud Firestore；開發與測試使用本機 Firestore 模擬器，需要 Firebase CLI（`npm install -g firebase-tools`）與 Java 21 以上
- 時區：系統一律以 Asia/Taipei 判斷「今天」與工作日，與伺服器本身的時區設定無關

## 安裝

```powershell
npm install
copy .env.example .env # 再依下一節填入設定
npm run emulators      # 啟動本機 Firestore 模擬器（保持這個視窗開著；按 Ctrl+C 結束時自動存檔）
npm run create-admin -- --name 王小明 --email you@example.com   # 另開一個終端機執行
```

模擬器的資料存在 `%LOCALAPPDATA%\kpi-check\firestore-data`（OneDrive 之外）。

## 設定（.env）

`.env` 存放所有金鑰與密碼，**不可加入版本控制**（已列在 .gitignore）。欄位說明見 `.env.example`。

| 設定 | 說明 |
|---|---|
| `FIREBASE_PROJECT_ID` | Firebase 專案代號。開發用 `demo-kpi-check`（`demo-` 開頭的代號只會連模擬器） |
| `FIRESTORE_EMULATOR_HOST` | 只在開發時設定：`127.0.0.1:8085`。**正式環境不可設定**，否則會去連不存在的模擬器 |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | 只在正式環境設定：服務帳戶金鑰的 JSON 內容（整段一行）。金鑰等同資料庫的完整權限，不可外流 |
| `APP_BASE_URL` | 系統網址，信件中的連結會用到，例如 `https://kpi.example.org` |
| `SESSION_SECRET` | 32 字元以上的隨機字串（登入狀態與信件連結的雜湊用） |
| `MAIL_MODE` | `dev`：信件寫入開發信箱 `/dev/mailbox`，不寄到真實信箱；`smtp`：透過 SMTP 寄出 |
| `SMTP_*`、`MAIL_FROM` | Gmail SMTP：`SMTP_HOST=smtp.gmail.com`、`SMTP_PORT=465`（或 587）、`SMTP_USER` 與 `MAIL_FROM` 填 Gmail 帳號、`SMTP_PASS` 填「應用程式密碼」（Google 帳戶需先開啟兩步驟驗證） |
| `AI_PROVIDER` | `mock`：模擬模式（不需金鑰，開發測試用）；`gemini`：Google Gemini |
| `AI_API_KEY`、`AI_MODEL` | Gemini 金鑰（Google AI Studio 取得）；模型留空預設 `gemini-3.6-flash` |

> Gmail 一般帳號每日寄送上限約 500 封；人數多時建議改用 Google Workspace 帳號或專用寄信服務。
> Gemini 免費層級的資料可能被用於改善 Google 的服務；正式使用工作內容時建議使用付費層級。

寄信時間、分數是否給同仁看、AI 初評開關、單位與空泛用語清單、評分標準，都在系統內的「系統管理 → 系統設定」修改，不在 `.env`。

## 啟動

系統由兩個程序組成，兩個都要常駐：

```powershell
npm run build
npm run start    # web：http://localhost:3000
npm run worker   # 排程：每分鐘寄出到時間的信、處理 AI 初評與寄信重試
```

開發時用 `npm run dev` 取代 build＋start（需先開著 `npm run emulators`）。正式環境請用 pm2 或 Windows 服務讓兩個程序常駐並自動重啟，前面加反向代理處理 HTTPS。

## 部署到正式環境（Firestore）

1. 在 Firebase 主控台建立專案並啟用 Firestore（原生模式），產生服務帳戶金鑰。
2. 部署安全規則與索引（瀏覽器一律不能直接讀寫；查詢需要的複合索引在 `firestore.indexes.json`）：
   `firebase deploy --only firestore:rules,firestore:indexes --project <專案代號>`
3. 在主機（例如 Render 的 Environment）設定上一節的環境變數：`FIREBASE_PROJECT_ID`、`FIREBASE_SERVICE_ACCOUNT_JSON`、`APP_BASE_URL`、`SESSION_SECRET`、`MAIL_MODE=smtp` 與 `SMTP_*`、`MAIL_FROM`；不要設定 `FIRESTORE_EMULATOR_HOST`。
4. Build 指令 `npm install && npm run build`，Start 指令 `npm run start`；排程另開一個常駐程序執行 `npm run worker`。
5. 建立第一位管理者：在本機暫時把 `.env` 換成正式環境的 Firestore 設定後執行 `npm run create-admin -- --name … --email …`。

## 排程與指定日期執行

worker 每分鐘依系統設定的時間執行四種信件（同一工作同一天只執行一次）：

| 工作 | 預設時間 | 內容 |
|---|---|---|
| `reminder` | 16:30 | 催填信（工作日，寄給當天未填的同仁） |
| `digest` | 09:00 | 主管總集合信（工作日） |
| `feedback` | 17:30 | 回饋彙整信（工作日，寄給有新回應的同仁） |
| `highlight` | 16:00 | 週亮點信（每週最後一個工作日） |

要以指定的台灣時間手動執行任一工作（測試假日、補寄等）：

```powershell
npm run job -- reminder --at "2026-12-05T16:30"     # 指定時間執行催填信
npm run job -- digest --at "2026-12-08T09:00" --force  # 今天已執行過仍再執行一次
npm run job -- due --at "2026-12-08T17:15"          # 模擬 worker：執行到時間的所有工作
npm run job -- ai                                   # 處理 AI 初評佇列（含重試）
npm run job -- retry                                # 處理寄信重試
```

寄送結果與失敗原因可在「系統管理 → 寄信紀錄」查看；失敗的信 10 分鐘後自動重試一次。

## 開發常用指令

| 指令 | 用途 |
|---|---|
| `npm run dev` | 開發伺服器 |
| `npm test` | 單元測試（使用模擬器中獨立的測試專案；模擬器沒開會自動啟動，含一週全流程驗收） |
| `npm run typecheck`、`npm run lint` | 型別檢查、程式風格檢查 |
| `npm run emulators` | 啟動本機 Firestore 模擬器 |
| `npm run db:reset` | 清空模擬器中開發專案的所有資料（只對模擬器有效） |
| `npm run mail:test` | 寄一封測試信 |
| `npm run ai:samples` | 以目前的 AI 設定跑 10 筆測試成果，輸出結果表 |

端對端驗證腳本見 [e2e/README.md](e2e/README.md)。
