/**
 * 主管的填報總覽與明細（FR-7）。
 * - 列出所有同仁（含停用者）的成果，可依日期區間、同仁、回應狀態、AI 問題標記篩選（AC-7.1）
 * - 預設只顯示「未回應」，依送出時間由舊到新，每頁 50 筆
 * - 主管自己的成果不列入他的「未回應」清單（AC-7.8）
 *
 * Firestore 查詢策略：先用最能縮小範圍、且有索引的條件取出一批（日期區間、同仁、未回應、AI 標記），
 * 其餘條件在記憶體中篩選、排序、分頁；完全沒有篩選時才直接依送出時間分頁查詢。
 */
import { C, col, data, rows } from "@/lib/db";
import { ReactionType, UserStatus } from "@/lib/enums";
import type { DayDoc, EntryDoc } from "@/lib/models";
import { isAiFlag, type AiFlag } from "@/lib/ai/types";
import { toAiView, type AiView } from "@/lib/ai/queue";
import { leaveOn } from "@/lib/leaves";
import { entryHistory } from "@/lib/reviews";
import { getUser, listUsers } from "@/lib/users";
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

function matches(entry: EntryDoc, managerId: number, filter: OverviewFilter): boolean {
  if (filter.from && entry.workDate < filter.from) return false;
  if (filter.to && entry.workDate > filter.to) return false;
  if (filter.userId && entry.userId !== filter.userId) return false;
  if (filter.status === "unresponded" && (entry.responded || entry.userId === managerId)) return false;
  if (filter.status === "responded" && !entry.responded) return false;
  if (filter.ai === "candidate" && !entry.aiCandidate) return false;
  if (filter.ai && filter.ai !== "candidate" && !entry.aiFlags.includes(filter.ai)) return false;
  return true;
}

const byCreated = (a: EntryDoc, b: EntryDoc) => a.createdAt.getTime() - b.createdAt.getTime() || a.id - b.id;

/** 「剛回應、暫時留在原位」最多保留幾筆（一頁的筆數） */
export const MAX_KEEP_IDS = OVERVIEW_PAGE_SIZE;

/** 整理暫留的成果編號：只留正整數、去重複、限制筆數。 */
export function cleanKeepIds(raw: readonly unknown[]): number[] {
  const ids = raw.map(Number).filter((id) => Number.isInteger(id) && id > 0);
  return [...new Set(ids)].slice(-MAX_KEEP_IDS);
}

/**
 * 「未回應」清單中，主管剛回應過的成果暫時留在原位（keepIds），
 * 不然按一下 👍 卡片就消失，沒辦法接著評分或留言。只保留已回應、且符合其他篩選條件的成果。
 */
async function keptEntries(managerId: number, filter: OverviewFilter, keepIds: readonly number[]): Promise<EntryDoc[]> {
  if (filter.status !== "unresponded" || keepIds.length === 0) return [];
  const snaps = await Promise.all(cleanKeepIds(keepIds).map((id) => col(C.entries).doc(String(id)).get()));
  return snaps
    .map((snap) => data<EntryDoc>(snap))
    .filter((entry): entry is EntryDoc => !!entry && entry.responded && entry.userId !== managerId && matches(entry, managerId, { ...filter, status: "all" }));
}

