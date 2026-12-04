import type { ReactNode } from "react";
import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { CommentForm } from "@/components/review/comment-form";
import { reviewDayHref } from "@/components/review/review-card";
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
import { groupByDay, type ReviewEntry } from "@/lib/overview";
import { formatDateLabel, formatTaipeiDateTime, toTaipeiDateString } from "@/lib/time";

const chip = "rounded px-1.5 py-0.5 text-xs";
const th = "px-2 py-2 text-left font-medium whitespace-nowrap";
const thCenter = "px-2 py-2 text-center font-medium whitespace-nowrap";
const td = "px-2 py-1.5 align-top";
const tdCenter = "px-2 py-1.5 text-center align-top";
const toggleClass = (active: boolean) =>
  `inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border px-2 font-medium ${
    active
      ? "border-blue-700 bg-blue-50 text-blue-800 dark:bg-blue-950 dark:text-blue-200"
      : "border-zinc-300 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
  }`;

type Keep = { view: string; ids: number[] };

/** 輸入時間：和工作日同一天只顯示時分，補填的才加上日期（完整時間放在提示文字）。 */
function shortTime(createdAt: Date, workDate: string): string {
  const time = formatTaipeiDateTime(createdAt).slice(-5);
  const day = toTaipeiDateString(createdAt);
  return day === workDate ? time : `${day.slice(5).replace("-", "/")} ${time}`;
}

/**
 * 成果清單（表格）：一筆成果一列，同一位同仁、同一天的成果排在一起，日期與姓名只顯示一次。
 * 每一列可以直接同意 AI 評分、選為亮點、按讚；改分數、留言、重新初評收在「更多」裡。
 * 填報總覽與今日待辦共用。
 */
