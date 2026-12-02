import { col, data, rows } from "@/lib/db";
import { Role } from "@/lib/auth/roles";
import { cleanUserInput, createUser } from "@/lib/users";
import { addEntryRecord } from "@/lib/entries";
import { cleanEntryInput, type EntryInput } from "@/lib/entry-rules";

/** 清空測試專案的所有資料（只對模擬器）。每個測試開始前呼叫。 */
export async function resetDb(): Promise<void> {
  const host = process.env.FIRESTORE_EMULATOR_HOST;
  const project = process.env.FIREBASE_PROJECT_ID;
  if (!host || !project?.startsWith("demo-")) throw new Error("測試只能在模擬器的 demo- 專案上執行");
  const res = await fetch(`http://${host}/emulator/v1/projects/${project}/databases/(default)/documents`, { method: "DELETE" });
  if (!res.ok) throw new Error(`清空模擬器失敗：HTTP ${res.status}`);
}

/** 建立測試人員，回傳編號。 */
export async function makeUser(
  email: string,
  roles: Role[] = [Role.staff],
  name = email.split("@")[0],
): Promise<number> {
  const result = await createUser(cleanUserInput({ name, email, roles }), null);
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.userId;
}

/** 台灣時間的某一刻，例如 taipei("2026-12-02T10:00")。 */
export function taipei(local: string): Date {
  return new Date(`${local}:00+08:00`);
}

/** 成果表單輸入，例如 entryInput("辦理說明會", "3", "場")。 */
export function entryInput(content: string, quantValue = "", unitChoice = "", recommended = false): EntryInput {
  return cleanEntryInput({ content, quantValue, unitChoice, recommended });
}

/** 直接寫入一筆成果（不經過填報期限檢查），供需要特定日期資料的測試使用。 */
export async function insertEntry(
  userId: number,
  workDate: string,
  content: string,
  extra: { quantValue?: number | null; quantUnit?: string | null; recommended?: boolean; createdAt?: Date; currentScore?: number | null } = {},
): Promise<number> {
  const result = await addEntryRecord(
    userId,
    workDate,
    { content, quantValue: extra.quantValue ?? null, quantUnit: extra.quantUnit ?? null, recommended: extra.recommended ?? false },
    { createdAt: extra.createdAt ?? new Date(`${workDate}T10:00:00+08:00`), currentScore: extra.currentScore ?? null },
  );
  if (!result.ok) throw new Error(result.message);
  return result.entryId;
}

// ───── 查詢資料（測試斷言用） ─────

/** 某集合的所有文件（可加簡單的等值條件），依 id 排序。 */
export async function all<T = Record<string, unknown>>(collection: string, where: Record<string, unknown> = {}): Promise<T[]> {
  let query: FirebaseFirestore.Query = col(collection);
  for (const [field, value] of Object.entries(where)) query = query.where(field, "==", value);
  const docs = rows<T & { id?: unknown }>(await query.get());
  // 數字編號依大小排；排序鍵（字串）依字元順序排，也就是建立順序
  return docs.sort((a, b) =>
    typeof a.id === "number" && typeof b.id === "number" ? a.id - b.id : String(a.id ?? "") < String(b.id ?? "") ? -1 : String(a.id ?? "") > String(b.id ?? "") ? 1 : 0,
  ) as T[];
}

export async function count(collection: string, where: Record<string, unknown> = {}): Promise<number> {
  return (await all(collection, where)).length;
}

/** 直接修改一筆文件的欄位（安排測試資料用）。 */
export async function patch(collection: string, id: string | number, fields: Record<string, unknown>): Promise<void> {
  await col(collection).doc(String(id)).update(fields);
}

/** 直接修改某集合所有（或符合等值條件）文件的欄位，例如把所有人員的啟用日往前調。 */
export async function patchAll(collection: string, fields: Record<string, unknown>, where: Record<string, unknown> = {}): Promise<void> {
  let query: FirebaseFirestore.Query = col(collection);
  for (const [field, value] of Object.entries(where)) query = query.where(field, "==", value);
  const snaps = await query.get();
  await Promise.all(snaps.docs.map((doc) => doc.ref.update(fields)));
}

/** 取一筆文件。 */
export async function get<T = Record<string, unknown>>(collection: string, id: string | number): Promise<T> {
  const value = data<T>(await col(collection).doc(String(id)).get());
  if (!value) throw new Error(`找不到 ${collection}/${id}`);
  return value;
}
