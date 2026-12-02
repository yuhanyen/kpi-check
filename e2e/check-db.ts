/**
 * 端對端驗證用：唯讀查詢開發資料庫，輸出一行 JSON。
 * 用法：npx tsx e2e/check-db.ts <查詢> [參數]
 *   ai <成果編號>        最新一次初評的狀態、版本與實際送給 AI 的資料（AC-11.5）
 *   rubric-versions      評分標準版本數（AC-13.3）
 *   token <原始 token>   資料庫是否存原文、是否存雜湊值（spec.md 第 7 節）
 *   reactions <成果編號> 該筆成果的回應筆數（AC-6.4）
 */
import "dotenv/config";
import { prisma } from "@/lib/db";
import { hashToken } from "@/lib/auth/token";

async function main() {
  const [query, arg] = process.argv.slice(2);
  let result: unknown;
  if (query === "ai") {
    const evaluation = await prisma.aiEvaluation.findFirst({
      where: { entryId: Number(arg) },
      orderBy: { id: "desc" },
      include: { rubricVersion: { select: { version: true } } },
    });
    result = evaluation && {
      status: evaluation.status,
      attempts: evaluation.attempts,
      rubricVersion: evaluation.rubricVersion?.version ?? null,
      request: evaluation.requestJson ? JSON.parse(evaluation.requestJson) : null,
    };
  } else if (query === "rubric-versions") {
    result = await prisma.rubricVersion.count();
  } else if (query === "token") {
    result = {
      raw: await prisma.authToken.count({ where: { tokenHash: arg } }),
      hashed: await prisma.authToken.count({ where: { tokenHash: hashToken(arg) } }),
    };
  } else if (query === "reactions") {
    result = await prisma.reaction.count({ where: { entryId: Number(arg) } });
  } else {
    throw new Error(`不認識的查詢：${query}`);
  }
  console.log(JSON.stringify(result));
}

main().finally(() => prisma.$disconnect());
