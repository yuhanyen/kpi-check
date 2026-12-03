/**
 * Firestore 各集合的文件格式（plan.md 第 3 節）。日期時間欄位讀出時已轉成 Date。
 * 日期（工作日、請假）一律存台灣日期字串 YYYY-MM-DD。
 */
import type {
  AiStatus,
  CalendarDayType,
  DayStatusType,
  EmailStatus,
  ReactionType,
  Role,
  ScoreSource,
  TokenPurpose,
  UserStatus,
} from "@/lib/enums";

/** users/{id}：人員。email 存小寫；唯一性由 userEmails/{email} 保證。 */
export type UserDoc = {
  id: number;
  name: string;
  email: string;
  unit: string;
  title: string;
  status: UserStatus;
  roles: Role[];
  /** 最近一次啟用的時間；應填日從這天起算 */
  activatedAt: Date;
  createdAt: Date;
  updatedAt: Date;
};

/** sessions/{tokenHash}：登入狀態 */
/** viewAsUserId：管理員正在以這位人員的身份檢視（唯讀，AC-2.7）；沒有時為 null 或不存在 */
export type SessionDoc = { userId: number; expiresAt: Date; createdAt: Date; viewAsUserId?: number | null };

/** passwords/{userId}：登入密碼（只存 scrypt 雜湊）與連續錯誤次數；尚未設定密碼的人員沒有這份文件 */
export type PasswordDoc = {
  userId: number;
  hash: string;
  failedCount: number;
  /** 連續錯誤太多次時鎖定到這個時間 */
  lockedUntil: Date | null;
  updatedAt: Date;
};

/** authTokens/{tokenHash}：信件連結的限定用途憑證 */
export type AuthTokenDoc = {
  userId: number;
  purpose: TokenPurpose;
  target: string | null;
  expiresAt: Date;
  usedAt: Date | null;
  createdAt: Date;
};

/** calendarExceptions/{date}：放假日與補班日 */
export type CalendarExceptionDoc = { date: string; type: CalendarDayType; note: string; createdAt: Date; updatedAt: Date };

/** leaves/{id}：請假區間（含頭尾） */
export type LeaveDoc = {
  id: number;
  userId: number;
  startDate: string;
  endDate: string;
  createdById: number;
  createdAt: Date;
  updatedAt: Date;
};

/** units/{id}、vagueTerms/{id}：清單項目（軟刪除） */
export type ListItemDoc = { id: number; label: string; createdAt: Date; deletedAt: Date | null };

/**
 * departments/{id}：組織架構的部門（樹狀）。最上層（parentId 為 null）是企業本身。
 * 名稱全系統唯一；人員的 unit 欄位存的是部門名稱，改名時一併更新人員。
 */
export type DepartmentDoc = { id: number; name: string; parentId: number | null; createdAt: Date; updatedAt: Date };

/** auditLogs/{sortKey}：稽核紀錄 */
export type AuditLogDoc = {
  id: string;
  actorId: number | null;
  entity: string;
  entityId: string;
  targetLabel: string;
  action: string;
  before: string | null;
  after: string | null;
  createdAt: Date;
};

/**
 * days/{userId}_{date}：某人某天的填報摘要——成果筆數與快速狀態（例行事務、外出出差）。
 * 與成果、快速狀態在同一個交易中更新；「已填報」＝entryCount > 0 或有 status（AC-4.5）。
 * 填報率、催填收件者、連續未填天數都讀這份摘要，不必逐筆讀成果。
 */
export type DayDoc = {
  userId: number;
  workDate: string;
  entryCount: number;
  status: DayStatusType | null;
  updatedAt: Date;
};

/** 成果上保存的最新一次完成的 AI 初評（主管畫面、篩選、一致率都用它） */
export type EntryAi = {
  evaluationId: string;
  score: number;
  reason: string;
  isCandidate: boolean;
  flags: string[];
  rubricVersion: number;
};

