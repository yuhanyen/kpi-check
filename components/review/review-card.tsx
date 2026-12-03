import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { CommentForm } from "@/components/review/comment-form";
import { linkClass, primaryButtonClass, secondaryButtonClass } from "@/components/ui";
import {
  acceptAiAction,
  commentAction,
  reevaluateAction,
  setScoreAction,
  toggleLikeAction,
  toggleStarAction,
} from "@/app/(app)/manager/actions";
import { AI_FAILED_LABEL } from "@/lib/ai/queue";
import { AI_FLAG_LABELS, isAiFlag } from "@/lib/ai/types";
import { formatQuant } from "@/lib/entry-rules";
import type { ReviewEntry } from "@/lib/overview";
import { formatDateLabel, formatTaipeiDateTime } from "@/lib/time";

const chip = "rounded px-2 py-0.5 text-sm";
const toggleClass = (active: boolean) =>
  `inline-flex min-h-11 items-center justify-center rounded-md border px-3 font-medium ${
    active
      ? "border-blue-700 bg-blue-50 text-blue-800 dark:bg-blue-950 dark:text-blue-200"
      : "border-zinc-300 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
  }`;

type Props = {
  entry: ReviewEntry;
  /** 明細頁：所有操作都直接展開，並顯示歷程 */
  detail?: boolean;
  /** 總覽頁的「未回應」清單：回應後把這筆暫留在原位（view＝目前的篩選條件，ids＝已暫留的成果） */
  keep?: { view: string; ids: number[] };
  /** 總覽頁目前的篩選條件（網址參數），從明細返回時帶回來 */
  backQuery?: string;
  /** 總覽頁：放在「同一人同一天」的區塊裡，姓名、日期與明細連結由區塊標題顯示，卡片本身不加外框 */
  grouped?: boolean;
  /** 同一頁出現兩次同一筆成果時（今日待辦的待回應與亮點候選），用來區分欄位 id */
  idSuffix?: string;
};

/** 某同仁某日的明細頁網址；backQuery 為總覽頁當時的篩選條件，或 "today"（從今日待辦點進來）。 */
export function reviewDayHref(userId: number, workDate: string, backQuery = ""): string {
  return `/manager/review?user=${userId}&date=${workDate}${backQuery ? `&back=${encodeURIComponent(backQuery)}` : ""}`;
}

/**
 * 主管畫面的一筆成果：AI 初評、分數、👍、⭐、留言（總覽頁與明細頁共用）。
 * 總覽頁只把最常用的「同意、👍、⭐」放在外面，改分數、留言、重新初評收進「更多」；
 * 沒有 AI 建議可以同意時，分數按鈕直接顯示。
 */
