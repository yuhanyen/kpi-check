/**
 * 「某人某日是否應填」的共用判斷（FR-3、FR-12 的應填日定義）。
 * 應填＝工作日，且該人員有同仁角色、帳號啟用中、該日不早於啟用日、當天沒有請假。
 * 催填信、總集合信的未填名單、填報率都要用這裡的判斷。
 */
import { UserStatus } from "@/generated/prisma/enums";
import { prisma } from "@/lib/db";
import { isWorkday } from "@/lib/calendar";
import { isOnLeave } from "@/lib/leaves";
import { Role } from "@/lib/auth/roles";
import { toTaipeiDateString } from "@/lib/time";

export type NotRequiredReason = "not_staff" | "disabled" | "before_activation" | "not_workday" | "on_leave";

export type FillRequirement = { required: true } | { required: false; reason: NotRequiredReason };

export const NOT_REQUIRED_LABELS: Record<NotRequiredReason, string> = {
  not_staff: "不是同仁角色",
  disabled: "帳號停用",
  before_activation: "尚未啟用",
  not_workday: "非工作日",
  on_leave: "請假",
};

/** 純判斷（不查資料庫），方便批次計算與測試。 */
export function evaluateFillRequirement(args: {
  roles: readonly Role[];
  status: UserStatus;
  activatedAt: Date;
  date: string;
  workday: boolean;
  onLeave: boolean;
}): FillRequirement {
  if (!args.roles.includes(Role.staff)) return { required: false, reason: "not_staff" };
  if (args.status !== UserStatus.active) return { required: false, reason: "disabled" };
  if (args.date < toTaipeiDateString(args.activatedAt)) return { required: false, reason: "before_activation" };
  if (!args.workday) return { required: false, reason: "not_workday" };
  if (args.onLeave) return { required: false, reason: "on_leave" };
  return { required: true };
}

/** 某人某日是否應填。 */
export async function getFillRequirement(userId: number, date: string): Promise<FillRequirement> {
  const user = await prisma.user.findUnique({ where: { id: userId }, include: { roles: true } });
  if (!user) throw new Error(`找不到人員 ${userId}`);

  return evaluateFillRequirement({
    roles: user.roles.map((r) => r.role),
    status: user.status,
    activatedAt: user.activatedAt,
    date,
    workday: await isWorkday(date),
    onLeave: await isOnLeave(userId, date),
  });
}
