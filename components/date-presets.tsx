import Link from "next/link";
import type { DatePreset } from "@/lib/time";

/** 日期區間的快捷連結（今天、本週、本月、今年）；目前選到的那一個會標示出來。 */
export function DatePresetLinks({
  presets,
  from,
  to,
  hrefFor,
}: {
  presets: DatePreset[];
  /** 目前的區間，用來標示選到的快捷 */
  from: string;
  to: string;
  hrefFor: (preset: DatePreset) => string;
}) {
  return (
    <nav aria-label="快速選擇日期" className="flex flex-wrap items-center gap-2">
      <span className="text-sm text-zinc-500">快速選擇：</span>
      {presets.map((preset) => {
        const active = preset.from === from && preset.to === to;
        return (
          <Link
            key={preset.key}
            href={hrefFor(preset)}
            aria-current={active ? "true" : undefined}
            className={`inline-flex min-h-11 items-center rounded-full border px-4 text-sm ${
              active
                ? "border-blue-700 bg-blue-50 font-semibold text-blue-800 dark:bg-blue-950 dark:text-blue-200"
                : "border-zinc-300 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
            }`}
          >
            {preset.label}
          </Link>
        );
      })}
    </nav>
  );
}
