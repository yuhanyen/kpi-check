import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { linkClass } from "@/components/ui";
import { requireRole } from "@/lib/auth/guard";
import { Role } from "@/lib/auth/roles";
import { departmentOptions, listDepartments } from "@/lib/departments";
import { LIST_CONFIG, listItems } from "@/lib/settings";
import { listUsers } from "@/lib/users";
import { addListItemAction, removeListItemAction } from "../settings/actions";
import { ListEditor } from "../settings/list-editor";
import { createDepartmentAction } from "./actions";
import { DepartmentForm } from "./department-form";

export const metadata: Metadata = {
  title: "組織架構｜每日工作成果填報系統",
};

/** 組織架構：企業與各層部門的清單，以及新增部門。 */
async function Departments() {
  await requireRole(Role.admin);
  const [departments, users, titles] = await Promise.all([listDepartments(), listUsers(), listItems("title")]);
  const options = departmentOptions(departments);

  // 各部門的人數（含停用，因為有人員的部門不能刪）
  const headcount = new Map<string, number>();
  for (const user of users) headcount.set(user.unit, (headcount.get(user.unit) ?? 0) + 1);
  const names = new Set(departments.map((dept) => dept.name));
  const loose = [...headcount].filter(([unit]) => unit && !names.has(unit)).sort(([a], [b]) => a.localeCompare(b, "zh-TW"));

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold">組織架構</h1>
        <Link href="/manager/org" className={linkClass}>
          看組織圖
        </Link>
      </div>
      <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
        先建立最上層（企業本身），再一層一層往下新增部門。人員歸在哪個部門，到「人員管理」編輯人員時選擇。
      </p>

      {options.length === 0 ? (
        <p className="mt-6 text-zinc-500">還沒有任何部門。請先在下方新增最上層，例如公司或機關名稱。</p>
      ) : (
        <ul
          className="mt-6 divide-y divide-zinc-200 rounded-lg border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800"
          data-testid="department-list"
        >
          {options.map((option) => (
            <li key={option.id} className="flex items-center justify-between gap-3 px-4 py-2">
              <span style={{ paddingLeft: `${option.depth * 1.5}rem` }}>
                {option.depth > 0 && <span aria-hidden="true" className="mr-1 text-zinc-400">└</span>}
                <span className={option.depth === 0 ? "font-semibold" : ""}>{option.name}</span>
                <span className="ml-2 text-sm text-zinc-500">{headcount.get(option.name) ?? 0} 人</span>
              </span>
              <Link href={`/admin/departments/${option.id}`} className={linkClass} aria-label={`編輯${option.name}`}>
                編輯
              </Link>
            </li>
          ))}
        </ul>
      )}

      {loose.length > 0 && (
        <div className="mt-6 rounded-md bg-amber-50 p-3 text-amber-900 dark:bg-amber-950 dark:text-amber-100" data-testid="loose-units">
          <p>以下是人員資料中已有、但還不在組織架構裡的單位。新增同名的部門，這些人員就會自動歸入：</p>
          <p className="mt-1">{loose.map(([unit, count]) => `${unit}（${count} 人）`).join("、")}</p>
        </div>
      )}

      <h2 className="mt-10 mb-4 text-lg font-semibold">新增部門</h2>
      <DepartmentForm mode="create" action={createDepartmentAction} parents={options} />

      <section aria-labelledby="title-heading" className="mt-10 max-w-3xl border-t border-zinc-200 pt-6 dark:border-zinc-800">
        <h2 id="title-heading" className="text-lg font-semibold">
          {LIST_CONFIG.title.name}
        </h2>
        <p className="mt-1 mb-4 text-sm text-zinc-500">
          編輯人員時「職稱」可選的項目。還沒有任何職稱時，人員的職稱維持自由填寫。刪除後，已使用該職稱的人員仍保留原本的職稱。
        </p>
        <ListEditor
          id="title"
          itemName={LIST_CONFIG.title.itemName}
          items={titles}
          addAction={addListItemAction.bind(null, "title")}
          removeAction={removeListItemAction.bind(null, "title")}
        />
      </section>
    </>
  );
}

export default function DepartmentsPage() {
  return (
    <section>
      <Suspense fallback={<p className="text-zinc-500">讀取中…</p>}>
        <Departments />
      </Suspense>
    </section>
  );
}
