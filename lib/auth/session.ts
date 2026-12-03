import "server-only";
import { cache } from "react";
import { io } from "next/cache";
import { cookies } from "next/headers";
import { C, col, data } from "@/lib/db";
import { UserStatus } from "@/lib/enums";
import type { SessionDoc } from "@/lib/models";
import { generateToken, hashToken } from "@/lib/auth/token";
import { effectiveRoles, type Role } from "@/lib/auth/roles";
import { viewAsError } from "@/lib/auth/view-as";
import { getUser } from "@/lib/users";
import { now } from "@/lib/time";

const COOKIE_NAME = "kpi_session";
/** 登入狀態維持天數（AC-1.6） */
export const SESSION_DAYS = 7;

export type CurrentUser = {
  id: number;
  name: string;
  email: string;
  /** 實際擁有的權限（經營者已含主管與系統管理員，見 effectiveRoles） */
  roles: Role[];
  /** 管理員正在以這個身份檢視時才有（AC-2.7）：實際登入的管理員。檢視期間不能修改資料。 */
  viewAs?: { adminId: number; adminName: string };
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

type LoadedSession = { tokenHash: string; session: SessionDoc; user: CurrentUser };

/** 讀出登入狀態與「實際登入」的使用者（不看檢視身份、不快取）；未登入、過期或帳號停用時回傳 null。 */
async function loadSession(): Promise<LoadedSession | null> {
  const token = (await cookies()).get(COOKIE_NAME)?.value;
  if (!token) return null;

  // 登入是否過期要用「請求當下」的時間判斷；預先產生頁面（含預先載入）時在此停下
  await io();

  const tokenHash = hashToken(token);
  const session = data<SessionDoc>(await col(C.sessions).doc(tokenHash).get());
  if (!session || session.expiresAt <= now()) return null;
  const user = await getUser(session.userId);
  if (!user || user.status !== UserStatus.active) return null;

  return { tokenHash, session, user: { id: user.id, name: user.name, email: user.email, roles: effectiveRoles(user.roles) } };
}

/**
 * 取得目前登入的使用者；未登入、登入過期或帳號已停用時回傳 null。
 * 管理員正在「切換身份檢視」時，回傳被檢視的人員（附 viewAs）；
 * 管理員失去管理員角色、或被檢視的人員不存在或已停用時，檢視自動失效，回到管理員本人。
 * 用 React cache 讓同一個請求內只查一次資料庫。
 */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const loaded = await loadSession();
  if (!loaded) return null;
  const { session, user } = loaded;

  if (session.viewAsUserId) {
    const target = await getUser(session.viewAsUserId);
    if (target && viewAsError(user, target) === null) {
      return {
        id: target.id,
        name: target.name,
        email: target.email,
        roles: effectiveRoles(target.roles),
        viewAs: { adminId: user.id, adminName: user.name },
      };
    }
  }
  return user;
});

/**
 * 實際登入的使用者（不看檢視身份）。只給「開始／結束檢視」使用；
 * 不經過 getCurrentUser 的快取，這樣動作完成後重新產生的畫面會讀到新的身份。
 */
export async function getRealUser(): Promise<CurrentUser | null> {
  return (await loadSession())?.user ?? null;
}

/** 設定或清除（null）目前登入狀態的檢視身份；回傳原本的檢視對象編號。 */
export async function setViewAs(userId: number | null): Promise<number | null> {
  const loaded = await loadSession();
  if (!loaded) return null;
  await col(C.sessions).doc(loaded.tokenHash).update({ viewAsUserId: userId });
  return loaded.session.viewAsUserId ?? null;
}

/** 登出：刪除資料庫中的登入狀態並清除 cookie。 */
export async function destroySession(): Promise<void> {
  const store = await cookies();
  const token = store.get(COOKIE_NAME)?.value;
  if (token) await col(C.sessions).doc(hashToken(token)).delete();
  store.delete(COOKIE_NAME);
}
