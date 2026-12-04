/**
 * 設定密碼的一次性連結（FR-1）：第一次使用或忘記密碼時，以 Email 收取連結來設定密碼。
 * 平常以 Email 與密碼登入（lib/auth/password.ts），不寄信。
 * 這裡只處理 token 與寄信；cookie 與 session 在 lib/auth/session.ts。
 *
 * 設計：信中連結只開「設定密碼」頁，送出新密碼才消耗 token。
 * 原因：企業郵件安全掃描會自動開啟信中連結，若開啟即消耗，本人點擊時連結已失效。
 */
import { C, col, data, db, deleteWhere } from "@/lib/db";
import { TokenPurpose, UserStatus } from "@/lib/enums";
import { writeAudit } from "@/lib/audit";
import type { AuthTokenDoc } from "@/lib/models";
import { setPassword, validatePassword } from "@/lib/auth/password";
import { generateToken, hashToken } from "@/lib/auth/token";
import { sendLoggedMail } from "@/lib/mail/send";
import { appUrl, loginLinkMail } from "@/lib/mail/templates";
import { findUserByEmail, getUser, isValidEmail, normalizeEmail, userLabel, type UserDoc } from "@/lib/users";
import { now } from "@/lib/time";

export const LOGIN_TOKEN_MINUTES = 15;

/** 不論 Email 是否存在都顯示這句，避免洩漏名單（AC-1.2） */
export const LOGIN_LINK_SENT_MESSAGE = "若此 Email 已註冊，將收到設定密碼的連結，請到信箱查看。";

async function issueAndSend(user: { id: number; name: string; email: string }): Promise<void> {
  const token = generateToken();
  const record: AuthTokenDoc = {
    userId: user.id,
    purpose: TokenPurpose.login,
    target: null,
    expiresAt: new Date(now().getTime() + LOGIN_TOKEN_MINUTES * 60 * 1000),
    usedAt: null,
    createdAt: now(),
  };
  await col(C.authTokens).doc(hashToken(token)).create(record);
  const url = appUrl(`/auth/verify?token=${encodeURIComponent(token)}`);
  await sendLoggedMail({ type: "login", toUserId: user.id, message: loginLinkMail({ to: user.email, name: user.name, url }) });
}

export type RequestLinkResult = { ok: true } | { ok: false; error: string };

/** 申請設定密碼的連結（AC-1.2）。只有啟用中的人員會收到信。 */
export async function requestLoginLink(rawEmail: string): Promise<RequestLinkResult> {
  const email = normalizeEmail(rawEmail);
  if (!email) return { ok: false, error: "請輸入 Email" };
  if (!isValidEmail(email)) return { ok: false, error: "Email 格式不正確" };

  const user = await findUserByEmail(email);
  if (user && user.status === UserStatus.active) {
    await issueAndSend(user);
  }
  return { ok: true };
}

export type LoginTokenStatus = "valid" | "expired" | "used" | "invalid";

const tokenRef = (token: string) => col(C.authTokens).doc(hashToken(token));

async function findLoginToken(token: string): Promise<{ record: AuthTokenDoc; user: UserDoc } | null> {
  if (!token || token.length > 100) return null;
  const record = data<AuthTokenDoc>(await tokenRef(token).get());
  if (!record || record.purpose !== TokenPurpose.login) return null;
  const user = await getUser(record.userId);
  return user ? { record, user } : null;
}

/** 檢查連結狀態，不消耗 token（設定密碼頁用）。 */
export async function inspectLoginToken(token: string): Promise<LoginTokenStatus> {
  const found = await findLoginToken(token);
  if (!found || found.user.status !== UserStatus.active) return "invalid";
  if (found.record.usedAt) return "used";
  if (found.record.expiresAt <= now()) return "expired";
  return "valid";
}

export type SetPasswordResult =
  | { ok: true; userId: number }
  /** error 是密碼不合規定的說明；沒有 error 表示連結已失效 */
  | { ok: false; error?: string };

/**
 * 用連結設定新密碼（AC-1.2、AC-1.7）。密碼不合規定時不消耗連結，可以重填。
 * 成功後刪除這位人員原有的所有登入狀態（忘記密碼通常代表密碼可能外流），由呼叫端建立新的登入狀態。
 */
export async function setPasswordWithToken(token: string, password: string): Promise<SetPasswordResult> {
  const error = validatePassword(password);
  if (error) return { ok: false, error };
  const userId = await consumeLoginToken(token);
  if (!userId) return { ok: false };
  await setPassword(userId, password);
  await deleteWhere(col(C.sessions).where("userId", "==", userId));
  return { ok: true, userId };
}

/**
 * 系統管理員直接替人員設定（或重設）密碼（AC-2.10）。
 * - 對象包含經營者（使用者決定，Q-33）；每次設定都有稽核紀錄可查。
 * - 成功後解除鎖定，並登出這位人員在所有裝置的登入狀態（替自己設定時保留，免得當場被登出）。
 * - 稽核紀錄只記「設定了密碼」，不記密碼內容。
 */
export async function adminSetPassword(actorId: number, userId: number, password: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const error = validatePassword(password);
  if (error) return { ok: false, error };
  const user = await getUser(userId);
  if (!user) return { ok: false, error: "找不到這位人員" };

  await setPassword(userId, password);
  if (actorId !== userId) await deleteWhere(col(C.sessions).where("userId", "==", userId));
  await writeAudit(null, { actorId, entity: "user", entityId: userId, targetLabel: userLabel(user), action: "set_password" });
  return { ok: true };
}

/**
 * 消耗連結的 token（AC-1.2：只能使用一次）。
 * 在交易中確認「尚未使用且未過期」再標記，併發點擊時只有一次會成功。
 * 成功回傳 userId，失敗回傳 null。
 */
export async function consumeLoginToken(token: string): Promise<number | null> {
  const found = await findLoginToken(token);
  if (!found || found.user.status !== UserStatus.active) return null;

  return db().runTransaction(async (tx) => {
    const current = now();
    const record = data<AuthTokenDoc>(await tx.get(tokenRef(token)));
    if (!record || record.usedAt || record.expiresAt <= current) return null;
    tx.update(tokenRef(token), { usedAt: current });
    return record.userId;
  });
}

/**
 * 用失效的連結重新寄送（AC-1.3）。
 * 只要連結確實是寄給某位啟用中人員的，就寄一封新的給同一個 Email。
 */
export async function resendFromToken(token: string): Promise<void> {
  const found = await findLoginToken(token);
  if (found && found.user.status === UserStatus.active) {
    await issueAndSend(found.user);
  }
}
