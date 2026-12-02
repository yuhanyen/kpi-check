/**
 * 主管回應（FR-7、FR-8）：👍、⭐、留言、評分、已讀，以及給同仁的通知。
 * - 每個動作都保存類型、內容、主管與時間；取消只填 canceledAt，不刪除（AC-7.2）
 * - 分數每次修改都寫入歷程；每筆只有一個目前分數，以最後一次為準（AC-7.4）
 * - 主管不能回應自己的成果（AC-7.8）
 * - 👍、⭐、留言會通知同仁；取消不通知，並讓原通知不再顯示（AC-7.2、AC-8.1）
 * - AI 不會自動評分或標 ⭐：分數只在主管按「同意」或自行評分時寫入（AC-11.3）
 * 回應與成果上的衍生欄位（responded、likeManagerIds、starred…）在同一個交易中更新。
 * 權限（主管角色）由呼叫端確認。
 */
import { C, col, data, db, FieldValue, getMany, rows, sortKey, type Transaction } from "@/lib/db";
import { AiStatus, ReactionType, ScoreSource } from "@/lib/enums";
import type { EntryDoc, NotificationDoc, ReactionDoc, ScoreHistoryDoc } from "@/lib/models";
import { textLength } from "@/lib/entry-rules";
import { userNames } from "@/lib/users";
import { now } from "@/lib/time";

export { ReactionType, ScoreSource };

export const MAX_COMMENT_LENGTH = 200;

export type ReviewResult = { ok: true; message?: string } | { ok: false; message: string };

const entryRef = (id: number) => col(C.entries).doc(String(id));

type Loaded = { ok: true; entry: EntryDoc } | { ok: false; message: string };

function checkEntry(managerId: number, entry: EntryDoc | null): Loaded {
  if (!entry) return { ok: false, message: "找不到這筆成果" };
  if (entry.userId === managerId) return { ok: false, message: "不能回應自己的成果" };
  return { ok: true, entry };
}

/** 第一次回應時記下時間（平均回應天數，AC-12.5）。 */
function respondedFields(entry: EntryDoc, at: Date) {
  return { responded: true, firstResponseAt: entry.firstResponseAt ?? at };
}

/** 建立回應與通知（只寫入；須在交易的讀取之後呼叫）。 */
function createReaction(
  tx: Transaction,
  entry: EntryDoc,
  managerId: number,
  type: ReactionType,
  extra: { comment?: string; viaEmail?: boolean } = {},
): string {
  const createdAt = now();
  const id = sortKey();
  const reaction: ReactionDoc = {
    id,
    entryId: entry.id,
    entryUserId: entry.userId,
    managerId,
    type,
    comment: extra.comment ?? null,
    viaEmail: extra.viaEmail ?? false,
    createdAt,
    canceledAt: null,
  };
  tx.create(col(C.reactions).doc(id), reaction);
  const notificationId = sortKey();
  const notification: NotificationDoc = {
    id: notificationId,
    userId: entry.userId,
    entryId: entry.id,
    reactionId: id,
    active: true,
    createdAt,
    readAt: null,
    emailedAt: null,
  };
  tx.create(col(C.notifications).doc(notificationId), notification);
  return id;
}

/** 讀出要取消的回應與其通知（交易中的讀取）。 */
async function readCancelTargets(tx: Transaction, reactionIds: string[]) {
  if (reactionIds.length === 0) return [];
  const notifications = await tx.get(col(C.notifications).where("reactionId", "in", reactionIds.slice(0, 30)));
  return notifications.docs.map((doc) => doc.ref);
}

/** 按 👍 或取消自己的 👍。 */
export async function toggleLike(managerId: number, entryId: number): Promise<ReviewResult> {
  return db().runTransaction(async (tx) => {
    const found = checkEntry(managerId, data<EntryDoc>(await tx.get(entryRef(entryId))));
    if (!found.ok) return found;
    const { entry } = found;
    const at = now();
    if (entry.likeManagerIds.includes(managerId)) {
      const active = rows<ReactionDoc>(
        await tx.get(col(C.reactions).where("entryId", "==", entryId).where("managerId", "==", managerId).where("type", "==", ReactionType.like)),
      ).filter((r) => !r.canceledAt);
      const notificationRefs = await readCancelTargets(tx, active.map((r) => r.id));
      for (const r of active) tx.update(col(C.reactions).doc(r.id), { canceledAt: at });
      for (const ref of notificationRefs) tx.update(ref, { active: false });
      tx.update(entryRef(entryId), { likeManagerIds: FieldValue.arrayRemove(managerId) });
      return { ok: true as const, message: "已取消 👍" };
    }
    createReaction(tx, entry, managerId, ReactionType.like);
    tx.update(entryRef(entryId), { likeManagerIds: FieldValue.arrayUnion(managerId), ...respondedFields(entry, at) });
    return { ok: true as const, message: "已按 👍" };
  });
}

