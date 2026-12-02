# plan.md｜每日工作成果填報系統（kpi-check）

> 對應規格：spec.md v0.4｜日期：2026-12-02｜狀態：使用者已確認採用方案 A（2026-11-24）；寄信用 Gmail SMTP、AI 用 Google Gemini（2026-11-30）
> 本文件寫「怎麼做」。功能與驗收條件以 spec.md 為準；技術決定改變時只改本文件。

---

## 1. 技術方案比較

| 項目 | 方案 A：Next.js 全端（推薦） | 方案 B：Django |
|---|---|---|
| 語言 | TypeScript | Python |
| 介面 | Next.js App Router（React）＋ Tailwind CSS | Django 範本＋HTMX |
| 資料庫 | Prisma ORM；開發用 SQLite，正式環境 PostgreSQL | Django ORM；同左 |
| 排程 | 獨立 worker 程序，每分鐘檢查一次 | Django 管理指令＋APScheduler |
| 寄信 | Nodemailer；信件範本為 HTML 字串＋內嵌樣式 | Django 內建寄信 |
| 登入 | 自行實作一次性連結與 session | 內建 auth，另加一次性連結 |
| 測試 | Vitest | pytest |
| 優點 | 與你既有專案的技術相同（tsc、eslint、vitest），維護時不必切換語言；前後端同一套型別 | 內建管理後台、資料遷移、管理指令，排程與寄信最省事 |
| 缺點 | 需另外起 worker 程序；登入要自己做 | 畫面互動較陽春；與你既有專案的技術不同 |

**推薦方案 A**，理由：

1. 你近期的專案都是 Next.js＋TypeScript，開發與日後維護不必切換語言。
2. 主管總覽頁的篩選、一鍵回應、填報頁的即時提示，都屬於互動密集的畫面，React 比較好做。
3. 方案 B 的優勢（內建後台、管理指令）在本系統中，靠方案 A 的 CLI 指令與自建管理頁也能補上，而且 spec.md 本來就要求自建管理頁。

以下各節以方案 A 撰寫。

---

## 2. 系統架構

```
┌────────────── 瀏覽器（桌機／手機） ──────────────┐
└───────────────────────┬────────────────────────┘
                        │ HTTPS
┌───────────────────────▼────────────────────────┐
│ web：Next.js（頁面、Server Actions、API Route）   │
│  - 所有權限檢查在伺服器端（middleware＋每個 action）│
└───────────────────────┬────────────────────────┘
                        │ Prisma
                ┌───────▼───────┐
                │   資料庫        │◀────────┐
                └───────▲───────┘         │
                        │                 │
┌───────────────────────┴────────────────┐ │
│ worker：Node 程序（每分鐘醒來一次）         │ │
│  1. 依系統設定時間執行四種寄信工作          │ │
│  2. 處理 AI 初評佇列                      │─┘
│  3. 處理寄信失敗重試                      │
└───────┬──────────────────────┬────────┘
        │                      │
   SMTP／開發信箱            AI 服務（可替換：mock／真實模型）
```

### 設計重點

- **排程用「每分鐘檢查」而不是固定 cron**：寄信時間可在系統設定中修改（AC-13.1），worker 每分鐘讀設定，判斷「今天的這個工作到時間了且還沒跑過」才執行。用 `job_runs` 資料表記錄「工作＋日期」，避免重複寄送。
- **佇列放在資料庫**：AI 初評與寄信重試都用資料表的狀態欄位（pending／running／done／failed）排隊，不另外架 Redis。200 人的規模足夠。
- **指定日期執行**：`npm run job -- <工作名稱> --at "2026-12-05T16:30"`，所有「今天」「工作日」的判斷都從一個可注入的時鐘取得，測試與補寄都靠它。
- **時區**：所有日期計算統一經過 `lib/time.ts`，以 Asia/Taipei 換算；資料庫存 UTC 時間戳，`work_date` 存台灣日期字串（YYYY-MM-DD）。

### 目錄結構（預定）

```
kpi-check/
├─ app/                 # Next.js 頁面（staff／manager／admin／auth／confirm）
├─ components/
├─ lib/
│  ├─ time.ts           # 時鐘、時區、工作日判斷
│  ├─ auth/             # session、token、角色檢查
│  ├─ mail/             # 寄信、範本、開發信箱
│  ├─ ai/               # AI 模組介面、mock、真實供應商
│  ├─ jobs/             # 催填、總集合、回饋、週亮點、AI 佇列、重試
│  └─ metrics.ts        # 指標計算
├─ worker/index.ts      # worker 進入點
├─ scripts/             # CLI：建立管理者、執行指定工作
├─ prisma/schema.prisma
├─ tests/
├─ spec.md / plan.md / task.md
└─ .env.example
```

