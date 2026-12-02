/**
 * 端對端驗證用：直接呼叫共用判斷功能，查詢開發資料庫中某日是否為工作日、某人是否應填。
 * 用法：npx tsx e2e/check-day.ts 2026-12-02 2026-12-05,mei@example.com
 *   每個參數是「日期」或「日期,Email」；輸出 JSON 陣列。
 */
import "dotenv/config";
import { C, closeDb, col, rows } from "@/lib/db";
import type { UserDoc } from "@/lib/models";
import { isWorkday } from "@/lib/calendar";
import { getFillRequirement } from "@/lib/fill-requirement";

async function main() {
  const results = [];
  for (const arg of process.argv.slice(2)) {
    const [date, email] = arg.split(",");
    const result: Record<string, unknown> = { date, workday: await isWorkday(date) };
    if (email) {
      const [user] = rows<UserDoc>(await col(C.users).where("email", "==", email.trim().toLowerCase()).limit(1).get());
      result.email = email;
      result.requirement = user ? await getFillRequirement(user.id, date) : null;
    }
    results.push(result);
  }
  console.log(JSON.stringify(results));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => closeDb());
