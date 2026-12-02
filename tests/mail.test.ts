import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { C } from "@/lib/db";
import type { EmailLogDoc } from "@/lib/models";
import { Role } from "@/lib/auth/roles";
import { requestLoginLink } from "@/lib/auth/login";
import { MAIL_RETRY_MINUTES, processMailRetries, saveDevMail, sendLoggedMail, setMailTransportForTest, type MailMessage } from "@/lib/mail/send";
import { resetClock, setClock } from "@/lib/time";
import { all, count, makeUser, resetDb, taipei } from "./helpers";

let clock: Date;
beforeEach(async () => {
  await resetDb();
  clock = taipei("2026-12-07T16:30");
  setClock(() => clock);
});
afterEach(() => {
  resetClock();
  setMailTransportForTest(null);
});

const message = (to: string): MailMessage => ({ to, subject: "測試", html: "<p>內容</p>" });

describe("AC-13.5 寄信紀錄", () => {
  it("成功寄出時記錄類型、收件者、預定時間、實際寄出時間與狀態", async () => {
    const userId = await makeUser("mei@example.com", [Role.staff]);
    expect(await sendLoggedMail({ type: "reminder", toUserId: userId, message: message("mei@example.com"), scheduledAt: taipei("2026-12-07T16:30") })).toBe(true);
    const [log] = await all<EmailLogDoc>(C.emailLogs);
    expect(log).toMatchObject({ type: "reminder", toEmail: "mei@example.com", toUserId: userId, status: "sent", attempts: 1, error: null });
    expect(log.scheduledAt).toEqual(taipei("2026-12-07T16:30"));
    expect(log.sentAt).toEqual(clock);
    expect(await count(C.devMails)).toBe(1);
  });
});

describe("AC-5.5 寄送失敗記錄原因，10 分鐘後重試一次", () => {
  it("第一次失敗 → 重試中；10 分鐘後重試成功", async () => {
    setMailTransportForTest(async () => {
      throw new Error("Connection refused (smtp.invalid:587)");
    });
    expect(await sendLoggedMail({ type: "reminder", message: message("a@example.com") })).toBe(false);
    let [log] = await all<EmailLogDoc>(C.emailLogs);
    expect(log).toMatchObject({ status: "retrying", attempts: 1, error: "Connection refused (smtp.invalid:587)" });
    expect(log.nextRetryAt).toEqual(new Date(clock.getTime() + MAIL_RETRY_MINUTES * 60_000));

    setMailTransportForTest(null);
    clock = new Date(clock.getTime() + 9 * 60_000);
    expect(await processMailRetries()).toBe(0);
    clock = new Date(clock.getTime() + 60_000);
    expect(await processMailRetries()).toBe(1);
    [log] = await all<EmailLogDoc>(C.emailLogs);
    expect(log).toMatchObject({ status: "sent", attempts: 2 });
  });

  it("重試仍失敗就標示失敗，且不影響其他人的信", async () => {
    setMailTransportForTest(async (m) => {
      if (m.to === "bad@example.com") throw new Error("信箱不存在");
      await saveDevMail(m);
    });
    await sendLoggedMail({ type: "reminder", message: message("bad@example.com") });
    await sendLoggedMail({ type: "reminder", message: message("good@example.com") });
    clock = new Date(clock.getTime() + MAIL_RETRY_MINUTES * 60_000);
    await processMailRetries();
    const logs = await all<EmailLogDoc>(C.emailLogs);
    expect(logs.map((l) => [l.toEmail, l.status, l.attempts])).toEqual([
      ["bad@example.com", "failed", 2],
      ["good@example.com", "sent", 1],
    ]);
    expect(logs[0].error).toBe("信箱不存在");
    // 失敗後不再重試
    clock = new Date(clock.getTime() + 60 * 60_000);
    expect(await processMailRetries()).toBe(0);
  });
});

describe("AC-13.7 所有類型的信件都依同樣規則處理", () => {
  it("登入信寄送失敗也記錄並排定重試", async () => {
    await makeUser("mei@example.com", [Role.staff]);
    setMailTransportForTest(async () => {
      throw new Error("SMTP 驗證失敗");
    });
    await requestLoginLink("mei@example.com");
    expect((await all<EmailLogDoc>(C.emailLogs))[0]).toMatchObject({ type: "login", status: "retrying", error: "SMTP 驗證失敗" });
  });
});
