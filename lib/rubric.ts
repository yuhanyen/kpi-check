/**
 * 評分標準（FR-7、FR-13）。每次儲存都新增一個版本並保留舊版本（AC-13.3）；
 * 所有角色都看最新版本（AC-7.5）；AI 初評記錄使用的版本號（AC-11.9）。
 * 版本號即文件 id，以 create() 寫入：兩人同時儲存時只有一個會成功。
 */
import { C, col, db, rows } from "@/lib/db";
import type { RubricVersionDoc } from "@/lib/models";
import { changedFields, writeAudit, type AuditValues } from "@/lib/audit";
import { getUser } from "@/lib/users";
import { now } from "@/lib/time";
import { DEFAULT_RUBRIC, MAX_RUBRIC_TEXT, RUBRIC_SCORES, type RubricLevel } from "@/lib/rubric-config";

export * from "@/lib/rubric-config";

export type RubricVersionView = {
  version: number;
  levels: RubricLevel[];
  createdAt: Date;
  createdByName: string | null;
};

function parseLevels(content: string): RubricLevel[] {
  const parsed = JSON.parse(content) as RubricLevel[];
  return RUBRIC_SCORES.map(
    (score) => parsed.find((level) => level.score === score) ?? { score, meaning: "", example: "" },
  );
}

const versionRef = (version: number) => col(C.rubricVersions).doc(String(version));

/** 第一次讀取時建立第 1 版（附錄 A）。 */
async function ensureDefaultRubric(): Promise<void> {
  if ((await versionRef(1).get()).exists) return;
  try {
    const doc: RubricVersionDoc = { version: 1, content: JSON.stringify(DEFAULT_RUBRIC), createdById: null, createdAt: now() };
    await versionRef(1).create(doc);
  } catch (error) {
    // 兩個請求同時建立時，後到的會撞到已存在的文件，略過即可
    if ((error as { code?: number }).code !== 6) throw error;
  }
}

export async function getLatestRubric(): Promise<RubricVersionView> {
  await ensureDefaultRubric();
  const [latest] = rows<RubricVersionDoc>(await col(C.rubricVersions).orderBy("version", "desc").limit(1).get());
  const creator = latest.createdById ? await getUser(latest.createdById) : null;
  return {
    version: latest.version,
    levels: parseLevels(latest.content),
    createdAt: latest.createdAt,
    createdByName: creator?.name ?? null,
  };
}

export async function countRubricVersions(): Promise<number> {
  return (await col(C.rubricVersions).count().get()).data().count;
}

export type RubricErrors = Record<string, string>;

export function cleanRubricInput(raw: Record<string, unknown>): RubricLevel[] {
  const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
  return RUBRIC_SCORES.map((score) => ({
    score,
    meaning: text(raw[`score${score}Meaning`]),
    example: text(raw[`score${score}Example`]),
  }));
}

/** 意義必填；意義與例子各 100 字內。錯誤的鍵為欄位名稱，例如 score5Meaning。 */
export function validateRubric(levels: RubricLevel[]): RubricErrors {
  const errors: RubricErrors = {};
  for (const level of levels) {
    if (!level.meaning) errors[`score${level.score}Meaning`] = `請填寫 ${level.score} 分的意義`;
    else if (level.meaning.length > MAX_RUBRIC_TEXT) errors[`score${level.score}Meaning`] = `不可超過 ${MAX_RUBRIC_TEXT} 字`;
    if (level.example.length > MAX_RUBRIC_TEXT) errors[`score${level.score}Example`] = `不可超過 ${MAX_RUBRIC_TEXT} 字`;
  }
  return errors;
}

function flatten(levels: RubricLevel[]): AuditValues {
  return Object.fromEntries(
    levels.flatMap((level) => [
      [`score${level.score}Meaning`, level.meaning],
      [`score${level.score}Example`, level.example],
    ]),
  );
}

/** 儲存為新版本；內容沒有變動時不新增版本。 */
export async function saveRubric(
  actorId: number,
  levels: RubricLevel[],
): Promise<{ ok: true; version: number | null } | { ok: false; errors: RubricErrors }> {
  const errors = validateRubric(levels);
  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const latest = await getLatestRubric();
  const changes = changedFields(flatten(latest.levels), flatten(levels));
  if (!changes) return { ok: true, version: null };

  const version = latest.version + 1;
  await db().runTransaction(async (tx) => {
    const doc: RubricVersionDoc = { version, content: JSON.stringify(levels), createdById: actorId, createdAt: now() };
    tx.create(versionRef(version), doc);
    writeAudit(tx, { actorId, entity: "rubric", entityId: version, targetLabel: `評分標準第 ${version} 版`, action: "update", ...changes });
  });
  return { ok: true, version };
}
