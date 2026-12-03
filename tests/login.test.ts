import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { C, col } from "@/lib/db";
import { listDevMails } from "@/lib/mail/send";
import { Role } from "@/lib/auth/roles";
import {
  consumeLoginToken,
  inspectLoginToken,
  requestLoginLink,
  resendFromToken,
} from "@/lib/auth/login";
import { hashToken } from "@/lib/auth/token";
import { cleanUserInput, createUser, setUserStatus } from "@/lib/users";
import { resetClock, setClock } from "@/lib/time";
import { count, resetDb } from "./helpers";

const T0 = new Date("2026-12-01T01:00:00Z");

async function createStaff(email = "ming@example.com") {
  const result = await createUser(cleanUserInput({ name: "王小明", email, roles: [Role.staff] }), null);
  if (!result.ok) throw new Error("建立失敗");
  return result.userId;
}

/** 從開發信箱最新一封信取出登入連結的 token */
async function latestToken(): Promise<string> {
  const [mail] = await listDevMails(1);
  const match = mail.html.match(/\/auth\/verify\?token=([A-Za-z0-9_-]+)/);
  if (!match) throw new Error("信中找不到登入連結");
  return match[1];
}

beforeEach(async () => {
  await resetDb();
  setClock(() => T0);
});
afterEach(resetClock);

describe("申請登入連結（AC-1.1、AC-1.2）", () => {
  it("啟用中的人員收到登入信（Email 不分大小寫）", async () => {
    await createStaff();
    expect(await requestLoginLink("  MING@example.com ")).toEqual({ ok: true });
    const mails = await listDevMails();
    expect(mails).toHaveLength(1);
    expect(mails[0].to).toBe("ming@example.com");
    expect(mails[0].subject).toContain("登入連結");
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

describe("登入連結只能使用一次、15 分鐘內有效（AC-1.1、AC-1.3）", () => {
  it("開啟確認頁不消耗；第一次登入成功，第二次失敗", async () => {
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

  it("帳號停用後，未使用的連結也不能登入", async () => {
    const id = await createStaff();
    await requestLoginLink("ming@example.com");
    const token = await latestToken();
    await createUser(cleanUserInput({ name: "管理員", email: "admin@example.com", roles: [Role.admin] }), null);
    await setUserStatus(id, "disabled", null);
    expect(await inspectLoginToken(token)).toBe("invalid");
    expect(await consumeLoginToken(token)).toBeNull();
  });
});
