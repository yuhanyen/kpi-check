import "server-only";
import { cache } from "react";
import { io } from "next/cache";
import { cookies } from "next/headers";
import { C, col, data } from "@/lib/db";
import { UserStatus } from "@/lib/enums";
import type { SessionDoc } from "@/lib/models";
import { generateToken, hashToken } from "@/lib/auth/token";
import type { Role } from "@/lib/auth/roles";
import { getUser } from "@/lib/users";
import { now } from "@/lib/time";

const COOKIE_NAME = "kpi_session";
/** 登入狀態維持天數（AC-1.6） */
export const SESSION_DAYS = 7;

export type CurrentUser = {
  id: number;
  name: string;
  email: string;
  roles: Role[];
};

/** 建立登入狀態並寫入 cookie（只能在 Server Action 或 Route Handler 呼叫）。 */
export async function createSession(userId: number): Promise<void> {
  const token = generateToken();
  const expiresAt = new Date(now().getTime() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  const session: SessionDoc = { userId, expiresAt, createdAt: now() };
  await col(C.sessions).doc(hashToken(token)).create(session);

  (await cookies()).set(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
}

/**
 * 取得目前登入的使用者；未登入、登入過期或帳號已停用時回傳 null。
 * 用 React cache 讓同一個請求內只查一次資料庫。
 */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const token = (await cookies()).get(COOKIE_NAME)?.value;
  if (!token) return null;

  // 登入是否過期要用「請求當下」的時間判斷；預先產生頁面（含預先載入）時在此停下
  await io();

  const session = data<SessionDoc>(await col(C.sessions).doc(hashToken(token)).get());
  if (!session || session.expiresAt <= now()) return null;
  const user = await getUser(session.userId);
  if (!user || user.status !== UserStatus.active) return null;

  return { id: user.id, name: user.name, email: user.email, roles: user.roles };
});

/** 登出：刪除資料庫中的登入狀態並清除 cookie。 */
export async function destroySession(): Promise<void> {
  const store = await cookies();
  const token = store.get(COOKIE_NAME)?.value;
  if (token) await col(C.sessions).doc(hashToken(token)).delete();
  store.delete(COOKIE_NAME);
}
