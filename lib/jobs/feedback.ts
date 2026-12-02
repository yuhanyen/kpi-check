/**
 * 回饋彙整信（FR-8）。每個工作日在設定時間，寄給「上一封回饋信之後有新回應」的同仁（AC-8.2）：
 * - 沒有新回應不寄（AC-8.3）；停用的同仁不寄（AC-8.7、AC-7.7）
 * - 每天最多一封（排程同一天只跑一次）；非工作日的回應併入下一個工作日的信
 * - 分數依「分數對同仁顯示」設定（AC-8.4）；不含 AI 初評（AC-8.6）
 */
import { C, col, db, getMany, rows } from "@/lib/db";
import { UserStatus } from "@/lib/enums";
import type { EntryDoc, NotificationDoc, ReactionDoc } from "@/lib/models";
import { isWorkday } from "@/lib/calendar";
import { sendLoggedMail } from "@/lib/mail/send";
import { appUrl, feedbackMail, type FeedbackItem } from "@/lib/mail/templates";
import { getSettings } from "@/lib/settings";
import { listUsers } from "@/lib/users";
import { formatDateLabel, now } from "@/lib/time";

export async function runFeedbackJob(date: string, scheduledAt: Date): Promise<string> {
  if (!(await isWorkday(date))) return "非工作日，未寄送";
  const { showScoreToStaff } = await getSettings();

  const users = new Map((await listUsers()).map((user) => [user.id, user]));
  const pending = rows<NotificationDoc>(
    await col(C.notifications).where("emailedAt", "==", null).where("active", "==", true).get(),
  )
    .filter((n) => users.get(n.userId)?.status === UserStatus.active)
    .sort((a, b) => a.id.localeCompare(b.id));
  const [entries, reactions] = await Promise.all([
    getMany<EntryDoc>(C.entries, pending.map((n) => n.entryId)),
    getMany<ReactionDoc>(C.reactions, pending.map((n) => n.reactionId)),
  ]);

  const byUser = new Map<number, NotificationDoc[]>();
  for (const n of pending) byUser.set(n.userId, [...(byUser.get(n.userId) ?? []), n]);

  let failed = 0;
  for (const [userId, notifications] of byUser) {
    const user = users.get(userId)!;
    const items = new Map<number, FeedbackItem>();
    for (const n of notifications) {
      const entry = entries.get(String(n.entryId));
      const reaction = reactions.get(n.reactionId);
      if (!entry || !reaction) continue;
      const item = items.get(n.entryId) ?? {
        workDate: entry.workDate,
        dateLabel: formatDateLabel(entry.workDate),
        content: entry.content,
        quantValue: entry.quantValue,
        quantUnit: entry.quantUnit,
        score: showScoreToStaff ? entry.currentScore : null,
        reactions: [],
      };
      item.reactions.push({ type: reaction.type, managerName: users.get(reaction.managerId)?.name ?? "", comment: reaction.comment });
      items.set(n.entryId, item);
    }
    if (items.size > 0) {
      const ok = await sendLoggedMail({
        type: "feedback",
        toUserId: user.id,
        scheduledAt,
        message: feedbackMail({ to: user.email, name: user.name, items: [...items.values()], systemUrl: appUrl("/staff/notifications") }),
      });
      if (!ok) failed++;
    }
    // 寄送失敗也標記已處理：失敗的信由寄信紀錄的重試機制補寄，避免隔天重複寄送
    const batch = db().batch();
    for (const n of notifications) batch.update(col(C.notifications).doc(n.id), { emailedAt: now() });
    await batch.commit();
  }
  return `寄出 ${byUser.size} 封${failed ? `（${failed} 封失敗，10 分鐘後重試）` : ""}`;
}
