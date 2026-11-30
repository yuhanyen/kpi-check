/**
 * 建立系統管理者（task.md T1-1）。
 * 用法：npm run create-admin -- --name 王小明 --email a@example.com
 */
import "dotenv/config";
import { parseArgs } from "node:util";
import { prisma } from "@/lib/db";
import { Role } from "@/lib/auth/roles";
import { cleanUserInput, createUser } from "@/lib/users";

async function main() {
  const { values } = parseArgs({
    options: {
      name: { type: "string" },
      email: { type: "string" },
    },
  });

  const input = cleanUserInput({
    name: values.name,
    email: values.email,
    roles: [Role.admin],
  });
  // 稽核紀錄的操作者記為 null（系統指令）
  const result = await createUser(input, null);

  if (!result.ok) {
    console.error("建立失敗：");
    for (const message of Object.values(result.errors)) console.error(`- ${message}`);
    if (result.message) console.error(`- ${result.message}`);
    console.error("用法：npm run create-admin -- --name 王小明 --email a@example.com");
    process.exitCode = 1;
    return;
  }

  console.log(`已建立系統管理者：${input.name}（${input.email}），編號 ${result.userId}`);
  console.log("請到登入頁輸入此 Email 取得登入連結。");
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
