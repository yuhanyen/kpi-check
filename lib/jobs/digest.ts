/**
 * 主管每日總集合信（FR-6）。每個工作日寄給所有啟用中的主管，內容三段：
 * 1. 未填狀況：上一個工作日未填報的同仁；連續 3 個工作日以上未填另外標註（AC-6.2）
 * 2. 待你回應：尚未有主管回應的成果（不含收件主管自己的），列最早 20 筆；超過時附「查看全部」（AC-6.3、AC-7.8）
 * 3. 亮點候選：上一個工作日被 AI 標為候選或同仁勾選推薦、尚未標 ⭐ 的成果（AI 關閉時只列同仁推薦，AC-11.8）
 * 每筆附 👍、⭐ 動作連結（AC-6.4、AC-6.5）。三段都沒有內容時寄簡短信件（AC-6.6）。
 */
import { C, col, rows } from "@/lib/db";
import { Role, UserStatus } from "@/lib/enums";
import { effectiveRoles } from "@/lib/auth/roles";
import type { EntryDoc } from "@/lib/models";
import { issueActionToken } from "@/lib/auth/link-tokens";
import { isWorkday, previousWorkdays } from "@/lib/calendar";
import {
  consecutiveMissed,
  isFilledIn,
  listStaffUsers,
  loadFillData,
  requirementIn,
  STREAK_ALERT_DAYS,
  STREAK_LOOKBACK_DAYS,
} from "@/lib/fill-status";
import { sendLoggedMail } from "@/lib/mail/send";
import { appUrl, digestMail, type DigestEntry } from "@/lib/mail/templates";
import { getSettings } from "@/lib/settings";
import { listUsers, userNames } from "@/lib/users";
import { addDays, formatDateLabel } from "@/lib/time";

export const DIGEST_PENDING_LIMIT = 20;

/** 上一個工作日未填報的同仁與連續未填天數（連續天數只為未填者讀取較長的歷史）。 */
export async function missingReport(prevDate: string) {
  const [data, users] = await Promise.all([loadFillData(prevDate, prevDate), listStaffUsers({ activeOnly: true })]);
  const missing = users.filter((user) => requirementIn(data, user, prevDate).required && !isFilledIn(data, user.id, prevDate));
  const report = await Promise.all(
    missing.map(async (user) => {
      const history = await loadFillData(addDays(prevDate, -STREAK_LOOKBACK_DAYS), prevDate, [user.id]);
      return { userId: user.id, name: user.name, streak: consecutiveMissed(history, user, prevDate) };
    }),
  );
  return report.sort((a, b) => a.name.localeCompare(b.name, "zh-TW"));
}

const byCreated = (a: EntryDoc, b: EntryDoc) => a.createdAt.getTime() - b.createdAt.getTime() || a.id - b.id;

export async function runDigestJob(date: string, scheduledAt: Date): Promise<string> {
  if (!(await isWorkday(date))) return "非工作日，未寄送";

  const [prevDate] = await previousWorkdays(date, 1);
  if (!prevDate) return "找不到上一個工作日，未寄送";

  const { aiEnabled } = await getSettings();
  // 收件者：主管，以及經營者（最高權限，自動具備主管權限，不必另外勾選主管）
  const managers = (await listUsers()).filter(
    (user) => user.status === UserStatus.active && effectiveRoles(user.roles).includes(Role.manager),
  );
  const [missing, names, unresponded, prevEntries] = await Promise.all([
    missingReport(prevDate),
    userNames(),
    col(C.entries).where("responded", "==", false).get().then((snap) => rows<EntryDoc>(snap).sort(byCreated)),
    col(C.entries).where("workDate", "==", prevDate).get().then((snap) => rows<EntryDoc>(snap).sort(byCreated)),
  ]);

  // 亮點候選：上一個工作日、尚未有 ⭐、同仁推薦或（AI 開啟時）AI 候選
  const candidateRows = prevEntries.filter((entry) => !entry.starred && (entry.recommended || (aiEnabled && entry.aiCandidate)));

  let sent = 0;
  let failed = 0;
  for (const manager of managers) {
    const pending = unresponded.filter((entry) => entry.userId !== manager.id);
    const pendingRows = pending.slice(0, DIGEST_PENDING_LIMIT);
    const candidates = candidateRows.filter((entry) => entry.userId !== manager.id);

    const toDigestEntry = async (entry: EntryDoc): Promise<DigestEntry & { dateLabel: string }> => {
      const [likeToken, starToken] = await Promise.all([
        issueActionToken(manager.id, entry.id, "like"),
        issueActionToken(manager.id, entry.id, "star"),
      ]);
      return {
        userName: names.get(entry.userId) ?? "",
        workDate: entry.workDate,
        dateLabel: formatDateLabel(entry.workDate),
        content: entry.content,
        quantValue: entry.quantValue,
        quantUnit: entry.quantUnit,
        aiScore: aiEnabled ? (entry.ai?.score ?? null) : null,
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
        pendingTotal: pending.length,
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