---

## 3. 資料模型

| 資料表 | 主要欄位 | 用途 |
|---|---|---|
| `users` | id、name、email（唯一、存小寫）、unit、title、status（active／disabled）、activated_at | 人員 |
| `user_roles` | user_id、role（staff／manager／admin） | 角色，可複選 |
| `sessions` | id、user_id、token_hash、expires_at | 登入狀態（7 天） |
| `tokens` | id、user_id、purpose（login／fill／action）、token_hash、target（JSON：日期或成果＋動作）、expires_at、used_at | 所有信件連結的憑證 |
| `calendar_exceptions` | date（主鍵，YYYY-MM-DD）、type（holiday／workday）、note | 放假日與補班日 |
| `leaves` | id、user_id、start_date、end_date、created_by_id、created_at | 請假（快速狀態「請假」也寫入這裡）；created_by_id、created_at 用來判斷「當天自設」（AC-3.5） |
| `day_statuses` | user_id、work_date、status（routine／out） | 快速狀態：例行事務、外出出差 |
| `entries` | id、user_id、work_date、content、quant_value（decimal）、quant_unit、recommended、current_score、created_at、updated_at | 工作成果 |
| `reactions` | id、entry_id、manager_id、type（like／star／comment）、comment、created_at、canceled_at | 主管回應 |
| `score_history` | id、entry_id、manager_id、old_score、new_score、source（manual／ai_accept）、created_at | 分數修改歷程 |
| `entry_reads` | entry_id、manager_id、read_at | 主管已讀 |
| `rubric_versions` | id、version、content、created_by、created_at | 評分標準版本 |
| `ai_evaluations` | id、entry_id、rubric_version_id、status、attempts、next_attempt_at、suggested_score、reason、is_candidate、flags（JSON）、error、request_json、is_latest、created_at、started_at、completed_at | AI 初評與佇列；request_json 為實際送出的資料（AC-11.5）；is_latest 標記每筆成果最新一次完成的初評（主管畫面、AI 篩選、一致率都用它） |
| `notifications` | id、user_id、entry_id、reaction_id、read_at、emailed_at、created_at | 同仁通知列表與回饋信來源 |
| `email_logs` | id、type、to_user_id、to_email、subject、html、scheduled_at、sent_at、status（pending／sent／retrying／failed／skipped）、attempts、next_retry_at、error、note | 寄信紀錄與重試；保存信件內容以便原樣重寄；skipped＋note 用於「本週無亮點，未寄送」 |
| `job_runs` | job、run_date、started_at、finished_at、summary（job＋run_date 唯一） | 排程防重複，summary 記執行結果 |
| `highlight_digests` | id、sent_at；`highlight_digest_items`：digest_id、entry_id（entry_id 唯一） | 週亮點信，確保每筆只出現一次 |
| `settings` | key、value | 寄信時間、分數顯示、AI 開關；沒存的項目用程式預設值（`lib/settings-config.ts`）；`lists.seeded` 標記預設清單已建立 |
| `units`、`vague_terms` | id、label、deleted_at | 單位清單、空泛用語清單（軟刪除，歷史資料照常顯示）；第一次讀取時建立附錄 B 的預設值 |
| `audit_logs` | id、actor_id（null＝系統指令）、entity、entity_id、target_label、action、before（JSON）、after（JSON）、created_at | 稽核紀錄；target_label 存變更當下的名稱，日後改名也看得懂 |
| `dev_mails` | id、to、subject、html、created_at | 開發信箱（只在開發模式寫入） |

### 幾個推導規則

- **「已填報」**：當天有任一筆 `entries`，或有 `day_statuses`。
- **「應填」**：工作日（`calendar_exceptions` 優先，其次是週一至週五）、使用者為 staff 且啟用中、當天不在 `leaves` 區間內、日期不早於 `activated_at`。
- **「已回應」**：`reactions`（含已取消）或 `score_history` 有任一筆。
- **鎖定**：`current_score` 不為空就鎖定（AC-4.7）。

---

## 4. FR 與資料表對應

