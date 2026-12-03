/**
 * Firestore 連線與共用工具（plan.md 第 3 節）。
 * - 設定 FIRESTORE_EMULATOR_HOST 時連到本機模擬器（開發、測試），不需金鑰。
 * - 正式環境以 FIREBASE_SERVICE_ACCOUNT_JSON（服務帳戶金鑰 JSON）連線；金鑰只放 .env。
 * 所有存取都在伺服器端以 Admin SDK 進行，瀏覽器不直接連 Firestore（firestore.rules 全部拒絕）。
 */
import { cert, getApps, initializeApp, type App } from "firebase-admin/app";
import { getFirestore, Timestamp, type DocumentSnapshot, type Firestore, type Query, type Transaction } from "firebase-admin/firestore";

export { FieldValue, Timestamp } from "firebase-admin/firestore";
export type { Transaction } from "firebase-admin/firestore";

/** 集合名稱 */
export const C = {
  users: "users",
  userEmails: "userEmails",
  sessions: "sessions",
  passwords: "passwords",
  authTokens: "authTokens",
  calendar: "calendarExceptions",
  leaves: "leaves",
  settings: "settings",
  departments: "departments",
  units: "units",
  titles: "titles",
  vagueTerms: "vagueTerms",
  auditLogs: "auditLogs",
  days: "days",
  entries: "entries",
  reactions: "reactions",
  scoreHistory: "scoreHistory",
  notifications: "notifications",
  rubricVersions: "rubricVersions",
  aiEvaluations: "aiEvaluations",
  emailLogs: "emailLogs",
  jobRuns: "jobRuns",
  highlightDigests: "highlightDigests",
  devMails: "devMails",
  counters: "counters",
} as const;

const globalForDb = globalThis as unknown as { firestore?: Firestore };

function createApp(): App {
  const existing = getApps()[0];
  if (existing) return existing;
  const projectId = process.env.FIREBASE_PROJECT_ID;
  if (!projectId) throw new Error("缺少 FIREBASE_PROJECT_ID 設定，請參考 .env.example");
  if (process.env.FIRESTORE_EMULATOR_HOST) {
    // 本機沒有 Google Cloud 的中繼資料伺服器，關掉自動偵測，避免每次啟動都等待逾時
    process.env.METADATA_SERVER_DETECTION ??= "none";
    return initializeApp({ projectId });
  }
  const json = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!json) throw new Error("缺少 FIREBASE_SERVICE_ACCOUNT_JSON 設定（或以 FIRESTORE_EMULATOR_HOST 連到模擬器），請參考 .env.example");
  return initializeApp({ projectId, credential: cert(JSON.parse(json)) });
}

/** 全系統共用一個 Firestore 連線（開發模式熱更新時沿用）。 */
export function db(): Firestore {
  if (!globalForDb.firestore) {
    const firestore = getFirestore(createApp());
    firestore.settings({ ignoreUndefinedProperties: true });
    globalForDb.firestore = firestore;
  }
  return globalForDb.firestore;
}

export const col = (name: string) => db().collection(name);

/** 關閉連線（指令程式結束前呼叫，讓程序能正常結束）。 */
export async function closeDb(): Promise<void> {
  if (globalForDb.firestore) {
    await globalForDb.firestore.terminate();
    globalForDb.firestore = undefined;
  }
}

// ───── 型別轉換 ─────

/** Firestore 的 Timestamp 一律轉成 Date（含巢狀物件與陣列）。 */
function revive(value: unknown): unknown {
  if (value instanceof Timestamp) return value.toDate();
  if (Array.isArray(value)) return value.map(revive);
  if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, revive(v)]));
  }
  return value;
}

/** 讀出文件資料（Timestamp → Date）；文件不存在時回傳 null。 */
export function data<T>(snap: DocumentSnapshot): T | null {
  if (!snap.exists) return null;
  return revive(snap.data()) as T;
}

/** 查詢結果轉成資料陣列。 */
export function rows<T>(snaps: { docs: DocumentSnapshot[] }): T[] {
  return snaps.docs.map((snap) => revive(snap.data()) as T);
}

// ───── 編號 ─────

/**
 * 依序編號（人員、成果、請假、清單項目：網址與表單中以數字表示）。
 * Firestore 交易必須「先讀後寫」，所以要在交易中所有讀取之後、任何寫入之前呼叫。
 */
export async function allocateIds(tx: Transaction, names: string[]): Promise<number[]> {
  const refs = names.map((name) => col(C.counters).doc(name));
  const snaps = await tx.getAll(...refs);
  const next = new Map<string, number>();
  const ids = names.map((name, i) => {
    const current = next.get(name) ?? ((snaps[i].data()?.value as number | undefined) ?? 0);
    next.set(name, current + 1);
    return current + 1;
  });
  for (const [name, value] of next) tx.set(col(C.counters).doc(name), { value });
  return ids;
}

let sequence = 0;
/**
 * 依建立順序遞增的排序鍵（稽核紀錄、寄信紀錄、通知等不需要數字編號的資料）。
 * 以實際時間加上程序內流水號組成，測試替換時鐘時也能維持先後順序。
 */
export function sortKey(): string {
  sequence = (sequence + 1) % 1_000_000;
  return `${String(Date.now()).padStart(15, "0")}${String(sequence).padStart(6, "0")}${Math.random().toString(36).slice(2, 6)}`;
}

/** 文件已存在（create() 撞到同一個 id）。 */
export function isAlreadyExists(error: unknown): boolean {
  return (error as { code?: number })?.code === 6;
}

/** 一次取回多筆文件（依 id），回傳 Map。 */
export async function getMany<T>(name: string, ids: (string | number)[]): Promise<Map<string, T>> {
  const unique = [...new Set(ids.map(String))];
  const result = new Map<string, T>();
  for (let i = 0; i < unique.length; i += 300) {
    const refs = unique.slice(i, i + 300).map((id) => col(name).doc(id));
    if (refs.length === 0) continue;
    for (const snap of await db().getAll(...refs)) {
      const value = data<T>(snap);
      if (value) result.set(snap.id, value);
    }
  }
  return result;
}

/** 刪除查詢到的所有文件（分批）。 */
export async function deleteWhere(query: Query): Promise<number> {
  const snaps = await query.get();
  for (let i = 0; i < snaps.docs.length; i += 400) {
    const batch = db().batch();
    for (const doc of snaps.docs.slice(i, i + 400)) batch.delete(doc.ref);
    await batch.commit();
  }
  return snaps.size;
}
