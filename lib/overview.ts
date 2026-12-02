/**
 * 主管的填報總覽與明細（FR-7）。
 * - 列出所有同仁（含停用者）的成果，可依日期區間、同仁、回應狀態、AI 問題標記篩選（AC-7.1）
 * - 預設只顯示「未回應」，依送出時間由舊到新，每頁 50 筆
 * - 主管自己的成果不列入他的「未回應」清單（AC-7.8）
 */
import type { Prisma } from "@/generated/prisma/client";
import { ReactionType } from "@/generated/prisma/enums";
import { prisma } from "@/lib/db";
import { isAiFlag, type AiFlag } from "@/lib/ai/types";
import { toAiView, type AiView } from "@/lib/ai/queue";
import { RESPONDED_WHERE, UNRESPONDED_WHERE } from "@/lib/reviews";
import { isValidDateString } from "@/lib/time";

export const OVERVIEW_PAGE_SIZE = 50;

export type ResponseFilter = "unresponded" | "responded" | "all";
/** AI 篩選：問題標記，或「AI 亮點候選」 */
export type AiFilter = AiFlag | "candidate" | "";

export type OverviewFilter = {
  from: string;
  to: string;
  userId: number | null;
  status: ResponseFilter;
  ai: AiFilter;
  page: number;
};

export const RESPONSE_FILTER_LABELS: Record<ResponseFilter, string> = {
  unresponded: "未回應",
  responded: "已回應",
  all: "全部",
};

/** 網址參數 → 篩選條件；不合法的值改用預設。 */
export function parseOverviewFilter(params: Record<string, string | string[] | undefined>, aiEnabled: boolean): OverviewFilter {
  const get = (key: string) => (typeof params[key] === "string" ? (params[key] as string) : "");
  const status = get("status");
  const ai = get("ai");
  const userId = Number(get("user"));
  const page = Number(get("page"));
  return {
    from: isValidDateString(get("from")) ? get("from") : "",
    to: isValidDateString(get("to")) ? get("to") : "",
    userId: Number.isInteger(userId) && userId > 0 ? userId : null,
    status: status === "responded" || status === "all" ? status : "unresponded",
    ai: aiEnabled && (isAiFlag(ai) || ai === "candidate") ? (ai as AiFilter) : "",
    page: Number.isInteger(page) && page > 0 ? page : 1,
  };
}

export function overviewQuery(filter: OverviewFilter, overrides: Partial<Record<keyof OverviewFilter, string | number | null>> = {}): string {
  const merged = { ...filter, ...overrides };
  const params = new URLSearchParams();
  if (merged.from) params.set("from", String(merged.from));
  if (merged.to) params.set("to", String(merged.to));
  if (merged.userId) params.set("user", String(merged.userId));
  if (merged.status && merged.status !== "unresponded") params.set("status", String(merged.status));
  if (merged.ai) params.set("ai", String(merged.ai));
  if (merged.page && Number(merged.page) > 1) params.set("page", String(merged.page));
  const query = params.toString();
  return query ? `?${query}` : "";
}

function buildWhere(managerId: number, filter: OverviewFilter): Prisma.EntryWhereInput {
  const and: Prisma.EntryWhereInput[] = [];
  if (filter.from || filter.to) {
    and.push({ workDate: { ...(filter.from ? { gte: filter.from } : {}), ...(filter.to ? { lte: filter.to } : {}) } });
  }
  if (filter.userId) and.push({ userId: filter.userId });
  if (filter.status === "unresponded") and.push(UNRESPONDED_WHERE, { userId: { not: managerId } });
  if (filter.status === "responded") and.push(RESPONDED_WHERE);
  if (filter.ai === "candidate") {
    and.push({ aiEvaluations: { some: { isLatest: true, isCandidate: true } } });
  } else if (filter.ai) {
    and.push({ aiEvaluations: { some: { isLatest: true, flags: { contains: `"${filter.ai}"` } } } });
  }
  return { AND: and };
}

const reviewInclude = {
  user: { select: { id: true, name: true, status: true } },
  reactions: { include: { manager: { select: { name: true } } }, orderBy: { createdAt: "asc" as const } },
  scoreHistory: { include: { manager: { select: { name: true } } }, orderBy: { createdAt: "asc" as const } },
  aiEvaluations: { include: { rubricVersion: { select: { version: true } } } },
  reads: { select: { managerId: true } },
} satisfies Prisma.EntryInclude;

