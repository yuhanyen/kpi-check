/**
 * 組織架構：部門的規則與存取。部門是樹狀結構，最上層是企業本身，底下可以一層一層往下分。
 * 權限檢查由呼叫端（Server Action）負責。每次變更都寫入稽核紀錄。
 *
 * 人員與部門以「名稱」對應：人員的 unit 欄位存部門名稱。所以部門名稱全系統唯一，
 * 改名時在同一個交易中把該部門所有人員的 unit 一併改掉。
 */
import { allocateIds, C, col, db, rows } from "@/lib/db";
import type { DepartmentDoc } from "@/lib/models";
import { changedFields, writeAudit } from "@/lib/audit";
import { now } from "@/lib/time";

export type { DepartmentDoc };

export type DepartmentInput = { name: string; parentId: number | null };
export type DepartmentErrors = Partial<Record<"name" | "parentId", string>>;
export type DepartmentResult = { ok: true; id: number } | { ok: false; errors: DepartmentErrors; message?: string };

const MAX_NAME = 50;

/** 整理表單輸入：名稱去頭尾空白；上層部門沒選（空字串）就是最上層。 */
export function cleanDepartmentInput(raw: { name?: unknown; parentId?: unknown }): DepartmentInput {
  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  const parent = typeof raw.parentId === "string" && raw.parentId !== "" ? Number(raw.parentId) : raw.parentId;
  return { name, parentId: typeof parent === "number" && Number.isInteger(parent) && parent > 0 ? parent : null };
}

const ref = (id: number) => col(C.departments).doc(String(id));

/** 所有部門，依建立順序。 */
export async function listDepartments(): Promise<DepartmentDoc[]> {
  return rows<DepartmentDoc>(await col(C.departments).get()).sort((a, b) => a.id - b.id);
}

/** 某部門底下所有層級的子部門編號（不含自己）。 */
export function descendantIds(departments: readonly DepartmentDoc[], id: number): Set<number> {
  const result = new Set<number>();
  const queue = [id];
  while (queue.length > 0) {
    const current = queue.pop()!;
    for (const dept of departments) {
      if (dept.parentId === current && !result.has(dept.id) && dept.id !== id) {
        result.add(dept.id);
        queue.push(dept.id);
      }
    }
  }
  return result;
}

export type DepartmentOption = { id: number; name: string; depth: number };

/**
 * 依樹狀順序排好的部門清單（上層在前、子部門緊接在後），附層級深度，供下拉選單與管理頁使用。
 * 上層部門不存在的部門視為最上層。
 */
export function departmentOptions(departments: readonly DepartmentDoc[]): DepartmentOption[] {
  const ids = new Set(departments.map((dept) => dept.id));
  const result: DepartmentOption[] = [];
  const seen = new Set<number>();
  const visit = (parentId: number | null, depth: number) => {
    for (const dept of departments) {
      const parent = dept.parentId !== null && ids.has(dept.parentId) ? dept.parentId : null;
      if (parent !== parentId || seen.has(dept.id)) continue;
      seen.add(dept.id);
      result.push({ id: dept.id, name: dept.name, depth });
      visit(dept.id, depth + 1);
    }
  };
  visit(null, 0);
  return result;
}

/** 檢查名稱與上層部門；selfId 是正在編輯的部門（新增時為 null）。 */
function validate(input: DepartmentInput, all: readonly DepartmentDoc[], selfId: number | null): DepartmentErrors {
  const errors: DepartmentErrors = {};
  if (!input.name) errors.name = "請填寫部門名稱";
  else if (input.name.length > MAX_NAME) errors.name = `部門名稱不可超過 ${MAX_NAME} 字`;
  else if (all.some((dept) => dept.name === input.name && dept.id !== selfId)) errors.name = `已有「${input.name}」這個部門`;

  if (input.parentId !== null) {
    if (!all.some((dept) => dept.id === input.parentId)) errors.parentId = "找不到上層部門，可能已被刪除";
    else if (selfId !== null && (input.parentId === selfId || descendantIds(all, selfId).has(input.parentId))) {
      errors.parentId = "上層部門不能是自己或自己底下的部門";
    }
  }
  return errors;
}

const parentName = (all: readonly DepartmentDoc[], parentId: number | null) =>
  all.find((dept) => dept.id === parentId)?.name ?? null;

export async function createDepartment(input: DepartmentInput, actorId: number | null): Promise<DepartmentResult> {
  return db().runTransaction(async (tx) => {
    const all = rows<DepartmentDoc>(await tx.get(col(C.departments)));
    const errors = validate(input, all, null);
    if (Object.keys(errors).length > 0) return { ok: false as const, errors };

    const [id] = await allocateIds(tx, [C.departments]);
    const current = now();
    const dept: DepartmentDoc = { id, name: input.name, parentId: input.parentId, createdAt: current, updatedAt: current };
    tx.create(ref(id), dept);
    writeAudit(tx, {
      actorId,
      entity: "department",
      entityId: id,
      targetLabel: input.name,
      action: "create",
      after: { label: input.name, parent: parentName(all, input.parentId) },
    });
    return { ok: true as const, id };
  });
}

/** 改名或搬到另一個上層部門。改名時，該部門的人員（unit 等於舊名稱）一併改成新名稱。 */
export async function updateDepartment(id: number, input: DepartmentInput, actorId: number | null): Promise<DepartmentResult> {
  return db().runTransaction(async (tx) => {
    const all = rows<DepartmentDoc>(await tx.get(col(C.departments)));
    const dept = all.find((item) => item.id === id);
    if (!dept) return { ok: false as const, errors: {}, message: "找不到這個部門，可能已被刪除" };
    const errors = validate(input, all, id);
    if (Object.keys(errors).length > 0) return { ok: false as const, errors };

    const changes = changedFields(
      { label: dept.name, parent: parentName(all, dept.parentId) },
      { label: input.name, parent: parentName(all, input.parentId) },
    );
    if (!changes) return { ok: true as const, id };

    const renamed = input.name !== dept.name;
    const members = renamed ? await tx.get(col(C.users).where("unit", "==", dept.name)) : null;
    const current = now();
    tx.update(ref(id), { name: input.name, parentId: input.parentId, updatedAt: current });
    for (const doc of members?.docs ?? []) tx.update(doc.ref, { unit: input.name, updatedAt: current });
    writeAudit(tx, { actorId, entity: "department", entityId: id, targetLabel: input.name, action: "update", ...changes });
    return { ok: true as const, id };
  });
}

/** 刪除部門。底下還有子部門或人員（含停用）時不能刪，要先搬走。 */
export async function deleteDepartment(id: number, actorId: number | null): Promise<{ ok: true } | { ok: false; message: string }> {
  return db().runTransaction(async (tx) => {
    const all = rows<DepartmentDoc>(await tx.get(col(C.departments)));
    const dept = all.find((item) => item.id === id);
    if (!dept) return { ok: false as const, message: "找不到這個部門，可能已被刪除" };
    if (all.some((item) => item.parentId === id)) {
      return { ok: false as const, message: "這個部門底下還有子部門，請先刪除或搬走子部門" };
    }
    const members = await tx.get(col(C.users).where("unit", "==", dept.name));
    if (members.size > 0) {
      return { ok: false as const, message: `這個部門還有 ${members.size} 位人員（含停用），請先到人員管理把他們改到其他部門` };
    }
    tx.delete(ref(id));
    writeAudit(tx, {
      actorId,
      entity: "department",
      entityId: id,
      targetLabel: dept.name,
      action: "delete",
      before: { label: dept.name, parent: parentName(all, dept.parentId) },
    });
    return { ok: true as const };
  });
}
