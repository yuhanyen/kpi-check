import "server-only";
import { cache } from "react";
import { io } from "next/cache";
import { cookies } from "next/headers";
import { UserStatus } from "@/generated/prisma/enums";
import { prisma } from "@/lib/db";
import { generateToken, hashToken } from "@/lib/auth/token";
import type { Role } from "@/lib/auth/roles";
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
  await prisma.session.create({ data: { userId, tokenHash: hashToken(token), expiresAt } });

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

  const session = await prisma.session.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { user: { include: { roles: true } } },
  });
  if (!session || session.expiresAt <= now() || session.user.status !== UserStatus.active) {
    return null;
  }

  const { user } = session;
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    roles: user.roles.map((r) => r.role),
  };
});

/** 登出：刪除資料庫中的登入狀態並清除 cookie。 */
export async function destroySession(): Promise<void> {
  const store = await cookies();
  const token = store.get(COOKIE_NAME)?.value;
  if (token) {
    await prisma.session.deleteMany({ where: { tokenHash: hashToken(token) } });
  }
  store.delete(COOKIE_NAME);
}
