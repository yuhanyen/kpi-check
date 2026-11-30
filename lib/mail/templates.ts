/**
 * 信件範本。信件用內嵌樣式、不依賴 JavaScript（spec.md 第 7 節：Outlook 與 Gmail 都要正常顯示）。
 * 所有放進 HTML 的使用者資料都要經過 escapeHtml。
 */
import type { MailMessage } from "@/lib/mail/send";

const SYSTEM_NAME = "每日工作成果填報系統";

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function appUrl(path: string): string {
  const base = (process.env.APP_BASE_URL ?? "http://localhost:3000").replace(/\/+$/, "");
  return `${base}${path}`;
}

function button(href: string, label: string): string {
  return `<a href="${escapeHtml(href)}" style="display:inline-block;padding:12px 24px;background:#1d4ed8;color:#ffffff;text-decoration:none;border-radius:6px;font-weight:bold;">${escapeHtml(label)}</a>`;
}

function layout(title: string, body: string): string {
  return `<!DOCTYPE html>
<html lang="zh-Hant-TW">
<head><meta charset="utf-8"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;padding:24px;background:#f4f4f5;font-family:'Microsoft JhengHei','PingFang TC','Noto Sans TC',sans-serif;color:#18181b;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:8px;">
<tr><td style="padding:24px 28px;font-size:16px;line-height:1.7;">
${body}
<p style="margin-top:32px;font-size:13px;color:#71717a;">本信由${SYSTEM_NAME}自動寄出，請勿直接回覆。</p>
</td></tr></table>
</td></tr></table>
</body>
</html>`;
}

/** 登入信（AC-1.1） */
export function loginLinkMail(params: { to: string; name: string; url: string }): MailMessage {
  const subject = `【${SYSTEM_NAME}】登入連結`;
  return {
    to: params.to,
    subject,
    html: layout(
      subject,
      `<p>${escapeHtml(params.name)} 您好：</p>
<p>請按下方按鈕登入系統。</p>
<p>${button(params.url, "登入系統")}</p>
<p style="font-size:14px;color:#52525b;">此連結 15 分鐘內有效，只能使用一次。若不是您本人要求登入，請忽略此信。</p>`,
    ),
  };
}

/** 歡迎信（AC-2.2） */
export function welcomeMail(params: { to: string; name: string }): MailMessage {
  const subject = `【${SYSTEM_NAME}】歡迎使用`;
  const loginUrl = appUrl("/login");
  return {
    to: params.to,
    subject,
    html: layout(
      subject,
      `<p>${escapeHtml(params.name)} 您好：</p>
<p>您的帳號已建立。系統網址：<a href="${escapeHtml(loginUrl)}">${escapeHtml(loginUrl)}</a></p>
<p><strong>如何登入</strong>：開啟系統網址，輸入您的 Email（${escapeHtml(params.to)}），系統會寄一封登入連結給您，點信中的按鈕即可登入，不需要密碼。</p>
<p>${button(loginUrl, "前往系統")}</p>`,
    ),
  };
}
