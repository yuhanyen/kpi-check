import { Suspense } from "react";
import type { Metadata } from "next";
import { DeleteLeaveButton } from "@/components/delete-leave-button";
import { LeaveForm } from "@/components/leave-form";
import { requireRole } from "@/lib/auth/guard";
import { Role } from "@/lib/auth/roles";
import { canStaffDelete, earliestSelfLeaveDate, formatLeaveRange, listLeaves } from "@/lib/leaves";
import { formatDateLabel, todayInTaipei } from "@/lib/time";
import { createOwnLeaveAction, deleteOwnLeaveAction } from "./actions";

export const metadata: Metadata = {
  title: "請假設定｜每日工作成果填報系統",
};

async function LeaveContent() {
  const user = await requireRole(Role.staff);

  const today = todayInTaipei();
  const [leaves, earliest] = await Promise.all([listLeaves(user.id), earliestSelfLeaveDate(today)]);

  return (
    <>
      <h1 className="text-2xl font-semibold">請假設定</h1>
      <p className="mt-2 max-w-2xl text-zinc-600 dark:text-zinc-400">
        請假期間的工作日不會收到催填信，也不計入應填日。
        可設定 {formatDateLabel(earliest)} 以後的請假；更早的日期請洽系統管理員。
      </p>

      <div className="mt-6 max-w-xl">
        <LeaveForm id="leave-new" action={createOwnLeaveAction} submitLabel="新增請假" />
      </div>

      <h2 className="mt-10 text-lg font-semibold">我的請假</h2>
      <p className="mt-1 text-sm text-zinc-500">
        尚未開始的請假可以自行刪除；今天才設定的今天單日請假，今天內也可以取消。其他已開始或已過去的請假，請洽系統管理員修改。
      </p>
      {leaves.length === 0 ? (
        <p className="mt-4 text-zinc-500">目前沒有請假紀錄。</p>
      ) : (
        <ul className="mt-4 divide-y divide-zinc-200 rounded-lg border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
          {leaves.map((leave) => {
            const range = formatLeaveRange(leave);
            return (
              <li key={leave.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <span>
                  {range}
                  {leave.createdById !== user.id && (
                    <span className="ml-2 text-sm text-zinc-500">（系統管理員設定）</span>
                  )}
                </span>
                {canStaffDelete(leave, user.id, today) ? (
                  <DeleteLeaveButton leaveId={leave.id} label={`刪除 ${range} 的請假`} action={deleteOwnLeaveAction} />
                ) : (
                  <span className="text-sm text-zinc-500">{leave.endDate < today ? "已過去" : "已開始"}</span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

export default function StaffLeavesPage() {
  return (
    <section>
      <Suspense fallback={<p className="text-zinc-500">讀取中…</p>}>
        <LeaveContent />
      </Suspense>
    </section>
  );
}
