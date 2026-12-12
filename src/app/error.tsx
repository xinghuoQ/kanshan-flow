'use client';

import React, { useEffect } from 'react';

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // Keep silent in prod unless inspecting dev
    void error;
  }, [error]);

  return (
    <main className="flex min-h-screen w-full items-center justify-center bg-[#ECEEF2] px-4 text-[#0F172A]">
      <div className="w-full max-w-md rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] p-6 shadow-sm">
        <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1 text-xs font-medium text-[#475569]">
          <span>看山流图 · 页面状态恢复</span>
        </div>
        <h1 className="text-base font-semibold text-[#0F172A]">
          画布加载遇到了临时网络波动
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-[#475569]">
          部分前端资源或状态同步未及时完成，点击下方按钮即可一键恢复工作台。
        </p>
        <div className="mt-5 flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => reset()}
            className="inline-flex h-9 cursor-pointer items-center justify-center rounded-lg bg-[#0F172A] px-4 text-sm font-medium text-[#FFFFFF] transition-colors hover:bg-[#1E293B]"
          >
            重试恢复画布
          </button>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex h-9 cursor-pointer items-center justify-center rounded-lg border border-[#CBD5E1] bg-[#FFFFFF] px-4 text-sm font-medium text-[#0F172A] transition-colors hover:bg-[#F8FAFC]"
          >
            刷新页面
          </button>
        </div>
      </div>
    </main>
  );
}
