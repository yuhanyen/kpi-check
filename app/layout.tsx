import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "每日工作成果填報系統",
  description: "同仁每日填報工作成果，主管回應與評分",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="zh-Hant-TW" className="h-full antialiased">
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
