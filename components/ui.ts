/** 共用的 Tailwind 樣式。按鈕高度至少 44px（spec.md 第 7 節）。 */

export const inputClass =
  "mt-1 block w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-base text-zinc-900 " +
  "focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/30 " +
  "aria-invalid:border-red-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100";

export const primaryButtonClass =
  "inline-flex min-h-11 items-center justify-center rounded-md bg-blue-700 px-5 font-medium text-white " +
  "hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-60";

export const secondaryButtonClass =
  "inline-flex min-h-11 items-center justify-center rounded-md border border-zinc-300 px-5 font-medium " +
  "hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-60 dark:border-zinc-700 dark:hover:bg-zinc-800";

export const dangerButtonClass =
  "inline-flex min-h-11 items-center justify-center rounded-md border border-red-300 px-5 font-medium text-red-700 " +
  "hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60 dark:border-red-800 dark:text-red-400 dark:hover:bg-red-950";

export const linkClass = "text-blue-700 underline underline-offset-4 hover:text-blue-900 dark:text-blue-400";

export const fieldErrorClass = "mt-1 text-sm text-red-700 dark:text-red-400";