/** 依篩選條件取出成果（已排序），回傳總數與這一頁。total 不含暫留的已回應成果。 */
async function queryEntries(
  managerId: number,
  filter: OverviewFilter,
  keepIds: readonly number[] = [],
): Promise<{ total: number; page: number; pageCount: number; entries: EntryDoc[] }> {
  const entries = col(C.entries);
  let candidates: EntryDoc[] | null = null;
  if (filter.from || filter.to) {
    let query = entries.where("workDate", ">=", filter.from || "0000-00-00");
    if (filter.to) query = query.where("workDate", "<=", filter.to);
    candidates = rows<EntryDoc>(await query.get());
  } else if (filter.userId) {
    candidates = rows<EntryDoc>(await entries.where("userId", "==", filter.userId).get());
  } else if (filter.status === "unresponded") {
    candidates = rows<EntryDoc>(await entries.where("responded", "==", false).get());
  } else if (filter.ai === "candidate") {
    candidates = rows<EntryDoc>(await entries.where("aiCandidate", "==", true).get());
  } else if (filter.ai) {
    candidates = rows<EntryDoc>(await entries.where("aiFlags", "array-contains", filter.ai).get());
  }

  if (candidates) {
    const filtered = candidates.filter((entry) => matches(entry, managerId, filter));
    // 暫留的成果排回原本的位置（依送出時間），分頁才不會跳動
    const shown = [...filtered, ...(await keptEntries(managerId, filter, keepIds))].sort(byCreated);
    const pageCount = Math.max(1, Math.ceil(shown.length / OVERVIEW_PAGE_SIZE));
    const page = Math.min(filter.page, pageCount);
    return { total: filtered.length, page, pageCount, entries: shown.slice((page - 1) * OVERVIEW_PAGE_SIZE, page * OVERVIEW_PAGE_SIZE) };
  }

  // 沒有其他篩選的「全部」或「已回應」：直接依送出時間分頁查詢
  const base = filter.status === "responded" ? entries.where("responded", "==", true) : entries;
  const total = (await base.count().get()).data().count;
  const pageCount = Math.max(1, Math.ceil(total / OVERVIEW_PAGE_SIZE));
  const page = Math.min(filter.page, pageCount);
  const pageRows = rows<EntryDoc>(
    await base.orderBy("createdAt").orderBy("id").offset((page - 1) * OVERVIEW_PAGE_SIZE).limit(OVERVIEW_PAGE_SIZE).get(),
  );
  return { total, page, pageCount, entries: pageRows };
}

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
  /** 曾有主管回應（評分、⭐、👍、留言任一項） */
  responded: boolean;
  own: boolean;
  likeCount: number;
  likedByMe: boolean;
  starred: boolean;
  comments: { id: string; text: string; managerName: string; createdAt: Date }[];
  ai: AiView | null;
  readByMe: boolean;
  history: {
    reactions: { id: string; type: ReactionType; comment: string | null; managerName: string; createdAt: Date; canceledAt: Date | null; viaEmail: boolean }[];
    scores: { id: string; oldScore: number | null; newScore: number; source: string; managerName: string; createdAt: Date }[];
  };
};

/** 補上畫面需要的姓名、留言與歷程。 */
async function toReviewEntries(entries: EntryDoc[], managerId: number, aiEnabled: boolean): Promise<ReviewEntry[]> {
  if (entries.length === 0) return [];
  const [users, history] = await Promise.all([listUsers(), entryHistory(entries.map((e) => e.id))]);
  const byId = new Map(users.map((u) => [u.id, u]));
  const name = (id: number) => byId.get(id)?.name ?? "";
  return entries.map((entry) => {
    const reactions = history.reactions.filter((r) => r.entryId === entry.id);
    const scores = history.scores.filter((s) => s.entryId === entry.id);
    return {
      id: entry.id,
      userId: entry.userId,
      userName: name(entry.userId),
      userDisabled: byId.get(entry.userId)?.status === UserStatus.disabled,
      workDate: entry.workDate,
      content: entry.content,
      quantValue: entry.quantValue,
      quantUnit: entry.quantUnit,
      recommended: entry.recommended,
      createdAt: entry.createdAt,
      currentScore: entry.currentScore,
      responded: entry.responded,
      own: entry.userId === managerId,
      likeCount: entry.likeManagerIds.length,
      likedByMe: entry.likeManagerIds.includes(managerId),
      starred: entry.starred,
      comments: reactions
        .filter((r) => r.type === ReactionType.comment && !r.canceledAt)
        .map((r) => ({ id: r.id, text: r.comment ?? "", managerName: name(r.managerId), createdAt: r.createdAt })),
      // AI 關閉時主管畫面不顯示 AI 欄位（AC-11.8）
      ai: aiEnabled ? toAiView(entry) : null,
      readByMe: entry.readBy.includes(managerId),
      history: {
        reactions: reactions.map((r) => ({
          id: r.id,
          type: r.type,
          comment: r.comment,
          managerName: name(r.managerId),
          createdAt: r.createdAt,
          canceledAt: r.canceledAt,
          viaEmail: r.viaEmail,
        })),
        scores: scores.map((s) => ({
          id: s.id,
          oldScore: s.oldScore,
          newScore: s.newScore,
          source: s.source,
          managerName: name(s.managerId),
          createdAt: s.createdAt,
        })),
      },
    };
  });
}