export function ReviewCard({ entry, detail = false, keep, backQuery = "", grouped = false, idSuffix = "" }: Props) {
  const quant = formatQuant(entry.quantValue, entry.quantUnit);
  const ai = entry.ai;
  const aiDone = ai?.status === "done";
  const hidden = (
    <>
      <input type="hidden" name="entryId" value={entry.id} />
      {keep && (
        <>
          <input type="hidden" name="keepView" value={keep.view} />
          <input type="hidden" name="keepIds" value={keep.ids.join(",")} />
        </>
      )}
    </>
  );
  const detailHref = reviewDayHref(entry.userId, entry.workDate, backQuery);
  const keptChip = keep && entry.responded && (
    <span className={`${chip} bg-green-50 font-normal text-green-800 dark:bg-green-950 dark:text-green-200`} data-testid="kept-chip">
      ✓ 已回應
    </span>
  );

  const scoreForm = (
    <ActionForm action={setScoreAction} className="flex flex-wrap items-center gap-2">
      {hidden}
      <span className="text-sm font-medium" id={`score-label-${entry.id}${idSuffix}`}>
        分數{entry.currentScore !== null ? `（目前 ${entry.currentScore} 分）` : "（尚未評分）"}
      </span>
      {[1, 2, 3, 4, 5].map((score) => (
        <button
          key={score}
          type="submit"
          name="score"
          value={score}
          aria-pressed={entry.currentScore === score}
          aria-label={`評 ${score} 分`}
          className={`${toggleClass(entry.currentScore === score)} w-11`}
        >
          {score}
        </button>
      ))}
    </ActionForm>
  );
  const acceptForm = aiDone && (
    <ActionForm action={acceptAiAction}>
      {hidden}
      <button
        type="submit"
        className={`${entry.currentScore === null ? primaryButtonClass : secondaryButtonClass} px-3 ${detail ? "text-sm" : ""}`}
      >
        同意（評 {ai.suggestedScore} 分）
      </button>
    </ActionForm>
  );
  const reevaluateForm = (
    <ActionForm action={reevaluateAction} showMessage={ai?.status === "failed"}>
      {hidden}
      <button type="submit" className={`${secondaryButtonClass} px-3 text-sm`}>
        重新初評
      </button>
    </ActionForm>
  );
  const reactionForms = (
    <>
      <ActionForm action={toggleLikeAction} showMessage={false}>
        {hidden}
        <button type="submit" aria-pressed={entry.likedByMe} className={toggleClass(entry.likedByMe)}>
          👍 {entry.likedByMe ? "已按讚" : "按讚"}
        </button>
      </ActionForm>
      <ActionForm action={toggleStarAction} showMessage={false}>
        {hidden}
        <button type="submit" aria-pressed={entry.starred} className={toggleClass(entry.starred)}>
          ⭐ {entry.starred ? "已選為亮點" : "選為亮點"}
        </button>
      </ActionForm>
    </>
  );
  const comments = entry.comments.length > 0 && (
    <ul className="mt-3 space-y-1 border-l-2 border-zinc-200 pl-3 text-sm dark:border-zinc-700">
      {entry.comments.map((comment) => (
        <li key={comment.id}>
          <span className="font-medium">{comment.managerName}</span>：{comment.text}
          <span className="ml-2 text-zinc-500">{formatTaipeiDateTime(comment.createdAt)}</span>
        </li>
      ))}
    </ul>
  );

  return (
    <article data-entry-id={entry.id} className={grouped ? "p-4" : "rounded-lg border border-zinc-200 p-4 dark:border-zinc-800"}>
      {grouped ? (
        <header className="flex flex-wrap items-baseline gap-2 text-sm text-zinc-500">
          <p>送出 {formatTaipeiDateTime(entry.createdAt)}</p>
          {keptChip}
        </header>
      ) : (
        <header className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="flex flex-wrap items-baseline gap-2 font-medium">
            {entry.userName}
            {entry.userDisabled && <span className={`${chip} bg-zinc-200 text-zinc-700 dark:bg-zinc-700 dark:text-zinc-200`}>已停用</span>}
            <span className="text-sm font-normal text-zinc-500">{formatDateLabel(entry.workDate)}</span>
            {keptChip}
          </p>
          <p className="text-sm text-zinc-500">
            送出 {formatTaipeiDateTime(entry.createdAt)}
            {!detail && (
              <Link href={detailHref} className={`${linkClass} ml-3`}>
                明細
              </Link>
            )}
          </p>
        </header>
      )}

      <p className="mt-2 break-words whitespace-pre-wrap">{entry.content}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        {quant && <span className={`${chip} bg-blue-50 text-blue-800 dark:bg-blue-950 dark:text-blue-200`}>{quant}</span>}
        {entry.recommended && <span className={`${chip} bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-200`}>同仁推薦為亮點</span>}
        {entry.likeCount > 0 && <span className={chip}>👍 {entry.likeCount}</span>}
        {entry.starred && <span className={chip}>⭐ 亮點</span>}
        {!detail && aiDone && entry.currentScore !== null && <span className={chip}>目前 {entry.currentScore} 分</span>}
      </div>

      {ai && (
        <div className="mt-3 rounded-md bg-violet-50 p-3 text-sm dark:bg-violet-950" data-testid="ai-box">
          {ai.status === "pending" && <p>🤖 AI 初評中…</p>}
          {ai.status === "failed" && (
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-red-700 dark:text-red-300">🤖 {AI_FAILED_LABEL}</p>
              {!entry.own && reevaluateForm}
            </div>
          )}
          {ai.status === "done" && (
            <div className="space-y-2">
              <p>
                🤖 <strong>AI 建議 {ai.suggestedScore} 分</strong>：{ai.reason}
                {ai.rubricVersion && <span className="ml-2 text-zinc-500">（評分標準第 {ai.rubricVersion} 版）</span>}
              </p>
              <div className="flex flex-wrap gap-2">
                {ai.isCandidate && <span className={`${chip} bg-amber-100 text-amber-900 dark:bg-amber-900 dark:text-amber-100`}>AI 亮點候選</span>}
                {ai.flags.filter(isAiFlag).map((flag) => (
                  <span key={flag} className={`${chip} bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-100`}>
                    {AI_FLAG_LABELS[flag]}
                  </span>
                ))}
              </div>
              {detail && !entry.own && (
                <div className="flex flex-wrap gap-3">
                  {acceptForm}
                  {reevaluateForm}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {entry.own ? (
        <>
          <p className="mt-3 text-sm text-zinc-500">這是你自己的成果，不能評分或回應。</p>
          {comments}
        </>
      ) : detail ? (
        <>
          <div className="mt-3 space-y-3">
            {scoreForm}
            <div className="flex flex-wrap gap-3">{reactionForms}</div>
          </div>
          {comments}
          <div className="mt-4">
            <CommentForm entryId={entry.id} action={commentAction} />
          </div>
        </>
      ) : (
        <>
          <div className="mt-3 space-y-3">
            {!aiDone && scoreForm}
            <div className="flex flex-wrap items-start gap-3">
              {acceptForm}
              {reactionForms}
            </div>
          </div>
          {comments}
          <details className="mt-2">
            <summary className={`${linkClass} inline-block cursor-pointer py-2 text-sm`}>{aiDone ? "改分數、留言、重新初評" : "留言"}</summary>
            <div className="mt-2 space-y-4">
              {aiDone && scoreForm}
              <CommentForm entryId={entry.id} action={commentAction} idSuffix={idSuffix}>
                {keep && (
                  <>
                    <input type="hidden" name="keepView" value={keep.view} />
                    <input type="hidden" name="keepIds" value={keep.ids.join(",")} />
                  </>
                )}
              </CommentForm>
              {aiDone && reevaluateForm}
            </div>
          </details>
        </>
      )}

      {detail && <History entry={entry} />}
    </article>
  );
}

const REACTION_NAMES = { like: "按 👍", star: "標 ⭐", comment: "留言" } as const;

/** 回應與評分歷程（AC-7.2） */
function History({ entry }: { entry: ReviewEntry }) {
  const { reactions, scores } = entry.history;
  if (reactions.length === 0 && scores.length === 0) return null;
  const items = [
    ...scores.map((s) => ({
      key: `s${s.id}`,
      at: s.createdAt,
      text: `${s.managerName} 評分：${s.oldScore ?? "—"} → ${s.newScore} 分${s.source === "ai_accept" ? "（採用 AI 建議）" : ""}`,
    })),
    ...reactions.map((r) => ({
      key: `r${r.id}`,
      at: r.createdAt,
      text: `${r.managerName} ${REACTION_NAMES[r.type]}${r.comment ? `：${r.comment}` : ""}${r.viaEmail ? "（從信件）" : ""}${
        r.canceledAt ? `（${formatTaipeiDateTime(r.canceledAt)} 已取消）` : ""
      }`,
    })),
  ].sort((a, b) => a.at.getTime() - b.at.getTime());
  return (
    <details className="mt-4 text-sm">
      <summary className="cursor-pointer py-2 font-medium">回應與評分歷程（{items.length}）</summary>
      <ol className="mt-1 space-y-1 text-zinc-700 dark:text-zinc-300" data-testid="history">
        {items.map((item) => (
          <li key={item.key}>
            <span className="text-zinc-500">{formatTaipeiDateTime(item.at)}</span> {item.text}
          </li>
        ))}
      </ol>
    </details>
  );
}
