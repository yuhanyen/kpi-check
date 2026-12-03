import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { linkClass } from "@/components/ui";
import { requireAnyRole } from "@/lib/auth/guard";
import { Role } from "@/lib/auth/roles";
import { listDepartments } from "@/lib/departments";
import { buildOrgChart, type OrgNode, type OrgPerson, type OrgUnit } from "@/lib/org-chart";
import { listUsers } from "@/lib/users";

export const metadata: Metadata = {
  title: "組織圖｜每日工作成果填報系統",
};

/* 注意：樹狀連接線的樣式（globals.css 的 .org-tree）套用在所有 ul / li 上，方塊裡的人員清單不能用 ul / li。 */

function PersonChip({ person, manager }: { person: OrgPerson; manager?: boolean }) {
  return (
    <span
      className={`rounded-md border px-2 py-1 text-center text-sm ${
        manager
          ? "border-sky-300 bg-sky-50 dark:border-sky-800 dark:bg-sky-950"
          : "border-zinc-200 dark:border-zinc-700"
      }`}
      data-testid={manager ? "org-manager" : "org-member"}
    >
      <span className="block font-medium whitespace-nowrap">{person.name}</span>
      {person.title && <span className="block text-xs text-zinc-600 dark:text-zinc-400">{person.title}</span>}
      {person.isOwner && <span className="block text-xs font-medium text-amber-700 dark:text-amber-400">經營者</span>}
      {person.isAdmin && <span className="block text-xs text-zinc-500">系統管理員</span>}
    </span>
  );
}

/** 一個部門的方塊：名稱、人數、主管、同仁。 */
function UnitBox({ unit, total, top }: { unit: OrgUnit; total?: number; top?: boolean }) {
  const own = unit.managers.length + unit.members.length;
  return (
    <div
      role="group"
      aria-label={unit.name}
      className="w-max max-w-72 min-w-36 overflow-hidden rounded-lg border border-zinc-300 bg-background dark:border-zinc-700"
      data-testid="org-unit"
    >
      <p
        className={`px-3 py-2 text-center font-semibold ${
          top ? "bg-zinc-800 text-white dark:bg-zinc-200 dark:text-zinc-900" : "bg-zinc-100 dark:bg-zinc-800"
        }`}
      >
        {unit.name}
        <span className="ml-2 text-sm font-normal opacity-80">
          {total !== undefined && total !== own ? `本部 ${own} 人／合計 ${total} 人` : `${own} 人`}
        </span>
      </p>
      {own > 0 && (
        <div className="space-y-2 p-2">
          {unit.managers.length > 0 && (
            <div role="group" aria-label="主管" className="flex flex-wrap justify-center gap-1.5">
              {unit.managers.map((person) => (
                <PersonChip key={person.id} person={person} manager />
              ))}
            </div>
          )}
          {unit.members.length > 0 && (
            <div role="group" aria-label="同仁" className="flex flex-wrap justify-center gap-1.5">
              {unit.members.map((person) => (
                <PersonChip key={person.id} person={person} />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function TreeNode({ node, top }: { node: OrgNode; top?: boolean }) {
  return (
    <li>
      <UnitBox unit={node} total={node.total} top={top} />
      {node.children.length > 0 && (
        <ul>
          {node.children.map((child) => (
            <TreeNode key={child.id} node={child} />
          ))}
        </ul>
      )}
    </li>
  );
}

/** 組織圖：企業 → 部門 → 子部門，每個部門列出主管與同仁。主管與管理員可以看。 */
async function OrgChart() {
  const user = await requireAnyRole([Role.manager, Role.admin]);
  const [departments, users] = await Promise.all([listDepartments(), listUsers()]);
  const chart = buildOrgChart(departments, users);
  const isAdmin = user.roles.includes(Role.admin);

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold">組織圖</h1>
        {isAdmin && (
          <Link href="/admin/departments" className={linkClass}>
            設定組織架構
          </Link>
        )}
      </div>
      <p className="mt-2 text-sm text-zinc-500" data-testid="org-count">
        共 {departments.length} 個部門、{chart.total} 人（只列啟用中的人員）。
        <span className="ml-2 inline-block rounded border border-sky-300 bg-sky-50 px-1.5 dark:border-sky-800 dark:bg-sky-950">
          藍底
        </span>
        是主管。
      </p>

      {departments.length === 0 && (
        <p className="mt-4 rounded-md bg-amber-50 p-3 text-amber-900 dark:bg-amber-950 dark:text-amber-100">
          還沒有設定組織架構，下面先依人員資料的「單位」分組顯示。
          {isAdmin ? "請到「設定組織架構」建立企業與各層部門。" : "請系統管理員建立企業與各層部門後，這裡會顯示完整的組織圖。"}
        </p>
      )}

      {chart.roots.length > 0 && (
        <div className="org-tree mt-6 overflow-x-auto pb-4" data-testid="org-tree">
          <ul>
            {chart.roots.map((root) => (
              <TreeNode key={root.id} node={root} top />
            ))}
          </ul>
        </div>
      )}

      {chart.unassigned.length > 0 && (
        <>
          {departments.length > 0 && (
            <>
              <h2 className="mt-8 text-lg font-semibold">尚未歸入組織架構</h2>
              <p className="mt-1 text-sm text-zinc-500">
                這些人員的「單位」沒有對應到任何部門。請系統管理員到人員管理改選部門，或在組織架構新增同名的部門。
              </p>
            </>
          )}
          <div className="mt-4 flex flex-wrap items-start gap-4" data-testid="org-unassigned">
            {chart.unassigned.map((unit) => (
              <UnitBox key={unit.name} unit={unit} />
            ))}
          </div>
        </>
      )}

      {chart.total === 0 && departments.length === 0 && <p className="mt-6 text-zinc-500">目前沒有啟用中的人員。</p>}
    </>
  );
}

export default function OrgPage() {
  return (
    <section>
      <Suspense fallback={<p className="text-zinc-500">讀取中…</p>}>
        <OrgChart />
      </Suspense>
    </section>
  );
}