/** ⭐ 是整筆成果的標記：已有 ⭐ 時取消（不論是哪位主管標的），沒有時標上。 */
export async function toggleStar(managerId: number, entryId: number): Promise<ReviewResult> {
  return db().runTransaction(async (tx) => {
    const found = checkEntry(managerId, data<EntryDoc>(await tx.get(entryRef(entryId))));
    if (!found.ok) return found;
    const { entry } = found;
    const at = now();
    if (entry.starred) {
      const active = rows<ReactionDoc>(
        await tx.get(col(C.reactions).where("entryId", "==", entryId).where("type", "==", ReactionType.star)),
      ).filter((r) => !r.canceledAt);
      const notificationRefs = await readCancelTargets(tx, active.map((r) => r.id));
      for (const r of active) tx.update(col(C.reactions).doc(r.id), { canceledAt: at });
      for (const ref of notificationRefs) tx.update(ref, { active: false });
      tx.update(entryRef(entryId), { starred: false });
      return { ok: true as const, message: "已取消 ⭐" };
    }
    createReaction(tx, entry, managerId, ReactionType.star);
    tx.update(entryRef(entryId), { starred: true, ...respondedFields(entry, at) });
    return { ok: true as const, message: "已標為亮點 ⭐" };
  });
}

/** 信件確認頁用：確保有 👍／⭐（重複確認不會重複新增，AC-6.4）。 */
export async function ensureReaction(managerId: number, entryId: number, type: "like" | "star"): Promise<ReviewResult> {
  return db().runTransaction(async (tx) => {
    const found = checkEntry(managerId, data<EntryDoc>(await tx.get(entryRef(entryId))));
    if (!found.ok) return found;
    const { entry } = found;
    const already = type === ReactionType.like ? entry.likeManagerIds.includes(managerId) : entry.starred;
    if (already) return { ok: true as const, message: type === "like" ? "你已經按過 👍" : "這筆成果已是亮點 ⭐" };
    createReaction(tx, entry, managerId, type, { viaEmail: true });
    tx.update(entryRef(entryId), {
      ...(type === ReactionType.like ? { likeManagerIds: FieldValue.arrayUnion(managerId) } : { starred: true }),
      ...respondedFields(entry, now()),
    });
    return { ok: true as const, message: type === "like" ? "已按 👍" : "已標為亮點 ⭐" };
  });
}

export function validateComment(text: string): string | null {
  if (!text) return "請輸入留言";
  const length = textLength(text);
  if (length > MAX_COMMENT_LENGTH) return `留言不可超過 ${MAX_COMMENT_LENGTH} 字（目前 ${length} 字）`;
  return null;
}

export async function addComment(managerId: number, entryId: number, rawText: string): Promise<ReviewResult> {
  const text = rawText.trim();
  const error = validateComment(text);
  if (error) return { ok: false, message: error };
  return db().runTransaction(async (tx) => {
    const found = checkEntry(managerId, data<EntryDoc>(await tx.get(entryRef(entryId))));
    if (!found.ok) return found;
    createReaction(tx, found.entry, managerId, ReactionType.comment, { comment: text });
    tx.update(entryRef(entryId), respondedFields(found.entry, now()));
    return { ok: true as const, message: "已送出留言" };
  });
}

/** 評分（AC-7.2、AC-7.4）。分數相同時不重複記錄。 */
export async function setScore(
  managerId: number,
  entryId: number,
  score: number,
  source: ScoreSource = ScoreSource.manual,
): Promise<ReviewResult> {
  if (!Number.isInteger(score) || score < 1 || score > 5) return { ok: false, message: "分數只能是 1 到 5" };
  return db().runTransaction(async (tx) => {
    const found = checkEntry(managerId, data<EntryDoc>(await tx.get(entryRef(entryId))));
    if (!found.ok) return found;
    const { entry } = found;
    if (entry.currentScore === score && source === ScoreSource.manual) {
      return { ok: true as const, message: `目前分數已是 ${score} 分` };
    }
    const at = now();
    const id = sortKey();
    const history: ScoreHistoryDoc = { id, entryId, managerId, oldScore: entry.currentScore, newScore: score, source, createdAt: at };
    tx.create(col(C.scoreHistory).doc(id), history);
    tx.update(entryRef(entryId), { currentScore: score, ...respondedFields(entry, at) });
    return { ok: true as const, message: source === ScoreSource.ai_accept ? `已採用 AI 建議：${score} 分` : `已評 ${score} 分` };
  });
}

