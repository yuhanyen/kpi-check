/**
 * Email 一次性連結登入（FR-1）。
 * 這裡只處理 token 與寄信；cookie 與 session 在 lib/auth/session.ts。
 *
 * 設計：信中連結只開「確認登入」頁，按下按鈕才消耗 token。
 * 原因：企業郵件安全掃描會自動開啟信中連結，若開啟即消耗，本人點擊時連結已失效。
 */
import { TokenPurpose, UserStatus } from "@/generated/prisma/enums";
import { prisma } from "@/lib/db";
import { generateToken, hashToken } from "@/lib/auth/token";
import { sendLoggedMail } from "@/lib/mail/send";
import { appUrl, loginLinkMail } from "@/lib/mail/templates";
import { isValidEmail, normalizeEmail } from "@/lib/users";
import { now } from "@/lib/time";

export const LOGIN_TOKEN_MINUTES = 15;

/** 不論 Email 是否存在都顯示這句，避免洩漏名單（AC-1.2） */
export const LOGIN_LINK_SENT_MESSAGE = "若此 Email 已註冊，將收到登入連結，請到信箱查看。";

async function issueAndSend(user: { id: number; name: string; email: string }): Promise<void> {
  const token = generateToken();
  await prisma.authToken.create({
    data: {
      userId: user.id,
      purpose: TokenPurpose.login,
      tokenHash: hashToken(token),
      expiresAt: new Date(now().getTime() + LOGIN_TOKEN_MINUTES * 60 * 1000),
    },
  });
  const url = appUrl(`/auth/verify?token=${encodeURIComponent(token)}`);
  await sendLoggedMail({ type: "login", toUserId: user.id, message: loginLinkMail({ to: user.email, name: user.name, url }) });
}

export type RequestLinkResult = { ok: true } | { ok: false; error: string };

/** 申請登入連結（AC-1.1、AC-1.2）。只有啟用中的人員會收到信。 */
export async function requestLoginLink(rawEmail: string): Promise<RequestLinkResult> {
  const email = normalizeEmail(rawEmail);
  if (!email) return { ok: false, error: "請輸入 Email" };
  if (!isValidEmail(email)) return { ok: false, error: "Email 格式不正確" };

  const user = await prisma.user.findUnique({ where: { email } });
  if (user && user.status === UserStatus.active) {
    await issueAndSend(user);
  }
  return { ok: true };
}

export type LoginTokenStatus = "valid" | "expired" | "used" | "invalid";

async function findLoginToken(token: string) {
  if (!token) return null;
  const record = await prisma.authToken.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { user: true },
  });
  return record && record.purpose === TokenPurpose.login ? record : null;
}

/** 檢查登入連結狀態，不消耗 token（確認登入頁用）。 */
export async function inspectLoginToken(token: string): Promise<LoginTokenStatus> {
  const record = await findLoginToken(token);
  if (!record || record.user.status !== UserStatus.active) return "invalid";
  if (record.usedAt) return "used";
  if (record.expiresAt <= now()) return "expired";
  return "valid";
}

/**
 * 消耗登入 token（AC-1.1：只能使用一次）。
 * 以「usedAt 為空且未過期」為條件更新，併發點擊時只有一次會成功。
 * 成功回傳 userId，失敗回傳 null。
 */
export async function consumeLoginToken(token: string): Promise<number | null> {
  const record = await findLoginToken(token);
  if (!record || record.user.status !== UserStatus.active) return null;

  const current = now();
  const { count } = await prisma.authToken.updateMany({
    where: { id: record.id, usedAt: null, expiresAt: { gt: current } },
    data: { usedAt: current },
  });
  return count === 1 ? record.userId : null;
}

/**
 * 用失效的連結重新寄送（AC-1.3）。
 * 只要連結確實是寄給某位啟用中人員的，就寄一封新的給同一個 Email。
 */
export async function resendFromToken(token: string): Promise<void> {
  const record = await findLoginToken(token);
  if (record && record.user.status === UserStatus.active) {
    await issueAndSend(record.user);
  }
}
