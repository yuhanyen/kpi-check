"use server";

/**
 * 管理員「切換身份檢視」（AC-2.7）：以某位人員的身份看畫面，唯讀。
 * 這兩個動作看的是「實際登入的人」（getRealUser），不是檢視中的身份。
 */
import { redirect } from "next/navigation";
import { writeAudit } from "@/lib/audit";
import { homePathFor, Role } from "@/lib/auth/roles";
import { getRealUser, setViewAs } from "@/lib/auth/session";
import { viewAsError } from "@/lib/auth/view-as";
import { getUser, userLabel } from "@/lib/users";

export type ViewAsState = { error?: string };

/** 開始以某位人員的身份檢視；每次開始都寫入稽核紀錄。 */
export async function startViewAsAction(userId: number): Promise<ViewAsState> {
  const admin = await getRealUser();
  if (!admin) redirect("/login");
  if (!admin.roles.includes(Role.admin)) redirect("/forbidden");

  const target = await getUser(userId);
  if (!target) return { error: "找不到這位人員" };
  const error = viewAsError(admin, target);
  if (error) return { error };

  await setViewAs(target.id);
  await writeAudit(null, {
    actorId: admin.id,
    entity: "user",
    entityId: target.id,
    targetLabel: userLabel(target),
    action: "view_as",
  });
  redirect(homePathFor(target.roles));
}

/** 結束檢視，回到管理員本人，並回到剛才那位人員的編輯頁。 */
export async function stopViewAsAction(): Promise<void> {
  const admin = await getRealUser();
  if (!admin) redirect("/login");
  const previous = await setViewAs(null);
  redirect(previous && admin.roles.includes(Role.admin) ? `/admin/users/${previous}` : "/");
}
