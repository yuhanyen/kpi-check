/**
 * 稽核紀錄（AC-13.6）：管理者對人員、請假、行事曆、系統設定的每次變更。
 * 寫入時與變更放在同一個交易中，確保「有變更就有紀錄」。
 */
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { ROLE_LABELS, isRole } from "@/lib/auth/roles";

export type AuditEntity = "user" | "leave" | "calendar" | "setting" | "unit" | "vague_term" | "rubric";
export type AuditAction = "create" | "update" | "delete" | "disable" | "enable";
export type AuditValues = Record<string, unknown>;

type Db = Prisma.TransactionClient | typeof prisma;

export async function writeAudit(
  db: Db,
  entry: {
    actorId: number | null;
    entity: AuditEntity;
    entityId: string | number;
    targetLabel: string;
    action: AuditAction;
    before?: AuditValues | null;
    after?: AuditValues | null;
  },
): Promise<void> {
  await db.auditLog.create({
    data: {
      actorId: entry.actorId,
      entity: entry.entity,
      entityId: String(entry.entityId),
      targetLabel: entry.targetLabel,
      action: entry.action,
      before: entry.before ? JSON.stringify(entry.before) : null,
      after: entry.after ? JSON.stringify(entry.after) : null,
    },
  });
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
};

export const ACTION_LABELS: Record<string, string> = {
  create: "新增",
  update: "修改",
  delete: "刪除",
  disable: "停用",
  enable: "重新啟用",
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
