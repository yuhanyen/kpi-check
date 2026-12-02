/**
 * 主管每日總集合信（FR-6）。每個工作日寄給所有啟用中的主管，內容三段：
 * 1. 未填狀況：上一個工作日未填報的同仁；連續 3 個工作日以上未填另外標註（AC-6.2）
 * 2. 待你回應：尚未有主管回應的成果（不含收件主管自己的），列最早 20 筆；超過時附「查看全部」（AC-6.3、AC-7.8）
 * 3. 亮點候選：上一個工作日被 AI 標為候選或同仁勾選推薦、尚未標 ⭐ 的成果（AI 關閉時只列同仁推薦，AC-11.8）
 * 每筆附 👍、⭐ 動作連結（AC-6.4、AC-6.5）。三段都沒有內容時寄簡短信件（AC-6.6）。
 */
import type { Prisma } from "@/generated/prisma/client";
import { AiStatus, ReactionType, UserStatus } from "@/generated/prisma/enums";
import { prisma } from "@/lib/db";
import { issueActionToken } from "@/lib/auth/link-tokens";
import { Role } from "@/lib/auth/roles";
import { previousWorkdays } from "@/lib/calendar";
import {
  consecutiveMissed,
  isFilledIn,
  isWorkdayIn,
  listStaffUsers,
  loadFillData,
  requirementIn,
  STREAK_ALERT_DAYS,
  STREAK_LOOKBACK_DAYS,
} from "@/lib/fill-status";
import { sendLoggedMail } from "@/lib/mail/send";
import { appUrl, digestMail, type DigestEntry } from "@/lib/mail/templates";
import { UNRESPONDED_WHERE } from "@/lib/reviews";
import { getSettings } from "@/lib/settings";
import { addDays, formatDateLabel } from "@/lib/time";

export const DIGEST_PENDING_LIMIT = 20;

/** 上一個工作日未填報的同仁與連續未填天數。 */
export async function missingReport(prevDate: string) {
  const [data, users] = await Promise.all([
    loadFillData(addDays(prevDate, -STREAK_LOOKBACK_DAYS), prevDate),
    listStaffUsers({ activeOnly: true }),
  ]);
  return users
    .filter((user) => requirementIn(data, user, prevDate).required && !isFilledIn(data, user.id, prevDate))
    .map((user) => ({ userId: user.id, name: user.name, streak: consecutiveMissed(data, user, prevDate) }))
    .sort((a, b) => a.name.localeCompare(b.name, "zh-TW"));
}

const entryInclude = {
  user: { select: { name: true } },
  aiEvaluations: { where: { isLatest: true, status: AiStatus.done }, select: { suggestedScore: true, isCandidate: true } },
} satisfies Prisma.EntryInclude;

export async function runDigestJob(date: string, scheduledAt: Date): Promise<string> {
  const exceptionsData = await loadFillData(date, date);
  if (!isWorkdayIn(exceptionsData, date)) return "非工作日，未寄送";

  const [prevDate] = await previousWorkdays(date, 1);
  if (!prevDate) return "找不到上一個工作日，未寄送";

  const { aiEnabled } = await getSettings();
  const managers = await prisma.user.findMany({
    where: { status: UserStatus.active, roles: { some: { role: Role.manager } } },
    orderBy: { id: "asc" },
  });
  const missing = await missingReport(prevDate);

  // 亮點候選：上一個工作日、尚未有 ⭐、AI 候選或同仁推薦
  const candidateWhere: Prisma.EntryWhereInput = {
    workDate: prevDate,
    reactions: { none: { type: ReactionType.star, canceledAt: null } },
    OR: [
      { recommended: true },
      ...(aiEnabled ? [{ aiEvaluations: { some: { isLatest: true, status: AiStatus.done, isCandidate: true } } }] : []),
    ],
  };
  const candidateRows = await prisma.entry.findMany({
    where: candidateWhere,
    include: entryInclude,
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });

  let sent = 0;
  let failed = 0;
  for (const manager of managers) {
    const pendingWhere: Prisma.EntryWhereInput = { ...UNRESPONDED_WHERE, userId: { not: manager.id } };
    const [pendingTotal, pendingRows] = await Promise.all([
      prisma.entry.count({ where: pendingWhere }),
      prisma.entry.findMany({
        where: pendingWhere,
        include: entryInclude,
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        take: DIGEST_PENDING_LIMIT,
      }),
    ]);
    const candidates = candidateRows.filter((entry) => entry.userId !== manager.id);

    const toDigestEntry = async (entry: (typeof pendingRows)[number]): Promise<DigestEntry & { dateLabel: string }> => {
      const [likeToken, starToken] = await Promise.all([
        issueActionToken(manager.id, entry.id, "like"),
        issueActionToken(manager.id, entry.id, "star"),
      ]);
      return {
        userName: entry.user.name,
        workDate: entry.workDate,
        dateLabel: formatDateLabel(entry.workDate),
        content: entry.content,
        quantValue: entry.quantValue,
        quantUnit: entry.quantUnit,
        aiScore: aiEnabled ? (entry.aiEvaluations[0]?.suggestedScore ?? null) : null,
        likeUrl: appUrl(`/confirm?token=${encodeURIComponent(likeToken)}`),
        starUrl: appUrl(`/confirm?token=${encodeURIComponent(starToken)}`),
      };
    };

    const ok = await sendLoggedMail({
      type: "digest",
      toUserId: manager.id,
      scheduledAt,
      message: digestMail({
        to: manager.email,
        name: manager.name,
        prevDateLabel: formatDateLabel(prevDate),
        missing,
        streakAlert: STREAK_ALERT_DAYS,
        pendingTotal,
        pending: await Promise.all(pendingRows.map(toDigestEntry)),
        pendingUrl: appUrl("/manager?status=unresponded"),
        candidates: await Promise.all(candidates.map(toDigestEntry)),
        systemUrl: appUrl("/manager"),
      }),
    });
    if (ok) sent++;
    else failed++;
  }
  return `寄出 ${sent + failed} 封${failed ? `（${failed} 封失敗，10 分鐘後重試）` : ""}`;
}
