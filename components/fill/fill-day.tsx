import { ActionForm } from "@/components/action-form";
import { EntryForm, NewEntriesForm } from "@/components/fill/entry-form";
import { dangerButtonClass, primaryButtonClass, secondaryButtonClass } from "@/components/ui";
import {
  createEntriesAction,
  deleteEntryAction,
  quickStatusAction,
  updateEntryAction,
} from "@/app/(app)/staff/fill-actions";
import {
  DAY_STATUS_LABELS,
  formatNumber,
  formatQuant,
  LOCKED_MESSAGE,
  MAX_ENTRIES_PER_DAY,
  OTHER_UNIT,
  type FillDay,
  type StaffEntryView,
} from "@/lib/entries";
import { formatDateLabel, formatTaipeiDateTime } from "@/lib/time";

type Props = {
  day: FillDay;
  /** 空字串＝登入狀態；否則為免登入填報連結 */
  token: string;
  units: string[];
  vagueTerms: string[];
};

/** 修改表單的初始值：單位若不在清單中，仍以原單位顯示 */
function toInput(entry: StaffEntryView, units: string[]) {
  const unit = entry.quantUnit ?? "";
  return {
    content: entry.content,
    quantValue: entry.quantValue === null ? "" : formatNumber(entry.quantValue),
    unitChoice: unit,
    customUnit: "",
    recommended: entry.recommended,
    knownUnit: unit === "" || units.includes(unit) || unit === OTHER_UNIT,
  };
}

/** 一天的填報內容：快速狀態、成果卡片、新增表單（FR-4）。登入頁與免登入填報頁共用。 */
export function FillDayView({ day, token, units, vagueTerms }: Props) {
  const { date, editable, entries, dayStatus, leave } = day;
  const full = entries.length >= MAX_ENTRIES_PER_DAY;
  const quickAction = quickStatusAction.bind(null, token, date);

  return (
    <div className="space-y-8">
      {(leave || dayStatus) && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-blue-200 bg-blue-50 p-4 dark:border-blue-900 dark:bg-blue-950">
          <p className="font-medium" data-testid="day-status">
            {leave ? "這一天已設定請假，不需填報。" : `已選擇：${DAY_STATUS_LABELS[dayStatus!]}（視為已填報）`}
          </p>
          {editable && leave?.canCancel && (
            <ActionForm action={quickAction}>
              <input type="hidden" name="status" value="cancel-leave" />
              <button type="submit" className={`${secondaryButtonClass} px-3 text-sm`}>
                取消請假
              </button>
            </ActionForm>
          )}
          {editable && !leave && dayStatus && (
            <ActionForm action={quickAction}>
              <input type="hidden" name="status" value="clear" />
              <button type="submit" className={`${secondaryButtonClass} px-3 text-sm`}>
                取消
              </button>
            </ActionForm>
          )}
        </div>
      )}

      {/* 放在最上面：今天沒有特別成果的人，不必捲過整張表單 */}
      {editable && !leave && (
        <section aria-labelledby="quick-heading" className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
          <h2 id="quick-heading" className="font-semibold">
            沒有特別成果？按一下就完成
          </h2>
          <p className="mt-1 text-sm text-zinc-500">例行事務、外出／出差視為已填報，也可以再補寫成果；請假則當天不需填報。</p>
          <div className="mt-3 flex flex-wrap items-start gap-3">
            <ActionForm action={quickAction} className="flex flex-wrap gap-3">
              {dayStatus !== "routine" && (
                <button type="submit" name="status" value="routine" className={secondaryButtonClass}>
                  {DAY_STATUS_LABELS.routine}
                </button>
              )}
              {dayStatus !== "out" && (
                <button type="submit" name="status" value="out" className={secondaryButtonClass}>
                  {DAY_STATUS_LABELS.out}
                </button>
              )}
            </ActionForm>
            {/* 請假獨立一個表單並先確認，避免和旁邊的按鈕誤按 */}
            <ActionForm action={quickAction} confirmMessage={`確定要把 ${formatDateLabel(date)} 設為請假嗎？設定後這一天不需填報。`}>
              <button type="submit" name="status" value="leave" className={secondaryButtonClass}>
                請假
              </button>
            </ActionForm>
          </div>
        </section>
      )}

      <section aria-labelledby="entries-heading">
        <h2 id="entries-heading" className="text-lg font-semibold">
          {formatDateLabel(date)} 的成果（{entries.length} / {MAX_ENTRIES_PER_DAY}）
        </h2>
        {entries.length === 0 ? (
          <p className="mt-3 text-zinc-500">還沒有填寫成果。</p>
        ) : (
          <ol className="mt-3 space-y-4">
            {entries.map((entry, index) => (
              <EntryCard key={entry.id} entry={entry} index={index} editable={editable} token={token} units={units} vagueTerms={vagueTerms} />
            ))}
          </ol>
        )}
      </section>

      {editable && (
        <section aria-labelledby="new-entry-heading" className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
          <h2 id="new-entry-heading" className="text-lg font-semibold">
            新增成果
          </h2>
          {full ? (
            <div className="mt-3">
              <p className="mb-3 text-zinc-600 dark:text-zinc-400">這一天已有 {MAX_ENTRIES_PER_DAY} 筆成果，無法再新增。</p>
              <button type="button" disabled className={primaryButtonClass}>
                新增成果
              </button>
            </div>
          ) : (
            <div className="mt-3">
              <p className="mb-4 text-sm text-zinc-500">
                {MAX_ENTRIES_PER_DAY - entries.length > 1
                  ? `還可以再寫 ${MAX_ENTRIES_PER_DAY - entries.length} 件，寫幾件就送出幾件，按一次「送出成果」即可。`
                  : "還可以再寫 1 件。"}
              </p>
              <NewEntriesForm
                action={createEntriesAction.bind(null, token, date)}
                existing={entries.length}
                units={units}
                vagueTerms={vagueTerms}
              />
            </div>
          )}
        </section>
      )}
    </div>
  );
}

