// 以「不執行 JavaScript 的瀏覽器」方式操作頁面：讀取表單隱藏欄位後以 multipart POST 送出。
// 開發伺服器網址；3000 埠被占用時可改用環境變數 E2E_BASE，例如 http://localhost:3100
export const BASE = process.env.E2E_BASE ?? "http://localhost:3000";

/**
 * 送出請求；若沿用的連線剛好已被開發伺服器關閉（閒置後 ECONNRESET），重送一次。
 * 這種錯誤發生在請求送達伺服器之前，重送不會造成重複處理。
 */
async function fetchWithRetry(url, init) {
  try {
    return await fetch(url, init);
  } catch (error) {
    if (error?.cause?.code !== "ECONNRESET") throw error;
    await new Promise((r) => setTimeout(r, 300));
    return fetch(url, init);
  }
}

export class Client {
  constructor(name) {
    this.name = name;
    this.cookies = new Map();
  }
  cookieHeader() {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
  }
  absorb(res) {
    for (const line of res.headers.getSetCookie()) {
      const [pair, ...attrs] = line.split(";");
      const idx = pair.indexOf("=");
      const key = pair.slice(0, idx).trim();
      const value = pair.slice(idx + 1).trim();
      const expires = attrs.find((a) => a.trim().toLowerCase().startsWith("expires="));
      const expired = expires && new Date(expires.split("=")[1]) < new Date();
      if (!value || expired) this.cookies.delete(key);
      else this.cookies.set(key, value);
      this.lastSetCookie = line;
    }
  }
  async get(path) {
    const res = await fetchWithRetry(BASE + path, { headers: { cookie: this.cookieHeader() }, redirect: "manual" });
    this.absorb(res);
    const html = await res.text();
    return { status: res.status, location: res.headers.get("location"), html };
  }
  async post(path, fields) {
    const form = new FormData();
    for (const [k, v] of fields) form.append(k, v);
    const res = await fetchWithRetry(BASE + path, {
      method: "POST",
      // 瀏覽器送出表單時會帶 Origin，Next.js 用它防止跨站請求偽造
      headers: { cookie: this.cookieHeader(), origin: BASE },
      body: form,
      redirect: "manual",
    });
    this.absorb(res);
    const html = await res.text();
    return { status: res.status, location: res.headers.get("location"), html };
  }
}

function unescape(s) {
  return s.replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
}

/** 取出第 n 個 <form> 的所有 hidden 欄位 */
export function hiddenFields(html, n = 0) {
  const forms = [...html.matchAll(/<form\b[^>]*>([\s\S]*?)<\/form>/g)];
  if (!forms[n]) throw new Error(`找不到第 ${n} 個表單`);
  const fields = [];
  for (const m of forms[n][1].matchAll(/<input\b[^>]*type="hidden"[^>]*>/g)) {
    const name = m[0].match(/name="([^"]*)"/)?.[1];
    const value = m[0].match(/value="([^"]*)"/)?.[1] ?? "";
    if (name) fields.push([unescape(name), unescape(value)]);
  }
  return fields;
}

export function formCount(html) {
  return [...html.matchAll(/<form\b/g)].length;
}

/** 頁面導向目標：HTTP 3xx 的 Location，或串流中的 meta refresh / NEXT_REDIRECT */
export function redirectTarget(res) {
  if (res.status >= 300 && res.status < 400) return res.location;
  const meta = res.html.match(/http-equiv="refresh" content="\d+;url=([^"]+)"/);
  if (meta) return unescape(meta[1]);
  const flight = res.html.match(/NEXT_REDIRECT;(?:replace|push);([^;]+);/);
  if (flight) return flight[1];
  return null;
}

