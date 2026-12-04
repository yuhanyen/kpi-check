import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DeleteLeaveButton } from "@/components/delete-leave-button";
import { LeaveForm } from "@/components/leave-form";
import { UserStatus } from "@/lib/enums";
import { requireRole } from "@/lib/auth/guard";
import { ROLES, Role } from "@/lib/auth/roles";
import { getUser, listOwners } from "@/lib/users";
import { hasPassword } from "@/lib/auth/password";
import { listItems } from "@/lib/settings";
import { departmentOptions, listDepartments } from "@/lib/departments";
import { formatLeaveRange, listLeaves } from "@/lib/leaves";
import { formatTaipeiDateTime } from "@/lib/time";
import { setUserPasswordAction, setUserStatusAction, updateUserAction } from "../actions";
import { PasswordForm } from "../password-form";
import { adminCreateLeaveAction, adminDeleteLeaveAction, adminUpdateLeaveAction } from "../leave-actions";
import { StatusForm } from "../status-form";
import { UserForm } from "../user-form";
import { startViewAsAction } from "../view-as-actions";
import { ViewAsForm } from "../view-as-form";

export const metadata: Metadata = {
  title: "編輯人員｜每日工作成果填報系統",
};

async function EditUser({ params }: { params: PageProps<"/admin/users/[id]">["params"] }) {
  const current = await requireRole(Role.admin);
  // 切換身份檢視中（正在看另一位管理員的畫面）時，「自己」是實際登入的管理員
  const admin = { id: current.viewAs?.adminId ?? current.id };

  const { id } = await params;
  const userId = Number(id);
  if (!Number.isInteger(userId) || userId <= 0) notFound();

  const user = await getUser(userId);
  if (!user) notFound();

  const isActive = user.status === UserStatus.active;
  const nextStatus = isActive ? UserStatus.disabled : UserStatus.active;

  // 經營者（AC-2.9）：只有經營者能改自己的資料、能移轉給別人；還沒有經營者時，管理員可以指定第一位
  const [departments, titles, owners, passwordSet] = await Promise.all([listDepartments(), listItems("title"), listOwners(), hasPassword(user.id)]);
  const isOwner = user.roles.includes(Role.owner);
  const actorIsOwner = owners.some((owner) => owner.id === admin.id);
  const ownerNames = owners.map((owner) => owner.name).join("、");
  const ownerLock = isOwner
    ? "要換人時，請到接任者的資料勾選「經營者」，權限會移轉過去。"
    : !isActive
      ? "停用中的人員不能擔任經營者。"
      : owners.length > 0 && !actorIsOwner
        ? `目前的經營者是${ownerNames}，只有經營者可以移轉。`
        : undefined;
  const ownerHint =
    owners.length > 0
      ? `勾選後儲存，經營者會從${ownerNames}移轉給這位人員，${ownerNames}不再是經營者。`
      : "目前還沒有經營者，可以在這裡指定第一位。";

  return (
    <>
      <h1 className="text-2xl font-semibold">編輯人員</h1>
      <p className="mt-2 text-sm text-zinc-500">
        狀態：{isActive ? "啟用" : "停用"}｜啟用日：{formatTaipeiDateTime(user.activatedAt)}
      </p>

      {isOwner && !actorIsOwner && (
        <p className="mt-4 max-w-xl rounded-md bg-amber-50 p-3 text-amber-900 dark:bg-amber-950 dark:text-amber-100" data-testid="owner-readonly">
          這位是經營者。只有經營者本人可以修改這份資料，你的變更不會被儲存。
        </p>
      )}

      <UserForm
        mode="edit"
        action={updateUserAction.bind(null, user.id)}
        departments={departmentOptions(departments)}
        titles={titles.map((item) => item.label)}
        ownerLock={ownerLock}
        ownerHint={ownerHint}
        initial={{
          name: user.name,
          email: user.email,
          unit: user.unit,
          title: user.title,
          roles: ROLES.filter((role) => user.roles.includes(role)),
        }}
      />

      <div className="mt-10 max-w-xl border-t border-zinc-200 pt-6 dark:border-zinc-800">
        <h2 className="text-lg font-semibold">設定密碼</h2>
        <p className="mt-1 mb-4 text-sm text-zinc-600 dark:text-zinc-400" data-testid="password-status">
          {passwordSet ? "這位人員已經有密碼。" : "這位人員還沒有密碼，目前無法登入。"}
          在這裡直接設定新密碼後，請自行把密碼告訴本人；原本的密碼會失效，這位人員在其他裝置的登入也會全部登出。每次設定都會留下稽核紀錄（不含密碼內容）。
        </p>
        <PasswordForm action={setUserPasswordAction.bind(null, user.id)} />
      </div>

      {isActive && user.id !== admin.id && (
        <div className="mt-10 max-w-xl border-t border-zinc-200 pt-6 dark:border-zinc-800">
          <h2 className="text-lg font-semibold">切換身份檢視</h2>
          <p className="mt-1 mb-4 text-sm text-zinc-600 dark:text-zinc-400">
            以這位人員的身份看系統畫面，確認對方看到的內容。檢視期間只能看、不能修改資料，也不會把通知或成果標為已讀；每次切換都會留下稽核紀錄。
          </p>
          <ViewAsForm action={startViewAsAction.bind(null, user.id)} />
        </div>
      )}

      {user.roles.includes(Role.staff) && <LeaveSection userId={user.id} />}

      <div className="mt-10 max-w-xl border-t border-zinc-200 pt-6 dark:border-zinc-800">
        <h2 className="text-lg font-semibold">{isActive ? "停用人員" : "重新啟用"}</h2>
        <p className="mt-1 mb-4 text-sm text-zinc-600 dark:text-zinc-400">
          {isActive
            ? "停用後無法登入、不再收到系統信件，也不列入填報率；歷史填報會保留。"
            : "重新啟用後，自今天起恢復登入、填報與收信。"}
        </p>
        {isOwner ? (
          <p className="text-zinc-600 dark:text-zinc-400">經營者不能停用。要停用這個帳號，請先把經營者移轉給另一位人員。</p>
        ) : (
          <StatusForm isActive={isActive} action={setUserStatusAction.bind(null, user.id, nextStatus)} />
        )}
      </div>
    </>
  );
}

