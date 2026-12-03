/**
 * 系統設定（FR-13）：四種信件的寄送時間、分數是否對同仁顯示、AI 初評開關、單位清單、空泛用語清單。
 * 型別與預設值在 lib/settings-config.ts。每次變更都寫入稽核紀錄（AC-13.6）。
 */
import { allocateIds, C, col, db, rows } from "@/lib/db";
import type { ListItemDoc } from "@/lib/models";
import { changedFields, writeAudit, type AuditValues } from "@/lib/audit";
import { now } from "@/lib/time";
import {
  DEFAULT_UNITS,
  DEFAULT_VAGUE_TERMS,
  isValidTime,
  LIST_CONFIG,
  MAIL_TIME_FIELDS,
  SETTING_DEFAULTS,
  type AppSettings,
  type ListItem,
  type ListKind,
} from "@/lib/settings-config";

export * from "@/lib/settings-config";

function parseValue<K extends keyof AppSettings>(key: K, raw: string | undefined): AppSettings[K] {
  const fallback = SETTING_DEFAULTS[key];
  if (raw === undefined) return fallback;
  if (typeof fallback === "boolean") return (raw === "true") as AppSettings[K];
  return (isValidTime(raw) ? raw : fallback) as AppSettings[K];
}

export async function getSettings(): Promise<AppSettings> {
  const keys = Object.keys(SETTING_DEFAULTS) as (keyof AppSettings)[];
  const snaps = await db().getAll(...keys.map((key) => col(C.settings).doc(key)));
  const stored = new Map(snaps.filter((s) => s.exists).map((s) => [s.id, s.data()!.value as string]));
  return Object.fromEntries(keys.map((key) => [key, parseValue(key, stored.get(key))])) as AppSettings;
}

export type SettingsErrors = Partial<Record<keyof AppSettings, string>>;

export function cleanSettingsInput(raw: Record<string, unknown>): AppSettings {
  const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
  return {
    reminderTime: text(raw.reminderTime),
    digestTime: text(raw.digestTime),
    feedbackTime: text(raw.feedbackTime),
    highlightTime: text(raw.highlightTime),
    showScoreToStaff: raw.showScoreToStaff === "true",
    aiEnabled: raw.aiEnabled === "true",
  };
}

export function validateSettings(input: AppSettings): SettingsErrors {
  const errors: SettingsErrors = {};
  for (const { key } of MAIL_TIME_FIELDS) {
    if (!isValidTime(input[key])) errors[key] = "請用 24 小時制 HH:MM 填寫，例如 09:00、16:30";
  }
  return errors;
}

export async function updateSettings(
  actorId: number,
  input: AppSettings,
): Promise<{ ok: true; changed: boolean } | { ok: false; errors: SettingsErrors }> {
  const errors = validateSettings(input);
  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const current = await getSettings();
  const changes = changedFields(current as unknown as AuditValues, input as unknown as AuditValues);
  if (!changes) return { ok: true, changed: false };

  await db().runTransaction(async (tx) => {
    for (const [key, value] of Object.entries(changes.after)) {
      tx.set(col(C.settings).doc(key), { value: String(value), updatedAt: now() });
    }
    writeAudit(tx, { actorId, entity: "setting", entityId: "system", targetLabel: "系統設定", action: "update", ...changes });
  });
  return { ok: true, changed: true };
}

// ───── 單位清單與空泛用語清單（AC-13.4） ─────

/** 已建立過預設清單的標記；有此標記後，即使管理員刪光清單也不會再補回預設值。 */
const LIST_SEED_KEY = "lists.seeded";
const LIST_COLLECTION: Record<ListKind, string> = { unit: C.units, vague_term: C.vagueTerms, title: C.titles };

/** 第一次讀取清單時建立預設值（附錄 B）。標記與清單在同一個交易中建立，同時有兩個請求也只會建立一次。 */
async function ensureListDefaults(): Promise<void> {
  const marker = col(C.settings).doc(LIST_SEED_KEY);
  if ((await marker.get()).exists) return;
  await db().runTransaction(async (tx) => {
    if ((await tx.get(marker)).exists) return;
    const names = [...DEFAULT_UNITS.map(() => C.units), ...DEFAULT_VAGUE_TERMS.map(() => C.vagueTerms)];
    const ids = await allocateIds(tx, names);
    const current = now();
    tx.create(marker, { value: "true", updatedAt: current });
    const labels = [...DEFAULT_UNITS, ...DEFAULT_VAGUE_TERMS];
    labels.forEach((label, i) => {
      const item: ListItemDoc = { id: ids[i], label, createdAt: current, deletedAt: null };
      tx.create(col(names[i]).doc(String(ids[i])), item);
    });
  });
}

export async function listItems(kind: ListKind): Promise<ListItem[]> {
  await ensureListDefaults();
  const items = rows<ListItemDoc>(await col(LIST_COLLECTION[kind]).where("deletedAt", "==", null).get());
  return items.sort((a, b) => a.id - b.id).map(({ id, label }) => ({ id, label }));
}

export async function addListItem(
  kind: ListKind,
  actorId: number,
  rawLabel: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const config = LIST_CONFIG[kind];
  const label = rawLabel.trim();
  if (!label) return { ok: false, error: `請輸入${config.itemName}` };
  if (label.length > config.maxLength) return { ok: false, error: `${config.itemName}不可超過 ${config.maxLength} 字` };
  if (kind === "unit" && label === "其他") {
    return { ok: false, error: "「其他（自行填寫）」是填報頁的固定選項，不需加入" };
  }

  const items = await listItems(kind);
  if (items.some((item) => item.label === label)) return { ok: false, error: `已有「${label}」` };

  await db().runTransaction(async (tx) => {
    const [id] = await allocateIds(tx, [LIST_COLLECTION[kind]]);
    const item: ListItemDoc = { id, label, createdAt: now(), deletedAt: null };
    tx.create(col(LIST_COLLECTION[kind]).doc(String(id)), item);
    writeAudit(tx, { actorId, entity: kind, entityId: id, targetLabel: label, action: "create", after: { label } });
  });
  return { ok: true };
}

/** 刪除為軟刪除，歷史資料照常顯示。 */
export async function removeListItem(
  kind: ListKind,
  actorId: number,
  id: number,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const ref = col(LIST_COLLECTION[kind]).doc(String(id));
  return db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const item = snap.data() as ListItemDoc | undefined;
    if (!item || item.deletedAt) return { ok: false as const, error: "找不到這個項目，可能已被刪除" };
    tx.update(ref, { deletedAt: now() });
    writeAudit(tx, { actorId, entity: kind, entityId: id, targetLabel: item.label, action: "delete", before: { label: item.label } });
    return { ok: true as const };
  });
}
