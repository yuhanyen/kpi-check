import { prisma } from "@/lib/db";
import { Role } from "@/lib/auth/roles";
import { cleanUserInput, createUser } from "@/lib/users";

/** 清空所有資料表（依外鍵順序）。每個測試開始前呼叫。 */
export async function resetDb(): Promise<void> {
  await prisma.$transaction([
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
