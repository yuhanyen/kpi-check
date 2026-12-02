# kpi-check｜每日工作成果填報系統

同仁每天花兩分鐘記下最多三件工作成果，主管在 AI 初評協助下快速回應，系統再把回應送回同仁手上。
功能與驗收條件見 [spec.md](spec.md)，技術設計見 [plan.md](plan.md)，任務與驗收紀錄見 [task.md](task.md)。

## 系統需求

- Node.js 24、npm 11
- 開發用資料庫為 SQLite（不需另外安裝）；正式環境建議 PostgreSQL（見 plan.md 第 7 節）
- 時區：系統一律以 Asia/Taipei 判斷「今天」與工作日，與伺服器本身的時區設定無關

## 安裝

```powershell
npm install            # 會自動產生 Prisma Client
copy .env.example .env # 再依下一節填入設定
npx prisma migrate deploy
npm run create-admin -- --name 王小明 --email you@example.com
```

## 設定（.env）

`.env` 存放所有金鑰與密碼，**不可加入版本控制**（已列在 .gitignore）。欄位說明見 `.env.example`。

| 設定 | 說明 |
|---|---|
| `DATABASE_URL` | 資料庫位置。專案放在 OneDrive 時，請把 SQLite 檔放在 OneDrive 之外，例如 `file:C:/Users/<使用者名稱>/AppData/Local/kpi-check/dev.db` |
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

開發時用 `npm run dev` 取代 build＋start。正式環境請用 pm2 或 Windows 服務讓兩個程序常駐並自動重啟，前面加反向代理處理 HTTPS。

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
| `npm test` | 單元測試（使用獨立的測試資料庫，含一週全流程驗收） |
| `npm run typecheck`、`npm run lint` | 型別檢查、程式風格檢查 |
| `npm run db:migrate` | 修改 `prisma/schema.prisma` 後建立資料庫遷移 |
| `npm run mail:test` | 寄一封測試信 |
| `npm run ai:samples` | 以目前的 AI 設定跑 10 筆測試成果，輸出結果表 |

端對端驗證腳本見 [e2e/README.md](e2e/README.md)。
