/**
 * 信件連結的限定用途憑證（FR-1、spec.md 第 7 節：不可預測、有時效、限定用途、資料庫只存雜湊值）。
 * - 免登入填報連結（催填信，AC-5.3）：只能開啟本人「指定日期」的填報頁，有效至隔天 23:59。
 * - 信件動作連結（總集合信，AC-6.4、AC-6.5）：只能對指定成果執行指定動作（👍 或 ⭐），7 天有效；
 *   開啟連結只顯示確認頁，按「確認」才記錄。
 */
import { C, col, data } from "@/lib/db";
import { Role, TokenPurpose, UserStatus } from "@/lib/enums";
import { effectiveRoles } from "@/lib/auth/roles";
import type { AuthTokenDoc, EntryDoc } from "@/lib/models";
import { generateToken, hashToken } from "@/lib/auth/token";
import { ensureReaction, type ReviewResult } from "@/lib/reviews";
import { getUser } from "@/lib/users";
import { addDays, endOfTaipeiDay, isValidDateString, now } from "@/lib/time";

export const ACTION_TOKEN_DAYS = 7;
export type LinkAction = "like" | "star";

const tokenRef = (token: string) => col(C.authTokens).doc(hashToken(token));

async function findToken(token: string, purpose: TokenPurpose) {
  if (!token || token.length > 100) return null;
  const record = data<AuthTokenDoc>(await tokenRef(token).get());
  if (!record || record.purpose !== purpose) return null;
  const user = await getUser(record.userId);
  return user ? { record, user } : null;
}

async function issue(userId: number, purpose: TokenPurpose, target: object, expiresAt: Date): Promise<string> {
  const token = generateToken();
  const record: AuthTokenDoc = { userId, purpose, target: JSON.stringify(target), expiresAt, usedAt: null, createdAt: now() };
  await tokenRef(token).create(record);
  return token;
}

// ───── 免登入填報連結 ─────

export async function issueFillToken(userId: number, date: string): Promise<string> {
  return issue(userId, TokenPurpose.fill, { date }, endOfTaipeiDay(addDays(date, 1)));
}

export type FillTokenCheck =
  | { status: "valid"; userId: number; userName: string; date: string }
  | { status: "expired" | "invalid" };

/** 檢查免登入填報連結。每次開啟頁面與送出表單都要重新檢查。 */
export async function checkFillToken(token: string): Promise<FillTokenCheck> {
  const found = await findToken(token, TokenPurpose.fill);
  if (!found) return { status: "invalid" };
  const { record, user } = found;
  if (user.status !== UserStatus.active || !user.roles.includes(Role.staff)) return { status: "invalid" };
  const date = (JSON.parse(record.target ?? "{}") as { date?: string }).date;
  if (!date || !isValidDateString(date)) return { status: "invalid" };
  if (record.expiresAt <= now()) return { status: "expired" };
  return { status: "valid", userId: user.id, userName: user.name, date };
}

// ───── 信件動作連結 ─────

export async function issueActionToken(managerId: number, entryId: number, action: LinkAction): Promise<string> {
  return issue(managerId, TokenPurpose.action, { entryId, action }, new Date(now().getTime() + ACTION_TOKEN_DAYS * 24 * 60 * 60 * 1000));
}

export type ActionTokenCheck =
  | {
      status: "valid" | "used";
      managerId: number;
      action: LinkAction;
      entry: { id: number; workDate: string; content: string; quantValue: number | null; quantUnit: string | null; userName: string };
    }
  | { status: "expired" | "invalid" };

/** 檢查信件動作連結（確認頁用，不記錄任何回應）。 */
export async function checkActionToken(token: string): Promise<ActionTokenCheck> {
  const found = await findToken(token, TokenPurpose.action);
  if (!found) return { status: "invalid" };
  const { record, user } = found;
  // 經營者自動具備主管權限，信中的 👍／⭐ 連結一樣可以用
  if (user.status !== UserStatus.active || !effectiveRoles(user.roles).includes(Role.manager)) return { status: "invalid" };
  const target = JSON.parse(record.target ?? "{}") as { entryId?: number; action?: string };
  if (!target.entryId || (target.action !== "like" && target.action !== "star")) return { status: "invalid" };
  if (record.expiresAt <= now()) return { status: "expired" };

  const entry = data<EntryDoc>(await col(C.entries).doc(String(target.entryId)).get());
  if (!entry) return { status: "invalid" };
  const owner = await getUser(entry.userId);
  return {
    status: record.usedAt ? "used" : "valid",
    managerId: user.id,
    action: target.action,
    entry: {
      id: entry.id,
      workDate: entry.workDate,
      content: entry.content,
      quantValue: entry.quantValue,
      quantUnit: entry.quantUnit,
      userName: owner?.name ?? "",
    },
  };
}

/** 在確認頁按下「確認」（POST）：記錄回應並標記連結已使用。 */
export async function confirmActionToken(token: string): Promise<ReviewResult | { ok: false; message: string; expired: true }> {
  const check = await checkActionToken(token);
  if (!("entry" in check)) return { ok: false, message: "連結已失效", expired: true };
  const result = await ensureReaction(check.managerId, check.entry.id, check.action);
  if (result.ok && check.status === "valid") {
    await tokenRef(token).update({ usedAt: now() });
  }
  return result;
}
