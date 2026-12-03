import { Suspense } from "react";
import type { Metadata } from "next";
import { requireRole } from "@/lib/auth/guard";
import { Role } from "@/lib/auth/roles";
import { departmentOptions, listDepartments } from "@/lib/departments";
import { listItems } from "@/lib/settings";
import { listOwners } from "@/lib/users";
import { createUserAction } from "../actions";
import { UserForm } from "../user-form";

export const metadata: Metadata = {
  title: "新增人員｜每日工作成果填報系統",
};

async function NewUserForm() {
  await requireRole(Role.admin);
  const [departments, titles, owners] = await Promise.all([listDepartments(), listItems("title"), listOwners()]);
  return (
    <>
      <h1 className="text-2xl font-semibold">新增人員</h1>
      <UserForm
        mode="create"
        action={createUserAction}
        departments={departmentOptions(departments)}
        titles={titles.map((item) => item.label)}
        ownerLock={
          owners.length > 0
            ? `目前的經營者是${owners.map((owner) => owner.name).join("、")}；要換人時，請先新增人員，再由經營者到該人員的資料勾選移轉。`
            : undefined
        }
        ownerHint="目前還沒有經營者，可以在這裡指定第一位。"
      />
    </>
  );
}

export default function NewUserPage() {
  return (
    <section>
      <Suspense fallback={<p className="text-zinc-500">讀取中…</p>}>
        <NewUserForm />
      </Suspense>
    </section>
  );
}
