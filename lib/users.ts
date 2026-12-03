/**
 * 人員資料的規則與存取（FR-2）。
 * 權限檢查由呼叫端（Server Action）負責；這裡只處理資料規則，CLI 指令也會用到。
 * 每次變更都寫入稽核紀錄（AC-13.6）；actorId 為 null 表示系統指令。
 * Email 唯一（不分大小寫）：email 存小寫，並以 userEmails/{email} 文件在交易中保證不重複。
 */
import { allocateIds, C, col, data, db, rows } from "@/lib/db";
import { UserStatus } from "@/lib/enums";
import type { UserDoc } from "@/lib/models";
import { changedFields, writeAudit } from "@/lib/audit";
import { isRole, ROLES, Role } from "@/lib/auth/roles";
import { now } from "@/lib/time";

export type { UserDoc };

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

/** 稽核紀錄中顯示的人員名稱。 */
export function userLabel(user: { name: string; email: string }): string {
  return `${user.name}（${user.email}）`;
}

/** Email 索引文件（文件 id 不能含「/」，所以編碼）。 */
const emailRef = (email: string) => col(C.userEmails).doc(encodeURIComponent(email));
const userRef = (id: number) => col(C.users).doc(String(id));

/** 角色依固定順序排列，避免順序不同被誤判為變更。 */
function orderedRoles(roles: readonly Role[]): Role[] {
  return ROLES.filter((role) => roles.includes(role));
}

/** 稽核紀錄用的欄位快照。 */
function snapshot(user: { name: string; email: string; unit: string; title: string; roles: readonly Role[] }) {
  return { name: user.name, email: user.email, unit: user.unit, title: user.title, roles: orderedRoles(user.roles) };
}

// ───── 讀取 ─────

export async function getUser(id: number): Promise<UserDoc | null> {
  if (!Number.isInteger(id) || id <= 0) return null;
  return data<UserDoc>(await userRef(id).get());
}

export async function findUserByEmail(rawEmail: string): Promise<UserDoc | null> {
  const email = normalizeEmail(rawEmail);
  if (!email) return null;
  const index = await emailRef(email).get();
  if (!index.exists) return null;
  return getUser(index.data()!.userId as number);
}

/** 所有人員（規模 200 人左右，一次讀出）。 */
export async function listUsers(): Promise<UserDoc[]> {
  return rows<UserDoc>(await col(C.users).orderBy("id").get());
}

/** 人員編號 → 姓名（畫面顯示回應者、操作者用）。 */
export async function userNames(): Promise<Map<number, string>> {
  return new Map((await listUsers()).map((user) => [user.id, user.name]));
}

// ───── 新增與修改 ─────

// ───── 經營者（AC-2.9） ─────

/** 目前的經營者（正常只有一位；經營者不能停用，所以一定是啟用中）。 */
export async function listOwners(): Promise<UserDoc[]> {
  return rows<UserDoc>(await col(C.users).where("roles", "array-contains", Role.owner).get());
}

const ownerNames = (owners: readonly UserDoc[]) => owners.map((owner) => owner.name).join("、");

const OWNER_ONLY_EDIT = "只有經營者本人可以修改經營者的資料";
const OWNER_ONLY_TRANSFER = "只有經營者可以把經營者移轉給其他人";
const OWNER_REQUIRED = "系統需要一位經營者，不能直接移除。要換人時，請到接任者的資料勾選「經營者」，權限會移轉過去。";
const OWNER_NO_DISABLE = "經營者不能停用。請先到接任者的資料勾選「經營者」，把經營者移轉出去。";

/** 經營者移轉後，原經營者保留其他角色；沒有其他角色時改為主管與系統管理員（維持原本能用的功能）。 */
function rolesAfterTransfer(roles: readonly Role[]): Role[] {
  const rest = orderedRoles(roles).filter((role) => role !== Role.owner);
  return rest.length > 0 ? rest : [Role.manager, Role.admin];
}

/** 新增人員（AC-2.1、AC-2.3）。 */
export async function createUser(input: UserInput, actorId: number | null): Promise<UserResult> {
  const errors = validateUserInput(input);
  if (hasErrors(errors)) return { ok: false, errors };

  return db().runTransaction(async (tx) => {
    if ((await tx.get(emailRef(input.email))).exists) {
      return { ok: false as const, errors: { email: DUPLICATE_EMAIL } };
    }
    if (input.roles.includes(Role.owner)) {
      // 還沒有經營者時才能直接新增一位；已經有的話要用「移轉」（編輯既有人員）
      const owners = rows<UserDoc>(await tx.get(col(C.users).where("roles", "array-contains", Role.owner)));
      if (owners.length > 0) {
        return {
          ok: false as const,
          errors: { roles: `已有經營者（${ownerNames(owners)}）。請先新增這位人員，再由經營者到他的資料勾選「經營者」移轉。` },
        };
      }
    }
    const [id] = await allocateIds(tx, [C.users]);
    const current = now();
    const user: UserDoc = {
      id,
      name: input.name,
      email: input.email,
      unit: input.unit,
      title: input.title,
      status: UserStatus.active,
      roles: orderedRoles(input.roles),
      activatedAt: current,
      createdAt: current,
      updatedAt: current,
    };
    tx.create(userRef(id), user);
    tx.create(emailRef(input.email), { userId: id });
    writeAudit(tx, {
      actorId,
      entity: "user",
      entityId: id,
      targetLabel: userLabel(input),
      action: "create",
      after: snapshot(input),
    });
    return { ok: true as const, userId: id };
  });
}

