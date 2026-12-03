# plan.md｜每日工作成果填報系統（kpi-check）

> 對應規格：spec.md v0.4｜日期：2026-12-02｜狀態：使用者已確認採用方案 A（2026-11-24）；寄信用 Gmail SMTP、AI 用 Google Gemini（2026-11-30）；**資料庫改為 Google Cloud Firestore（使用者 2026-12-02 決定，Firebase 專案 kpi-check-1bb3f）**
> 資料庫變更：原本的 Prisma＋SQLite／PostgreSQL 已移除。第 3 節為 Firestore 的資料結構；第 1 節保留當初的方案比較作為紀錄。
> 本文件寫「怎麼做」。功能與驗收條件以 spec.md 為準；技術決定改變時只改本文件。

---

## 1. 技術方案比較

| 項目 | 方案 A：Next.js 全端（推薦） | 方案 B：Django |
|---|---|---|
| 語言 | TypeScript | Python |
| 介面 | Next.js App Router（React）＋ Tailwind CSS | Django 範本＋HTMX |
| 資料庫 | Prisma ORM；開發用 SQLite，正式環境 PostgreSQL（2026-12-02 改為 Firestore，見第 3 節） | Django ORM；同左 |
| 排程 | 獨立 worker 程序，每分鐘檢查一次 | Django 管理指令＋APScheduler |
| 寄信 | Nodemailer；信件範本為 HTML 字串＋內嵌樣式 | Django 內建寄信 |
| 登入 | 自行實作密碼（scrypt 雜湊）、設定密碼的一次性連結與 session | 內建 auth，另加一次性連結 |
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
                        │ Firebase Admin SDK（只在伺服器端）
                ┌───────▼───────┐
                │   Firestore    │◀────────┐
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

