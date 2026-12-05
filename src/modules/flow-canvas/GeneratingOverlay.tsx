'use client';

import React, { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';

const LOADING_PHASES = [
  {
    headline: '正在检索知乎搜索、公共知识库 RAG 与全网实时资料…',
    detail: '四路并发拉取高赞回答、低赞实战专栏、知乎知识库长文切片与实时公开网页',
  },
  {
    headline: '正在按核心实体过滤噪音并核查发布时间…',
    detail: '剔除无关项目与过期内容，标定每条证据的真实年月边界',
  },
  {
    headline: '正在识别你的真实提问意图并拆解关键分支…',
    detail: '跳过“因人而异”类空话，直接提炼具体选项、隐性前提与踩坑点',
  },
  {
    headline: '正在将每条引文逐字锚定回知乎与全网原文…',
    detail: '服务端逐字比对原始文本，拦截编造引文并保留可点开核对的原帖链接',
  },
  {
    headline: '正在编排有向画布结构与个人筛选条件…',
    detail: '生成可点击切换的条件筹码与下钻入口，马上呈现完整决策流图',
  },
] as const;

export interface GeneratingOverlayProps {
  isDark: boolean;
  topic?: string;
  liveStatus?: string | null;
}

export function GeneratingOverlay({
  isDark,
  topic,
  liveStatus,
}: GeneratingOverlayProps) {
  const [phaseIdx, setPhaseIdx] = useState(0);
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    setPhaseIdx(0);
    setElapsedSec(0);

    const phaseTimer = setInterval(() => {
      setPhaseIdx((prev) => (prev + 1) % LOADING_PHASES.length);
    }, 3400);

    const clockTimer = setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);

    return () => {
      clearInterval(phaseTimer);
      clearInterval(clockTimer);
    };
  }, []);

  const currentPhase = LOADING_PHASES[phaseIdx];
  const cleanTopic = (topic ?? '').trim();

  return (
    <div
      data-testid="generating-loading-overlay"
      className={`absolute inset-0 z-50 flex items-center justify-center backdrop-blur-sm ${
        isDark ? 'bg-[#0F1117]/75' : 'bg-[#ECEEF2]/80'
      }`}
    >
      <div
        className={`mx-4 flex w-full max-w-md flex-col items-center rounded-[14px] border p-7 text-center ${
          isDark
            ? 'border-white/[0.12] bg-[#161922] text-[#F8FAFC] shadow-[0_24px_64px_rgba(0,0,0,0.6)]'
            : 'border-[#E4E4E7] bg-[#FFFFFF] text-[#0F172A] shadow-wk-panel'
        }`}
      >
        <img
          src="/kanshan/computer.gif"
          alt="刘看山正在分析知乎资料"
          className={`h-16 w-16 rounded-[10px] border object-contain p-1 ${
            isDark
              ? 'border-white/[0.10] bg-white/[0.04]'
              : 'border-[#E4E4E7] bg-[#F8FAFC]'
          }`}
        />

        <h3 className="mt-4 text-[15px] font-bold">
          正在实时构建知乎决策图谱…
        </h3>

        {cleanTopic && (
          <div
            className={`mt-1.5 max-w-full truncate rounded-[6px] px-2.5 py-0.5 text-[11.5px] font-medium ${
              isDark
                ? 'bg-white/[0.05] text-[#CBD5E1]'
                : 'bg-[#F8FAFC] text-[#475569]'
            }`}
            title={cleanTopic}
          >
            「{cleanTopic}」
          </div>
        )}

        {/* Auto-rotating stage copy (prioritizes live SSE server stage when available) */}
        <div
          key={liveStatus ? `live:${liveStatus}` : `phase:${phaseIdx}`}
          data-testid="generating-phase-copy"
          className="kf-card-spawn mt-3.5 min-h-[60px] space-y-1 px-1"
        >
          <p
            className={`text-[13px] font-semibold leading-[1.45] ${
              isDark ? 'text-[#F8FAFC]' : 'text-[#0F172A]'
            }`}
          >
            {liveStatus || currentPhase.headline}
          </p>
          <p
            className={`text-[12px] leading-[1.55] ${
              isDark ? 'text-[#94A3B8]' : 'text-[#475569]'
            }`}
          >
            {currentPhase.detail}
          </p>
        </div>

        {/* Subtle stage dots */}
        <div className="mt-3 flex items-center gap-1.5" aria-hidden="true">
          {LOADING_PHASES.map((phase, idx) => (
            <span
              key={phase.headline}
              className={`h-1.5 rounded-full transition-all duration-300 ${
                idx === phaseIdx
                  ? isDark
                    ? 'w-5 bg-[#F8FAFC]'
                    : 'w-5 bg-[#18181B]'
                  : isDark
                  ? 'w-1.5 bg-white/20'
                  : 'w-1.5 bg-[#CBD5E1]'
              }`}
            />
          ))}
        </div>

        {/* Honest elapsed timer + realistic expectation */}
        <div
          className={`mt-4 inline-flex items-center gap-1.5 rounded-[7px] border px-3 py-1 font-mono text-[11px] font-medium tabular-nums ${
            isDark
              ? 'border-white/[0.12] bg-white/[0.05] text-[#CBD5E1]'
              : 'border-[#E4E4E7] bg-[#F8FAFC] text-[#475569]'
          }`}
        >
          <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>
            {elapsedSec < 12
              ? `已用时 ${elapsedSec}s · 首张主卡几秒内落地，分支随后实时长出`
              : `已用时 ${elapsedSec}s · 正在汇总知乎与全网一手实证…`}
          </span>
        </div>
      </div>
    </div>
  );
}