export type ReviewGroup = { key: string; userId: number; userName: string; userDisabled: boolean; workDate: string; entries: ReviewEntry[] };

/**
 * 總覽頁的顯示分組：同一位同仁、同一天的成果放在同一個區塊，區塊內每一筆仍各自回應。
 * 區塊依「其中最早送出的那一筆」排序（傳入的 entries 已依送出時間排序），區塊內維持送出順序。
 */
export function groupByDay(entries: readonly ReviewEntry[]): ReviewGroup[] {
  const groups = new Map<string, ReviewGroup>();
  for (const entry of entries) {
    const key = `${entry.userId}_${entry.workDate}`;
    const group = groups.get(key);
    if (group) group.entries.push(entry);
    else groups.set(key, { key, userId: entry.userId, userName: entry.userName, userDisabled: entry.userDisabled, workDate: entry.workDate, entries: [entry] });
  }
  return [...groups.values()];
}

export async function listOverview(managerId: number, filter: OverviewFilter, aiEnabled: boolean, keepIds: readonly number[] = []) {
  const result = await queryEntries(managerId, filter, keepIds);
  return { total: result.total, page: result.page, pageCount: result.pageCount, entries: await toReviewEntries(result.entries, managerId, aiEnabled) };
}

/**
 * 某一天的亮點候選（與主管總集合信相同的條件）：同仁勾選推薦，或（AI 開啟時）AI 標為候選；
 * 不含主管自己的成果。已經標 ⭐ 的也列出來（starred 為 true），畫面上才不會一標就消失。
 */
export async function listCandidates(managerId: number, date: string, aiEnabled: boolean): Promise<ReviewEntry[]> {
  const entries = rows<EntryDoc>(await col(C.entries).where("workDate", "==", date).get())
    .filter((entry) => entry.userId !== managerId && (entry.recommended || (aiEnabled && entry.aiCandidate)))
    .sort(byCreated);
  return toReviewEntries(entries, managerId, aiEnabled);
}

/** 某同仁某日的明細。 */
export async function getReviewDay(managerId: number, userId: number, date: string, aiEnabled: boolean) {
  const user = await getUser(userId);
  if (!user) return null;
  const entries = rows<EntryDoc>(await col(C.entries).where("userId", "==", userId).where("workDate", "==", date).get()).sort(byCreated);
  const [reviewEntries, day, leave] = await Promise.all([
    toReviewEntries(entries, managerId, aiEnabled),
    col(C.days).doc(`${userId}_${date}`).get().then((snap) => data<DayDoc>(snap)),
    leaveOn(userId, date),
  ]);
  return {
    user: { id: user.id, name: user.name, status: user.status },
    entries: reviewEntries,
    dayStatus: day?.status ?? null,
    onLeave: !!leave,
  };
}

/** 篩選列的同仁選單（含停用者）：有同仁角色的人。 */
export async function staffOptions() {
  return (await listUsers())
    .filter((user) => user.roles.includes("staff"))
    .map((user) => ({ id: user.id, name: user.name, status: user.status }))
    .sort((a, b) => a.name.localeCompare(b.name, "zh-TW"));
}