export function ReviewGroups({
  entries,
  keep,
  backQuery = "",
  idSuffix = "",
}: {
  entries: readonly ReviewEntry[];
  /** 回應後把成果暫留在原位（總覽頁的「未回應」清單） */
  keep?: Keep;
  /** 從明細返回時要回到哪裡（見 reviewDayHref） */
  backQuery?: string;
  /** 同一頁有兩份清單可能列到同一筆成果時，用來區分欄位 id */
  idSuffix?: string;
}) {
  // 關閉 AI 初評時沒有任何 AI 資料：不顯示 AI 欄位，分數按鈕直接放在列上
  const showAi = entries.some((entry) => entry.ai);

  return (
    // 寬螢幕時表格比頁面內容區寬（置中往兩側延伸），成果內容盡量排成一行
    <div className="overflow-x-auto rounded-lg border border-zinc-200 lg:relative lg:left-1/2 lg:w-[min(calc(100vw-3rem),88rem)] lg:-translate-x-1/2 dark:border-zinc-800">
      <table className="w-full min-w-[52rem] border-collapse text-sm">
        <thead className="bg-zinc-50 dark:bg-zinc-900">
          <tr>
            <th scope="col" className={th}>日期</th>
            <th scope="col" className={th}>姓名</th>
            <th scope="col" className={`${th} w-full`}>成果</th>
            <th scope="col" className={th}>輸入時間</th>
            {showAi && <th scope="col" className={thCenter}>AI 選亮點</th>}
            <th scope="col" className={thCenter}>選為亮點</th>
            {showAi && <th scope="col" className={thCenter}>AI 評分</th>}
            <th scope="col" className={thCenter}>{showAi ? "同意 AI 評分" : "評分"}</th>
            <th scope="col" className={thCenter}>按讚</th>
          </tr>
        </thead>
        {groupByDay(entries).map((group) => (
          <tbody key={group.key} data-group={group.key} className="border-t border-zinc-300 dark:border-zinc-700">
            {group.entries.map((entry, index) => (
              <tr key={entry.id} data-entry-id={entry.id} className={index > 0 ? "border-t border-zinc-100 dark:border-zinc-800" : ""}>
                {index === 0 && (
                  <>
                    <td rowSpan={group.entries.length} className={`${td} whitespace-nowrap text-zinc-600 dark:text-zinc-400`}>
                      <span title={formatDateLabel(group.workDate)}>{formatDateLabel(group.workDate).slice(5)}</span>
                    </td>
                    <th scope="rowgroup" rowSpan={group.entries.length} className={`${td} text-left whitespace-nowrap`}>
                      <span className="font-semibold">{group.userName}</span>
                      {group.userDisabled && <span className={`${chip} ml-1 bg-zinc-200 font-normal text-zinc-700 dark:bg-zinc-700 dark:text-zinc-200`}>已停用</span>}
                      <Link href={reviewDayHref(group.userId, group.workDate, backQuery)} className={`${linkClass} ml-2 font-normal`}>
                        明細
                      </Link>
                    </th>
                  </>
                )}
                <Row entry={entry} keep={keep} idSuffix={idSuffix} showAi={showAi} />
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </div>
  );
}

function Row({ entry, keep, idSuffix, showAi }: { entry: ReviewEntry; keep?: Keep; idSuffix: string; showAi: boolean }) {
  const quant = formatQuant(entry.quantValue, entry.quantUnit);
  const ai = entry.ai;
  const aiDone = ai?.status === "done";
  const keepFields = keep && (
    <>
      <input type="hidden" name="keepView" value={keep.view} />
      <input type="hidden" name="keepIds" value={keep.ids.join(",")} />
    </>
  );
  const hidden = (
    <>
      <input type="hidden" name="entryId" value={entry.id} />
      {keepFields}
    </>
  );

  const scoreForm = (
    <ActionForm action={setScoreAction} className="flex flex-wrap items-center gap-1" showMessage={false}>
      {hidden}
      <span className="sr-only" id={`score-label-${entry.id}${idSuffix}`}>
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
          className={toggleClass(entry.currentScore === score)}
        >
          {score}
        </button>
      ))}
    </ActionForm>
  );
  const scored = entry.currentScore !== null && <span className="inline-flex min-h-11 items-center font-semibold whitespace-nowrap">目前 {entry.currentScore} 分</span>;

  let scoreCell: ReactNode;
  if (entry.own) scoreCell = <span className="inline-flex min-h-11 items-center text-zinc-500">—</span>;
  else if (!showAi) scoreCell = scoreForm;
  else if (scored) scoreCell = scored;
  else if (aiDone) {
    scoreCell = (
      <ActionForm action={acceptAiAction} showMessage={false}>
        {hidden}
        <button type="submit" aria-label={`同意（評 ${ai.suggestedScore} 分）`} className={`${primaryButtonClass} px-3`}>
          同意
        </button>
      </ActionForm>
    );
  } else scoreCell = <span className="inline-flex min-h-11 items-center text-zinc-500">未評</span>;

  return (
    <>
      <td className={td}>
        <p className="break-words whitespace-pre-wrap text-base leading-snug">{entry.content}</p>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
            {keep && entry.responded && (
              <span className={`${chip} bg-green-50 text-green-800 dark:bg-green-950 dark:text-green-200`} data-testid="kept-chip">
                ✓ 已回應
              </span>
            )}
            {quant && <span className={`${chip} bg-blue-50 text-blue-800 dark:bg-blue-950 dark:text-blue-200`}>{quant}</span>}
            {entry.recommended && <span className={`${chip} bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-200`}>同仁推薦為亮點</span>}
            {aiDone &&
              ai.flags.filter(isAiFlag).map((flag) => (
                <span key={flag} className={`${chip} bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-100`}>
                  {AI_FLAG_LABELS[flag]}
                </span>
              ))}
            {entry.own && <span className={`${chip} bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300`}>你自己的成果，不能評分或回應</span>}
          {!entry.own && (
          <details className="open:basis-full">
            <summary className={`${linkClass} inline-block cursor-pointer`}>{showAi ? "更多" : "留言"}</summary>
            <div className="mt-1 mb-2 space-y-3">
              {aiDone && (
                <p className="rounded-md bg-violet-50 p-2 dark:bg-violet-950">
                  🤖 <strong>AI 建議 {ai.suggestedScore} 分</strong>：{ai.reason}
                  {ai.rubricVersion && <span className="ml-2 text-zinc-500">（評分標準第 {ai.rubricVersion} 版）</span>}
                </p>
              )}
              {showAi && scoreForm}
              <CommentForm entryId={entry.id} action={commentAction} idSuffix={idSuffix}>
                {keepFields}
              </CommentForm>
              {ai && ai.status !== "pending" && (
                <ActionForm action={reevaluateAction} showMessage={ai.status === "failed"}>
                  {hidden}
                  <button type="submit" className={`${secondaryButtonClass} px-3 text-sm`}>
                    重新初評
                  </button>
                </ActionForm>
              )}
            </div>
          </details>
          )}
        </div>
        {entry.comments.length > 0 && (
          <ul className="mt-1 space-y-0.5 border-l-2 border-zinc-200 pl-2 dark:border-zinc-700">
            {entry.comments.map((comment) => (
              <li key={comment.id}>
                <span className="font-medium">{comment.managerName}</span>：{comment.text}
                <span className="ml-2 text-zinc-500">{formatTaipeiDateTime(comment.createdAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </td>
      <td className={`${td} whitespace-nowrap text-zinc-600 dark:text-zinc-400`}>
        <span title={formatTaipeiDateTime(entry.createdAt)}>{shortTime(entry.createdAt, entry.workDate)}</span>
      </td>
      {showAi && (
        <td className={tdCenter}>
          {aiDone && ai.isCandidate && (
            <span role="img" aria-label="AI 亮點候選" title="AI 亮點候選" className="inline-flex min-h-11 items-center text-lg">
              ★
            </span>
          )}
        </td>
      )}
      <td className={tdCenter}>
        {!entry.own ? (
          <ActionForm action={toggleStarAction} showMessage={false}>
            {hidden}
            <button
              type="submit"
              aria-pressed={entry.starred}
              aria-label={entry.starred ? "已選為亮點（再按一次取消）" : "選為亮點"}
              title={entry.starred ? "已選為亮點（再按一次取消）" : "選為亮點"}
              className={toggleClass(entry.starred)}
            >
              {entry.starred ? "⭐" : "☆"}
            </button>
          </ActionForm>
        ) : (
          entry.starred && <span className="inline-flex min-h-11 items-center">⭐</span>
        )}
      </td>
      {showAi && (
        <td className={`${tdCenter} whitespace-nowrap`} data-testid={ai ? "ai-box" : undefined}>
          <span className="inline-flex min-h-11 items-center">
            {aiDone && (
              <span className="text-base font-semibold" title={ai.reason ?? undefined}>
                <span className="sr-only">AI 建議 </span>
                {ai.suggestedScore}
                <span className="sr-only"> 分</span>
              </span>
            )}
            {ai?.status === "pending" && <span className="text-zinc-500"><span className="sr-only">AI </span>初評中…</span>}
            {ai?.status === "failed" && (
              <span className="text-red-700 dark:text-red-300" title={AI_FAILED_LABEL}>
                <span className="sr-only">{AI_FAILED_LABEL}</span>
                <span aria-hidden="true">失敗</span>
              </span>
            )}
          </span>
        </td>
      )}
      <td className={tdCenter}>{scoreCell}</td>
      <td className={tdCenter}>
        {!entry.own ? (
          <ActionForm action={toggleLikeAction} showMessage={false}>
            {hidden}
            <button
              type="submit"
              aria-pressed={entry.likedByMe}
              aria-label={entry.likedByMe ? "已按讚（再按一次取消）" : "按讚"}
              title={entry.likedByMe ? "已按讚（再按一次取消）" : "按讚"}
              className={toggleClass(entry.likedByMe)}
            >
              👍{entry.likeCount > 0 ? ` ${entry.likeCount}` : ""}
            </button>
          </ActionForm>
        ) : (
          entry.likeCount > 0 && <span className="inline-flex min-h-11 items-center">👍 {entry.likeCount}</span>
        )}
      </td>
    </>
  );
}