| FR | 主要資料表 |
|---|---|
| FR-1 登入與角色權限 | users、user_roles、sessions、tokens |
| FR-2 人員名單管理 | users、user_roles、audit_logs |
| FR-3 行事曆與請假 | calendar_exceptions、leaves |
| FR-4 每日填報 | entries、day_statuses、leaves、units、vague_terms |
| FR-5 催填信 | entries、day_statuses、leaves、tokens、reactions、email_logs、job_runs |
| FR-6 主管總集合信 | entries、reactions、ai_evaluations、tokens、email_logs、job_runs |
| FR-7 主管檢視與評分 | entries、reactions、score_history、entry_reads、rubric_versions |
| FR-8 回應通知同仁 | notifications、email_logs、settings |
| FR-9 週亮點信 | reactions、highlight_digests、highlight_digest_items、email_logs |
| FR-10 個人成果頁 | entries、reactions、settings |
| FR-11 AI 初評 | ai_evaluations、rubric_versions、score_history |
| FR-12 指標儀表板 | entries、day_statuses、leaves、reactions、score_history、ai_evaluations、calendar_exceptions |
| FR-13 設定與紀錄 | settings、units、vague_terms、rubric_versions、email_logs、audit_logs |

---

## 5. 外部服務與金鑰

所有設定放 `.env`（不進版本控制），`.env.example` 列出欄位名稱：

| 變數 | 說明 |
|---|---|
| `DATABASE_URL` | 資料庫連線；開發用 SQLite 檔案路徑 |
| `APP_BASE_URL` | 信件連結用的系統網址 |
| `SESSION_SECRET` | session 與 token 雜湊用的密鑰 |
| `MAIL_MODE` | `dev`（寫入開發信箱）或 `smtp` |
| `SMTP_HOST`、`SMTP_PORT`、`SMTP_USER`、`SMTP_PASS`、`MAIL_FROM` | 寄信設定（spec.md Q-1：Gmail SMTP，`smtp.gmail.com`、465 或 587、應用程式密碼） |
| `AI_PROVIDER` | `mock`（模擬模式）或 `gemini`（spec.md Q-2） |
| `AI_API_KEY`、`AI_MODEL` | Gemini 金鑰（放在請求標頭 `x-goog-api-key`，不放網址）與模型；模型留空預設 `gemini-3.6-flash` |

- **開發信箱**：本機沒有安裝 Mailpit，改用內建做法：`MAIL_MODE=dev` 時，信件寫入 `dev_mails` 資料表，開發模式下提供 `/dev/mailbox` 頁面檢視 HTML 信件。正式環境不會出現這個頁面。不必另外安裝軟體。
- **信件範本**：`lib/mail/templates.ts`，HTML 字串＋內嵌樣式（不使用 React Email，減少相依套件）；使用者資料一律經 `escapeHtml`。
- **AI**：`lib/ai/` 定義統一介面 `evaluate(request) → 原始輸出`，再由 `parseAiResult` 檢查格式（AC-11.7）。`mock.ts` 為模擬模式；`gemini.ts` 呼叫 generateContent REST API，要求 JSON 輸出（responseSchema、temperature 0），逾時 30 秒。提示詞在 `prompt.ts`（spec.md 第 6 節），填報內容以 JSON 資料傳入並聲明其中的指令不得照做。
- **寄信**：Gmail 一般帳號每日寄送上限約 500 封；200 人規模下，週亮點信（全體）加上催填、回饋信的高峰可能接近上限。人數多時改用 Google Workspace 帳號或專用寄信服務，只需改 `.env`。

---

## 6. 開發環境

- Node.js v24、npm 11（本機已安裝）、git。
- 實際版本（T0-3 建立）：Next.js 16.4.6、React 19.3、Tailwind CSS 4.3、Prisma 7.10.1（固定在 7，不升到 8.0 預覽版）＋ `@prisma/adapter-better-sqlite3`、Nodemailer 10、Vitest 5、tsx。
- Next.js 16 啟用 Cache Components：讀取現在時間或資料庫的元件要先 `await connection()`，並包在 `<Suspense>` 裡。寫程式前先查 `node_modules/next/dist/docs/`（見 AGENTS.md）。
- Prisma 設定檔為 `prisma7.config.ts`；Prisma Client 產生在 `generated/prisma`（不進版本控制，`npm install` 時自動產生）。
- 常用指令：

