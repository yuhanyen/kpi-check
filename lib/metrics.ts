/**
 * 指標儀表板（FR-12）。指標定義見 spec.md FR-12 表格：
 * - 填報率＝已填報日數 ÷ 應填日數（應填日＝工作日、啟用中、未請假；已填報＝有成果或選了例行／外出）
 * - 量化率＝有量化數值的成果 ÷ 成果總數
 * - 主管回應率＝曾有主管回應（評分、⭐、👍、留言，取消不扣除）的成果 ÷ 成果總數
 * - 平均回應天數＝送出到第一次回應的工作日數平均（只計已回應者），另顯示未回應筆數（AC-12.5）
 * - AI 分數一致率＝目前分數等於最新 AI 建議的筆數 ÷ 同時有兩者的筆數；另顯示相差 1 分以內的比例
 * - 例行／外出占比＝選例行或外出的日數 ÷ 已填報日數
 * 分母為 0 時顯示「—」（AC-12.2）。統計期間的應填日只算到今天。
 * 計算核心是純函式 computeMetrics，方便以手算資料驗證（AC-12.1）。
 */
import { AiStatus, UserStatus } from "@/generated/prisma/enums";
import { prisma } from "@/lib/db";
import {
  currentMissedStreak,
  dayStatusIn,
  isFilledIn,
  isWorkdayIn,
  listStaffUsers,
  loadFillData,
  requirementIn,
  STREAK_LOOKBACK_DAYS,
  type FillData,
  type StaffUser,
} from "@/lib/fill-status";
import { addDays, toTaipeiDateString, todayInTaipei } from "@/lib/time";

export type Ratio = { numerator: number; denominator: number; value: number | null };

function ratio(numerator: number, denominator: number): Ratio {
  return { numerator, denominator, value: denominator === 0 ? null : numerator / denominator };
}

export type MetricEntry = {
  userId: number;
  workDate: string;
  hasQuant: boolean;
  createdAt: Date;
  /** 第一次主管回應（評分、⭐、👍、留言，含之後取消的）的時間 */
  firstResponseAt: Date | null;
  currentScore: number | null;
  /** 最新一次完成的 AI 建議分數 */
  aiScore: number | null;
};

export type StatusRow = {
  userId: number;
  name: string;
  unit: string;
  requiredDays: number;
  filledDays: number;
  fillRate: Ratio;
  streak: number;
};

export type Metrics = {
  from: string;
  to: string;
  /** 應填日計算的最後一天（今天或期間結束日，取較早者） */
  countedTo: string;
  fillRate: Ratio;
  quantRate: Ratio;
  responseRate: Ratio;
  avgResponseDays: { value: number | null; respondedCount: number; unrespondedCount: number };
  aiAgreement: { exact: Ratio; withinOne: Ratio };
  routineShare: Ratio;
  statusTable: StatusRow[];
};

/** from 的隔天到 to（含）之間的工作日數；同一天為 0（例如週五送出、下週一回應為 1，AC-12.5）。 */
export function workdaysBetween(data: FillData, from: string, to: string): number {
  let count = 0;
  for (let d = addDays(from, 1); d <= to; d = addDays(d, 1)) {
    if (isWorkdayIn(data, d)) count++;
  }
  return count;
}

export function computeMetrics(args: {
  from: string;
  to: string;
  today: string;
  users: StaffUser[];
  data: FillData;
  entries: MetricEntry[];
}): Metrics {
  const { from, to, today, users, data, entries } = args;
  const countedTo = to < today ? to : today;

  let required = 0;
  let filled = 0;
  let routineDays = 0;
  const statusTable: StatusRow[] = [];
  for (const user of users) {
    let userRequired = 0;
    let userFilled = 0;
    for (let date = from; date <= countedTo; date = addDays(date, 1)) {
      if (!requirementIn(data, user, date).required) continue;
      userRequired++;
      if (isFilledIn(data, user.id, date)) {
        userFilled++;
        if (dayStatusIn(data, user.id, date)) routineDays++;
      }
    }
    required += userRequired;
    filled += userFilled;
    if (user.status === UserStatus.active) {
      statusTable.push({
        userId: user.id,
        name: user.name,
        unit: user.unit,
        requiredDays: userRequired,
        filledDays: userFilled,
        fillRate: ratio(userFilled, userRequired),
        streak: currentMissedStreak(data, user, today),
      });
    }
  }
  // 依姓名排序，不提供依填報率排名（AC-12.3）
  statusTable.sort((a, b) => a.name.localeCompare(b.name, "zh-TW"));

  const responded = entries.filter((e) => e.firstResponseAt !== null);
  const responseDays = responded.map((e) =>
    workdaysBetween(data, toTaipeiDateString(e.createdAt), toTaipeiDateString(e.firstResponseAt!)),
  );
  const both = entries.filter((e) => e.currentScore !== null && e.aiScore !== null);

  return {
    from,
    to,
    countedTo,
    fillRate: ratio(filled, required),
    quantRate: ratio(entries.filter((e) => e.hasQuant).length, entries.length),
    responseRate: ratio(responded.length, entries.length),
    avgResponseDays: {
      value: responded.length === 0 ? null : responseDays.reduce((s, d) => s + d, 0) / responded.length,
      respondedCount: responded.length,
      unrespondedCount: entries.length - responded.length,
    },
    aiAgreement: {
      exact: ratio(both.filter((e) => e.currentScore === e.aiScore).length, both.length),
      withinOne: ratio(both.filter((e) => Math.abs(e.currentScore! - e.aiScore!) <= 1).length, both.length),
    },
    routineShare: ratio(routineDays, filled),
    statusTable,
  };
}

/** 從資料庫讀出期間內的資料並計算。 */
export async function getMetrics(from: string, to: string, today = todayInTaipei()): Promise<Metrics> {
  const loadFrom = [from, addDays(today, -STREAK_LOOKBACK_DAYS)].sort()[0];
  const loadTo = [to, today].sort()[1];
  const [users, data, rows] = await Promise.all([
    listStaffUsers(),
    loadFillData(loadFrom, loadTo),
    prisma.entry.findMany({
      where: { workDate: { gte: from, lte: to } },
      select: {
        userId: true,
        workDate: true,
        quantValue: true,
        createdAt: true,
        currentScore: true,
        reactions: { select: { createdAt: true }, orderBy: { createdAt: "asc" }, take: 1 },
        scoreHistory: { select: { createdAt: true }, orderBy: { createdAt: "asc" }, take: 1 },
        aiEvaluations: { where: { isLatest: true, status: AiStatus.done }, select: { suggestedScore: true }, take: 1 },
      },
    }),
  ]);

  const entries: MetricEntry[] = rows.map((row) => {
    const times = [row.reactions[0]?.createdAt, row.scoreHistory[0]?.createdAt].filter((t): t is Date => !!t);
    return {
      userId: row.userId,
      workDate: row.workDate,
      hasQuant: row.quantValue !== null,
      createdAt: row.createdAt,
      firstResponseAt: times.length ? new Date(Math.min(...times.map((t) => t.getTime()))) : null,
      currentScore: row.currentScore,
      aiScore: row.aiEvaluations[0]?.suggestedScore ?? null,
    };
  });

  return computeMetrics({ from, to, today, users, data, entries });
}

/** 百分比顯示；分母為 0 時「—」（AC-12.2）。 */
export function formatRatio(r: Ratio): string {
  return r.value === null ? "—" : `${Math.round(r.value * 1000) / 10}%`;
}
