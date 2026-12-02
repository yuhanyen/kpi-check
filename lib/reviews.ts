/**
 * 主管回應（FR-7、FR-8）：👍、⭐、留言、評分、已讀，以及給同仁的通知。
 * - 每個動作都保存類型、內容、主管與時間；取消只填 canceledAt，不刪除（AC-7.2）
 * - 分數每次修改都寫入歷程；每筆只有一個目前分數，以最後一次為準（AC-7.4）
 * - 主管不能回應自己的成果（AC-7.8）
 * - 👍、⭐、留言會通知同仁；取消不通知（AC-7.2、AC-8.1）
 * - AI 不會自動評分或標 ⭐：分數只在主管按「同意」或自行評分時寫入（AC-11.3）
 * 權限（主管角色）由呼叫端確認。
 */
import type { Entry, Prisma } from "@/generated/prisma/client";
import { AiStatus, ReactionType, ScoreSource } from "@/generated/prisma/enums";
import { prisma } from "@/lib/db";
import { textLength } from "@/lib/entry-rules";
import { now } from "@/lib/time";

export { ReactionType, ScoreSource };

export const MAX_COMMENT_LENGTH = 200;

export type ReviewResult = { ok: true; message?: string } | { ok: false; message: string };

type Tx = Prisma.TransactionClient;

type Loaded = { ok: true; entry: Entry } | { ok: false; message: string };

async function loadEntry(managerId: number, entryId: number): Promise<Loaded> {
  const entry = await prisma.entry.findUnique({ where: { id: entryId } });
  if (!entry) return { ok: false, message: "找不到這筆成果" };
  if (entry.userId === managerId) return { ok: false, message: "不能回應自己的成果" };
  return { ok: true, entry };
}

async function createReaction(
  tx: Tx,
  entry: { id: number; userId: number },
  managerId: number,
  type: ReactionType,
  extra: { comment?: string; viaEmail?: boolean } = {},
) {
  const createdAt = now();
  const reaction = await tx.reaction.create({
    data: { entryId: entry.id, managerId, type, comment: extra.comment ?? null, viaEmail: extra.viaEmail ?? false, createdAt },
  });
  await tx.notification.create({
    data: { userId: entry.userId, entryId: entry.id, reactionId: reaction.id, createdAt },
  });
  return reaction;
}

/** 按 👍 或取消自己的 👍。 */
export async function toggleLike(managerId: number, entryId: number): Promise<ReviewResult> {
  const found = await loadEntry(managerId, entryId);
  if (!found.ok) return found;
  const active = await prisma.reaction.findFirst({
    where: { entryId, managerId, type: ReactionType.like, canceledAt: null },
  });
  if (active) {
    await prisma.reaction.update({ where: { id: active.id }, data: { canceledAt: now() } });
    return { ok: true, message: "已取消 👍" };
  }
  await prisma.$transaction((tx) => createReaction(tx, found.entry, managerId, ReactionType.like));
  return { ok: true, message: "已按 👍" };
}

/** ⭐ 是整筆成果的標記：已有 ⭐ 時取消（不論是哪位主管標的），沒有時標上。 */
export async function toggleStar(managerId: number, entryId: number): Promise<ReviewResult> {
  const found = await loadEntry(managerId, entryId);
  if (!found.ok) return found;
  const active = await prisma.reaction.findMany({ where: { entryId, type: ReactionType.star, canceledAt: null } });
  if (active.length > 0) {
    await prisma.reaction.updateMany({
      where: { id: { in: active.map((r) => r.id) } },
      data: { canceledAt: now() },
    });
    return { ok: true, message: "已取消 ⭐" };
  }
  await prisma.$transaction((tx) => createReaction(tx, found.entry, managerId, ReactionType.star));
  return { ok: true, message: "已標為亮點 ⭐" };
}

/** 信件確認頁用：確保有 👍／⭐（重複確認不會重複新增，AC-6.4）。 */
export async function ensureReaction(
  managerId: number,
  entryId: number,
  type: "like" | "star",
): Promise<ReviewResult> {
  const found = await loadEntry(managerId, entryId);
  if (!found.ok) return found;
  const where =
    type === ReactionType.like
      ? { entryId, managerId, type: ReactionType.like, canceledAt: null }
      : { entryId, type: ReactionType.star, canceledAt: null };
  if (await prisma.reaction.findFirst({ where })) {
    return { ok: true, message: type === "like" ? "你已經按過 👍" : "這筆成果已是亮點 ⭐" };
  }
  await prisma.$transaction((tx) => createReaction(tx, found.entry, managerId, type, { viaEmail: true }));
  return { ok: true, message: type === "like" ? "已按 👍" : "已標為亮點 ⭐" };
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
  const found = await loadEntry(managerId, entryId);
  if (!found.ok) return found;
  await prisma.$transaction((tx) => createReaction(tx, found.entry, managerId, ReactionType.comment, { comment: text }));
  return { ok: true, message: "已送出留言" };
}

