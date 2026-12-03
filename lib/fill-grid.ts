/**
 * 主管的「繳交狀態」格狀表（FR-12、AC-12.6）：一週（週一至週日）內每位同仁每天的填報狀態。
 * 判斷與填報率、催填信共用 lib/fill-status.ts：
 * - 已填：當天有成果（非工作日或請假日有成果也照實顯示）
 * - 例行事務／外出出差：當天沒有成果，但選了快速狀態
 * - 同一天有多項（成果＋快速狀態、或請假日仍有填報）時，其餘項目列在 extras，畫面一併顯示
 * - 請假、非工作日、尚未啟用：不需填
 * - 未填：應填且已過去；今天尚未填另外標示（今天尚未結束）；未來的日子不標示
 * 計算核心 computeFillGrid 為純函式，方便測試。
 */
import { UserStatus } from "@/lib/enums";
import {
  dayStatusIn,
  isWorkdayIn,
  listStaffUsers,
  loadFillData,
  requirementIn,
  type FillData,
  type StaffUser,
} from "@/lib/fill-status";
import { addDays, startOfWeek, todayInTaipei } from "@/lib/time";

export type CellState = "filled" | "routine" | "out" | "leave" | "off" | "missing" | "pending" | "future" | "na";

export const CELL_LABELS: Record<CellState, string> = {
  filled: "已填",
  routine: "例行",
  out: "外出",
  leave: "請假",
  off: "休",
  missing: "未填",
  pending: "尚未填",
  future: "—",
  na: "—",
};

/**
 * state 是這一天最主要的狀態；同一天還有其他項目時放在 extras 一併顯示，
 * 例如有成果又選了「外出／出差」→ state: filled、extras: [out]；請假日仍填了成果 → extras: [leave]。
 */
export type GridCell = { date: string; state: CellState; entryCount: number; extras: CellState[] };

export type GridRow = { userId: number; name: string; unit: string; cells: GridCell[] };

export type FillGrid = {
  from: string;
  to: string;
  today: string;
  days: { date: string; workday: boolean; isToday: boolean }[];
  rows: GridRow[];
  /** 今天的摘要；今天不在這一週內時為 null */
  todaySummary: { required: number; filled: number; pending: { userId: number; name: string }[]; onLeave: number } | null;
};

function cellState(data: FillData, user: StaffUser, date: string, today: string): GridCell {
  const entryCount = data.entryCounts.get(`${user.id}|${date}`) ?? 0;
  const status = dayStatusIn(data, user.id, date);
  const requirement = requirementIn(data, user, date);
  const leave: CellState[] = !requirement.required && requirement.reason === "on_leave" ? ["leave"] : [];
  // 同一天可以同時有成果、快速狀態與請假：主要狀態之外的項目一併列出
  if (entryCount > 0) return { date, state: "filled", entryCount, extras: [...(status ? [status] : []), ...leave] };
  if (status) return { date, state: status, entryCount, extras: leave };

  if (!requirement.required) {
    const state = requirement.reason === "on_leave" ? "leave" : requirement.reason === "not_workday" ? "off" : "na";
    return { date, state, entryCount, extras: [] };
  }
  return { date, state: date > today ? "future" : date === today ? "pending" : "missing", entryCount, extras: [] };
}

/** data 需涵蓋 weekStart 起的 7 天；只列啟用中的同仁，依姓名排序（不做排名）。 */
export function computeFillGrid(args: { weekStart: string; today: string; users: StaffUser[]; data: FillData }): FillGrid {
  const { weekStart, today, users, data } = args;
  const dates = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const rows: GridRow[] = users
    .filter((user) => user.status === UserStatus.active)
    .map((user) => ({
      userId: user.id,
      name: user.name,
      unit: user.unit,
      cells: dates.map((date) => cellState(data, user, date, today)),
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "zh-TW"));

  const todayIndex = dates.indexOf(today);
  let todaySummary: FillGrid["todaySummary"] = null;
  if (todayIndex >= 0) {
    const cells = rows.map((row) => ({ row, cell: row.cells[todayIndex] }));
    const pending = cells.filter(({ cell }) => cell.state === "pending").map(({ row }) => ({ userId: row.userId, name: row.name }));
    // 今天應填的人＝尚未填的人＋今天應填且已填的人（放假日或請假日自願填的不算）
    const user = (id: number) => users.find((u) => u.id === id)!;
    const filled = cells.filter(
      ({ row, cell }) => ["filled", "routine", "out"].includes(cell.state) && requirementIn(data, user(row.userId), today).required,
    ).length;
    todaySummary = {
      required: pending.length + filled,
      filled,
      pending,
      onLeave: cells.filter(({ cell }) => cell.state === "leave").length,
    };
  }

  return {
    from: weekStart,
    to: dates[6],
    today,
    days: dates.map((date) => ({ date, workday: isWorkdayIn(data, date), isToday: date === today })),
    rows,
    todaySummary,
  };
}

/** 讀出某一週（anyDate 所在的週一至週日）的繳交狀態。 */
export async function getFillGrid(anyDate: string, today = todayInTaipei()): Promise<FillGrid> {
  const weekStart = startOfWeek(anyDate);
  const [users, data] = await Promise.all([listStaffUsers({ activeOnly: true }), loadFillData(weekStart, addDays(weekStart, 6))]);
  return computeFillGrid({ weekStart, today, users, data });
}