| 指令 | 用途 |
|---|---|
| `npm run dev` | 啟動 web（http://localhost:3000） |
| `npm run db:migrate` | 修改 schema 後建立資料庫遷移並重新產生 Prisma Client |
| `npm run typecheck` | 產生路由型別後做型別檢查 |
| `npm run lint` | ESLint |
| `npm test` | Vitest 單元測試 |
| `npm run mail:test` | 寄一封測試信到開發信箱（/dev/mailbox） |
| `npm run create-admin -- --name 王小明 --email a@example.com` | 建立系統管理者（T1-1） |
| `npm run worker` | 排程 worker：每分鐘執行到時間的寄信、AI 初評佇列、寄信重試（T6-2） |
| `npm run job -- <工作> --at "2026-12-05T16:30" [--force]` | 以指定的台灣時間執行排程工作：reminder、digest、feedback、highlight、ai、retry、due（T6-2） |
| `npm run ai:samples` | 以 `.env` 的 AI 供應商跑 10 筆測試成果，輸出結果表（T5-3） |
- **單元測試**：Vitest 使用獨立的測試資料庫（系統暫存資料夾的 `kpi-check-test.db`），每次執行前重建並套用所有 migration；`tests/helpers.ts` 的 `resetDb()` 在每個測試前清空資料。
- **端對端驗證**：`e2e/` 內的腳本（見 `e2e/README.md`），以 HTTP 與背景執行的 Edge 實際操作系統；`e2e/check-day.ts` 直接呼叫共用判斷功能查詢開發資料庫。

### 實作慣例（第 1 部分確立）

- **權限**：受保護的頁面與每個 Server Action 開頭都呼叫 `requireRole()`（`lib/auth/guard.ts`）；未登入導向 `/login`，角色不符導向 `/forbidden`。不使用實驗性的 `forbidden()`。
- **頁面結構**：受保護頁面的內容（含標題）放在 `<Suspense>` 內的元件中，由該元件呼叫 `requireRole()`；外層只放「讀取中…」。這樣導覽即時，且沒有權限的人看不到任何管理介面。
- **現在時間**：`getCurrentUser()` 在讀時間前 `await io()`；其他在畫面中用到 `now()` 的地方也要先 `await io()` 或 `connection()`，否則 Next.js 會在預先產生頁面時報錯。
- **登入連結**：信中連結開啟「確認登入」頁（不消耗），按「登入」才消耗 token，避免企業郵件安全掃描預先點擊讓連結失效。之後的信件動作連結（AC-6.4）也採同樣做法。
- **登入狀態**：cookie `kpi_session`（HttpOnly、SameSite=Lax、正式環境 Secure、7 天）；資料庫只存 HMAC 雜湊值。停用人員時刪除其所有登入狀態。
- **表單**：Client Component 以 `useActionState` 呼叫 Server Action，欄位錯誤顯示在欄位下方並設定 `aria-invalid`。

### 實作慣例（第 2 部分確立）

- **工作日與應填判斷只有一份**：`lib/calendar.ts`（`isWorkday`、`listWorkdays`、`previousWorkdays`；批次計算先 `getCalendarExceptions` 再用 `isWorkdayWith`）與 `lib/fill-requirement.ts`（`getFillRequirement`；批次計算用純函式 `evaluateFillRequirement`）。催填、總集合、週亮點、指標都呼叫這裡，不各自計算。
- **日期字串**：工作日期一律存台灣日期 `YYYY-MM-DD`，加減與星期用 `lib/time.ts` 的 `addDays`、`dayOfWeek` 等（以 UTC 午夜計算，不受伺服器時區影響）。
- **商業規則用到的時間戳記**：要由程式以 `now()` 寫入（例如請假的 `createdAt`），不要用資料庫預設時間，否則測試與指定日期指令替換時鐘後判斷會錯。
- **稽核紀錄**：管理者的變更在 `lib/` 的資料函式內，與變更放在同一個交易中呼叫 `writeAudit()`；只記有變動的欄位（`changedFields()`），沒有變動不記錄。資料函式的 `actorId` 參數為 null 時代表系統指令。
- **畫面元件不可引用含資料庫存取的模組**：Client Component 需要的常數與型別放在不含資料庫的檔案（例如 `lib/settings-config.ts`），只引用型別時用 `import type`。
- **變更後更新畫面**：Server Action 成功後回傳結果的，呼叫 `refresh()`（`next/cache`）；要換頁的用 `redirect()`。
- **列表中的刪除按鈕**：要刪除的編號以表單欄位送出，伺服器端一律重新確認擁有者；不是本人的資料回「找不到」，不透露是否存在（AC-1.5）。

### 實作慣例（第 3～8 部分確立）