/** 畫面上看得到的文字（去掉 head、script、React 文字分隔註解） */
export function text(html) {
  return html
    .replace(/<head>[\s\S]*?<\/head>/, "")
    .replace(/<script[\s\S]*?<\/script>/g, "")
    .replace(/<!-- -->/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ");
}

/** 伺服器回傳的表單結果（useActionState 的 state，在 React payload 中） */
export function actionState(html) {
  return html.replace(/\\"/g, '"');
}

let failures = 0;
export function check(label, ok, detail = "") {
  console.log(`${ok ? "✅" : "❌"} ${label}${!ok && detail ? `\n     → ${detail}` : ""}`);
  if (!ok) failures++;
}
export function summary() {
  console.log(failures ? `\n共 ${failures} 項失敗` : "\n全部通過");
  process.exitCode = failures ? 1 : 0;
}

// ───── 各部分共用的操作 ─────

const mailboxReader = new Client("mailbox");

/** 等開發伺服器啟動 */
export async function waitForServer() {
  for (let i = 0; i < 60; i++) {
    try { await mailboxReader.get("/login"); return; } catch { await new Promise((r) => setTimeout(r, 1000)); }
  }
  throw new Error("開發伺服器沒有回應");
}

/** 頁面上同時含所有指定文字的第一個表單的 hidden 欄位 */
export function formWith(html, ...markers) {
  const forms = [...html.matchAll(/<form\b[^>]*>[\s\S]*?<\/form>/g)].map((m) => m[0]);
  const index = forms.findIndex((f) => markers.every((marker) => f.includes(marker)));
  if (index < 0) throw new Error(`找不到含「${markers.join("、")}」的表單`);
  return hiddenFields(html, index);
}

/** 表單輸入欄位目前的值 */
export function inputValue(html, name) {
  const tag = html.match(new RegExp(`<input[^>]*name="${name}"[^>]*>`))?.[0];
  return tag?.match(/value="([^"]*)"/)?.[1] ?? null;
}

/** 選取中的 radio 值 */
export function checkedRadio(html, name) {
  const tags = [...html.matchAll(new RegExp(`<input[^>]*type="radio"[^>]*name="${name}"[^>]*>`, "g"))].map((m) => m[0]);
  return tags.find((tag) => /\schecked(=""|\s|>)/.test(tag))?.match(/value="([^"]*)"/)?.[1] ?? null;
}

/** 開發信箱中寄給某人的信（新的在前） */
export async function mailsTo(email) {
  const { html } = await mailboxReader.get("/dev/mailbox");
  return html
    .split("<li")
    .slice(1)
    .map((chunk) => chunk.replace(/<!-- -->/g, ""))
    .filter((chunk) => chunk.includes(`收件者：${email}`));
}

export async function latestLoginToken(email) {
  const [latest] = await mailsTo(email);
  return latest?.match(/\/auth\/verify\?token=([A-Za-z0-9_-]+)/)?.[1] ?? null;
}

/** 申請設定密碼的連結（第一次使用或忘記密碼） */
export async function requestLink(client, email) {
  const page = await client.get("/login/password");
  return client.post("/login/password", [...hiddenFields(page.html), ["email", email]]);
}

/** 端對端測試中所有人員共用的密碼 */
export const E2E_PASSWORD = "e2e-password-123";

/** 在登入頁送出 Email 與密碼 */
export async function passwordLogin(client, email, password = E2E_PASSWORD) {
  const page = await client.get("/login");
  return client.post("/login", [...hiddenFields(page.html), ["email", email], ["password", password]]);
}

/** 用信中連結設定密碼（成功時同時登入） */
export async function setPasswordWith(client, token, password = E2E_PASSWORD, confirm = password) {
  const verify = await client.get(`/auth/verify?token=${token}`);
  return client.post(`/auth/verify?token=${token}`, [...hiddenFields(verify.html), ["password", password], ["confirm", confirm]]);
}

/**
 * 以 Email 登入，回傳已登入的 Client。
 * 先試密碼登入；還沒設定過密碼的人員改走「收信設定密碼」，設定完成即登入。
 */
