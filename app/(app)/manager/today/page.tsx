import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { ReviewGroups } from "@/components/review/review-groups";
import { linkClass, primaryButtonClass, secondaryButtonClass } from "@/components/ui";
import { requireRole } from "@/lib/auth/guard";
import { Role } from "@/lib/auth/roles";
import { MANUAL_REMINDER_COOLDOWN_MINUTES } from "@/lib/jobs/reminder";
import { getManagerToday } from "@/lib/manager-today";
import { readKeepIds } from "@/lib/overview-keep";
import { getSettings } from "@/lib/settings";
import { formatDateLabel } from "@/lib/time";
import { clearKeepAction, sendReminderNowAction } from "../actions";

export const metadata: Metadata = {
  title: "今日待辦｜每日工作成果填報系統",
};

/** 這一頁的暫留名單代號，也用在明細頁的返回連結（back=today） */
const VIEW = "/manager/today";
const BACK = "today";

function Tile({ href, value, unit, label, tone }: { href: string; value: number; unit: string; label: string; tone: "alert" | "todo" | "done" }) {
  const tones = {
    alert: "border-red-300 bg-red-50 dark:border-red-900 dark:bg-red-950",
    todo: "border-blue-300 bg-blue-50 dark:border-blue-900 dark:bg-blue-950",
    done: "border-zinc-200 dark:border-zinc-800",
  };
  return (
    <a href={href} className={`block rounded-lg border p-4 hover:underline ${tones[tone]}`} data-tile={label}>
      <p className="text-sm text-zinc-600 dark:text-zinc-400">{label}</p>
      <p className="mt-1">
        <span className="text-3xl font-semibold" data-testid="tile-value">
          {value}
        </span>
        <span className="ml-1 text-zinc-600 dark:text-zinc-400">{unit}</span>
      </p>
    </a>
  );
}

/**
 * 主管「今日待辦」（主管登入後的首頁）：填報狀況、待你回應、亮點候選三件事放在同一頁，
 * 內容與主管總集合信一致。完整的清單與篩選仍在「填報總覽」與「繳交狀態」。
 */
