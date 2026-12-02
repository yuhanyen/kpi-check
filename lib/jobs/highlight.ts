/**
 * 週亮點信（FR-9）。每週（週一至週日）最後一個工作日寄給所有啟用中的使用者（AC-9.1、AC-9.2）。
 * 內容：目前有 ⭐、且還沒出現在任何一封亮點信中的成果——等同「自上一封亮點信後被標 ⭐」，
 * 並保證每筆只出現一次；寄出前被取消 ⭐ 的不列入（AC-9.5）。
 * 沒有亮點時不寄，並在寄信紀錄註記「本週無亮點，未寄送」（AC-9.3）。
 * 只列姓名、工作內容、量化數值與單位；不含分數、留言、AI 內容（AC-9.4）。
 */
import { C, col, db, rows, sortKey } from "@/lib/db";
import { UserStatus } from "@/lib/enums";
import type { EntryDoc, HighlightDigestDoc } from "@/lib/models";
import { getCalendarExceptions, isWorkdayWith } from "@/lib/calendar";
import { logSkippedMail, sendLoggedMail } from "@/lib/mail/send";
import { highlightMail } from "@/lib/mail/templates";
import { listUsers } from "@/lib/users";
import { addDays, now, startOfWeek } from "@/lib/time";

export const NO_HIGHLIGHT_NOTE = "本週無亮點，未寄送";

/** 是否為所在週的最後一個工作日。 */
export async function isLastWorkdayOfWeek(date: string): Promise<boolean> {
  const sunday = addDays(startOfWeek(date), 6);
  const exceptions = await getCalendarExceptions(date, sunday);
  if (!isWorkdayWith(exceptions, date)) return false;
  for (let d = addDays(date, 1); d <= sunday; d = addDays(d, 1)) {
    if (isWorkdayWith(exceptions, d)) return false;
  }
  return true;
}

/** 目前要列入亮點信的成果。 */
export async function pendingHighlights(): Promise<EntryDoc[]> {
  const entries = rows<EntryDoc>(await col(C.entries).where("starred", "==", true).where("highlightDigestId", "==", null).get());
  return entries.sort((a, b) => a.workDate.localeCompare(b.workDate) || a.id - b.id);
}

export async function runHighlightJob(date: string, scheduledAt: Date): Promise<string> {
  if (!(await isLastWorkdayOfWeek(date))) return "不是本週最後一個工作日，未寄送";

  const entries = await pendingHighlights();
  if (entries.length === 0) {
    await logSkippedMail("highlight", NO_HIGHLIGHT_NOTE, scheduledAt);
    return NO_HIGHLIGHT_NOTE;
  }

  // 先記下這封信包含哪些成果，並在成果上標記，確保每筆只出現一次
  const digestId = sortKey();
  const digest: HighlightDigestDoc = { id: digestId, runDate: date, sentAt: now(), entryIds: entries.map((e) => e.id) };
  const batch = db().batch();
  batch.create(col(C.highlightDigests).doc(digestId), digest);
  for (const entry of entries) batch.update(col(C.entries).doc(String(entry.id)), { highlightDigestId: digestId });
  await batch.commit();

  const users = await listUsers();
  const names = new Map(users.map((u) => [u.id, u.name]));
  const recipients = users.filter((user) => user.status === UserStatus.active);
  const monday = startOfWeek(date);
  const weekLabel = `${monday.slice(5).replace("-", "/")}～${date.slice(5).replace("-", "/")}`;
  const items = entries.map((entry) => ({
    userName: names.get(entry.userId) ?? "",
    content: entry.content,
    quantValue: entry.quantValue,
    quantUnit: entry.quantUnit,
  }));

  let failed = 0;
  for (const user of recipients) {
    const ok = await sendLoggedMail({
      type: "highlight",
      toUserId: user.id,
      scheduledAt,
      message: highlightMail({ to: user.email, name: user.name, weekLabel, items }),
    });
    if (!ok) failed++;
  }
  return `列出 ${entries.length} 筆亮點，寄出 ${recipients.length} 封${failed ? `（${failed} 封失敗，10 分鐘後重試）` : ""}`;
}