/** 評分（AC-7.2、AC-7.4）。分數相同時不重複記錄。 */
export async function setScore(
  managerId: number,
  entryId: number,
  score: number,
  source: ScoreSource = ScoreSource.manual,
): Promise<ReviewResult> {
  if (!Number.isInteger(score) || score < 1 || score > 5) return { ok: false, message: "分數只能是 1 到 5" };
  const found = await loadEntry(managerId, entryId);
  if (!found.ok) return found;
  if (found.entry.currentScore === score && source === ScoreSource.manual) {
    return { ok: true, message: `目前分數已是 ${score} 分` };
  }
  await prisma.$transaction([
    prisma.entry.update({ where: { id: entryId }, data: { currentScore: score } }),
    prisma.scoreHistory.create({
      data: { entryId, managerId, oldScore: found.entry.currentScore, newScore: score, source, createdAt: now() },
    }),
  ]);
  return { ok: true, message: source === ScoreSource.ai_accept ? `已採用 AI 建議：${score} 分` : `已評 ${score} 分` };
}

/** 一鍵「同意」AI 建議分數（AC-11.2）。 */
export async function acceptAiSuggestion(managerId: number, entryId: number): Promise<ReviewResult> {
  const latest = await prisma.aiEvaluation.findFirst({
    where: { entryId, isLatest: true, status: AiStatus.done },
  });
  const pending = await prisma.aiEvaluation.findFirst({
    where: { entryId, status: { in: [AiStatus.pending, AiStatus.running] } },
  });
  if (!latest?.suggestedScore || pending) return { ok: false, message: "目前沒有可採用的 AI 建議" };
  return setScore(managerId, entryId, latest.suggestedScore, ScoreSource.ai_accept);
}

/** 主管開啟某同仁某日的明細時，該日的成果標記為已讀（AC-7.3）。主管自己的成果不標記。 */
export async function markDayRead(managerId: number, userId: number, date: string): Promise<void> {
  if (managerId === userId) return;
  const entries = await prisma.entry.findMany({ where: { userId, workDate: date }, select: { id: true } });
  if (entries.length === 0) return;
  const existing = await prisma.entryRead.findMany({
    where: { managerId, entryId: { in: entries.map((e) => e.id) } },
    select: { entryId: true },
  });
  const done = new Set(existing.map((e) => e.entryId));
  const readAt = now();
  const missing = entries.filter((e) => !done.has(e.id));
  if (missing.length > 0) {
    await prisma.entryRead.createMany({ data: missing.map((e) => ({ entryId: e.id, managerId, readAt })) });
  }
}

/** 「已回應」：曾有任何回應（含已取消）或評分紀錄（plan.md 第 3 節）。 */
export const RESPONDED_WHERE = {
  OR: [{ reactions: { some: {} } }, { scoreHistory: { some: {} } }],
} satisfies Prisma.EntryWhereInput;

export const UNRESPONDED_WHERE = {
  reactions: { none: {} },
  scoreHistory: { none: {} },
} satisfies Prisma.EntryWhereInput;

// ───── 同仁的通知（AC-8.1） ─────

export type NotificationView = {
  id: number;
  entryId: number;
  workDate: string;
  content: string;
  type: "like" | "star" | "comment";
  comment: string | null;
  managerName: string;
  createdAt: Date;
  unread: boolean;
};

const ACTIVE_NOTIFICATION = { reaction: { canceledAt: null } } satisfies Prisma.NotificationWhereInput;

export async function countUnreadNotifications(userId: number): Promise<number> {
  return prisma.notification.count({ where: { userId, readAt: null, ...ACTIVE_NOTIFICATION } });
}

export async function listNotifications(userId: number, take = 100): Promise<NotificationView[]> {
  const rows = await prisma.notification.findMany({
    where: { userId, ...ACTIVE_NOTIFICATION },
    orderBy: { createdAt: "desc" },
    take,
    include: {
      entry: { select: { workDate: true, content: true } },
      reaction: { include: { manager: { select: { name: true } } } },
    },
  });
  return rows.map((row) => ({
    id: row.id,
    entryId: row.entryId,
    workDate: row.entry.workDate,
    content: row.entry.content,
    type: row.reaction.type,
    comment: row.reaction.comment,
    managerName: row.reaction.manager.name,
    createdAt: row.createdAt,
    unread: row.readAt === null,
  }));
}

export async function markNotificationsRead(userId: number): Promise<void> {
  await prisma.notification.updateMany({ where: { userId, readAt: null }, data: { readAt: now() } });
}

export const REACTION_LABELS: Record<"like" | "star" | "comment", string> = {
  like: "按了 👍",
  star: "選為亮點 ⭐",
  comment: "留言",
};
