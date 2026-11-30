/**
 * 人員資料的規則與存取（FR-2）。
 * 權限檢查由呼叫端（Server Action）負責；這裡只處理資料規則，CLI 指令也會用到。
 * 每次變更都寫入稽核紀錄（AC-13.6）；actorId 為 null 表示系統指令。
 */
import { Prisma } from "@/generated/prisma/client";
import { UserStatus } from "@/generated/prisma/enums";
import { prisma } from "@/lib/db";
import { changedFields, writeAudit } from "@/lib/audit";
import { isRole, ROLES, Role } from "@/lib/auth/roles";
import { now } from "@/lib/time";

export type UserInput = {
  name: string;
  email: string;
  unit: string;
  title: string;
  roles: Role[];
};

export type UserField = keyof UserInput;
export type FieldErrors = Partial<Record<UserField, string>>;

export type UserResult =
  | { ok: true; userId: number }
  | { ok: false; errors: FieldErrors; message?: string };

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_TEXT = 50;

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  return email.length <= 254 && EMAIL_PATTERN.test(email);
}

/** 整理表單輸入：去頭尾空白、email 轉小寫、角色去重並排除不合法值。 */
export function cleanUserInput(raw: {
  name?: unknown;
  email?: unknown;
  unit?: unknown;
  title?: unknown;
  roles?: unknown[];
}): UserInput {
  const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
  const roles = [...new Set((raw.roles ?? []).filter(isRole))];
  return {
    name: text(raw.name),
    email: normalizeEmail(text(raw.email)),
    unit: text(raw.unit),
    title: text(raw.title),
    roles,
  };
}

/** 欄位格式檢查（不查資料庫）。 */
export function validateUserInput(input: UserInput): FieldErrors {
  const errors: FieldErrors = {};
  if (!input.name) errors.name = "請填寫姓名";
  else if (input.name.length > MAX_TEXT) errors.name = `姓名不可超過 ${MAX_TEXT} 字`;

  if (!input.email) errors.email = "請填寫 Email";
  else if (!isValidEmail(input.email)) errors.email = "Email 格式不正確";

  if (input.unit.length > MAX_TEXT) errors.unit = `單位不可超過 ${MAX_TEXT} 字`;
  if (input.title.length > MAX_TEXT) errors.title = `職稱不可超過 ${MAX_TEXT} 字`;
  if (input.roles.length === 0) errors.roles = "請至少選擇一個角色";
  return errors;
}

function hasErrors(errors: FieldErrors): boolean {
  return Object.keys(errors).length > 0;
}

const DUPLICATE_EMAIL = "此 Email 已有人使用";

export function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

/** 稽核紀錄中顯示的人員名稱。 */
export function userLabel(user: { name: string; email: string }): string {
  return `${user.name}（${user.email}）`;
}

/** 稽核紀錄用的欄位快照；角色依固定順序排列，避免順序不同被誤判為變更。 */
function snapshot(user: { name: string; email: string; unit: string; title: string; roles: Role[] }) {
  return {
    name: user.name,
    email: user.email,
    unit: user.unit,
    title: user.title,
    roles: ROLES.filter((role) => user.roles.includes(role)),
  };
}

/** 新增人員（AC-2.1、AC-2.3）。 */
export async function createUser(input: UserInput, actorId: number | null): Promise<UserResult> {
  const errors = validateUserInput(input);
  if (hasErrors(errors)) return { ok: false, errors };

  const existing = await prisma.user.findUnique({ where: { email: input.email } });
  if (existing) return { ok: false, errors: { email: DUPLICATE_EMAIL } };

  try {
    const user = await prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          name: input.name,
          email: input.email,
          unit: input.unit,
          title: input.title,
          activatedAt: now(),
          roles: { create: input.roles.map((role) => ({ role })) },
        },
      });
      await writeAudit(tx, {
        actorId,
        entity: "user",
        entityId: created.id,
        targetLabel: userLabel(input),
        action: "create",
        after: snapshot(input),
      });
      return created;
    });
    return { ok: true, userId: user.id };
  } catch (error) {
    if (isUniqueViolation(error)) return { ok: false, errors: { email: DUPLICATE_EMAIL } };
    throw error;
  }
}

