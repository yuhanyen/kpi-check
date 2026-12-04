/**
 * 密碼登入（FR-1）。
 * - 密碼以 scrypt 加鹽雜湊後存在 passwords/{userId}，不放在人員資料裡，避免隨人員資料被帶到畫面。
 * - 同一帳號連續輸入錯誤 MAX_FAILED_ATTEMPTS 次，鎖定 LOCK_MINUTES 分鐘。
 * - 不論 Email 不存在、帳號停用、尚未設定密碼、密碼錯誤或鎖定中，都回傳同一句錯誤，避免洩漏名單。
 */
import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { C, col, data, db } from "@/lib/db";
import { UserStatus } from "@/lib/enums";
import type { PasswordDoc } from "@/lib/models";
import { findUserByEmail, normalizeEmail } from "@/lib/users";
import { now } from "@/lib/time";

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;
export const MAX_FAILED_ATTEMPTS = 5;
export const LOCK_MINUTES = 15;

export const LOGIN_FAILED_MESSAGE = `Email 或密碼不正確。連續輸入錯誤 ${MAX_FAILED_ATTEMPTS} 次會暫時鎖定 ${LOCK_MINUTES} 分鐘；忘記密碼可以重新設定。`;

// ───── 雜湊 ─────

/** scrypt 參數：N = 2^15、r = 8、p = 1（約需 32MB 記憶體）。參數寫進雜湊字串，日後調整不影響舊密碼。 */
const LOG_N = 15;
const R = 8;
const P = 1;
const KEY_LENGTH = 32;

function derive(password: string, salt: Buffer, logN: number, r: number, p: number, length: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password.normalize("NFKC"), salt, length, { N: 2 ** logN, r, p, maxmem: 256 * 2 ** logN * r }, (error, key) =>
      error ? reject(error) : resolve(key),
    );
  });
}

/** 產生雜湊字串：scrypt$logN$r$p$salt$hash（salt、hash 為 base64url）。 */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, LOG_N, R, P, KEY_LENGTH);
  return ["scrypt", LOG_N, R, P, salt.toString("base64url"), key.toString("base64url")].join("$");
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, logN, r, p, salt, hash] = stored.split("$");
  if (scheme !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "base64url");
  const actual = await derive(password, Buffer.from(salt, "base64url"), Number(logN), Number(r), Number(p), expected.length);
  return timingSafeEqual(actual, expected);
}

let dummyHash: Promise<string> | undefined;
/** 帳號不存在時也算一次雜湊，讓回應時間與密碼錯誤時相近。 */
function dummy(): Promise<string> {
  dummyHash ??= hashPassword(randomBytes(16).toString("hex"));
  return dummyHash;
}

// ───── 設定密碼 ─────

/** 密碼規則；合格回傳 null。 */
export function validatePassword(password: string): string | null {
  if (!password) return "請輸入密碼";
  if (password.length < PASSWORD_MIN_LENGTH) return `密碼至少要 ${PASSWORD_MIN_LENGTH} 個字元`;
  if (password.length > PASSWORD_MAX_LENGTH) return `密碼不可超過 ${PASSWORD_MAX_LENGTH} 個字元`;
  return null;
}

const passwordRef = (userId: number) => col(C.passwords).doc(String(userId));

/** 設定（或重設）密碼，同時解除鎖定。呼叫端要先用 validatePassword 檢查。 */
export async function setPassword(userId: number, password: string): Promise<void> {
  const record: PasswordDoc = { userId, hash: await hashPassword(password), failedCount: 0, lockedUntil: null, updatedAt: now() };
  await passwordRef(userId).set(record);
}

/** 這位人員是否已經有密碼（還沒設定過的人無法以密碼登入）。 */
export async function hasPassword(userId: number): Promise<boolean> {
  return (await passwordRef(userId).get()).exists;
}

// ───── 登入 ─────

export type PasswordLoginResult = { ok: true; userId: number } | { ok: false; error: string };

/** 以 Email 與密碼登入（AC-1.1）。成功回傳人員編號；登入狀態由呼叫端建立。 */
export async function loginWithPassword(rawEmail: string, password: string): Promise<PasswordLoginResult> {
  const email = normalizeEmail(rawEmail);
  if (!email) return { ok: false, error: "請輸入 Email" };
  if (!password) return { ok: false, error: "請輸入密碼" };
  const failed = { ok: false as const, error: LOGIN_FAILED_MESSAGE };
  if (password.length > PASSWORD_MAX_LENGTH) return failed;

  const user = await findUserByEmail(email);
  const active = user && user.status === UserStatus.active ? user : null;
  const record = active ? data<PasswordDoc>(await passwordRef(active.id).get()) : null;

  const matches = await verifyPassword(password, record?.hash ?? (await dummy()));
  if (!active || !record) return failed;
  // 鎖定期間一律失敗（即使密碼正確），也不再累計次數
  if (record.lockedUntil && record.lockedUntil > now()) return failed;

  if (!matches) {
    await db().runTransaction(async (tx) => {
      const current = data<PasswordDoc>(await tx.get(passwordRef(active.id)));
      if (!current) return;
      const failedCount = current.failedCount + 1;
      if (failedCount >= MAX_FAILED_ATTEMPTS) {
        tx.update(passwordRef(active.id), { failedCount: 0, lockedUntil: new Date(now().getTime() + LOCK_MINUTES * 60 * 1000) });
      } else {
        tx.update(passwordRef(active.id), { failedCount });
      }
    });
    return failed;
  }

  if (record.failedCount > 0 || record.lockedUntil) {
    await passwordRef(active.id).update({ failedCount: 0, lockedUntil: null });
  }
  return { ok: true, userId: active.id };
}
