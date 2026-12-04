/**
 * 補齊既有模擬資料的成果筆數：模擬同仁只填 1 筆成果的日子，補到 2～3 筆。
 * 只處理 seed 建立的模擬人員（seed-data.ts 的 PEOPLE，@example.com），其他人的資料完全不動；
 * 既有的成果、評分、留言都保留。新補的成果是「尚未回應」，並跑一次模擬的 AI 初評（不呼叫外部服務）。
 * 重複執行不會再補（已經沒有只填 1 筆的日子）。
 *
 * 用法：
 *   npm run seed:topup                       只列出會補幾筆，不寫入
 *   npm run seed:topup -- --apply            寫入本機模擬器
 *   npm run seed:topup -- --production <專案代號> [--apply]
 *                                            對 .env 所指的正式資料庫執行
 */
import "dotenv/config";
import { parseArgs } from "node:util";
import { closeDb } from "@/lib/db";
import { mockProvider } from "@/lib/ai/mock";
import { setAiProviderForTest } from "@/lib/ai/provider";
import { enqueueEvaluation, processEvaluation } from "@/lib/ai/queue";
import { addEntryRecord, entriesOf } from "@/lib/entries";
import { resetClock, setClock } from "@/lib/time";
import { listUsers } from "@/lib/users";
import { chance, pick, pickKind, PEOPLE, POOLS } from "./seed-data";

async function main() {
  const { values } = parseArgs({ options: { apply: { type: "boolean" }, production: { type: "string" } } });

  const host = process.env.FIRESTORE_EMULATOR_HOST;
  const project = process.env.FIREBASE_PROJECT_ID;
  if (values.production !== undefined) {
    if (host) throw new Error("指定了 --production，但設定了 FIRESTORE_EMULATOR_HOST（會連到模擬器）。請先移除該設定。");
    if (!project || values.production !== project) {
      throw new Error(`--production 後面的專案代號（${values.production || "未填"}）必須和 .env 的 FIREBASE_PROJECT_ID（${project ?? "未設定"}）相同。`);
    }
    console.log(`注意：對象是正式資料庫 ${project}。`);
  } else if (!host || !project?.startsWith("demo-")) {
    throw new Error("預設只能對本機模擬器的 demo- 專案執行。要處理正式資料庫請加上 --production <專案代號>。");
  }

  setAiProviderForTest(mockProvider);

  const profiles = new Map(PEOPLE.filter((p) => p.profile).map((p) => [p.email, p.profile!]));
  const users = (await listUsers()).filter((u) => profiles.has(u.email));
  if (users.length === 0) {
    console.log("找不到模擬人員（@example.com），沒有需要補的資料。");
    return;
  }

  let days = 0;
  let added = 0;
  for (const user of users) {
    const mix = profiles.get(user.email)!.mix;
    const byDate = new Map<string, Awaited<ReturnType<typeof entriesOf>>>();
    for (const entry of await entriesOf(user.id, "0000-01-01", "9999-12-31")) {
      byDate.set(entry.workDate, [...(byDate.get(entry.workDate) ?? []), entry]);
    }

    let userAdded = 0;
    for (const [date, existing] of [...byDate].sort()) {
      if (existing.length !== 1) continue;
      days++;
      const target = chance(0.5) ? 2 : 3;
      const used = new Set(existing.map((e) => e.content));
      for (let n = 1; n < target; n++) {
        let kind = pickKind(mix);
        let sample = pick(POOLS[kind]);
        for (let retry = 0; used.has(sample.content) && retry < 20; retry++) {
          kind = pickKind(mix);
          sample = pick(POOLS[kind]);
        }
        if (used.has(sample.content)) continue;
        used.add(sample.content);
        added++;
        userAdded++;
        if (!values.apply) continue;

        // 接在當天原有那筆之後幾分鐘，但不超過現在
        const createdAt = new Date(Math.min(existing[0].createdAt.getTime() + n * (3 + Math.floor(Math.random() * 6)) * 60_000, Date.now()));
        const offset = createdAt.getTime() - Date.now();
        setClock(() => new Date(Date.now() + offset));
        const result = await addEntryRecord(
          user.id,
          date,
          { content: sample.content, quantValue: sample.value ?? null, quantUnit: sample.unit ?? null, recommended: kind === "strong" && chance(0.3) },
          { createdAt },
        );
        if (!result.ok) throw new Error(`${user.name} ${date}：${result.message}`);
        const evaluationId = await enqueueEvaluation(result.entryId);
        if (evaluationId) await processEvaluation(evaluationId);
      }
    }
    console.log(`  ${user.name}（${user.email}）：補 ${userAdded} 筆`);
  }
  resetClock();

  console.log("");
  console.log(
    values.apply
      ? `完成：${days} 個只有 1 筆的日子，共補上 ${added} 筆成果。`
      : `試算：${days} 個只有 1 筆的日子，會補上 ${added} 筆成果。確認後加上 --apply 才會寫入。`,
  );
}

main()
  .catch((error) => {
    console.error(`\n${error instanceof Error ? error.message : error}`);
    process.exitCode = 1;
  })
  .finally(() => closeDb());