/** 除了指定人員以外，還有幾位啟用中的系統管理者。 */
async function countOtherActiveAdmins(excludeUserId: number): Promise<number> {
  return prisma.user.count({
    where: {
      id: { not: excludeUserId },
      status: UserStatus.active,
      roles: { some: { role: Role.admin } },
    },
  });
}

const LAST_ADMIN_MESSAGE = "這是最後一位系統管理者，不能停用或移除管理者角色。請先指定另一位系統管理者。";

/** 編輯人員（AC-2.3、AC-2.6）。 */
export async function updateUser(userId: number, input: UserInput, actorId: number | null): Promise<UserResult> {
  const errors = validateUserInput(input);
  if (hasErrors(errors)) return { ok: false, errors };

  const user = await prisma.user.findUnique({ where: { id: userId }, include: { roles: true } });
  if (!user) return { ok: false, errors: {}, message: "找不到這位人員" };

  const duplicate = await prisma.user.findFirst({
    where: { email: input.email, id: { not: userId } },
  });
  if (duplicate) return { ok: false, errors: { email: DUPLICATE_EMAIL } };

  const wasAdmin = user.roles.some((r) => r.role === Role.admin);
  const removingAdmin = wasAdmin && !input.roles.includes(Role.admin);
  if (removingAdmin && user.status === UserStatus.active && (await countOtherActiveAdmins(userId)) === 0) {
    return { ok: false, errors: { roles: LAST_ADMIN_MESSAGE } };
  }

  const changes = changedFields(snapshot({ ...user, roles: user.roles.map((r) => r.role) }), snapshot(input));
  if (!changes) return { ok: true, userId };

  try {
    await prisma.$transaction(async (tx) => {
      await tx.userRole.deleteMany({ where: { userId } });
      await tx.user.update({
        where: { id: userId },
        data: {
          name: input.name,
          email: input.email,
          unit: input.unit,
          title: input.title,
          roles: { create: input.roles.map((role) => ({ role })) },
        },
      });
      await writeAudit(tx, {
        actorId,
        entity: "user",
        entityId: userId,
        targetLabel: userLabel(input),
        action: "update",
        ...changes,
      });
    });
  } catch (error) {
    if (isUniqueViolation(error)) return { ok: false, errors: { email: DUPLICATE_EMAIL } };
    throw error;
  }
  return { ok: true, userId };
}

/**
 * 停用或重新啟用（AC-2.4、AC-2.5、AC-2.6）。
 * 停用時刪除所有登入狀態，讓已登入的裝置立即失效；重新啟用時重設啟用日。
 */
export async function setUserStatus(
  userId: number,
  status: UserStatus,
  actorId: number | null,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const user = await prisma.user.findUnique({ where: { id: userId }, include: { roles: true } });
  if (!user) return { ok: false, message: "找不到這位人員" };
  if (user.status === status) return { ok: true };

  const disabling = status === UserStatus.disabled;
  if (disabling) {
    const isAdmin = user.roles.some((r) => r.role === Role.admin);
    if (isAdmin && (await countOtherActiveAdmins(userId)) === 0) {
      return { ok: false, message: LAST_ADMIN_MESSAGE };
    }
  }

  await prisma.$transaction(async (tx) => {
    if (disabling) {
      await tx.session.deleteMany({ where: { userId } });
      await tx.user.update({ where: { id: userId }, data: { status } });
    } else {
      await tx.user.update({ where: { id: userId }, data: { status, activatedAt: now() } });
    }
    await writeAudit(tx, {
      actorId,
      entity: "user",
      entityId: userId,
      targetLabel: userLabel(user),
      action: disabling ? "disable" : "enable",
      before: { status: user.status },
      after: { status },
    });
  });
  return { ok: true };
}
