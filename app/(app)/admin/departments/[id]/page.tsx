import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { linkClass } from "@/components/ui";
import { requireRole } from "@/lib/auth/guard";
import { Role } from "@/lib/auth/roles";
import { departmentOptions, descendantIds, listDepartments } from "@/lib/departments";
import { deleteDepartmentAction, updateDepartmentAction } from "../actions";
import { DeleteDepartmentForm, DepartmentForm } from "../department-form";

export const metadata: Metadata = {
  title: "編輯部門｜每日工作成果填報系統",
};

async function EditDepartment({ params }: { params: PageProps<"/admin/departments/[id]">["params"] }) {
  await requireRole(Role.admin);
  const { id } = await params;
  const deptId = Number(id);
  const departments = await listDepartments();
  const dept = departments.find((item) => item.id === deptId);
  if (!dept) notFound();

  // 上層部門不能選自己或自己底下的部門
  const excluded = descendantIds(departments, dept.id).add(dept.id);
  const parents = departmentOptions(departments.filter((item) => !excluded.has(item.id)));

  return (
    <>
      <h1 className="text-2xl font-semibold">編輯部門</h1>
      <p className="mt-2 mb-6 text-sm text-zinc-600 dark:text-zinc-400">
        改名時，這個部門的人員會一併改成新名稱。搬到另一個上層部門時，底下的子部門會跟著一起搬。
      </p>

      <DepartmentForm
        mode="edit"
        action={updateDepartmentAction.bind(null, dept.id)}
        parents={parents}
        initial={{ name: dept.name, parentId: dept.parentId === null ? "" : String(dept.parentId) }}
      />
      <p className="mt-4">
        <Link href="/admin/departments" className={linkClass}>
          回組織架構
        </Link>
      </p>

      <div className="mt-10 max-w-xl border-t border-zinc-200 pt-6 dark:border-zinc-800">
        <h2 className="text-lg font-semibold">刪除部門</h2>
        <p className="mt-1 mb-4 text-sm text-zinc-600 dark:text-zinc-400">
          底下還有子部門或人員時不能刪除，請先把它們搬到其他部門。
        </p>
        <DeleteDepartmentForm name={dept.name} action={deleteDepartmentAction.bind(null, dept.id)} />
      </div>
    </>
  );
}

export default function EditDepartmentPage({ params }: PageProps<"/admin/departments/[id]">) {
  return (
    <section>
      <Suspense fallback={<p className="text-zinc-500">讀取中…</p>}>
        <EditDepartment params={params} />
      </Suspense>
    </section>
  );
}
