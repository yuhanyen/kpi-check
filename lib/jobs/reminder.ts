/**
 * 催填信（FR-5）。每個工作日寄給「當天沒有任何成果、未選快速狀態、未請假、帳號啟用中」的同仁（AC-5.1）。
 * 非工作日不寄（AC-5.2、AC-3.1）；補班日照寄（AC-3.2）；請假日不寄（AC-3.3）。
 */
import { C, col, rows } from "@/lib/db";
import { ReactionType } from "@/lib/enums";
import type { EmailLogDoc, ReactionDoc } from "@/lib/models";
import { issueFillToken } from "@/lib/auth/link-tokens";
import { isFilledIn, isWorkdayIn, listStaffUsers, loadFillData, requirementIn, type StaffUser } from "@/lib/fill-status";
import { sendLoggedMail } from "@/lib/mail/send";
import { appUrl, reminderMail } from "@/lib/mail/templates";
import { formatDateLabel, now } from "@/lib/time";

export const GOOD_NEWS_DAYS = 7;

/** 過去 7 天收到 👍、⭐、留言的成果筆數（AC-5.4）。 */
export async function goodNewsCounts(userId: number, at = now()) {
  const since = new Date(at.getTime() - GOOD_NEWS_DAYS * 24 * 60 * 60 * 1000);
  const reactions = rows<ReactionDoc>(await col(C.reactions).where("entryUserId", "==", userId).get()).filter(
    (r) => !r.canceledAt && r.createdAt >= since && r.createdAt <= at,
  );
  const entriesWith = (type: ReactionType) => new Set(reactions.filter((r) => r.type === type).map((r) => r.entryId)).size;
  return { likes: entriesWith(ReactionType.like), stars: entriesWith(ReactionType.star), comments: entriesWith(ReactionType.comment) };
}

/** 今天要收到催填信的同仁。 */
export async function reminderRecipients(date: string) {
  const [data, users] = await Promise.all([loadFillData(date, date), listStaffUsers({ activeOnly: true })]);
  if (!isWorkdayIn(data, date)) return { workday: false, users: [] };
  return {
    workday: true,
    users: users.filter((user) => requirementIn(data, user, date).required && !isFilledIn(data, user.id, date)),
  };
}

/** 寄一封催填信給某位同仁；回傳是否寄出成功（失敗會記錄並自動重試，AC-5.5）。 */
async function sendReminderTo(user: StaffUser, date: string, scheduledAt?: Date): Promise<boolean> {
  const token = await issueFillToken(user.id, date);
  return sendLoggedMail({
    type: "reminder",
    toUserId: user.id,
    scheduledAt,
    message: reminderMail({
      to: user.email,
      name: user.name,
      dateLabel: formatDateLabel(date),
      fillUrl: appUrl(`/fill?token=${encodeURIComponent(token)}`),
      goodNews: await goodNewsCounts(user.id),
    }),
  });
}

export async function runReminderJob(date: string, scheduledAt: Date): Promise<string> {
  const { workday, users } = await reminderRecipients(date);
  if (!workday) return "非工作日，未寄送";

  let failed = 0;
  for (const user of users) {
    if (!(await sendReminderTo(user, date, scheduledAt))) failed++;
  }
  return `寄出 ${users.length} 封${failed ? `（${failed} 封失敗，10 分鐘後重試）` : ""}`;
}

/** 主管手動補寄時，這段時間內已收過催填信的同仁略過，避免連續按造成重複寄信 */
export const MANUAL_REMINDER_COOLDOWN_MINUTES = 60;

export type ManualReminderResult = { workday: boolean; sent: number; failed: number; skipped: number };

/**
 * 主管在「今日待辦」手動補寄催填信：對象與排程催填信相同（當天應填、尚未填、未請假、啟用中），
 * 但略過最近 60 分鐘內已收過催填信的人（不論是排程寄的或手動補寄的）。
 */
export async function sendManualReminders(date: string, at = now()): Promise<ManualReminderResult> {
  const { workday, users } = await reminderRecipients(date);
  if (!workday) return { workday, sent: 0, failed: 0, skipped: 0 };

  const since = new Date(at.getTime() - MANUAL_REMINDER_COOLDOWN_MINUTES * 60 * 1000);
  // 只用單一欄位查詢（不需另建索引），類型在記憶體中篩選
  const recent = rows<EmailLogDoc>(await col(C.emailLogs).where("createdAt", ">=", since).get());
  const recentlyReminded = new Set(recent.filter((log) => log.type === "reminder").map((log) => log.toUserId));

  const result: ManualReminderResult = { workday, sent: 0, failed: 0, skipped: 0 };
  for (const user of users) {
    if (recentlyReminded.has(user.id)) result.skipped++;
    else if (await sendReminderTo(user, date)) result.sent++;
    else result.failed++;
  }
  return result;
}
