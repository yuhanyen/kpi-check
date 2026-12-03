import { Suspense } from "react";
import type { Metadata } from "next";
import { requireRole } from "@/lib/auth/guard";
import { Role } from "@/lib/auth/roles";
import { departmentOptions, listDepartments } from "@/lib/departments";
import { createUserAction } from "../actions";
import { UserForm } from "../user-form";

export const metadata: Metadata = {
  title: "新增人員｜每日工作成果填報系統",
};

async function NewUserForm() {
  await requireRole(Role.admin);
  return (
    <>
      <h1 className="text-2xl font-semibold">新增人員</h1>
      <UserForm mode="create" action={createUserAction} departments={departmentOptions(await listDepartments())} />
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
