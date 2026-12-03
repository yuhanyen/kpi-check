import { Suspense } from "react";
import type { Metadata } from "next";
import { requireRole } from "@/lib/auth/guard";
import { Role } from "@/lib/auth/roles";
import { getLatestRubric } from "@/lib/rubric";
import { getSettings, LIST_CONFIG, listItems } from "@/lib/settings";
import { addListItemAction, removeListItemAction, saveRubricAction, updateSettingsAction } from "./actions";
import { ListEditor } from "./list-editor";
import { RubricForm } from "./rubric-form";
import { SettingsForm } from "./settings-form";

export const metadata: Metadata = {
  title: "系統設定｜每日工作成果填報系統",
};

const LIST_HINTS: Record<"unit" | "vague_term", string> = {
  unit: "填報時的量化單位選項。填報頁另有固定的「其他（自行填寫）」。刪除後，已使用該單位的成果仍照常顯示。",
  vague_term: "填報內容含有這些詞時，會提示同仁補上具體進度（只提示，不阻擋送出）。",
};

async function SettingsContent() {
  await requireRole(Role.admin);

  const [settings, units, vagueTerms, rubric] = await Promise.all([
    getSettings(),
    listItems("unit"),
    listItems("vague_term"),
    getLatestRubric(),
  ]);
  const lists: { kind: "unit" | "vague_term"; items: typeof units }[] = [
    { kind: "unit", items: units },
    { kind: "vague_term", items: vagueTerms },
  ];

  return (
    <>
      <h1 className="text-2xl font-semibold">系統設定</h1>

      <div className="mt-6 max-w-3xl">
        <SettingsForm action={updateSettingsAction} initial={settings} />
      </div>

      {lists.map(({ kind, items }) => (
        <section key={kind} aria-labelledby={`${kind}-heading`} className="mt-10 max-w-3xl border-t border-zinc-200 pt-6 dark:border-zinc-800">
          <h2 id={`${kind}-heading`} className="text-lg font-semibold">
            {LIST_CONFIG[kind].name}
          </h2>
          <p className="mt-1 mb-4 text-sm text-zinc-500">{LIST_HINTS[kind]}</p>
          <ListEditor
            id={kind}
            itemName={LIST_CONFIG[kind].itemName}
            items={items}
            addAction={addListItemAction.bind(null, kind)}
            removeAction={removeListItemAction.bind(null, kind)}
          />
        </section>
      ))}

      <section aria-labelledby="rubric-heading" className="mt-10 max-w-3xl border-t border-zinc-200 pt-6 dark:border-zinc-800">
        <h2 id="rubric-heading" className="text-lg font-semibold">
          評分標準
        </h2>
        <p className="mt-1 mb-4 text-sm text-zinc-500">所有人都能在「評分標準」頁看到最新版本；AI 初評也依最新版本評估。</p>
        <RubricForm action={saveRubricAction} initial={rubric.levels} version={rubric.version} />
      </section>
    </>
  );
}

export default function SettingsPage() {
  return (
    <section>
      <Suspense fallback={<p className="text-zinc-500">讀取中…</p>}>
        <SettingsContent />
      </Suspense>
    </section>
  );
}
