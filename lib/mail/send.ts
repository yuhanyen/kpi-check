/**
 * 寄信（FR-13、AC-5.5、AC-13.7）。
 * - deliverMail：實際寄出一封信（dev 寫入開發信箱；smtp 透過 SMTP）。
 * - sendLoggedMail：系統的所有信件都用這個：先寫入寄信紀錄再寄出；失敗時記下原因，10 分鐘後重試一次。
 * - processMailRetries：worker 每分鐘呼叫，處理到期的重試；重試仍失敗就標示「失敗」。
 * 每封信各自處理，一封失敗不影響其他人的信。
 */
import nodemailer from "nodemailer";
import { EmailStatus } from "@/generated/prisma/enums";
import { prisma } from "@/lib/db";
import { now } from "@/lib/time";

export type MailMessage = {
  to: string;
  subject: string;
  html: string;
};

export type MailType = "login" | "welcome" | "reminder" | "digest" | "feedback" | "highlight";

export const MAIL_TYPE_LABELS: Record<MailType, string> = {
  login: "登入信",
  welcome: "歡迎信",
  reminder: "催填信",
  digest: "主管總集合信",
  feedback: "回饋信",
  highlight: "週亮點信",
};

/** 第一次失敗後幾分鐘重試（AC-5.5） */
export const MAIL_RETRY_MINUTES = 10;

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`缺少 ${name} 設定，請參考 .env.example`);
  }
  return value;
}

type Transport = (message: MailMessage) => Promise<void>;
let transportOverride: Transport | null = null;

/** 只給測試使用：替換寄信方式（例如模擬寄送失敗）。傳 null 還原。 */
export function setMailTransportForTest(transport: Transport | null): void {
  transportOverride = transport;
}

/** 實際寄出一封信，失敗時拋出錯誤。 */
export async function deliverMail(message: MailMessage): Promise<void> {
  if (transportOverride) return transportOverride(message);

  const mode = process.env.MAIL_MODE ?? "dev";
  if (mode === "dev") {
    await prisma.devMail.create({ data: message });
    return;
  }

  if (mode === "smtp") {
    const port = Number(process.env.SMTP_PORT ?? "587");
    const transporter = nodemailer.createTransport({
      host: requireEnv("SMTP_HOST"),
      port,
      secure: port === 465,
      auth: process.env.SMTP_USER
        ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS ?? "" }
        : undefined,
      connectionTimeout: 15_000,
      greetingTimeout: 15_000,
    });
    await transporter.sendMail({ from: requireEnv("MAIL_FROM"), ...message });
    return;
  }

  throw new Error(`MAIL_MODE 設定錯誤：「${mode}」，只能是 dev 或 smtp`);
}

/** 舊名稱，保留給測試寄信指令使用（不寫寄信紀錄）。 */
export const sendMail = deliverMail;

function errorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/\s+/g, " ").slice(0, 300);
}

/**
 * 寫入寄信紀錄並寄出。寄送失敗不拋出錯誤，回傳 false（已排定重試）。
 * scheduledAt 為排程預定時間；未指定時以現在時間計。
 */
export async function sendLoggedMail(params: {
  type: MailType;
  toUserId?: number | null;
  message: MailMessage;
  scheduledAt?: Date;
}): Promise<boolean> {
  const createdAt = now();
  const log = await prisma.emailLog.create({
    data: {
      type: params.type,
      toUserId: params.toUserId ?? null,
      toEmail: params.message.to,
      subject: params.message.subject,
      html: params.message.html,
      scheduledAt: params.scheduledAt ?? createdAt,
      status: EmailStatus.pending,
      createdAt,
    },
  });
  return attempt(log.id, params.message, 0);
}

async function attempt(logId: number, message: MailMessage, previousAttempts: number): Promise<boolean> {
  const attempts = previousAttempts + 1;
  try {
    await deliverMail(message);
    await prisma.emailLog.update({
      where: { id: logId },
      data: { status: EmailStatus.sent, sentAt: now(), attempts, nextRetryAt: null },
    });
    return true;
  } catch (error) {
    const failedAt = now();
    const retry = attempts < 2;
    await prisma.emailLog.update({
      where: { id: logId },
      data: retry
        ? {
            status: EmailStatus.retrying,
            attempts,
            error: errorMessage(error),
            nextRetryAt: new Date(failedAt.getTime() + MAIL_RETRY_MINUTES * 60_000),
          }
        : { status: EmailStatus.failed, attempts, error: errorMessage(error), nextRetryAt: null },
    });
    if (process.env.NODE_ENV !== "test") console.error(`寄信失敗（紀錄 ${logId}）：${errorMessage(error)}`);
    return false;
  }
}

/** 處理到期的重試（worker 每分鐘呼叫）。回傳處理筆數。 */
export async function processMailRetries(): Promise<number> {
  const due = await prisma.emailLog.findMany({
    where: { status: EmailStatus.retrying, nextRetryAt: { lte: now() } },
    orderBy: { id: "asc" },
  });
  for (const log of due) {
    // 以條件更新搶下這筆，避免重複寄送
    const { count } = await prisma.emailLog.updateMany({
      where: { id: log.id, status: EmailStatus.retrying },
      data: { status: EmailStatus.pending },
    });
    if (count === 0) continue;
    await attempt(log.id, { to: log.toEmail, subject: log.subject, html: log.html }, log.attempts);
  }
  return due.length;
}

/** 記一筆「未寄送」的紀錄（例如本週無亮點，AC-9.3）。 */
export async function logSkippedMail(type: MailType, note: string, scheduledAt?: Date): Promise<void> {
  const createdAt = now();
  await prisma.emailLog.create({
    data: {
      type,
      toEmail: "",
      subject: "",
      html: "",
      scheduledAt: scheduledAt ?? createdAt,
      status: EmailStatus.skipped,
      note,
      createdAt,
    },
  });
}
