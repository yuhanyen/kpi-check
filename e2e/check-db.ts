/**
 * 端對端驗證用：唯讀查詢開發資料庫，輸出一行 JSON。
 * 用法：npx tsx e2e/check-db.ts <查詢> [參數]
 *   ai <成果編號>        最新一次初評的狀態、版本與實際送給 AI 的資料（AC-11.5）
 *   rubric-versions      評分標準版本數（AC-13.3）
 *   token <原始 token>   資料庫是否存原文、是否存雜湊值（spec.md 第 7 節）
 *   reactions <成果編號> 該筆成果的回應筆數（AC-6.4）
 */
import "dotenv/config";
import { C, closeDb, col, rows } from "@/lib/db";
import type { AiEvaluationDoc } from "@/lib/models";
import { hashToken } from "@/lib/auth/token";

const size = async (query: FirebaseFirestore.Query) => (await query.count().get()).data().count;
/** authTokens 以雜湊值為文件 id */
const tokenExists = async (id: string) => (id && !id.includes("/") ? ((await col(C.authTokens).doc(id).get()).exists ? 1 : 0) : 0);

async function main() {
  const [query, arg] = process.argv.slice(2);
  let result: unknown;
  if (query === "ai") {
    const evaluations = rows<AiEvaluationDoc>(await col(C.aiEvaluations).where("entryId", "==", Number(arg)).get());
    const evaluation = evaluations.sort((a, b) => a.id.localeCompare(b.id)).at(-1);
    result = evaluation
      ? {
          status: evaluation.status,
          attempts: evaluation.attempts,
          rubricVersion: evaluation.rubricVersion ?? null,
          request: evaluation.requestJson ? JSON.parse(evaluation.requestJson) : null,
        }
      : null;
  } else if (query === "rubric-versions") {
    result = await size(col(C.rubricVersions));
  } else if (query === "token") {
    result = { raw: await tokenExists(arg), hashed: await tokenExists(hashToken(arg)) };
  } else if (query === "reactions") {
    result = await size(col(C.reactions).where("entryId", "==", Number(arg)));
  } else {
    throw new Error(`不認識的查詢：${query}`);
  }
  console.log(JSON.stringify(result));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => closeDb());
