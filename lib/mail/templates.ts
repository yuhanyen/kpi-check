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

/** 設定密碼信：第一次使用或忘記密碼（AC-1.2） */
export function loginLinkMail(params: { to: string; name: string; url: string }): MailMessage {
  const subject = `【${SYSTEM_NAME}】設定密碼`;
  return {
    to: params.to,
    subject,
    html: layout(
      subject,
      `<p>${escapeHtml(params.name)} 您好：</p>
<p>請按下方按鈕設定您的登入密碼。設定完成後，之後直接用 Email 與密碼登入即可，不會再收到這封信。</p>
<p>${button(params.url, "設定密碼")}</p>
<p style="font-size:14px;color:#52525b;">此連結 15 分鐘內有效，只能使用一次。若不是您本人要求，請忽略此信，您的密碼不會改變。</p>`,
    ),
  };
}

function smallButton(href: string, label: string): string {
  return `<a href="${escapeHtml(href)}" style="display:inline-block;padding:8px 14px;margin:2px 6px 2px 0;border:1px solid #1d4ed8;color:#1d4ed8;text-decoration:none;border-radius:6px;font-size:14px;">${escapeHtml(label)}</a>`;
}

function formatQuantText(value: number | null, unit: string | null): string {
  if (value === null || unit === null) return "";
  return `${Math.round(value * 10_000) / 10_000} ${unit}`;
}

/** 一筆成果的內容：工作內容＋量化（使用者資料都經過 escapeHtml）。 */
function entryText(entry: { content: string; quantValue: number | null; quantUnit: string | null }): string {
  const quant = formatQuantText(entry.quantValue, entry.quantUnit);
  return `${escapeHtml(entry.content)}${quant ? `<span style="color:#1d4ed8;">（${escapeHtml(quant)}）</span>` : ""}`;
}

function heading(text: string): string {
  return `<h2 style="font-size:18px;margin:28px 0 8px;border-bottom:1px solid #e4e4e7;padding-bottom:4px;">${escapeHtml(text)}</h2>`;
}

/** 催填信（FR-5）。三項好消息都是 0 時不顯示該區塊（AC-5.4）。 */
export function reminderMail(params: {
  to: string;
  name: string;
  dateLabel: string;
  fillUrl: string;
  goodNews: { likes: number; stars: number; comments: number };
}): MailMessage {
  const subject = `【${SYSTEM_NAME}】提醒您填寫今日工作成果`;
  const { likes, stars, comments } = params.goodNews;
  const news = [
    likes > 0 ? `${likes} 筆成果被主管按讚 👍` : "",
    stars > 0 ? `${stars} 筆被選為亮點 ⭐` : "",
    comments > 0 ? `${comments} 筆收到主管留言` : "",
  ].filter(Boolean);
  const newsBlock =
    news.length > 0
      ? `<div style="margin:20px 0;padding:14px 18px;background:#fefce8;border-radius:6px;">
<p style="margin:0 0 6px;font-weight:bold;">近期好消息</p>
<p style="margin:0;">你過去 7 天有${news.map(escapeHtml).join("、")}。</p>
</div>`
      : "";
  return {
    to: params.to,
    subject,
    html: layout(
      subject,
      `<p>${escapeHtml(params.name)} 您好：</p>
<p>您今天（${escapeHtml(params.dateLabel)}）還沒有填寫工作成果，花兩分鐘記下今天最重要的一到三件事吧。</p>
${newsBlock}
<p>${button(params.fillUrl, "填寫今日成果")}</p>
<p style="font-size:14px;color:#52525b;">這個連結不需登入，只能填寫您 ${escapeHtml(params.dateLabel)} 的成果，有效至隔天 23:59。請勿轉寄。</p>`,
    ),
  };
}

export type DigestEntry = {
  userName: string;
  workDate: string;
  content: string;
  quantValue: number | null;
  quantUnit: string | null;
  /** AI 建議分數；AI 關閉或尚未完成時為 null（AC-11.8） */
  aiScore: number | null;
  likeUrl: string;
  starUrl: string;
};

