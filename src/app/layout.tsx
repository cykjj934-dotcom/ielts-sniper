import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "雅思极速词感机 · BKT × FSRS × 英美音自动连播",
  description:
    "7,298雅思词库 · 英美音与例句自动连播 · 原创场景插画 · BKT×FSRS双核极速刷词",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN">
      <body className="min-h-screen bg-slate-50 text-slate-900 antialiased">
        {children}
      </body>
    </html>
  );
}
