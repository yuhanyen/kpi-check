/** 導覽列的共用判斷（不含畫面，方便測試）。 */

/**
 * 目前所在的連結：網址等於連結，或在它底下（例如 /manager/review 屬於「填報總覽」/manager）。
 * 多個連結都符合時取最長的那個（/manager/status 屬於「繳交狀態」，不是「填報總覽」）。
 */
export function activeHref(pathname: string, hrefs: readonly string[]): string | null {
  const matches = hrefs.filter((href) => pathname === href || pathname.startsWith(`${href}/`));
  return matches.sort((a, b) => b.length - a.length)[0] ?? null;
}