function digestEntryRow(entry: DigestEntry, dateLabel: string): string {
  return `<tr><td style="padding:10px 0;border-bottom:1px solid #f4f4f5;">
<div style="font-size:14px;color:#52525b;">${escapeHtml(entry.userName)}｜${escapeHtml(dateLabel)}${entry.aiScore !== null ? `｜AI 建議 ${entry.aiScore} 分` : ""}</div>
<div style="margin:4px 0 6px;">${entryText(entry)}</div>
<div>${smallButton(entry.likeUrl, "👍 按讚")}${smallButton(entry.starUrl, "⭐ 選為亮點")}</div>
</td></tr>`;
}

/** 主管總集合信（FR-6）。三段都沒有內容時寄簡短信件（AC-6.6）。 */
export function digestMail(params: {
  to: string;
  name: string;
  prevDateLabel: string;
  missing: { name: string; streak: number }[];
  streakAlert: number;
  pendingTotal: number;
  pending: (DigestEntry & { dateLabel: string })[];
  pendingUrl: string;
  candidates: (DigestEntry & { dateLabel: string })[];
  systemUrl: string;
}): MailMessage {
  const subject = `【${SYSTEM_NAME}】主管每日總集合（${params.prevDateLabel} 填報）`;
  const empty = params.missing.length === 0 && params.pendingTotal === 0 && params.candidates.length === 0;
  if (empty) {
    return {
      to: params.to,
      subject,
      html: layout(
        subject,
        `<p>${escapeHtml(params.name)} 您好：</p>
<p>昨日全員已填報，目前沒有待回應項目。</p>
<p>${button(params.systemUrl, "前往系統")}</p>`,
      ),
    };
  }

  const missingBlock =
    params.missing.length === 0
      ? `<p>${escapeHtml(params.prevDateLabel)} 全員已填報。</p>`
      : `<p>${escapeHtml(params.prevDateLabel)} 共 ${params.missing.length} 人未填報：</p>
<ul style="margin:0;padding-left:20px;">${params.missing
          .map(
            (m) =>
              `<li>${escapeHtml(m.name)}${
                m.streak >= params.streakAlert
                  ? ` <strong style="color:#b91c1c;">（已連續 ${m.streak} 個工作日未填）</strong>`
                  : ""
              }</li>`,
          )
          .join("")}</ul>`;

  const pendingBlock =
    params.pendingTotal === 0
      ? "<p>目前沒有待回應的成果。</p>"
      : `<p>共 ${params.pendingTotal} 筆成果尚未有主管回應${params.pendingTotal > params.pending.length ? `，以下列出最早的 ${params.pending.length} 筆` : ""}：</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${params.pending.map((e) => digestEntryRow(e, e.dateLabel)).join("")}</table>
${params.pendingTotal > params.pending.length ? `<p>${smallButton(params.pendingUrl, `查看全部 ${params.pendingTotal} 筆`)}</p>` : ""}`;

  const candidateBlock =
    params.candidates.length === 0
      ? "<p>沒有亮點候選。</p>"
      : `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${params.candidates.map((e) => digestEntryRow(e, e.dateLabel)).join("")}</table>`;

  return {
    to: params.to,
    subject,
    html: layout(
      subject,
      `<p>${escapeHtml(params.name)} 您好：</p>
${heading("一、未填狀況")}
${missingBlock}
${heading("二、待你回應")}
${pendingBlock}
${heading("三、亮點候選")}
${candidateBlock}
<p style="margin-top:24px;">${button(params.systemUrl, "前往系統")}</p>
<p style="font-size:14px;color:#52525b;">按下 👍 或 ⭐ 會先開啟確認頁，按「確認」後才會記錄。連結 7 天內有效，請勿轉寄。</p>`,
    ),
  };
}

export type FeedbackItem = {
  workDate: string;
  dateLabel: string;
  content: string;
  quantValue: number | null;
  quantUnit: string | null;
  /** 只有「分數對同仁顯示」開啟時才有值（AC-8.4） */
  score: number | null;
  reactions: { type: "like" | "star" | "comment"; managerName: string; comment: string | null }[];
};