function EntryCard({
  entry,
  index,
  editable,
  token,
  units,
  vagueTerms,
}: {
  entry: StaffEntryView;
  index: number;
  editable: boolean;
  token: string;
  units: string[];
  vagueTerms: string[];
}) {
  const quant = formatQuant(entry.quantValue, entry.quantUnit);
  const { knownUnit, ...initial } = toInput(entry, units);
  return (
    <li id={`entry-${entry.id}`} data-entry-id={entry.id} className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
      <p className="text-sm text-zinc-500">第 {index + 1} 筆</p>
      <p className="mt-1 break-words whitespace-pre-wrap">{entry.content}</p>
      <div className="mt-2 flex flex-wrap gap-2 text-sm">
        {quant && <span className="rounded bg-blue-50 px-2 py-0.5 text-blue-800 dark:bg-blue-950 dark:text-blue-200">{quant}</span>}
        {entry.recommended && <span className="rounded bg-amber-50 px-2 py-0.5 text-amber-800 dark:bg-amber-950 dark:text-amber-200">推薦為亮點</span>}
        {entry.read && <span className="rounded bg-zinc-100 px-2 py-0.5 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">主管已讀</span>}
        {entry.likeCount > 0 && <span aria-label={`${entry.likeCount} 個讚`}>👍 {entry.likeCount}</span>}
        {entry.starred && <span>⭐ 主管選為亮點</span>}
        {entry.score !== null && <span>分數：{entry.score}</span>}
      </div>
      {entry.comments.length > 0 && (
        <ul className="mt-3 space-y-1 border-l-2 border-zinc-200 pl-3 text-sm dark:border-zinc-700">
          {entry.comments.map((comment) => (
            <li key={comment.id}>
              <span className="font-medium">{comment.managerName}</span>：{comment.text}
              <span className="ml-2 text-zinc-500">{formatTaipeiDateTime(comment.createdAt)}</span>
            </li>
          ))}
        </ul>
      )}

      {entry.locked ? (
        <p className="mt-3 text-sm text-zinc-600 dark:text-zinc-400">🔒 {LOCKED_MESSAGE}</p>
      ) : (
        editable && (
          <div className="mt-3 flex flex-wrap items-start gap-3">
            <details className="w-full">
              <summary className={`${secondaryButtonClass} cursor-pointer list-none px-3 text-sm`}>修改</summary>
              <div className="mt-3">
                <EntryForm
                  id={`entry-${entry.id}`}
                  action={updateEntryAction.bind(null, token, entry.id)}
                  units={knownUnit ? units : [...units, initial.unitChoice]}
                  vagueTerms={vagueTerms}
                  initial={initial}
                  submitLabel="儲存修改"
                />
              </div>
            </details>
            <ActionForm action={deleteEntryAction.bind(null, token)} confirmMessage="確定要刪除這筆成果嗎？">
              <input type="hidden" name="entryId" value={entry.id} />
              <button type="submit" aria-label={`刪除第 ${index + 1} 筆成果`} className={`${dangerButtonClass} px-3 text-sm`}>
                刪除
              </button>
            </ActionForm>
          </div>
        )
      )}
    </li>
  );
}
