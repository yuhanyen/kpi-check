import { beforeEach, describe, expect, it } from "vitest";
import { C } from "@/lib/db";
import type { AuditLogDoc } from "@/lib/models";
import { Role } from "@/lib/auth/roles";
import { describeChanges } from "@/lib/audit";
import { cleanRubricInput, DEFAULT_RUBRIC, getLatestRubric, saveRubric } from "@/lib/rubric";
import { all, count, makeUser, resetDb } from "./helpers";

let adminId: number;
beforeEach(async () => {
  await resetDb();
  adminId = await makeUser("admin@example.com", [Role.admin]);
});

const form = (overrides: Record<string, string> = {}) =>
  cleanRubricInput({
    ...Object.fromEntries(DEFAULT_RUBRIC.flatMap((l) => [[`score${l.score}Meaning`, l.meaning], [`score${l.score}Example`, l.example]])),
    ...overrides,
  });

describe("T4-1 評分標準", () => {
  it("預設為附錄 A 的第 1 版", async () => {
    const rubric = await getLatestRubric();
    expect(rubric.version).toBe(1);
    expect(rubric.levels).toEqual(DEFAULT_RUBRIC);
  });

  it("AC-13.3 編輯兩次後保留 3 個版本，最新版本為第 3 版", async () => {
    await getLatestRubric();
    expect(await saveRubric(adminId, form({ score4Meaning: "成果明確，有量化數字或具體產出" }))).toEqual({ ok: true, version: 2 });
    expect(await saveRubric(adminId, form({ score1Example: "「相關業務持續辦理中」" }))).toEqual({ ok: true, version: 3 });
    expect(await count(C.rubricVersions)).toBe(3);
    const latest = await getLatestRubric();
    expect(latest.version).toBe(3);
    expect(latest.levels.find((l) => l.score === 1)!.example).toBe("「相關業務持續辦理中」");
    // 第 2 版的修改不會帶到第 3 版（每版是完整內容）
    expect(latest.levels.find((l) => l.score === 4)!.meaning).toBe(DEFAULT_RUBRIC[1].meaning);
  });

  it("沒有變更不新增版本；意義空白被拒", async () => {
    expect(await saveRubric(adminId, form())).toEqual({ ok: true, version: null });
    const result = await saveRubric(adminId, form({ score3Meaning: "" }));
    expect(result).toEqual({ ok: false, errors: { score3Meaning: "請填寫 3 分的意義" } });
    expect(await count(C.rubricVersions)).toBe(1);
  });

  it("修改寫入稽核紀錄", async () => {
    await saveRubric(adminId, form({ score5Example: "「新例子」" }));
    const [log] = await all<AuditLogDoc>(C.auditLogs, { entity: "rubric" });
    expect(log).toBeDefined();
    expect(log.actorId).toBe(adminId);
    expect(describeChanges(log)).toEqual([{ field: "5 分例子", before: DEFAULT_RUBRIC[0].example, after: "「新例子」" }]);
  });
});