/** 回饋彙整信（FR-8）。不含任何 AI 初評內容（AC-8.6）。 */
export function feedbackMail(params: { to: string; name: string; items: FeedbackItem[]; systemUrl: string }): MailMessage {
  const subject = `【${SYSTEM_NAME}】主管回應了你的工作成果`;
  const rows = params.items
    .map((item) => {
      const lines = item.reactions
        .map((r) => {
          if (r.type === "like") return `${escapeHtml(r.managerName)} 按了 👍`;
          if (r.type === "star") return `${escapeHtml(r.managerName)} 把這筆選為亮點 ⭐`;
          return `${escapeHtml(r.managerName)} 留言：「${escapeHtml(r.comment ?? "")}」`;
        })
        .map((line) => `<li>${line}</li>`)
        .join("");
      return `<tr><td style="padding:12px 0;border-bottom:1px solid #f4f4f5;">
<div style="font-size:14px;color:#52525b;">${escapeHtml(item.dateLabel)}${item.score !== null ? `｜目前分數 ${item.score} 分` : ""}</div>
<div style="margin:4px 0;">${entryText(item)}</div>
<ul style="margin:4px 0 0;padding-left:20px;">${lines}</ul>
</td></tr>`;
    })
    .join("");
  return {
    to: params.to,
    subject,
    html: layout(
      subject,
      `<p>${escapeHtml(params.name)} 您好：</p>
<p>主管看過你的工作成果，以下是新的回應：</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows}</table>
<p style="margin-top:20px;">${button(params.systemUrl, "前往系統查看")}</p>`,
    ),
  };
}

export type HighlightItem = { userName: string; content: string; quantValue: number | null; quantUnit: string | null };

/** 週亮點信（FR-9）。不含分數、主管留言與 AI 初評內容（AC-9.4）。 */
export function highlightMail(params: { to: string; name: string; weekLabel: string; items: HighlightItem[] }): MailMessage {
  const subject = `【${SYSTEM_NAME}】本週亮點（${params.weekLabel}）`;
  const rows = params.items
    .map(
      (item) => `<tr><td style="padding:10px 0;border-bottom:1px solid #f4f4f5;">
<div style="font-weight:bold;">${escapeHtml(item.userName)}</div>
<div style="margin-top:2px;">${entryText(item)}</div>
</td></tr>`,
    )
    .join("");
  return {
    to: params.to,
    subject,
    html: layout(
      subject,
      `<p>${escapeHtml(params.name)} 您好：</p>
<p>以下是本週被主管選為亮點 ⭐ 的成果，一起為同仁喝采！</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows}</table>`,
    ),
  };
}

/** 歡迎信（AC-2.2） */
export function welcomeMail(params: { to: string; name: string; passwordSet?: boolean }): MailMessage {
  const subject = `【${SYSTEM_NAME}】歡迎使用`;
  const loginUrl = appUrl("/login");
  const setupUrl = appUrl("/login/password");
  return {
    to: params.to,
    subject,
    html: layout(
      subject,
      `<p>${escapeHtml(params.name)} 您好：</p>
<p>您的帳號已建立。系統網址：<a href="${escapeHtml(loginUrl)}">${escapeHtml(loginUrl)}</a></p>
${
        params.passwordSet
          ? `<p><strong>管理員已經為您設定初始密碼</strong>，請向管理員取得，再用您的 Email（${escapeHtml(params.to)}）與密碼登入。想換成自己的密碼時，按下方按鈕並輸入您的 Email，系統會寄一封設定密碼的連結給您。</p>
<p>${button(setupUrl, "重新設定密碼")}</p>`
          : `<p><strong>第一次使用請先設定密碼</strong>：按下方按鈕，輸入您的 Email（${escapeHtml(params.to)}），系統會寄一封設定密碼的連結給您。設定完成後，之後直接用 Email 與密碼登入即可。</p>
<p>${button(setupUrl, "設定密碼")}</p>`
      }`,
    ),
  };
}
