import { prisma } from "@/lib/db";
import { Role } from "@/lib/auth/roles";
import { cleanUserInput, createUser } from "@/lib/users";
import { cleanEntryInput, type EntryInput } from "@/lib/entry-rules";

/** 清空所有資料表（依外鍵順序）。每個測試開始前呼叫。 */
export async function resetDb(): Promise<void> {
  await prisma.$transaction([
    prisma.highlightDigestItem.deleteMany(),
    prisma.highlightDigest.deleteMany(),
    prisma.notification.deleteMany(),
    prisma.entryRead.deleteMany(),
    prisma.scoreHistory.deleteMany(),
    prisma.reaction.deleteMany(),
    prisma.aiEvaluation.deleteMany(),
    prisma.entry.deleteMany(),
    prisma.dayStatus.deleteMany(),
    prisma.rubricVersion.deleteMany(),
    prisma.emailLog.deleteMany(),
    prisma.jobRun.deleteMany(),
    prisma.auditLog.deleteMany(),
    prisma.leave.deleteMany(),
    prisma.calendarException.deleteMany(),
    prisma.setting.deleteMany(),
    prisma.unit.deleteMany(),
    prisma.vagueTerm.deleteMany(),
    prisma.authToken.deleteMany(),
    prisma.session.deleteMany(),
    prisma.userRole.deleteMany(),
    prisma.user.deleteMany(),
    prisma.devMail.deleteMany(),
  ]);
}

/** 建立測試人員，回傳編號。 */
export async function makeUser(
  email: string,
  roles: Role[] = [Role.staff],
  name = email.split("@")[0],
): Promise<number> {
  const result = await createUser(cleanUserInput({ name, email, roles }), null);
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.userId;
}

/** 台灣時間的某一刻，例如 taipei("2026-12-02T10:00")。 */
export function taipei(local: string): Date {
  return new Date(`${local}:00+08:00`);
}

/** 成果表單輸入，例如 entryInput("辦理說明會", "3", "場")。 */
export function entryInput(content: string, quantValue = "", unitChoice = "", recommended = false): EntryInput {
  return cleanEntryInput({ content, quantValue, unitChoice, recommended });
}

/** 直接寫入一筆成果（不經過填報期限檢查），供需要特定日期資料的測試使用。 */
export async function insertEntry(
  userId: number,
  workDate: string,
  content: string,
  extra: { quantValue?: number | null; quantUnit?: string | null; recommended?: boolean; createdAt?: Date; currentScore?: number | null } = {},
): Promise<number> {
  const createdAt = extra.createdAt ?? new Date(`${workDate}T10:00:00+08:00`);
  const entry = await prisma.entry.create({
    data: {
      userId,
      workDate,
      content,
      quantValue: extra.quantValue ?? null,
      quantUnit: extra.quantUnit ?? null,
      recommended: extra.recommended ?? false,
      currentScore: extra.currentScore ?? null,
      createdAt,
      updatedAt: createdAt,
    },
  });
  return entry.id;
}
