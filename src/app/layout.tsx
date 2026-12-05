import type { Metadata } from 'next';
import { Inter, JetBrains_Mono } from 'next/font/google';
import './globals.css';

const inter = Inter({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-inter',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-jetbrains-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: '看山流图 · 知乎决策暗礁工作台',
  description:
    '把知乎真实过来人经验编译为可切换条件、可排雷检验、可无限下钻深挖的精密决策工作台，每张卡片锚定知乎逐字原话并支持一键沉淀至知乎知识库或导出开放画布。',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" className={`${inter.variable} ${jetbrainsMono.variable}`}>
      <body className="min-h-screen bg-[#ECEEF2] font-sans text-[#0F172A] antialiased selection:bg-[#18181B]/15 selection:text-[#0F172A]">
        {children}
      </body>
    </html>
  );
}
