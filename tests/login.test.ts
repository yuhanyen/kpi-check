import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { C, col } from "@/lib/db";
import { listDevMails } from "@/lib/mail/send";
import { Role } from "@/lib/auth/roles";
import {
  adminSetPassword,
  consumeLoginToken,
  inspectLoginToken,
  requestLoginLink,
  resendFromToken,
  setPasswordWithToken,
} from "@/lib/auth/login";
import { hasPassword, LOGIN_FAILED_MESSAGE, loginWithPassword, setPassword } from "@/lib/auth/password";
import type { PasswordDoc } from "@/lib/models";
import { hashToken } from "@/lib/auth/token";
import { cleanUserInput, createUser, setUserStatus } from "@/lib/users";
import { resetClock, setClock } from "@/lib/time";
import { count, get, resetDb } from "./helpers";

const T0 = new Date("2026-12-01T01:00:00Z");

async function createStaff(email = "ming@example.com") {
  const result = await createUser(cleanUserInput({ name: "王小明", email, roles: [Role.staff] }), null);
  if (!result.ok) throw new Error("建立失敗");
  return result.userId;
}

/** 從開發信箱最新一封信取出設定密碼連結的 token */
async function latestToken(): Promise<string> {
  const [mail] = await listDevMails(1);
  const match = mail.html.match(/\/auth\/verify\?token=([A-Za-z0-9_-]+)/);
  if (!match) throw new Error("信中找不到設定密碼連結");
  return match[1];
}

beforeEach(async () => {
  await resetDb();
  setClock(() => T0);
});
afterEach(resetClock);

const PASSWORD = "correct-horse-9";

describe("Email 與密碼登入（AC-1.1）", () => {
  it("密碼正確：登入成功，不寄信（Email 不分大小寫）", async () => {
    const id = await createStaff();
    await setPassword(id, PASSWORD);
    expect(await loginWithPassword("  MING@example.com ", PASSWORD)).toEqual({ ok: true, userId: id });
    expect(await count(C.devMails)).toBe(0);
  });

  it("資料庫只存加鹽雜湊，不存密碼本身", async () => {
    const id = await createStaff();
    await setPassword(id, PASSWORD);
    const first = (await get<PasswordDoc>(C.passwords, id)).hash;
    expect(first).toMatch(/^scrypt\$/);
    expect(first).not.toContain(PASSWORD);
    await setPassword(id, PASSWORD);
    expect((await get<PasswordDoc>(C.passwords, id)).hash).not.toBe(first);
  });

  it("密碼錯誤、Email 不存在、尚未設定密碼、帳號停用：都顯示同一句錯誤", async () => {
    const id = await createStaff();
    const failed = { ok: false, error: LOGIN_FAILED_MESSAGE };
    expect(await loginWithPassword("ming@example.com", PASSWORD)).toEqual(failed);
    await setPassword(id, PASSWORD);
    expect(await loginWithPassword("ming@example.com", "wrong-password")).toEqual(failed);
    expect(await loginWithPassword("nobody@example.com", PASSWORD)).toEqual(failed);
    await setUserStatus(id, "disabled", null);
    expect(await loginWithPassword("ming@example.com", PASSWORD)).toEqual(failed);
  });

  it("沒填 Email 或密碼時提示", async () => {
    expect(await loginWithPassword("", PASSWORD)).toEqual({ ok: false, error: "請輸入 Email" });
    expect(await loginWithPassword("ming@example.com", "")).toEqual({ ok: false, error: "請輸入密碼" });
  });

  it("連續錯誤 5 次鎖定 15 分鐘，期間正確密碼也不能登入；時間到後恢復", async () => {
    const id = await createStaff();
    await setPassword(id, PASSWORD);
    for (let i = 0; i < 5; i++) await loginWithPassword("ming@example.com", "wrong-password");
    expect((await loginWithPassword("ming@example.com", PASSWORD)).ok).toBe(false);

    setClock(() => new Date(T0.getTime() + (15 * 60 - 1) * 1000));
    expect((await loginWithPassword("ming@example.com", PASSWORD)).ok).toBe(false);
    setClock(() => new Date(T0.getTime() + 15 * 60 * 1000));
    expect(await loginWithPassword("ming@example.com", PASSWORD)).toEqual({ ok: true, userId: id });
  });

  it("登入成功後，錯誤次數歸零", async () => {
    const id = await createStaff();
    await setPassword(id, PASSWORD);
    for (let i = 0; i < 4; i++) await loginWithPassword("ming@example.com", "wrong-password");
    expect((await loginWithPassword("ming@example.com", PASSWORD)).ok).toBe(true);
    for (let i = 0; i < 4; i++) await loginWithPassword("ming@example.com", "wrong-password");
    expect((await loginWithPassword("ming@example.com", PASSWORD)).ok).toBe(true);
  });
});

