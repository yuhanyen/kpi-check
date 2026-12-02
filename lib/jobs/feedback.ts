/**
 * 回饋彙整信（FR-8）。每個工作日在設定時間，寄給「上一封回饋信之後有新回應」的同仁（AC-8.2）：
 * - 沒有新回應不寄（AC-8.3）；停用的同仁不寄（AC-8.7、AC-7.7）
 * - 每天最多一封（排程同一天只跑一次）；非工作日的回應併入下一個工作日的信
 * - 分數依「分數對同仁顯示」設定（AC-8.4）；不含 AI 初評（AC-8.6）
 */
import { UserStatus } from "@/generated/prisma/enums";
import { prisma } from "@/lib/db";
import { isWorkday } from "@/lib/calendar";
import { sendLoggedMail } from "@/lib/mail/send";
import { appUrl, feedbackMail, type FeedbackItem } from "@/lib/mail/templates";
import { getSettings } from "@/lib/settings";
import { formatDateLabel, now } from "@/lib/time";

export async function runFeedbackJob(date: string, scheduledAt: Date): Promise<string> {
  if (!(await isWorkday(date))) return "非工作日，未寄送";
  const { showScoreToStaff } = await getSettings();

  const pending = await prisma.notification.findMany({
    where: { emailedAt: null, reaction: { canceledAt: null }, user: { status: UserStatus.active } },
    orderBy: [{ userId: "asc" }, { createdAt: "asc" }],
    include: {
      user: { select: { id: true, name: true, email: true } },
      entry: true,
      reaction: { include: { manager: { select: { name: true } } } },
    },
  });

  const byUser = new Map<number, typeof pending>();
  for (const n of pending) byUser.set(n.userId, [...(byUser.get(n.userId) ?? []), n]);

  let failed = 0;
  for (const notifications of byUser.values()) {
    const user = notifications[0].user;
    const items = new Map<number, FeedbackItem>();
    for (const n of notifications) {
      const item = items.get(n.entryId) ?? {
        workDate: n.entry.workDate,
        dateLabel: formatDateLabel(n.entry.workDate),
        content: n.entry.content,
        quantValue: n.entry.quantValue,
        quantUnit: n.entry.quantUnit,
        score: showScoreToStaff ? n.entry.currentScore : null,
        reactions: [],
      };
      item.reactions.push({ type: n.reaction.type, managerName: n.reaction.manager.name, comment: n.reaction.comment });
      items.set(n.entryId, item);
    }

    const ok = await sendLoggedMail({
      type: "feedback",
      toUserId: user.id,
      scheduledAt,
      message: feedbackMail({ to: user.email, name: user.name, items: [...items.values()], systemUrl: appUrl("/staff/notifications") }),
    });
    if (!ok) failed++;
    // 寄送失敗也標記已處理：失敗的信由寄信紀錄的重試機制補寄，避免隔天重複寄送
    await prisma.notification.updateMany({
      where: { id: { in: notifications.map((n) => n.id) } },
      data: { emailedAt: now() },
    });
  }
  return `寄出 ${byUser.size} 封${failed ? `（${failed} 封失敗，10 分鐘後重試）` : ""}`;
}