/** 代為設定請假（T2-2）。管理員可修改已開始或已過去的請假。 */
async function LeaveSection({ userId }: { userId: number }) {
  const leaves = await listLeaves(userId);
  return (
    <div className="mt-10 max-w-3xl border-t border-zinc-200 pt-6 dark:border-zinc-800">
      <h2 className="text-lg font-semibold">請假</h2>
      <p className="mt-1 mb-4 text-sm text-zinc-600 dark:text-zinc-400">
        請假期間的工作日不寄催填信、不計入應填日。管理員可代為新增，並可修改或刪除任何請假（包含已開始或已過去的）。
      </p>

      {leaves.length === 0 ? (
        <p className="text-zinc-500">目前沒有請假紀錄。</p>
      ) : (
        <ul className="divide-y divide-zinc-200 rounded-lg border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
          {leaves.map((leave) => (
            <li key={leave.id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
              <div>
                <p className="mb-2 text-sm text-zinc-500">
                  {formatLeaveRange(leave)}
                  {leave.createdById === userId ? "（本人設定）" : "（管理員設定）"}
                </p>
                <LeaveForm
                  id={`leave-${leave.id}`}
                  compact
                  action={adminUpdateLeaveAction.bind(null, leave.id)}
                  initial={{ startDate: leave.startDate, endDate: leave.endDate }}
                  submitLabel="儲存"
                />
              </div>
              <DeleteLeaveButton
                leaveId={leave.id}
                label={`刪除 ${formatLeaveRange(leave)} 的請假`}
                action={adminDeleteLeaveAction}
              />
            </li>
          ))}
        </ul>
      )}

      <h3 className="mt-6 mb-3 font-semibold">新增請假</h3>
      <div className="max-w-xl">
        <LeaveForm id="leave-new" action={adminCreateLeaveAction.bind(null, userId)} submitLabel="新增請假" />
      </div>
    </div>
  );
}

export default function EditUserPage({ params }: PageProps<"/admin/users/[id]">) {
  return (
    <section>
      <Suspense fallback={<p className="text-zinc-500">讀取中…</p>}>
        <EditUser params={params} />
      </Suspense>
    </section>
  );
}