/** 一鍵「同意」AI 建議分數（AC-11.2）。初評尚未完成或最近一次失敗時不能同意。 */
export async function acceptAiSuggestion(managerId: number, entryId: number): Promise<ReviewResult> {
  const entry = data<EntryDoc>(await entryRef(entryId).get());
  if (!entry?.ai || entry.aiStatus !== AiStatus.done) return { ok: false, message: "目前沒有可採用的 AI 建議" };
  return setScore(managerId, entryId, entry.ai.score, ScoreSource.ai_accept);
}

/** 主管開啟某同仁某日的明細時，該日的成果標記為已讀（AC-7.3）。主管自己的成果不標記。 */
export async function markDayRead(managerId: number, userId: number, date: string): Promise<void> {
  if (managerId === userId) return;
  const entries = rows<EntryDoc>(await col(C.entries).where("userId", "==", userId).where("workDate", "==", date).get());
  const unread = entries.filter((e) => !e.readBy.includes(managerId));
  if (unread.length === 0) return;
  const batch = db().batch();
  for (const entry of unread) batch.update(entryRef(entry.id), { readBy: FieldValue.arrayUnion(managerId) });
  await batch.commit();
}

/** 某筆成果的回應與評分歷程（明細頁，AC-7.2）。 */
export async function entryHistory(entryIds: number[]) {
  const reactions: ReactionDoc[] = [];
  const scores: ScoreHistoryDoc[] = [];
  for (let i = 0; i < entryIds.length; i += 30) {
    const chunk = entryIds.slice(i, i + 30);
    if (chunk.length === 0) continue;
    const [r, s] = await Promise.all([
      col(C.reactions).where("entryId", "in", chunk).get(),
      col(C.scoreHistory).where("entryId", "in", chunk).get(),
    ]);
    reactions.push(...rows<ReactionDoc>(r));
    scores.push(...rows<ScoreHistoryDoc>(s));
  }
  reactions.sort((a, b) => a.id.localeCompare(b.id));
  scores.sort((a, b) => a.id.localeCompare(b.id));
  return { reactions, scores };
}

// ───── 同仁的通知（AC-8.1） ─────

export type NotificationView = {
  id: string;
  entryId: number;
  workDate: string;
  content: string;
  type: "like" | "star" | "comment";
  comment: string | null;
  managerName: string;
  createdAt: Date;
  unread: boolean;
};

export async function countUnreadNotifications(userId: number): Promise<number> {
  const snap = await col(C.notifications).where("userId", "==", userId).where("active", "==", true).where("readAt", "==", null).count().get();
  return snap.data().count;
}

export async function listNotifications(userId: number, take = 100): Promise<NotificationView[]> {
  const notifications = rows<NotificationDoc>(
    await col(C.notifications).where("userId", "==", userId).where("active", "==", true).get(),
  )
    .sort((a, b) => b.id.localeCompare(a.id))
    .slice(0, take);
  const [entries, reactions, names] = await Promise.all([
    getMany<EntryDoc>(C.entries, notifications.map((n) => n.entryId)),
    getMany<ReactionDoc>(C.reactions, notifications.map((n) => n.reactionId)),
    userNames(),
  ]);
  return notifications.flatMap((n) => {
    const entry = entries.get(String(n.entryId));
    const reaction = reactions.get(n.reactionId);
    if (!entry || !reaction) return [];
    return [
      {
        id: n.id,
        entryId: n.entryId,
        workDate: entry.workDate,
        content: entry.content,
        type: reaction.type,
        comment: reaction.comment,
        managerName: names.get(reaction.managerId) ?? "",
        createdAt: n.createdAt,
        unread: n.readAt === null,
      },
    ];
  });
}

export async function markNotificationsRead(userId: number): Promise<void> {
  const unread = await col(C.notifications).where("userId", "==", userId).where("readAt", "==", null).get();
  const at = now();
  for (let i = 0; i < unread.docs.length; i += 400) {
    const batch = db().batch();
    for (const doc of unread.docs.slice(i, i + 400)) batch.update(doc.ref, { readAt: at });
    await batch.commit();
  }
}

export const REACTION_LABELS: Record<"like" | "star" | "comment", string> = {
  like: "按了 👍",
  star: "選為亮點 ⭐",
  comment: "留言",
};