async function Today() {
  const manager = await requireRole(Role.manager);
  const { aiEnabled } = await getSettings();
  const keepIds = await readKeepIds(VIEW);
  const data = await getManagerToday({ managerId: manager.id, aiEnabled, keepIds });
  const keep = { view: VIEW, ids: keepIds };
  const { fill, previous, pending, candidates } = data;
  const keptCount = pending.entries.filter((entry) => entry.responded).length;
  const candidateOpen = candidates?.open ?? 0;
  const allDone = fill.pending.length === 0 && pending.total === 0 && candidateOpen === 0;

  return (
    <>
      <h1 className="text-2xl font-semibold">今日待辦</h1>
      <p className="mt-1 text-zinc-600 dark:text-zinc-400">
        {manager.name} 您好，今天是 {formatDateLabel(data.today)}。
        {allDone ? "目前沒有需要處理的事項。" : "以下是今天要留意的三件事。"}
      </p>

      <div className="mt-6 grid gap-3 sm:grid-cols-3">
        <Tile href="#fill" value={fill.pending.length} unit="人" label="今天尚未填報" tone={fill.pending.length > 0 ? "alert" : "done"} />
        <Tile href="#pending" value={pending.total} unit="筆" label="待你回應" tone={pending.total > 0 ? "todo" : "done"} />
        <Tile href="#candidates" value={candidateOpen} unit="筆" label="亮點候選（尚未標 ⭐）" tone={candidateOpen > 0 ? "todo" : "done"} />
      </div>

      <section id="fill" aria-labelledby="fill-heading" className="mt-10 scroll-mt-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="fill-heading" className="text-lg font-semibold">
            填報狀況
          </h2>
          <Link href="/manager/status" className={`${linkClass} text-sm`}>
            查看整週的繳交狀態
          </Link>
        </div>

        <div className="mt-3 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800" data-testid="today-fill">
          <h3 className="font-medium">今天（{formatDateLabel(data.today)}）</h3>
          {fill.required === 0 ? (
            <p className="mt-1 text-zinc-600 dark:text-zinc-400">
              今天沒有人需要填報{fill.onLeave > 0 ? `（${fill.onLeave} 人請假）` : ""}。
            </p>
          ) : (
            <>
              <p className="mt-1">
                應填 {fill.required} 人，已填 {fill.filled} 人，尚未填 {fill.pending.length} 人
                {fill.onLeave > 0 ? `；請假 ${fill.onLeave} 人` : ""}。
              </p>
              {fill.pending.length > 0 && (
                <>
                  <p className="mt-1 text-zinc-600 dark:text-zinc-400">尚未填：{fill.pending.map((p) => p.name).join("、")}</p>
                  <ActionForm
                    action={sendReminderNowAction}
                    className="mt-3"
                    confirmMessage={`確定要補寄催填信給尚未填的 ${fill.pending.length} 位同仁嗎？`}
                  >
                    <button type="submit" className={secondaryButtonClass}>
                      補寄催填信（{fill.pending.length} 人）
                    </button>
                    <p className="mt-1 text-sm text-zinc-500">
                      {MANUAL_REMINDER_COOLDOWN_MINUTES} 分鐘內已收過催填信的人會自動略過。
                    </p>
                  </ActionForm>
                </>
              )}
            </>
          )}
        </div>

        {previous && (
          <div className="mt-3 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800" data-testid="previous-missing">
            <h3 className="font-medium">上一個工作日（{formatDateLabel(previous.date)}）</h3>
            {previous.missing.length === 0 ? (
              <p className="mt-1 text-zinc-600 dark:text-zinc-400">全員已填報。</p>
            ) : (
              <>
                <p className="mt-1">{previous.missing.length} 人未填：</p>
                <ul className="mt-2 flex flex-wrap gap-2">
                  {previous.missing.map((m) => (
                    <li
                      key={m.userId}
                      className={`rounded px-2 py-1 text-sm ${
                        m.alert
                          ? "bg-red-50 font-semibold text-red-700 dark:bg-red-950 dark:text-red-300"
                          : "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
                      }`}
                    >
                      {m.name}
                      {m.alert && `（已連續 ${m.streak} 個工作日未填）`}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        )}
      </section>

      <section id="pending" aria-labelledby="pending-heading" className="mt-10 scroll-mt-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="pending-heading" className="text-lg font-semibold">
            待你回應（{pending.total} 筆）
          </h2>
          {pending.total > 0 && (
            <Link href="/manager" className={`${linkClass} text-sm`}>
              到填報總覽查看全部
            </Link>
          )}
        </div>
        {pending.entries.length === 0 ? (
          <p className="mt-3 text-zinc-500">沒有待回應的成果。</p>
        ) : (
          <>
            <p className="mt-1 text-sm text-zinc-500">
              {pending.total > pending.entries.length - keptCount ? "先列出最早送出的幾筆" : "依送出時間由舊到新"}，回應後會先留在原位。
            </p>
            {keptCount > 0 && (
              <form action={clearKeepAction} className="mt-2 flex flex-wrap items-center gap-3 text-sm text-zinc-600 dark:text-zinc-400" data-testid="kept-note">
                <span>其中 {keptCount} 筆你剛回應過（標示「✓ 已回應」）。</span>
                <button type="submit" className={`${secondaryButtonClass} px-3 text-sm`}>
                  移除已回應的，看下一批
                </button>
              </form>
            )}
            <div className="mt-3">
              <ReviewGroups entries={pending.entries} keep={keep} backQuery={BACK} />
            </div>
            {pending.total > pending.entries.length - keptCount && (
              <p className="mt-4">
                <Link href="/manager" className={primaryButtonClass}>
                  查看全部 {pending.total} 筆
                </Link>
              </p>
            )}
          </>
        )}
      </section>

      <section id="candidates" aria-labelledby="candidates-heading" className="mt-10 scroll-mt-4">
        <h2 id="candidates-heading" className="text-lg font-semibold">
          亮點候選（{candidateOpen} 筆尚未標 ⭐）
        </h2>
        {!candidates || candidates.entries.length === 0 ? (
          <p className="mt-3 text-zinc-500">
            {candidates ? `上一個工作日（${formatDateLabel(candidates.date)}）沒有亮點候選。` : "沒有亮點候選。"}
          </p>
        ) : (
          <>
            <p className="mt-1 text-sm text-zinc-500">
              上一個工作日（{formatDateLabel(candidates.date)}）{aiEnabled ? "同仁推薦或 AI 標為候選" : "同仁推薦"}的成果；值得表揚的請按「⭐ 選為亮點」，會列入每週亮點信。
            </p>
            <div className="mt-3">
              <ReviewGroups entries={candidates.entries} keep={keep} backQuery={BACK} idSuffix="-c" />
            </div>
          </>
        )}
      </section>
    </>
  );
}

export default function ManagerTodayPage() {
  return (
    <section>
      <Suspense fallback={<p className="text-zinc-500">讀取中…</p>}>
        <Today />
      </Suspense>
    </section>
  );
}
