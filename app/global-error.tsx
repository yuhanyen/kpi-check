"use client";

/** 根版面也出錯時的錯誤頁：不顯示任何系統內部資訊。 */
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="zh-Hant-TW">
      <body style={{ fontFamily: "sans-serif", padding: "48px 24px", maxWidth: 480, margin: "0 auto" }}>
        <title>系統發生錯誤｜每日工作成果填報系統</title>
        <h1>系統發生錯誤</h1>
        <p>很抱歉，處理您的要求時發生問題，請稍後再試。</p>
        <button type="button" onClick={() => retry()} style={{ minHeight: 44, padding: "0 20px" }}>
          重新整理
        </button>
      </body>
    </html>
  );
}