- **排程用「每分鐘檢查」而不是固定 cron**：寄信時間可在系統設定中修改（AC-13.1），worker 每分鐘讀設定，判斷「今天的這個工作到時間了且還沒跑過」才執行。用 `jobRuns/{工作}_{日期}` 文件記錄（以 create() 建立，已存在就失敗），避免重複寄送。
- **佇列放在資料庫**：AI 初評與寄信重試都用文件的狀態欄位（pending／running／done／failed）排隊，不另外架 Redis。200 人的規模足夠。
- **指定日期執行**：`npm run job -- <工作名稱> --at "2026-12-05T16:30"`，所有「今天」「工作日」的判斷都從一個可注入的時鐘取得，測試與補寄都靠它。
- **時區**：所有日期計算統一經過 `lib/time.ts`，以 Asia/Taipei 換算；資料庫存時間戳（Firestore Timestamp），`workDate` 存台灣日期字串（YYYY-MM-DD）。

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
├─ scripts/             # CLI：建立管理員、執行指定工作、啟動與清空模擬器
├─ lib/db.ts、lib/models.ts、lib/enums.ts  # Firestore 連線、各集合的文件格式、列舉值
├─ firebase.json、firestore.rules、firestore.indexes.json
├─ tests/
├─ spec.md / plan.md / task.md
└─ .env.example
```

---

## 3. 資料模型（Firestore）

所有資料都由伺服器端以 Firebase Admin SDK 存取；`firestore.rules` 拒絕瀏覽器直接讀寫。各集合的文件格式定義在 `lib/models.ts`。
日期時間存 Firestore Timestamp（讀出時轉成 Date），工作日期、請假日期存台灣日期字串 YYYY-MM-DD。

| 集合（文件 id） | 主要欄位 | 用途 |
|---|---|---|
| `users/{id}` | id、name、email（存小寫）、unit、title、status（active／disabled）、roles（陣列）、activatedAt | 人員；角色直接存在文件中 |
| `userEmails/{email}` | userId | Email 唯一（不分大小寫）：建立與改 Email 時在交易中檢查這份文件 |
| `sessions/{token 雜湊}` | userId、expiresAt | 登入狀態（7 天） |
| `authTokens/{token 雜湊}` | userId、purpose（login／fill／action）、target（JSON）、expiresAt、usedAt | 所有信件連結的憑證；資料庫只有雜湊值 |
| `calendarExceptions/{日期}` | date、type（holiday／workday）、note | 放假日與補班日 |
| `leaves/{id}` | id、userId、startDate、endDate、createdById、createdAt | 請假（快速狀態「請假」也寫入這裡）；createdById、createdAt 判斷「當天自設」（AC-3.5） |
| `days/{userId}_{日期}` | userId、workDate、entryCount、status（routine／out／null） | 某人某天的填報摘要：成果筆數與快速狀態。與成果、快速狀態在同一個交易中更新；填報率、催填收件者、連續未填天數都讀它 |
| `entries/{id}` | id、userId、workDate、content、quantValue、quantUnit、recommended、currentScore、createdAt、updatedAt；衍生欄位見下 | 工作成果 |
| `reactions/{排序鍵}` | entryId、entryUserId、managerId、type（like／star／comment）、comment、viaEmail、createdAt、canceledAt | 主管回應（取消只填 canceledAt） |
| `scoreHistory/{排序鍵}` | entryId、managerId、oldScore、newScore、source（manual／ai_accept）、createdAt | 分數修改歷程 |
| `notifications/{排序鍵}` | userId、entryId、reactionId、active、readAt、emailedAt | 同仁通知列表與回饋信來源；回應取消後 active＝false |
| `rubricVersions/{版本號}` | version、content（JSON）、createdById、createdAt | 評分標準版本；版本號即文件 id |
| `aiEvaluations/{排序鍵}` | entryId、rubricVersion、status、attempts、nextAttemptAt、suggestedScore、reason、isCandidate、flags、error、requestJson、isLatest | AI 初評與佇列；requestJson 為實際送出的資料（AC-11.5） |
| `emailLogs/{排序鍵}` | type、toUserId、toEmail、subject、html、scheduledAt、sentAt、status（pending／sent／retrying／failed／skipped）、attempts、nextRetryAt、error、note | 寄信紀錄與重試；保存信件內容以便原樣重寄 |
| `jobRuns/{工作}_{日期}` | job、runDate、startedAt、finishedAt、summary | 排程防重複（create() 已存在就失敗） |
| `highlightDigests/{排序鍵}` | runDate、sentAt、entryIds | 週亮點信；收錄的成果另在 entries.highlightDigestId 標記，確保每筆只出現一次 |
| `settings/{key}` | value | 寄信時間、分數顯示、AI 開關；沒存的項目用程式預設值（`lib/settings-config.ts`）；`lists.seeded` 標記預設清單已建立 |
| `units/{id}`、`vagueTerms/{id}` | id、label、deletedAt | 單位清單、空泛用語清單（軟刪除） |
| `auditLogs/{排序鍵}` | actorId（null＝系統指令）、entity、entityId、targetLabel、action、before、after、createdAt | 稽核紀錄 |
| `devMails/{排序鍵}` | to、subject、html、createdAt | 開發信箱（只在 MAIL_MODE=dev 寫入） |
| `counters/{集合}` | value | 人員、成果、請假、清單項目的流水編號（網址與表單中以數字表示） |

**編號與排序**：人員、成果、請假、清單項目用 `counters` 在交易中取得流水號（`allocateIds`）；其他資料用「實際時間＋流水號」組成的排序鍵當文件 id（`sortKey`），依 id 排序即為建立順序。

**成果上的衍生欄位**（`lib/models.ts` 的 EntryDoc）：Firestore 沒有關聯查詢，所以把畫面與查詢常用的結果直接存在成果文件上，並與回應、評分、AI 初評在同一個交易中更新——
`responded`、`firstResponseAt`（是否／何時第一次被回應）、`likeManagerIds`（目前按 👍 的主管）、`starred`、`readBy`（開過明細的主管）、`aiStatus`、`ai`（最新一次完成的初評）、`aiFlags`、`aiCandidate`、`highlightDigestId`。

**查詢與索引**：複合索引列在 `firestore.indexes.json`（成果依人員＋日期、依送出時間分頁、依回應狀態分頁；填報摘要依人員＋日期；寄信紀錄依類型分頁）。總覽頁先用最能縮小範圍的條件取出一批再於記憶體中篩選與分頁；完全沒有篩選時才直接依送出時間分頁查詢。正式環境部署前要執行 `firebase deploy --only firestore:rules,firestore:indexes`。

### 幾個推導規則

- **「已填報」**：`days` 摘要的 entryCount > 0，或有 status（例行事務、外出出差）。
- **「應填」**：工作日（`calendarExceptions` 優先，其次是週一至週五）、使用者為 staff 且啟用中、當天不在 `leaves` 區間內、日期不早於 `activatedAt`。
- **「已回應」**：成果的 `responded` 為 true（曾有任何回應，含已取消，或評分紀錄）。
- **鎖定**：`currentScore` 不為空就鎖定（AC-4.7）。

---

## 4. FR 與資料對應

| FR | 主要集合 |
|---|---|
| FR-1 登入與角色權限 | users、userEmails、sessions、authTokens |
| FR-2 人員名單管理 | users、userEmails、auditLogs |
| FR-3 行事曆與請假 | calendarExceptions、leaves |
| FR-4 每日填報 | entries、days、leaves、units、vagueTerms |
| FR-5 催填信 | days、leaves、authTokens、reactions、emailLogs、jobRuns |
| FR-6 主管總集合信 | entries、days、authTokens、emailLogs、jobRuns |
| FR-7 主管檢視與評分 | entries、reactions、scoreHistory、rubricVersions |
| FR-8 回應通知同仁 | notifications、emailLogs、settings |
| FR-9 週亮點信 | entries、highlightDigests、emailLogs |
| FR-10 個人成果頁 | entries、reactions、settings |
| FR-11 AI 初評 | aiEvaluations、entries、rubricVersions、scoreHistory |
| FR-12 指標儀表板 | entries、days、leaves、calendarExceptions |
| FR-13 設定與紀錄 | settings、units、vagueTerms、rubricVersions、emailLogs、auditLogs |

---

## 5. 外部服務與金鑰

所有設定放 `.env`（不進版本控制），`.env.example` 列出欄位名稱：

| 變數 | 說明 |
|---|---|
| `FIREBASE_PROJECT_ID` | Firebase 專案代號；開發用 `demo-kpi-check`（`demo-` 開頭只會連模擬器），正式為 `kpi-check-1bb3f` |
| `FIRESTORE_EMULATOR_HOST` | 只在開發與測試設定（`127.0.0.1:8085`），連本機模擬器；正式環境不可設定 |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | 只在正式環境設定：服務帳戶金鑰 JSON（一行）；等同資料庫完整權限，不可外流 |
| `APP_BASE_URL` | 信件連結用的系統網址 |
| `SESSION_SECRET` | session 與 token 雜湊用的密鑰 |
| `MAIL_MODE` | `dev`（寫入開發信箱）或 `smtp` |
| `SMTP_HOST`、`SMTP_PORT`、`SMTP_USER`、`SMTP_PASS`、`MAIL_FROM` | 寄信設定（spec.md Q-1：Gmail SMTP，`smtp.gmail.com`、465 或 587、應用程式密碼） |
| `AI_PROVIDER` | `mock`（模擬模式）或 `gemini`（spec.md Q-2） |
| `AI_API_KEY`、`AI_MODEL` | Gemini 金鑰（放在請求標頭 `x-goog-api-key`，不放網址）與模型；模型留空預設 `gemini-3.6-flash` |

- **開發信箱**：本機沒有安裝 Mailpit，改用內建做法：`MAIL_MODE=dev` 時，信件寫入 `devMails` 集合，開發模式下提供 `/dev/mailbox` 頁面檢視 HTML 信件。正式環境不會出現這個頁面。不必另外安裝軟體。
- **信件範本**：`lib/mail/templates.ts`，HTML 字串＋內嵌樣式（不使用 React Email，減少相依套件）；使用者資料一律經 `escapeHtml`。
- **AI**：`lib/ai/` 定義統一介面 `evaluate(request) → 原始輸出`，再由 `parseAiResult` 檢查格式（AC-11.7）。`mock.ts` 為模擬模式；`gemini.ts` 呼叫 generateContent REST API，要求 JSON 輸出（responseSchema、temperature 0），逾時 30 秒。提示詞在 `prompt.ts`（spec.md 第 6 節），填報內容以 JSON 資料傳入並聲明其中的指令不得照做。
- **寄信**：Gmail 一般帳號每日寄送上限約 500 封；200 人規模下，週亮點信（全體）加上催填、回饋信的高峰可能接近上限。人數多時改用 Google Workspace 帳號或專用寄信服務，只需改 `.env`。

---

## 6. 開發環境

- Node.js v24、npm 11（本機已安裝）、git。
- 實際版本：Next.js 16.4.6、React 19.3、Tailwind CSS 4.3、firebase-admin 14.5、Nodemailer 10、Vitest 5、tsx。本機 Firestore 模擬器需要 Firebase CLI 與 Java 21 以上。
- Next.js 16 啟用 Cache Components：讀取現在時間或資料庫的元件要先 `await connection()`，並包在 `<Suspense>` 裡。寫程式前先查 `node_modules/next/dist/docs/`（見 AGENTS.md）。
- Firestore 連線在 `lib/db.ts`；各集合的文件格式在 `lib/models.ts`，列舉值在 `lib/enums.ts`。模擬器設定在 `firebase.json`（127.0.0.1:8085，不開 UI）。
- 常用指令：

| 指令 | 用途 |
|---|---|
| `npm run dev` | 啟動 web（http://localhost:3000） |
| `npm run emulators` | 啟動本機 Firestore 模擬器；資料存在 `%LOCALAPPDATA%\kpi-check\firestore-data`，結束時自動匯出、下次啟動匯入 |
| `npm run db:reset` | 清空模擬器中 `.env` 指定專案的資料（只對模擬器有效） |
| `npm run typecheck` | 產生路由型別後做型別檢查 |
| `npm run lint` | ESLint |
| `npm test` | Vitest 單元測試 |
| `npm run mail:test` | 寄一封測試信到開發信箱（/dev/mailbox） |
| `npm run create-admin -- --name 王小明 --email a@example.com` | 建立系統管理員（T1-1） |
| `npm run worker` | 排程 worker：每分鐘執行到時間的寄信、AI 初評佇列、寄信重試（T6-2） |
| `npm run job -- <工作> --at "2026-12-05T16:30" [--force]` | 以指定的台灣時間執行排程工作：reminder、digest、feedback、highlight、ai、retry、due（T6-2） |
| `npm run ai:samples` | 以 `.env` 的 AI 供應商跑 10 筆測試成果，輸出結果表（T5-3） |
- **單元測試**：Vitest 使用模擬器中獨立的專案 `demo-kpi-check-test`（與開發用的 `demo-kpi-check` 分開，強制 `AI_PROVIDER=mock`、`MAIL_MODE=dev`）；模擬器沒開時 `tests/global-setup.ts` 會自動啟動、測試後關閉。`tests/helpers.ts` 的 `resetDb()` 在每個測試前清空測試專案。
- **端對端驗證**：`e2e/` 內的腳本（見 `e2e/README.md`），以 HTTP 與背景執行的 Edge 實際操作系統；`e2e/check-day.ts`、`e2e/check-db.ts` 直接查詢資料庫。可用環境變數 `FIREBASE_PROJECT_ID` 指定另一個模擬器專案，避免清掉開發資料。

### 實作慣例（第 1 部分確立）

- **權限**：受保護的頁面與每個 Server Action 開頭都呼叫 `requireRole()`（`lib/auth/guard.ts`）；未登入導向 `/login`，角色不符導向 `/forbidden`。不使用實驗性的 `forbidden()`。
- **頁面結構**：受保護頁面的內容（含標題）放在 `<Suspense>` 內的元件中，由該元件呼叫 `requireRole()`；外層只放「讀取中…」。這樣導覽即時，且沒有權限的人看不到任何管理介面。
- **現在時間**：`getCurrentUser()` 在讀時間前 `await io()`；其他在畫面中用到 `now()` 的地方也要先 `await io()` 或 `connection()`，否則 Next.js 會在預先產生頁面時報錯。
- **密碼登入**：平常以 Email 與密碼登入，不寄信。密碼以 Node 內建的 scrypt 加鹽雜湊，存在 `passwords/{userId}`（不放在人員資料裡）；同一帳號連續錯誤 5 次鎖定 15 分鐘；各種失敗原因顯示同一句錯誤（`lib/auth/password.ts`）。
- **設定密碼連結**：第一次使用或忘記密碼時寄出。信中連結開啟「設定密碼」頁（不消耗），送出新密碼才消耗 token，避免企業郵件安全掃描預先點擊讓連結失效；設定完成即登入，並讓該帳號原有的登入狀態失效。之後的信件動作連結（AC-6.4）也採同樣做法。
- **登入狀態**：cookie `kpi_session`（HttpOnly、SameSite=Lax、正式環境 Secure、7 天）；資料庫只存 HMAC 雜湊值。停用人員時刪除其所有登入狀態。
- **表單**：Client Component 以 `useActionState` 呼叫 Server Action，欄位錯誤顯示在欄位下方並設定 `aria-invalid`。

### 實作慣例（第 2 部分確立）

- **工作日與應填判斷只有一份**：`lib/calendar.ts`（`isWorkday`、`listWorkdays`、`previousWorkdays`；批次計算先 `getCalendarExceptions` 再用 `isWorkdayWith`）與 `lib/fill-requirement.ts`（`getFillRequirement`；批次計算用純函式 `evaluateFillRequirement`）。催填、總集合、週亮點、指標都呼叫這裡，不各自計算。
- **日期字串**：工作日期一律存台灣日期 `YYYY-MM-DD`，加減與星期用 `lib/time.ts` 的 `addDays`、`dayOfWeek` 等（以 UTC 午夜計算，不受伺服器時區影響）。
- **商業規則用到的時間戳記**：要由程式以 `now()` 寫入（例如請假的 `createdAt`），不要用資料庫預設時間，否則測試與指定日期指令替換時鐘後判斷會錯。
- **稽核紀錄**：管理員的變更在 `lib/` 的資料函式內，與變更放在同一個交易中呼叫 `writeAudit()`；只記有變動的欄位（`changedFields()`），沒有變動不記錄。資料函式的 `actorId` 參數為 null 時代表系統指令。
- **畫面元件不可引用含資料庫存取的模組**：Client Component 需要的常數與型別放在不含資料庫的檔案（例如 `lib/settings-config.ts`），只引用型別時用 `import type`。
- **變更後更新畫面**：Server Action 成功後回傳結果的，呼叫 `refresh()`（`next/cache`）；要換頁的用 `redirect()`。
- **列表中的刪除按鈕**：要刪除的編號以表單欄位送出，伺服器端一律重新確認擁有者；不是本人的資料回「找不到」，不透露是否存在（AC-1.5）。

### 實作慣例（第 3～8 部分確立）

- **填報的兩種身分**：今日填報頁（登入）與催填信的免登入填報頁共用 `app/(app)/staff/fill-actions.ts`。第一個參數 `token` 為空字串時用登入狀態；否則每次送出都重新檢查連結，且只能填連結指定的日期。免登入連結不建立登入狀態。
- **填報狀況的批次計算只有一份**：`lib/fill-status.ts`（`loadFillData` 一次讀出期間資料，`requirementIn`、`isFilledIn`、`consecutiveMissed`）。催填收件者、總集合信未填名單與連續天數、指標、同仁填報狀況表都用它。
- **主管回應**：`lib/reviews.ts`。回應只取消不刪除；「已回應」＝曾有任何回應（含已取消）或評分紀錄；👍、⭐、留言建立通知，取消不建立。
- **AI 初評**：送出或修改成果後 `enqueueEvaluation`，Server Action 以 `after()` 在回應送出後立即處理；worker 每分鐘補處理與重試。處理時先在交易中「搶下」該筆，避免 web 與 worker 重複處理。模擬模式的特殊字「[模擬逾時]」「[模擬格式錯誤]」只供測試失敗處理。
- **寄信**：所有信件都經 `sendLoggedMail`（先寫紀錄再寄，失敗排 10 分鐘後重試一次）；排程工作每封信各自處理，一封失敗不影響其他人。`lib/mail/templates.ts` 的使用者資料一律經 `escapeHtml`。
- **排程**：`lib/jobs/index.ts` 的 `runDueJobs()` 比對系統設定時間與 `jobRuns`；所有「今天」「工作日」都取自 `now()`，指定日期指令以 `setClock` 模擬時間（時鐘從指定時間起照常前進）。
- **在畫面中寫入資料**：明細頁開啟即標已讀、通知頁開啟即標為已讀，都在權限檢查（含 `io()`）與讀取網址參數之後才執行；Partial Prefetching 只預先載入不依賴網址與請求時間的部分，所以預先載入不會誤標已讀。不要對這兩頁的連結使用 `prefetch={true}`。
- **錯誤畫面**：`app/error.tsx`、`app/global-error.tsx`、`app/not-found.tsx` 只顯示一般訊息；正式模式下 Next.js 不送出錯誤細節（已以 `next start` 驗證）。
- **CSV**：UTF-8 含 BOM；以 `= + - @` 開頭的文字前加單引號，避免被試算表當成公式（CSV 注入）。
- **一週全流程**：`tests/week-flow.test.ts` 以模擬日期依序跑 spec.md 第 4 節四個情境（含一個放假日），作為 T8-3 的自動化驗收。

---

## 7. 部署（待 spec.md Q-3 確認）

- 一台主機（或雲端服務）跑兩個程序：web 與 worker（常駐並自動重啟）；主機選擇待 Q-3。
- 資料庫：Firebase 專案 `kpi-check-1bb3f` 的 Firestore（原生模式，建議地區 asia-east1 台灣）。部署前執行 `firebase deploy --only firestore:rules,firestore:indexes --project kpi-check-1bb3f`，建立安全規則（瀏覽器一律不能直接讀寫）與複合索引。
- 主機設定 `FIREBASE_PROJECT_ID`、`FIREBASE_SERVICE_ACCOUNT_JSON`，不設定 `FIRESTORE_EMULATOR_HOST`。
- 前面加反向代理或使用主機提供的 HTTPS。
- 備份：啟用 Firestore 的時間點復原（PITR）或排程匯出到 Cloud Storage。

---

## 8. 已知風險

| 風險 | 影響 | 因應 |
|---|---|---|
| **專案放在 OneDrive 同步資料夾** | `node_modules` 數萬個檔案會持續同步，拖慢電腦 | 目前專案留在原位置；模擬器資料放在 `%LOCALAPPDATA%\kpi-check\firestore-data`（OneDrive 之外）。若同步造成困擾，再把專案移到例如 `C:\dev\kpi-check` |
| Firestore 依讀取筆數計費、查詢能力有限 | 指標、總集合信等批次計算讀取量大；複雜篩選需要索引 | 以 `days` 摘要與成果上的衍生欄位減少讀取；連續未填天數只為需要的人讀取較長歷史；複合索引列在 `firestore.indexes.json`；200 人規模下費用很低 |
| 衍生欄位與原始資料不一致 | 例如成果上的 `responded`、`likeManagerIds` 與回應紀錄不符 | 衍生欄位一律與原始資料在同一個交易中更新，相關邏輯集中在 `lib/reviews.ts`、`lib/entries.ts`、`lib/ai/queue.ts` |
| 郵件安全掃描自動點擊信件連結 | 主管沒按就被記成 👍 或 ⭐ | 連結只開確認頁，按「確認」以 POST 送出才記錄（AC-6.4） |
| 企業郵件過濾把系統信當成垃圾信 | 催填信、回饋信沒人看到 | 用業主網域寄信並設定 SPF／DKIM（Q-1） |
| 伺服器時區不是台灣 | 「今天」判斷錯誤，寄錯人或寄錯天 | 所有日期都經 `lib/time.ts` 以 Asia/Taipei 計算，並有測試 |
| AI 服務延遲、費用或停用 | 主管看不到初評 | 非同步佇列、重試、失敗標示，AI 可關閉（AC-11.4、AC-11.8） |
| Gemini 免費層級的資料使用條款 | 工作內容可能被用於改善 Google 服務 | 正式使用前改用付費層級；送出的資料已依 AC-11.5 最小化 |
| Gmail 每日寄送上限 | 人數多時信件被擋 | 寄信紀錄可看到失敗原因；改用 Workspace 帳號或專用寄信服務（只改 `.env`） |
| worker 程序停止 | 排程信全部不會寄出 | 寄信紀錄頁可看到缺漏；worker 重啟後，當天已過時間但還沒跑的工作會補跑；部署時設定自動重啟 |