export async function loginAs(email) {
  const client = new Client(email);
  let res = await passwordLogin(client, email);
  if (res.status !== 303) {
    await requestLink(client, email);
    res = await setPasswordWith(client, await latestLoginToken(email));
  }
  return { client, res };
}

/** 人員名單中某姓名的編號 */
export async function userIdByName(admin, name) {
  const { html } = await admin.get("/admin/users");
  const row = html.split("<tr").slice(1).find((r) => r.match(/<td[^>]*>([^<]*)<\/td>/)?.[1] === name);
  return row?.match(/\/admin\/users\/(\d+)/)?.[1];
}

/** 由管理員新增人員（已存在則略過），回傳編號 */
export async function ensureUser(admin, { name, email, roles }) {
  const existing = await userIdByName(admin, name);
  if (existing) return existing;
  const page = await admin.get("/admin/users/new");
  await admin.post("/admin/users/new", [
    ...formWith(page.html, 'name="email"'), ["name", name], ["email", email], ...roles.map((r) => ["roles", r]),
  ]);
  return userIdByName(admin, name);
}

// ───── 台灣日期（YYYY-MM-DD） ─────

export function taipeiToday() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei" }).format(new Date());
}
export function addDays(date, days) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
export function dow(date) {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}
/** from 當天或之後第一個星期 weekday（0 = 週日） */
export function nextDow(from, weekday) {
  let d = from;
  while (dow(d) !== weekday) d = addDays(d, 1);
  return d;
}
/** 顯示用，例如 2026/12/02（三） */
export function dateLabel(date) {
  return `${date.replaceAll("-", "/")}（${"日一二三四五六"[dow(date)]}）`;
}

/**
 * 以指定的台灣時間執行排程工作（npm run job），回傳指令輸出。
 * env 可暫時覆寫環境變數，例如 { MAIL_MODE: "smtp", SMTP_HOST: "127.0.0.1" } 製造寄送失敗。
 */
export async function runJob(job, at, { force = false, env = {} } = {}) {
  const { execSync } = await import("node:child_process");
  return execSync(`npx tsx scripts/job.ts ${job} --at "${at}"${force ? " --force" : ""}`, {
    encoding: "utf8",
    env: { ...process.env, ...env },
  });
}

/** 唯讀查詢開發資料庫（e2e/check-db.ts）。 */
export async function checkDb(...args) {
  const { execSync } = await import("node:child_process");
  const out = execSync(`npx tsx e2e/check-db.ts ${args.map((a) => `"${a}"`).join(" ")}`, { encoding: "utf8" });
  return JSON.parse(out.trim().split("\n").at(-1));
}

/** 頁面上含某段文字的成果編號（data-entry-id） */
export function entryIdByContent(html, content) {
  const chunk = html.split('data-entry-id="').slice(1).find((c) => c.split(/<\/(?:li|article|tr)>/)[0].includes(content));
  return chunk ? Number(chunk.match(/^(\d+)/)[1]) : null;
}

/** 信件中某筆成果之後的第 n 個確認連結 token（0＝👍、1＝⭐） */
export function confirmTokenAfter(mailHtml, content, n = 0) {
  const index = mailHtml.indexOf(content);
  if (index < 0) return null;
  return [...mailHtml.slice(index).matchAll(/\/confirm\?token=([A-Za-z0-9_-]+)/g)][n]?.[1] ?? null;
}

/** 呼叫共用判斷功能（e2e/check-day.ts），查詢開發資料庫。每個參數是「日期」或「日期,Email」。 */
export async function checkDays(...queries) {
  const { execSync } = await import("node:child_process");
  // Windows 需透過 shell 執行 npx；參數加引號，避免逗號被當成分隔符號
  const out = execSync(`npx tsx e2e/check-day.ts ${queries.map((q) => `"${q}"`).join(" ")}`, { encoding: "utf8" });
  return JSON.parse(out.trim().split("\n").at(-1));
}