describe("用連結設定密碼（AC-1.2、AC-1.7）", () => {
  it("設定後可用新密碼登入；連結只能用一次", async () => {
    const id = await createStaff();
    await requestLoginLink("ming@example.com");
    const token = await latestToken();
    expect(await setPasswordWithToken(token, PASSWORD)).toEqual({ ok: true, userId: id });
    expect((await loginWithPassword("ming@example.com", PASSWORD)).ok).toBe(true);
    expect(await setPasswordWithToken(token, "another-password")).toEqual({ ok: false });
    expect((await loginWithPassword("ming@example.com", "another-password")).ok).toBe(false);
  });

  it("密碼太短：提示原因，連結不消耗，可以重填", async () => {
    await createStaff();
    await requestLoginLink("ming@example.com");
    const token = await latestToken();
    expect(await setPasswordWithToken(token, "short")).toEqual({ ok: false, error: "密碼至少要 8 個字元" });
    expect(await inspectLoginToken(token)).toBe("valid");
    expect((await setPasswordWithToken(token, PASSWORD)).ok).toBe(true);
  });

  it("重設密碼：舊密碼失效、解除鎖定，其他裝置的登入狀態也失效", async () => {
    const id = await createStaff();
    await setPassword(id, "old-password-1");
    await col(C.sessions).doc("x").create({ userId: id, expiresAt: new Date("2030-01-01T00:00:00Z"), createdAt: new Date() });
    for (let i = 0; i < 5; i++) await loginWithPassword("ming@example.com", "wrong-password");

    await requestLoginLink("ming@example.com");
    expect((await setPasswordWithToken(await latestToken(), PASSWORD)).ok).toBe(true);
    expect(await count(C.sessions, { userId: id })).toBe(0);
    expect((await loginWithPassword("ming@example.com", "old-password-1")).ok).toBe(false);
    expect((await loginWithPassword("ming@example.com", PASSWORD)).ok).toBe(true);
  });
});

describe("申請設定密碼連結（AC-1.2）", () => {
  it("啟用中的人員收到設定密碼信（Email 不分大小寫）", async () => {
    await createStaff();
    expect(await requestLoginLink("  MING@example.com ")).toEqual({ ok: true });
    const mails = await listDevMails();
    expect(mails).toHaveLength(1);
    expect(mails[0].to).toBe("ming@example.com");
    expect(mails[0].subject).toContain("設定密碼");
  });

  it("不存在的 Email：回傳相同結果，但不寄信", async () => {
    expect(await requestLoginLink("nobody@example.com")).toEqual({ ok: true });
    expect(await count(C.devMails)).toBe(0);
  });

  it("已停用的 Email：回傳相同結果，但不寄信", async () => {
    const id = await createStaff();
    await setUserStatus(id, "disabled", null);
    expect(await requestLoginLink("ming@example.com")).toEqual({ ok: true });
    expect(await count(C.devMails)).toBe(0);
  });

  it("Email 格式錯誤時提示", async () => {
    expect(await requestLoginLink("abc")).toEqual({ ok: false, error: "Email 格式不正確" });
  });

  it("資料庫只存 token 雜湊值", async () => {
    await createStaff();
    await requestLoginLink("ming@example.com");
    const token = await latestToken();
    expect(await count(C.authTokens)).toBe(1);
    expect((await col(C.authTokens).doc(token).get()).exists).toBe(false);
    expect((await col(C.authTokens).doc(hashToken(token)).get()).exists).toBe(true);
  });
});

