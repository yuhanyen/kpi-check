/**
 * 主管「今日待辦」首頁的資料：把每天要處理的三件事放在同一頁，內容與主管總集合信（FR-6）一致。
 * 1. 填報狀況：今天應填、已填、尚未填的名單；上一個工作日未填的名單與連續未填天數
 * 2. 待你回應：尚未有主管回應的成果（不含主管自己的），列出最早的幾筆
 * 3. 亮點候選：上一個工作日同仁推薦或 AI 標為候選的成果
 */
import { previousWorkdays } from "@/lib/calendar";
import { getFillGrid } from "@/lib/fill-grid";
import { STREAK_ALERT_DAYS } from "@/lib/fill-status";
import { missingReport } from "@/lib/jobs/digest";
import { listCandidates, listOverview, parseOverviewFilter, type ReviewEntry } from "@/lib/overview";
import { todayInTaipei } from "@/lib/time";

/** 今日待辦頁直接列出幾筆待回應的成果；其餘到填報總覽處理 */
export const TODAY_PENDING_LIMIT = 5;

export type ManagerToday = {
  today: string;
  /** 今天的填報狀況；今天不是工作日、或沒有人需要填時 required 為 0 */
  fill: { required: number; filled: number; pending: { userId: number; name: string }[]; onLeave: number };
  /** 上一個工作日未填的同仁；streak 為連續未填的工作日數。找不到上一個工作日時為 null */
  previous: { date: string; missing: { userId: number; name: string; streak: number; alert: boolean }[] } | null;
  /** 待回應：total 為全部筆數（不含暫留的已回應成果），entries 為最早的幾筆 */
  pending: { total: number; entries: ReviewEntry[] };
  /** 亮點候選：open 為尚未標 ⭐ 的筆數 */
  candidates: { date: string; open: number; entries: ReviewEntry[] } | null;
};

export async function getManagerToday(args: {
  managerId: number;
  aiEnabled: boolean;
  /** 剛回應過、暫時留在原位的成果（見 lib/overview-keep.ts） */
  keepIds?: readonly number[];
  today?: string;
}): Promise<ManagerToday> {
  const { managerId, aiEnabled, keepIds = [], today = todayInTaipei() } = args;
  const [prevDate] = await previousWorkdays(today, 1);

  const [grid, overview, missing, candidates] = await Promise.all([
    getFillGrid(today, today),
    listOverview(managerId, parseOverviewFilter({}, aiEnabled), aiEnabled, keepIds),
    prevDate ? missingReport(prevDate) : Promise.resolve([]),
    prevDate ? listCandidates(managerId, prevDate, aiEnabled) : Promise.resolve([]),
  ]);

  const summary = grid.todaySummary;
  return {
    today,
    fill: summary ?? { required: 0, filled: 0, pending: [], onLeave: 0 },
    previous: prevDate
      ? { date: prevDate, missing: missing.map((m) => ({ ...m, alert: m.streak >= STREAK_ALERT_DAYS })) }
      : null,
    pending: { total: overview.total, entries: overview.entries.slice(0, TODAY_PENDING_LIMIT) },
    candidates: prevDate
      ? { date: prevDate, open: candidates.filter((entry) => !entry.starred).length, entries: candidates }
      : null,
  };
}
