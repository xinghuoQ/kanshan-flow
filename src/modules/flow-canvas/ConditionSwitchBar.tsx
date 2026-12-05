'use client';

import React from 'react';
import {
  Check,
  FileSearch,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import type { ConditionChip, FlowQueryMode } from '@/lib/flow-engine/types';

export interface ConditionSwitchBarProps {
  queryMode?: FlowQueryMode;
  chips: ConditionChip[];
  activeIds: string[];
  customCondition: string;
  matchedCount: number;
  mismatchedCount: number;
  targetReefTotal: number;
  targetReefResolved: number;
  theme: 'dark' | 'light';
  onToggleChip: (chipId: string) => void;
  onChangeCustomCondition: (val: string) => void;
  onReset: () => void;
  onStartChallenge: () => void;
}

export function ConditionSwitchBar({
  queryMode = 'decision',
  chips,
  activeIds,
  customCondition,
  matchedCount,
  mismatchedCount,
  targetReefTotal,
  targetReefResolved,
  theme,
  onToggleChip,
  onChangeCustomCondition,
  onReset,
  onStartChallenge,
}: ConditionSwitchBarProps) {
  const isDark = theme === 'dark';
  const isResearchMode = queryMode === 'research';
  const hasFilter = activeIds.length > 0 || customCondition.trim().length > 0;
  const remainingReefs = Math.max(0, targetReefTotal - targetReefResolved);
  const allCleared = targetReefTotal > 0 && remainingReefs === 0;

  return (
    <div className="pointer-events-none absolute bottom-3 left-1/2 z-30 flex w-full max-w-[calc(100%-360px)] min-w-[320px] -translate-x-1/2 justify-center px-2 xl:max-w-[1040px]">
      <div
        className={`pointer-events-auto flex max-w-full items-center justify-center gap-1 overflow-x-auto rounded-[11px] border px-2 py-1.5 backdrop-blur-md transition-colors ${
          isDark
            ? 'border-white/[0.12] bg-[#181B22]/[0.92] text-[#E2E8F0] shadow-[0_12px_32px_rgba(0,0,0,0.45)]'
            : 'border-[#E2E8F0] bg-white/[0.92] text-[#334155] shadow-wk-dock'
        }`}
      >
        {/* Left Label */}
        <span
          className={`hidden shrink-0 items-center gap-1 pl-1 text-[11px] font-medium 2xl:inline-flex ${
            isDark ? 'text-[#94A3B8]' : 'text-[#64748B]'
          }`}
        >
          <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{isResearchMode ? '维度筛选' : '条件筛选'}</span>
        </span>

        {/* Condition Chips (single-line compact architectural strip) */}
        <div
          className="flex shrink-0 items-center gap-1"
          role="group"
          aria-label="个人约束条件开关"
        >
          {chips.map((chip) => {
            const active = activeIds.includes(chip.id);
            return (
              <button
                key={chip.id}
                type="button"
                aria-pressed={active}
                title={chip.hint}
                onClick={() => onToggleChip(chip.id)}
                className={`inline-flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-[7px] border px-2 py-1 text-[11px] font-medium transition-colors duration-150 xl:px-2.5 xl:text-[11.5px] ${
                  active
                    ? isDark
                      ? 'border-[#F8FAFC] bg-[#F8FAFC] text-[#0F1117]'
                      : 'border-[#18181B] bg-[#18181B] text-[#FFFFFF]'
                    : isDark
                    ? 'border-white/[0.10] bg-white/[0.04] text-[#CBD5E1] hover:border-white/25 hover:text-[#F8FAFC]'
                    : 'border-[#E4E4E7] bg-[#F8FAFC] text-[#334155] hover:border-[#94A3B8] hover:bg-white hover:text-[#0F172A]'
                }`}
              >
                {active && <Check className="h-3 w-3 shrink-0" aria-hidden="true" />}
                <span>{chip.label}</span>
              </button>
            );
          })}
        </div>

        {/* Compact Filter Input */}
        <input
          type="text"
          value={customCondition}
          onChange={(e) => onChangeCustomCondition(e.target.value)}
          placeholder="+ 过滤词"
          className={`hidden h-[28px] w-24 shrink-0 rounded-[7px] border px-2.5 text-[11.5px] transition-colors focus:outline-none 2xl:block ${
            isDark
              ? 'border-white/[0.10] bg-white/[0.04] text-[#F8FAFC] placeholder:text-[#64748B] focus:border-white/30'
              : 'border-[#E4E4E7] bg-[#F8FAFC] text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#18181B] focus:bg-white'
          }`}
        />

        {hasFilter && (
          <button
            type="button"
            onClick={onReset}
            title={`已高亮 ${matchedCount} 个节点${mismatchedCount > 0 ? `，弱化 ${mismatchedCount} 个` : ''}，点击重置`}
            className={`inline-flex h-[28px] shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-[7px] border px-2 text-[11px] font-medium transition-colors ${
              isDark
                ? 'border-white/[0.12] bg-white/[0.06] text-[#CBD5E1] hover:text-white'
                : 'border-[#E4E4E7] bg-white text-[#475569] hover:border-[#18181B] hover:text-[#0F172A]'
            }`}
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            <span>重置</span>
          </button>
        )}

        {/* Divider + Restraint Charcoal Primary CTA (Decision Mode) or Clean Research Pill */}
        {isResearchMode ? (
          <>
            <span
              className={`mx-0.5 hidden h-4 w-px shrink-0 sm:inline-block ${
                isDark ? 'bg-white/[0.12]' : 'bg-[#E2E8F0]'
              }`}
              aria-hidden="true"
            />
            <span
              data-testid="research-mode-badge"
              className={`inline-flex h-[30px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[8px] border px-2.5 text-[11.5px] font-medium ${
                isDark
                  ? 'border-[#1D4ED8]/40 bg-[#1D4ED8]/15 text-[#93C5FD]'
                  : 'border-[#BFDBFE] bg-[#EFF6FF] text-[#1E40AF]'
              }`}
              title="当前为事实查证类问题，自动隐藏个人方案排雷，聚焦出处核验与深挖"
            >
              <FileSearch className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>事实查证模式</span>
            </span>
          </>
        ) : (
          targetReefTotal > 0 && (
            <>
              <span
                className={`mx-0.5 hidden h-4 w-px shrink-0 sm:inline-block ${
                  isDark ? 'bg-white/[0.12]' : 'bg-[#E2E8F0]'
                }`}
                aria-hidden="true"
              />
              <button
                type="button"
                data-testid="start-reef-challenge-btn"
                onClick={onStartChallenge}
                className={`inline-flex h-[30px] shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[8px] px-3 text-[11.5px] font-semibold transition-colors xl:px-3.5 xl:text-[12px] ${
                  allCleared
                    ? 'bg-[#047857] text-[#FFFFFF] hover:bg-[#065F46]'
                    : isDark
                    ? 'bg-[#FFFFFF] text-[#0F1117] hover:bg-[#E2E8F0]'
                    : 'bg-[#18181B] text-[#FFFFFF] hover:bg-[#27272A]'
                }`}
                title="拿你的真实决策方案，一关一关接受知乎过来人翻车案例的反谄媚压力测试"
              >
                {allCleared ? (
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                ) : (
                  <ShieldAlert
                    className={`h-3.5 w-3.5 shrink-0 ${
                      isDark ? 'text-[#B91C1C]' : 'text-[#FCA5A5]'
                    }`}
                    aria-hidden="true"
                  />
                )}
                <span className="tabular-nums">
                  {allCleared
                    ? `已通关 · ${targetReefResolved}/${targetReefTotal} 暗礁全化解`
                    : targetReefResolved > 0
                    ? `继续排雷 · ${targetReefResolved}/${targetReefTotal} 已化解`
                    : `排雷闯关 · ${remainingReefs} 个暗礁待化解`}
                </span>
              </button>
            </>
          )
        )}
      </div>
    </div>
  );
}