type ReviewRow = Prisma.EntryGetPayload<{ include: typeof reviewInclude }>;

export type ReviewEntry = {
  id: number;
  userId: number;
  userName: string;
  userDisabled: boolean;
  workDate: string;
  content: string;
  quantValue: number | null;
  quantUnit: string | null;
  recommended: boolean;
  createdAt: Date;
  currentScore: number | null;
  own: boolean;
  likeCount: number;
  likedByMe: boolean;
  starred: boolean;
  comments: { id: number; text: string; managerName: string; createdAt: Date }[];
  ai: AiView | null;
  readByMe: boolean;
  history: {
    reactions: { id: number; type: ReactionType; comment: string | null; managerName: string; createdAt: Date; canceledAt: Date | null; viaEmail: boolean }[];
    scores: { id: number; oldScore: number | null; newScore: number; source: string; managerName: string; createdAt: Date }[];
  };
};

function toReviewEntry(row: ReviewRow, managerId: number, aiEnabled: boolean): ReviewEntry {
  const active = row.reactions.filter((r) => r.canceledAt === null);
  return {
    id: row.id,
    userId: row.userId,
    userName: row.user.name,
    userDisabled: row.user.status === "disabled",
    workDate: row.workDate,
    content: row.content,
    quantValue: row.quantValue,
    quantUnit: row.quantUnit,
    recommended: row.recommended,
    createdAt: row.createdAt,
    currentScore: row.currentScore,
    own: row.userId === managerId,
    likeCount: active.filter((r) => r.type === ReactionType.like).length,
    likedByMe: active.some((r) => r.type === ReactionType.like && r.managerId === managerId),
    starred: active.some((r) => r.type === ReactionType.star),
    comments: active
      .filter((r) => r.type === ReactionType.comment)
      .map((r) => ({ id: r.id, text: r.comment ?? "", managerName: r.manager.name, createdAt: r.createdAt })),
    // AI 關閉時主管畫面不顯示 AI 欄位（AC-11.8）
    ai: aiEnabled ? toAiView(row.aiEvaluations) : null,
    readByMe: row.reads.some((r) => r.managerId === managerId),
    history: {
      reactions: row.reactions.map((r) => ({
        id: r.id,
        type: r.type,
        comment: r.comment,
        managerName: r.manager.name,
        createdAt: r.createdAt,
        canceledAt: r.canceledAt,
        viaEmail: r.viaEmail,
      })),
      scores: row.scoreHistory.map((s) => ({
        id: s.id,
        oldScore: s.oldScore,
        newScore: s.newScore,
        source: s.source,
        managerName: s.manager.name,
        createdAt: s.createdAt,
      })),
    },
  };
}

export async function listOverview(managerId: number, filter: OverviewFilter, aiEnabled: boolean) {
  const where = buildWhere(managerId, filter);
  const total = await prisma.entry.count({ where });
  const pageCount = Math.max(1, Math.ceil(total / OVERVIEW_PAGE_SIZE));
  const page = Math.min(filter.page, pageCount);
  const rows = await prisma.entry.findMany({
    where,
    include: reviewInclude,
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    skip: (page - 1) * OVERVIEW_PAGE_SIZE,
    take: OVERVIEW_PAGE_SIZE,
  });
  return { total, page, pageCount, entries: rows.map((row) => toReviewEntry(row, managerId, aiEnabled)) };
}

/** 某同仁某日的明細。 */
export async function getReviewDay(managerId: number, userId: number, date: string, aiEnabled: boolean) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, name: true, status: true } });
  if (!user) return null;
  const rows = await prisma.entry.findMany({
    where: { userId, workDate: date },
    include: reviewInclude,
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  const dayStatus = await prisma.dayStatus.findUnique({ where: { userId_workDate: { userId, workDate: date } } });
  const leave = await prisma.leave.findFirst({ where: { userId, startDate: { lte: date }, endDate: { gte: date } } });
  return {
    user,
    entries: rows.map((row) => toReviewEntry(row, managerId, aiEnabled)),
    dayStatus: dayStatus?.status ?? null,
    onLeave: !!leave,
  };
}

/** 篩選列的同仁選單（含停用者）。 */
export async function staffOptions() {
  return prisma.user.findMany({
    where: { entries: { some: {} } },
    select: { id: true, name: true, status: true },
    orderBy: { name: "asc" },
  });
}