/**
 * entries/{id}：工作成果。
 * 下方「衍生欄位」由主管回應與 AI 初評的程式同步更新，供 Firestore 查詢與畫面顯示使用。
 */
export type EntryDoc = {
  id: number;
  userId: number;
  workDate: string;
  content: string;
  quantValue: number | null;
  quantUnit: string | null;
  recommended: boolean;
  /** 主管的目前分數；有值就鎖定（AC-4.7） */
  currentScore: number | null;
  createdAt: Date;
  updatedAt: Date;
  // ── 衍生欄位 ──
  /** 曾有任何主管回應（含已取消）或評分紀錄 */
  responded: boolean;
  firstResponseAt: Date | null;
  /** 目前按 👍 的主管 */
  likeManagerIds: number[];
  /** 目前是否有 ⭐ */
  starred: boolean;
  /** 開啟過明細的主管（AC-7.3） */
  readBy: number[];
  /** 最新一次初評請求的狀態（null 表示沒有初評） */
  aiStatus: AiStatus | null;
  ai: EntryAi | null;
  /** 與 ai.flags、ai.isCandidate 相同，供查詢 */
  aiFlags: string[];
  aiCandidate: boolean;
  /** 已列入的週亮點信（每筆只出現一次，AC-9.1） */
  highlightDigestId: string | null;
};

/** reactions/{sortKey}：主管回應（取消只填 canceledAt） */
export type ReactionDoc = {
  id: string;
  entryId: number;
  entryUserId: number;
  managerId: number;
  type: ReactionType;
  comment: string | null;
  viaEmail: boolean;
  createdAt: Date;
  canceledAt: Date | null;
};

/** scoreHistory/{sortKey}：分數修改歷程 */
export type ScoreHistoryDoc = {
  id: string;
  entryId: number;
  managerId: number;
  oldScore: number | null;
  newScore: number;
  source: ScoreSource;
  createdAt: Date;
};

/** notifications/{sortKey}：同仁的通知 */
export type NotificationDoc = {
  id: string;
  userId: number;
  entryId: number;
  reactionId: string;
  /** 回應被取消後設為 false，不再顯示也不寄信 */
  active: boolean;
  createdAt: Date;
  readAt: Date | null;
  emailedAt: Date | null;
};

/** rubricVersions/{version}：評分標準版本 */
export type RubricVersionDoc = { version: number; content: string; createdById: number | null; createdAt: Date };

/** aiEvaluations/{sortKey}：AI 初評與佇列 */
export type AiEvaluationDoc = {
  id: string;
  entryId: number;
  rubricVersion: number | null;
  status: AiStatus;
  attempts: number;
  nextAttemptAt: Date;
  suggestedScore: number | null;
  reason: string | null;
  isCandidate: boolean | null;
  /** JSON 陣列 */
  flags: string | null;
  error: string | null;
  requestJson: string | null;
  isLatest: boolean;
  createdAt: Date;
  startedAt: Date | null;
  completedAt: Date | null;
};

/** emailLogs/{sortKey}：寄信紀錄與重試佇列 */
export type EmailLogDoc = {
  id: string;
  type: string;
  toUserId: number | null;
  toEmail: string;
  subject: string;
  html: string;
  scheduledAt: Date;
  sentAt: Date | null;
  status: EmailStatus;
  attempts: number;
  nextRetryAt: Date | null;
  error: string | null;
  note: string | null;
  createdAt: Date;
};

/** jobRuns/{job}_{date}：排程執行紀錄 */
export type JobRunDoc = { job: string; runDate: string; startedAt: Date; finishedAt: Date | null; summary: string | null };

/** highlightDigests/{sortKey}：週亮點信 */
export type HighlightDigestDoc = { id: string; runDate: string; sentAt: Date; entryIds: number[] };

/** devMails/{sortKey}：開發信箱 */
export type DevMailDoc = { id: string; to: string; subject: string; html: string; createdAt: Date };
