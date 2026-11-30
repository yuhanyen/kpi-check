/**
 * 寄一封測試信，檢查寄信功能與中文顯示。
 * 用法：npm run mail:test [-- 收件者Email]
 * MAIL_MODE=dev 時，信件會出現在 http://localhost:3000/dev/mailbox
 */
import "dotenv/config";
import { prisma } from "@/lib/db";
import { sendMail } from "@/lib/mail/send";
import { formatTaipeiDateTime, now } from "@/lib/time";

async function main() {
  const to = process.argv[2] ?? "test@example.com";
  const sentAt = formatTaipeiDateTime(now());

  await sendMail({
    to,
    subject: "測試信：中文顯示檢查",
    html: [
      "<p>這是一封測試信。</p>",
      `<p>寄出時間（台灣時間）：${sentAt}</p>`,
      "<p>繁體中文、全形符號「」（）、表情符號 👍 ⭐ 都應正常顯示。</p>",
    ].join(""),
  });

  console.log(`已寄出測試信給 ${to}（MAIL_MODE=${process.env.MAIL_MODE ?? "dev"}，台灣時間 ${sentAt}）`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
