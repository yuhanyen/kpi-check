import nodemailer from "nodemailer";
import { prisma } from "@/lib/db";

export type MailMessage = {
  to: string;
  subject: string;
  html: string;
};

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`缺少 ${name} 設定，請參考 .env.example`);
  }
  return value;
}

/**
 * 寄出一封信。
 * - MAIL_MODE=dev：寫入開發信箱（/dev/mailbox），不寄到真實信箱。
 * - MAIL_MODE=smtp：透過 SMTP 寄出。
 * 寄信紀錄與失敗重試在 task.md T6-1 加上。
 */
export async function sendMail(message: MailMessage): Promise<void> {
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
    });
    await transporter.sendMail({ from: requireEnv("MAIL_FROM"), ...message });
    return;
  }

  throw new Error(`MAIL_MODE 設定錯誤：「${mode}」，只能是 dev 或 smtp`);
}
