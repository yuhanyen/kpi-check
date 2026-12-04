/**
 * 稽核紀錄（AC-13.6）：管理員對人員、請假、行事曆、系統設定的每次變更。
 * 寫入時與變更放在同一個交易中，確保「有變更就有紀錄」。
 */
import { C, col, rows, sortKey, type Transaction } from "@/lib/db";
import type { AuditLogDoc } from "@/lib/models";
import { ROLE_LABELS, isRole } from "@/lib/auth/roles";
import { now } from "@/lib/time";

export type AuditEntity = "user" | "leave" | "calendar" | "setting" | "unit" | "vague_term" | "rubric" | "department" | "title";
export type AuditAction = "create" | "update" | "delete" | "disable" | "enable" | "view_as" | "set_password";
export type AuditValues = Record<string, unknown>;

/**
 * 寫入一筆稽核紀錄。傳入交易時與變更一起提交（只有寫入，可放在交易的任何位置）；
 * 傳 null 時直接寫入。
 */
export function writeAudit(
  tx: Transaction | null,
  entry: {
    actorId: number | null;
    entity: AuditEntity;
    entityId: string | number;
    targetLabel: string;
    action: AuditAction;
    before?: AuditValues | null;
    after?: AuditValues | null;
  },
): Promise<unknown> | void {
  const id = sortKey();
  const doc: AuditLogDoc = {
    id,
    actorId: entry.actorId,
    entity: entry.entity,
    entityId: String(entry.entityId),
    targetLabel: entry.targetLabel,
    action: entry.action,
    before: entry.before ? JSON.stringify(entry.before) : null,
    after: entry.after ? JSON.stringify(entry.after) : null,
    createdAt: now(),
  };
  const ref = col(C.auditLogs).doc(id);
  if (tx) {
    tx.set(ref, doc);
    return;
  }
  return ref.set(doc);
}

/** 稽核紀錄，新的在前。 */
export async function listAuditLogs(options: { offset?: number; limit?: number } = {}): Promise<AuditLogDoc[]> {
  let query = col(C.auditLogs).orderBy("id", "desc");
  if (options.offset) query = query.offset(options.offset);
  if (options.limit) query = query.limit(options.limit);
  return rows<AuditLogDoc>(await query.get());
}

export async function countAuditLogs(): Promise<number> {
  return (await col(C.auditLogs).count().get()).data().count;
}

/** 只留下前後不同的欄位；完全相同時回傳 null（不必寫稽核紀錄）。 */
export function changedFields(
  before: AuditValues,
  after: AuditValues,
): { before: AuditValues; after: AuditValues } | null {
  const b: AuditValues = {};
  const a: AuditValues = {};
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) {
      b[key] = before[key];
      a[key] = after[key];
    }
  }
  return Object.keys(a).length > 0 ? { before: b, after: a } : null;
}

// ───── 稽核紀錄頁的顯示 ─────

export const ENTITY_LABELS: Record<string, string> = {
  user: "人員",
  leave: "請假",
  calendar: "行事曆",
  setting: "系統設定",
  unit: "單位清單",
  vague_term: "空泛用語清單",
  rubric: "評分標準",
  department: "部門",
  title: "職稱清單",
};

export const ACTION_LABELS: Record<string, string> = {
  create: "新增",
  update: "修改",
  delete: "刪除",
  disable: "停用",
  enable: "重新啟用",
  view_as: "切換身份檢視",
  set_password: "設定密碼",
};

const FIELD_LABELS: Record<string, string> = {
  name: "姓名",
  email: "Email",
  unit: "單位",
  title: "職稱",
  roles: "角色",
  status: "狀態",
  startDate: "開始日",
  endDate: "結束日",
  date: "日期",
  type: "類型",
  note: "說明",
  label: "名稱",
  parent: "上層部門",
  reminderTime: "催填信時間",
  digestTime: "主管總集合信時間",
  feedbackTime: "回饋彙整信時間",
  highlightTime: "週亮點信時間",
  showScoreToStaff: "分數對同仁顯示",
  aiEnabled: "AI 初評",
  version: "版本",
  ...Object.fromEntries(
    [5, 4, 3, 2, 1].flatMap((score) => [
      [`score${score}Meaning`, `${score} 分意義`],
      [`score${score}Example`, `${score} 分例子`],
    ]),
  ),
};

const VALUE_LABELS: Record<string, Record<string, string>> = {
  status: { active: "啟用", disabled: "停用" },
  type: { holiday: "放假", workday: "補班" },
  showScoreToStaff: { true: "顯示", false: "不顯示" },
  aiEnabled: { true: "開啟", false: "關閉" },
};

function formatValue(field: string, value: unknown): string {
  if (value === undefined || value === null || value === "") return "（空白）";
  if (field === "roles" && Array.isArray(value)) {
    return value.map((role) => (isRole(role) ? ROLE_LABELS[role] : String(role))).join("、") || "（無）";
  }
  return VALUE_LABELS[field]?.[String(value)] ?? String(value);
}

export type ChangeLine = { field: string; before?: string; after?: string };

/** 把稽核紀錄的 before／after 轉成「欄位：舊值 → 新值」的清單。 */
export function describeChanges(log: { action: string; before: string | null; after: string | null }): ChangeLine[] {
  const before: AuditValues = log.before ? JSON.parse(log.before) : {};
  const after: AuditValues = log.after ? JSON.parse(log.after) : {};
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])];

  return keys
    .filter((key) => log.action !== "update" || JSON.stringify(before[key]) !== JSON.stringify(after[key]))
    .map((key) => ({
      field: FIELD_LABELS[key] ?? key,
      before: key in before ? formatValue(key, before[key]) : undefined,
      after: key in after ? formatValue(key, after[key]) : undefined,
    }));
}