describe("設定密碼連結只能使用一次、15 分鐘內有效（AC-1.2、AC-1.3）", () => {
  it("開啟設定密碼頁不消耗；第一次使用成功，第二次失敗", async () => {
    const id = await createStaff();
    await requestLoginLink("ming@example.com");
    const token = await latestToken();

    expect(await inspectLoginToken(token)).toBe("valid");
    expect(await inspectLoginToken(token)).toBe("valid");
    expect(await consumeLoginToken(token)).toBe(id);
    expect(await consumeLoginToken(token)).toBeNull();
    expect(await inspectLoginToken(token)).toBe("used");
  });

  it("14 分 59 秒仍有效，15 分鐘後失效", async () => {
    await createStaff();
    await requestLoginLink("ming@example.com");
    const token = await latestToken();

    setClock(() => new Date(T0.getTime() + (15 * 60 - 1) * 1000));
    expect(await inspectLoginToken(token)).toBe("valid");

    setClock(() => new Date(T0.getTime() + 15 * 60 * 1000));
    expect(await inspectLoginToken(token)).toBe("expired");
    expect(await consumeLoginToken(token)).toBeNull();
  });

  it("失效的連結可以重新寄送，寄給同一個 Email", async () => {
    await createStaff();
    await requestLoginLink("ming@example.com");
    const oldToken = await latestToken();
    await consumeLoginToken(oldToken);

    await resendFromToken(oldToken);
    const newToken = await latestToken();
    expect(newToken).not.toBe(oldToken);
    expect(await inspectLoginToken(newToken)).toBe("valid");
    expect(await count(C.devMails)).toBe(2);
  });

  it("亂打的 token 視為無效，也不會寄信", async () => {
    expect(await inspectLoginToken("not-a-real-token")).toBe("invalid");
    await resendFromToken("not-a-real-token");
    expect(await count(C.devMails)).toBe(0);
  });

  it("帳號停用後，未使用的連結也不能用", async () => {
    const id = await createStaff();
    await requestLoginLink("ming@example.com");
    const token = await latestToken();
    await createUser(cleanUserInput({ name: "管理員", email: "admin@example.com", roles: [Role.admin] }), null);
    await setUserStatus(id, "disabled", null);
    expect(await inspectLoginToken(token)).toBe("invalid");
    expect(await consumeLoginToken(token)).toBeNull();
  });
});

describe("系統管理員替人員設定密碼（AC-2.10）", () => {
  async function createAdmin() {
    const result = await createUser(cleanUserInput({ name: "管理員", email: "admin@example.com", roles: [Role.admin] }), null);
    if (!result.ok) throw new Error("建立失敗");
    return result.userId;
  }

  it("設定後本人可以直接用這組密碼登入，並留下不含密碼的稽核紀錄", async () => {
    const adminId = await createAdmin();
    const id = await createStaff();
    expect(await hasPassword(id)).toBe(false);
    const audits = await count(C.auditLogs);

    expect(await adminSetPassword(adminId, id, "init-pass-1")).toEqual({ ok: true });
    expect(await hasPassword(id)).toBe(true);
    expect(await loginWithPassword("ming@example.com", "init-pass-1")).toEqual({ ok: true, userId: id });

    const logs = (await col(C.auditLogs).get()).docs.map((doc) => doc.data());
    expect(logs).toHaveLength(audits + 1);
    const log = logs.find((item) => item.action === "set_password");
    expect(log).toMatchObject({ actorId: adminId, entity: "user", entityId: String(id) });
    expect(JSON.stringify(logs)).not.toContain("init-pass-1");
  });

  it("重設密碼：舊密碼失效、解除鎖定，本人在其他裝置的登入全部登出", async () => {
    const adminId = await createAdmin();
    const id = await createStaff();
    await setPassword(id, "old-password-1");
    for (let i = 0; i < 5; i++) await loginWithPassword("ming@example.com", "wrong-password");
    await col(C.sessions).doc("x").create({ userId: id, expiresAt: new Date("2030-01-01T00:00:00Z"), createdAt: new Date() });

    expect(await adminSetPassword(adminId, id, "new-password-1")).toEqual({ ok: true });
    expect(await count(C.sessions, { userId: id })).toBe(0);
    expect((await loginWithPassword("ming@example.com", "old-password-1")).ok).toBe(false);
    expect(await loginWithPassword("ming@example.com", "new-password-1")).toEqual({ ok: true, userId: id });
  });

  it("替自己設定時不會把自己登出", async () => {
    const adminId = await createAdmin();
    await col(C.sessions).doc("mine").create({ userId: adminId, expiresAt: new Date("2030-01-01T00:00:00Z"), createdAt: new Date() });
    expect(await adminSetPassword(adminId, adminId, "my-new-pass-1")).toEqual({ ok: true });
    expect(await count(C.sessions, { userId: adminId })).toBe(1);
  });

  it("密碼太短或找不到人員時拒絕，不寫入任何資料", async () => {
    const adminId = await createAdmin();
    const id = await createStaff();
    expect(await adminSetPassword(adminId, id, "short")).toEqual({ ok: false, error: "密碼至少要 8 個字元" });
    expect(await adminSetPassword(adminId, 9999, "long-enough-1")).toEqual({ ok: false, error: "找不到這位人員" });
    expect(await hasPassword(id)).toBe(false);
  });

  it("管理員也可以替經營者設定密碼（Q-33）", async () => {
    const adminId = await createAdmin();
    const owner = await createUser(cleanUserInput({ name: "經營者", email: "owner@example.com", roles: [Role.owner] }), adminId);
    if (!owner.ok) throw new Error("建立失敗");

    expect(await adminSetPassword(adminId, owner.userId, "owner-pass-1")).toEqual({ ok: true });
    expect(await loginWithPassword("owner@example.com", "owner-pass-1")).toEqual({ ok: true, userId: owner.userId });
  });
});