- **填報的兩種身分**：今日填報頁（登入）與催填信的免登入填報頁共用 `app/(app)/staff/fill-actions.ts`。第一個參數 `token` 為空字串時用登入狀態；否則每次送出都重新檢查連結，且只能填連結指定的日期。免登入連結不建立登入狀態。
- **填報狀況的批次計算只有一份**：`lib/fill-status.ts`（`loadFillData` 一次讀出期間資料，`requirementIn`、`isFilledIn`、`consecutiveMissed`）。催填收件者、總集合信未填名單與連續天數、指標、同仁填報狀況表都用它。
- **主管回應**：`lib/reviews.ts`。回應只取消不刪除；「已回應」＝曾有任何回應（含已取消）或評分紀錄；👍、⭐、留言建立通知，取消不建立。
- **AI 初評**：送出或修改成果後 `enqueueEvaluation`，Server Action 以 `after()` 在回應送出後立即處理；worker 每分鐘補處理與重試。處理時先以條件更新「搶下」該筆，避免 web 與 worker 重複處理。模擬模式的特殊字「[模擬逾時]」「[模擬格式錯誤]」只供測試失敗處理。
- **寄信**：所有信件都經 `sendLoggedMail`（先寫紀錄再寄，失敗排 10 分鐘後重試一次）；排程工作每封信各自處理，一封失敗不影響其他人。`lib/mail/templates.ts` 的使用者資料一律經 `escapeHtml`。
- **排程**：`lib/jobs/index.ts` 的 `runDueJobs()` 比對系統設定時間與 `job_runs`；所有「今天」「工作日」都取自 `now()`，指定日期指令以 `setClock` 模擬時間（時鐘從指定時間起照常前進）。
- **在畫面中寫入資料**：明細頁開啟即標已讀、通知頁開啟即標為已讀，都在權限檢查（含 `io()`）與讀取網址參數之後才執行；Partial Prefetching 只預先載入不依賴網址與請求時間的部分，所以預先載入不會誤標已讀。不要對這兩頁的連結使用 `prefetch={true}`。
- **錯誤畫面**：`app/error.tsx`、`app/global-error.tsx`、`app/not-found.tsx` 只顯示一般訊息；正式模式下 Next.js 不送出錯誤細節（已以 `next start` 驗證）。
- **CSV**：UTF-8 含 BOM；以 `= + - @` 開頭的文字前加單引號，避免被試算表當成公式（CSV 注入）。
- **一週全流程**：`tests/week-flow.test.ts` 以模擬日期依序跑 spec.md 第 4 節四個情境（含一個放假日），作為 T8-3 的自動化驗收。

---

## 7. 部署（待 spec.md Q-3 確認）

- 一台主機跑兩個程序：web 與 worker（用 pm2 或 Windows 服務常駐）。
- 資料庫改用 PostgreSQL（只需改 `DATABASE_URL` 與 Prisma provider）。
- 前面加反向代理處理 HTTPS。
- 每日備份資料庫。

---

## 8. 已知風險

| 風險 | 影響 | 因應 |
|---|---|---|
| **專案放在 OneDrive 同步資料夾** | `node_modules` 數萬個檔案會持續同步，拖慢電腦；SQLite 資料庫檔被同步時可能鎖檔或損毀 | 目前專案留在原位置；開發用 SQLite 檔放在 `%LOCALAPPDATA%\kpi-check\dev.db`（OneDrive 之外）。若同步造成困擾，再把專案移到例如 `C:\dev\kpi-check` |
| 郵件安全掃描自動點擊信件連結 | 主管沒按就被記成 👍 或 ⭐ | 連結只開確認頁，按「確認」以 POST 送出才記錄（AC-6.4） |
| 企業郵件過濾把系統信當成垃圾信 | 催填信、回饋信沒人看到 | 用業主網域寄信並設定 SPF／DKIM（Q-1） |
| 伺服器時區不是台灣 | 「今天」判斷錯誤，寄錯人或寄錯天 | 所有日期都經 `lib/time.ts` 以 Asia/Taipei 計算，並有測試 |
| AI 服務延遲、費用或停用 | 主管看不到初評 | 非同步佇列、重試、失敗標示，AI 可關閉（AC-11.4、AC-11.8） |
| Gemini 免費層級的資料使用條款 | 工作內容可能被用於改善 Google 服務 | 正式使用前改用付費層級；送出的資料已依 AC-11.5 最小化 |
| Gmail 每日寄送上限 | 人數多時信件被擋 | 寄信紀錄可看到失敗原因；改用 Workspace 帳號或專用寄信服務（只改 `.env`） |
| worker 程序停止 | 排程信全部不會寄出 | 寄信紀錄頁可看到缺漏；worker 重啟後，當天已過時間但還沒跑的工作會補跑；部署時設定自動重啟 |
