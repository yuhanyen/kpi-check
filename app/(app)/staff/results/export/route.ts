import type { NextRequest } from "next/server";
import { Role } from "@/lib/auth/roles";
import { getCurrentUser } from "@/lib/auth/session";
import { csvFileName, getResults, resultsCsv, validateRange } from "@/lib/results";
import { getSettings } from "@/lib/settings";

/**
 * 匯出個人成果 CSV（AC-10.3）：UTF-8 含 BOM，欄位與頁面列表一致。
 * 只能匯出自己的成果；區間規則與頁面相同（最長一年）；沒有資料時不提供檔案（AC-10.4）。
 */
export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return new Response("請先登入", { status: 401, headers: { "content-type": "text/plain; charset=utf-8" } });
  if (!user.roles.includes(Role.staff)) {
    return new Response("沒有權限", { status: 403, headers: { "content-type": "text/plain; charset=utf-8" } });
  }

  const range = validateRange({
    from: request.nextUrl.searchParams.get("from") ?? "",
    to: request.nextUrl.searchParams.get("to") ?? "",
  });
  if (!range.ok) return new Response(range.error, { status: 400, headers: { "content-type": "text/plain; charset=utf-8" } });

  const { showScoreToStaff } = await getSettings();
  const { entries } = await getResults(user.id, range, showScoreToStaff);
  if (entries.length === 0) {
    return new Response("此期間沒有填報紀錄", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
  }

  const fileName = csvFileName(range);
  return new Response(resultsCsv(entries, showScoreToStaff), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="results.csv"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      "cache-control": "no-store",
    },
  });
}