/** 除了指定人員以外，還有幾位啟用中的系統管理員。 */
async function countOtherActiveAdmins(excludeUserId: number): Promise<number> {
  const admins = await col(C.users).where("roles", "array-contains", Role.admin).where("status", "==", UserStatus.active).get();
  return admins.docs.filter((doc) => doc.id !== String(excludeUserId)).length;
}

const LAST_ADMIN_MESSAGE = "這是最後一位系統管理員，不能停用或移除管理員角色。請先指定另一位系統管理員。";

/** 編輯人員（AC-2.3、AC-2.6）。 */
export async function updateUser(userId: number, input: UserInput, actorId: number | null): Promise<UserResult> {
  const errors = validateUserInput(input);
  if (hasErrors(errors)) return { ok: false, errors };

  const user = await getUser(userId);
  if (!user) return { ok: false, errors: {}, message: "找不到這位人員" };

  // 經營者（AC-2.9）：只有經營者本人能改自己的資料、能把經營者移轉給別人；還沒有經營者時，管理員可以指定第一位
  const owners = await listOwners();
  const actorIsOwner = actorId === null || owners.some((owner) => owner.id === actorId);
  const wasOwner = user.roles.includes(Role.owner);
  const becomesOwner = !wasOwner && input.roles.includes(Role.owner);
  if (wasOwner && !actorIsOwner) return { ok: false, errors: {}, message: OWNER_ONLY_EDIT };
  if (wasOwner && !input.roles.includes(Role.owner)) return { ok: false, errors: { roles: OWNER_REQUIRED } };
  if (becomesOwner) {
    if (owners.length > 0 && !actorIsOwner) return { ok: false, errors: { roles: OWNER_ONLY_TRANSFER } };
    if (user.status !== UserStatus.active) return { ok: false, errors: { roles: "停用中的人員不能擔任經營者" } };
  }

  const removingAdmin = user.roles.includes(Role.admin) && !input.roles.includes(Role.admin);
  if (removingAdmin && user.status === UserStatus.active && (await countOtherActiveAdmins(userId)) === 0) {
    return { ok: false, errors: { roles: LAST_ADMIN_MESSAGE } };
  }

  const changes = changedFields(snapshot(user), snapshot(input));
  if (!changes) return { ok: true, userId };

  return db().runTransaction(async (tx) => {
    const emailChanged = input.email !== user.email;
    if (emailChanged && (await tx.get(emailRef(input.email))).exists) {
      return { ok: false as const, errors: { email: DUPLICATE_EMAIL } };
    }
    // 移轉：全系統只有一位經營者，原經營者在同一個交易中卸下
    const previousOwners = becomesOwner
      ? rows<UserDoc>(await tx.get(col(C.users).where("roles", "array-contains", Role.owner))).filter((owner) => owner.id !== userId)
      : [];
    for (const owner of previousOwners) {
      const roles = rolesAfterTransfer(owner.roles);
      tx.update(userRef(owner.id), { roles, updatedAt: now() });
      writeAudit(tx, {
        actorId,
        entity: "user",
        entityId: owner.id,
        targetLabel: userLabel(owner),
        action: "update",
        before: { roles: orderedRoles(owner.roles) },
        after: { roles },
      });
    }
    if (emailChanged) {
      tx.delete(emailRef(user.email));
      tx.create(emailRef(input.email), { userId });
    }
    tx.update(userRef(userId), {
      name: input.name,
      email: input.email,
      unit: input.unit,
      title: input.title,
      roles: orderedRoles(input.roles),
      updatedAt: now(),
    });
    writeAudit(tx, {
      actorId,
      entity: "user",
      entityId: userId,
      targetLabel: userLabel(input),
      action: "update",
      ...changes,
    });
    return { ok: true as const, userId };
  });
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
  const user = await getUser(userId);
  if (!user) return { ok: false, message: "找不到這位人員" };
  if (user.status === status) return { ok: true };

  const disabling = status === UserStatus.disabled;
  if (disabling && user.roles.includes(Role.owner)) return { ok: false, message: OWNER_NO_DISABLE };
  if (disabling && user.roles.includes(Role.admin) && (await countOtherActiveAdmins(userId)) === 0) {
    return { ok: false, message: LAST_ADMIN_MESSAGE };
  }

  await db().runTransaction(async (tx) => {
    const sessions = disabling ? await tx.get(col(C.sessions).where("userId", "==", userId)) : null;
    const current = now();
    if (disabling) {
      for (const doc of sessions!.docs) tx.delete(doc.ref);
      tx.update(userRef(userId), { status, updatedAt: current });
    } else {
      tx.update(userRef(userId), { status, activatedAt: current, updatedAt: current });
    }
    writeAudit(tx, {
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
