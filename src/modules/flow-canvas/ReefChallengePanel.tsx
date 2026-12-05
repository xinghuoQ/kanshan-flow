'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BadgeCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Loader2,
  Quote,
  RotateCcw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  formatAuthorMicroBadge,
  getChallengeOptionsForNode,
  pickPrimaryCitation,
} from '@/lib/flow-engine/citation-display';
import type {
  FlowNodeRecord,
  ReefChallengeResponse,
} from '@/lib/flow-engine/types';

export interface ReefChallengePanelProps {
  reefNode: FlowNodeRecord;
  stageIndex: number;
  totalStages: number;
  hasNextUnresolved: boolean;
  isSubmitting: boolean;
  verdict: ReefChallengeResponse | null;
  errorMsg: string | null;
  autoAdvancePending: boolean;
  theme: 'dark' | 'light';
  onSubmitPlan: (planText: string) => void;
  onNextReef: () => void;
  onPrevReef: () => void;
  onExit: () => void;
}

export function ReefChallengePanel({
  reefNode,
  stageIndex,
  totalStages,
  hasNextUnresolved,
  isSubmitting,
  verdict,
  errorMsg,
  autoAdvancePending,
  theme,
  onSubmitPlan,
  onNextReef,
  onPrevReef,
  onExit,
}: ReefChallengePanelProps) {
  const isDark = theme === 'dark';
  const [planText, setPlanText] = useState(reefNode.lastChallenge?.userPlan ?? '');
  const [activeOptionId, setActiveOptionId] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    setPlanText(reefNode.lastChallenge?.userPlan ?? '');
    setActiveOptionId(null);
  }, [reefNode.id]);

  const primaryCitation = pickPrimaryCitation(reefNode.citations);
  const authorBadge = formatAuthorMicroBadge(reefNode.citations);
  const quickOptions = getChallengeOptionsForNode(reefNode);

  const isResolved =
    verdict?.verdict === 'resolved' || reefNode.reefStatus === 'resolved';
  const isVulnerable =
    verdict?.verdict === 'vulnerable' ||
    (!isResolved && reefNode.reefStatus === 'vulnerable');

  const kanshanGif = isSubmitting
    ? '/kanshan/computer.gif'
    : isResolved
    ? '/kanshan/wave.gif'
    : isVulnerable
    ? '/kanshan/sway.gif'
    : '/kanshan/idle.gif';

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = planText.trim();
    if (!clean || isSubmitting) return;
    onSubmitPlan(clean);
  };

  const handleAdoptRemediation = () => {
    const adoptText =
      verdict?.adoptablePlanText ||
      reefNode.lastChallenge?.adoptablePlanText ||
      quickOptions[1]?.planText ||
      '';
    if (!adoptText || isSubmitting) return;
    setPlanText(adoptText);
    setActiveOptionId(null);
    onSubmitPlan(adoptText);
  };

  return (
    <section
      aria-label="暗礁排雷对决面板"
      data-testid="reef-challenge-panel"
      className={`pointer-events-auto absolute bottom-3.5 left-1/2 z-40 w-[calc(100%-24px)] max-w-[780px] -translate-x-1/2 overflow-hidden rounded-[12px] border transition-colors ${
        isDark
          ? 'border-white/[0.14] bg-[#161922] text-[#F8FAFC] shadow-[0_24px_60px_rgba(0,0,0,0.65)]'
          : 'border-[#E2E8F0] bg-[#FFFFFF] text-[#0F172A] shadow-wk-panel'
      }`}
    >
      {/* Clean 3px Left Semantic Bar */}
      <div
        className={`absolute bottom-0 left-0 top-0 w-[3px] ${
          isResolved ? 'bg-[#047857]' : 'bg-[#B91C1C]'
        }`}
        aria-hidden="true"
      />

      <div className="space-y-3 py-3.5 pl-5 pr-4">
        {/* Header Row */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <img
              src={kanshanGif}
              alt="刘看山排雷裁决官"
              className={`h-9 w-9 shrink-0 rounded-[8px] border object-contain p-0.5 ${
                isDark
                  ? 'border-white/[0.12] bg-white/[0.04]'
                  : 'border-[#E4E4E7] bg-[#F8FAFC]'
              }`}
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  className={`inline-flex items-center gap-1 rounded-[5px] border px-1.5 py-0.5 font-mono text-[10.5px] font-medium tabular-nums ${
                    isResolved
                      ? isDark
                        ? 'border-[#047857]/45 bg-[#047857]/20 text-[#6EE7B7]'
                        : 'border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46]'
                      : isDark
                      ? 'border-[#B91C1C]/45 bg-[#B91C1C]/20 text-[#FCA5A5]'
                      : 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]'
                  }`}
                >
                  {isResolved ? (
                    <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                  ) : (
                    <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                  )}
                  <span>
                    暗礁排雷 · 第 {stageIndex + 1}/{totalStages} 关
                  </span>
                </span>
                {isResolved && (
                  <span
                    className={`rounded-[5px] px-1.5 py-0.5 text-[10.5px] font-semibold ${
                      isDark
                        ? 'bg-[#047857]/20 text-[#6EE7B7]'
                        : 'bg-[#ECFDF5] text-[#065F46]'
                    }`}
                  >
                    已排雷
                  </span>
                )}
                {isVulnerable && !isResolved && (
                  <span
                    className={`rounded-[5px] px-1.5 py-0.5 text-[10.5px] font-semibold ${
                      isDark
                        ? 'bg-[#B91C1C]/20 text-[#FCA5A5]'
                        : 'bg-[#FEF2F2] text-[#991B1B]'
                    }`}
                  >
                    仍有硬伤
                  </span>
                )}
              </div>
              <h3 className="mt-0.5 truncate text-[14px] font-bold leading-snug">
                {reefNode.title}
              </h3>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {totalStages > 1 && (
              <>
                <button
                  type="button"
                  onClick={onPrevReef}
                  disabled={isSubmitting}
                  title="上一张暗礁卡"
                  aria-label="上一张暗礁卡"
                  className={`flex h-7 w-7 cursor-pointer items-center justify-center rounded-[7px] border transition-colors disabled:opacity-40 ${
                    isDark
                      ? 'border-white/[0.12] bg-white/[0.04] text-[#CBD5E1] hover:border-white/30 hover:text-white'
                      : 'border-[#E4E4E7] bg-[#F8FAFC] text-[#475569] hover:border-[#18181B] hover:bg-white hover:text-[#0F172A]'
                  }`}
                >
                  <ChevronLeft className="pointer-events-none h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={onNextReef}
                  disabled={isSubmitting}
                  title="下一张暗礁卡"
                  aria-label="下一张暗礁卡"
                  className={`flex h-7 w-7 cursor-pointer items-center justify-center rounded-[7px] border transition-colors disabled:opacity-40 ${
                    isDark
                      ? 'border-white/[0.12] bg-white/[0.04] text-[#CBD5E1] hover:border-white/30 hover:text-white'
                      : 'border-[#E4E4E7] bg-[#F8FAFC] text-[#475569] hover:border-[#18181B] hover:bg-white hover:text-[#0F172A]'
                  }`}
                >
                  <ChevronRight className="pointer-events-none h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onExit}
              title="退出排雷闯关 (Esc)"
              className={`inline-flex h-7 cursor-pointer items-center gap-1 rounded-[7px] border px-2 text-[11.5px] font-medium transition-colors ${
                isDark
                  ? 'border-white/[0.12] bg-white/[0.04] text-[#94A3B8] hover:border-white/30 hover:text-white'
                  : 'border-[#E4E4E7] bg-[#F8FAFC] text-[#64748B] hover:border-[#18181B] hover:bg-white hover:text-[#0F172A]'
              }`}
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">退出</span>
            </button>
          </div>
        </div>

        {/* Anchored Real Zhihu Crash Quote */}
        {primaryCitation && (
          <div
            className={`rounded-[8px] border px-3 py-2 text-[12.5px] ${
              isDark
                ? 'border-white/[0.08] bg-white/[0.03] text-[#CBD5E1]'
                : 'border-[#E4E4E7] bg-[#F8FAFC] text-[#334155]'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="flex flex-wrap items-center gap-1.5">
                <Quote className="h-3 w-3 text-[#64748B]" aria-hidden="true" />
                <span
                  className={`font-semibold ${
                    isDark ? 'text-[#FCA5A5]' : 'text-[#991B1B]'
                  }`}
                >
                  知乎真实翻车原话
                </span>
                {authorBadge && (
                  <span
                    className={`inline-flex items-center gap-1 font-mono text-[10.5px] tabular-nums ${
                      isDark ? 'text-[#94A3B8]' : 'text-[#64748B]'
                    }`}
                  >
                    {authorBadge.isVerifiedOrg && (
                      <BadgeCheck
                        className={`h-3 w-3 ${isDark ? 'text-[#93C5FD]' : 'text-[#1D4ED8]'}`}
                        aria-hidden="true"
                      />
                    )}
                    <span>{authorBadge.primaryText}</span>
                    {authorBadge.secondaryTag && (
                      <span>· {authorBadge.secondaryTag}</span>
                    )}
                  </span>
                )}
              </div>
              <a
                href={primaryCitation.url}
                target="_blank"
                rel="noreferrer"
                className={`inline-flex items-center gap-1 text-[11px] font-medium hover:underline ${
                  isDark ? 'text-[#93C5FD]' : 'text-[#1D4ED8]'
                }`}
              >
                <span>核对原帖</span>
                <ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
              </a>
            </div>
            <p className="mt-1 line-clamp-2 leading-[1.6]">「{primaryCitation.quote}」</p>
          </div>
        )}

        {/* Verdict Banner: VULNERABLE (Pale Warm Tint + 3px Crimson Bar) */}
        {verdict && verdict.verdict === 'vulnerable' && (
          <div
            data-testid="challenge-verdict-vulnerable"
            className={`space-y-2 rounded-r-[8px] border-l-[3px] border-[#B91C1C] p-3 ${
              isDark
                ? 'bg-[#B91C1C]/15 text-[#FECACA]'
                : 'bg-[#FEF2F2] text-[#7F1D1D]'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1.5 text-[12.5px] font-bold">
                <AlertTriangle className="h-4 w-4 shrink-0 text-[#B91C1C]" aria-hidden="true" />
                <span>{verdict.headline}</span>
              </div>
              <span
                className={`rounded-[5px] border px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${
                  isDark
                    ? 'border-[#B91C1C]/45 bg-[#B91C1C]/20 text-[#FCA5A5]'
                    : 'border-[#FECACA] bg-white text-[#991B1B]'
                }`}
              >
                抗礁评分 {verdict.score}/100 · 未通过
              </span>
            </div>

            <p
              className={`text-[12px] leading-[1.6] ${
                isDark ? 'text-[#E2E8F0]' : 'text-[#334155]'
              }`}
            >
              {verdict.reasoning}
            </p>

            {verdict.flawPoint && (
              <div className="text-[11.5px] font-semibold">
                致命硬伤：{verdict.flawPoint}
              </div>
            )}

            {verdict.remediationNode && (
              <div
                className={`flex flex-wrap items-center justify-between gap-2 rounded-[8px] border px-3 py-2 ${
                  isDark
                    ? 'border-white/[0.12] bg-[#161922] text-[#E2E8F0]'
                    : 'border-[#E2E8F0] bg-[#FFFFFF] text-[#0F172A]'
                }`}
              >
                <span className="inline-flex items-center gap-1.5 text-[11.5px] font-medium">
                  <Shield
                    className={`h-3.5 w-3.5 shrink-0 ${
                      isDark ? 'text-[#93C5FD]' : 'text-[#1D4ED8]'
                    }`}
                    aria-hidden="true"
                  />
                  <span>
                    已在右侧长出补救护栏卡：<strong>{verdict.remediationNode.title}</strong>
                  </span>
                </span>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={handleAdoptRemediation}
                  data-testid="adopt-remediation-btn"
                  className={`inline-flex h-7 cursor-pointer items-center gap-1 rounded-[7px] px-3 text-[11.5px] font-semibold transition-colors disabled:opacity-50 ${
                    isDark
                      ? 'bg-[#FFFFFF] text-[#0F1117] hover:bg-[#E2E8F0]'
                      : 'bg-[#18181B] text-[#FFFFFF] hover:bg-[#27272A]'
                  }`}
                >
                  {isSubmitting ? (
                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                  ) : (
                    <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  )}
                  <span>{isSubmitting ? '重闯裁决中…' : '采纳护栏再闯一次'}</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* Verdict Banner: RESOLVED (Pale Emerald + 3px Forest Green Bar) */}
        {isResolved && (
          <div
            data-testid="challenge-verdict-resolved"
            className={`space-y-2 rounded-r-[8px] border-l-[3px] border-[#047857] p-3 ${
              isDark
                ? 'bg-[#047857]/15 text-[#D1FAE5]'
                : 'bg-[#ECFDF5] text-[#065F46]'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1.5 text-[12.5px] font-bold">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-[#047857]" aria-hidden="true" />
                <span>
                  {verdict?.headline ||
                    reefNode.lastChallenge?.headline ||
                    '排雷成功！已将个人护栏写入画布卡片'}
                </span>
              </div>
              <span
                className={`rounded-[5px] border px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${
                  isDark
                    ? 'border-[#047857]/50 bg-[#047857]/25 text-[#6EE7B7]'
                    : 'border-[#A7F3D0] bg-white text-[#065F46]'
                }`}
              >
                抗礁评分 {verdict?.score ?? reefNode.lastChallenge?.score ?? 88}/100 · 已排雷
              </span>
            </div>

            <div
              className={`rounded-[6px] border px-2.5 py-1.5 text-[12px] font-medium ${
                isDark
                  ? 'border-[#047857]/35 bg-[#161922]/70 text-[#D1FAE5]'
                  : 'border-[#A7F3D0] bg-white text-[#065F46]'
              }`}
            >
              已写入你的破局护栏：{reefNode.userGuardrail || verdict?.guardrailSummary}
            </div>

            {(verdict?.reasoning || reefNode.lastChallenge?.reasoning) && (
              <p
                className={`text-[12px] leading-[1.55] ${
                  isDark ? 'text-[#CBD5E1]' : 'text-[#334155]'
                }`}
              >
                {verdict?.reasoning || reefNode.lastChallenge?.reasoning}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              <span className={`text-[11.5px] ${isDark ? 'text-[#94A3B8]' : 'text-[#64748B]'}`}>
                {autoAdvancePending && hasNextUnresolved
                  ? '即将自动推镜前往下一张暗礁卡…'
                  : hasNextUnresolved
                  ? '还有未化解暗礁，继续下一关。'
                  : '所有命中暗礁已全部化解，作战图已成型。'}
              </span>
              {hasNextUnresolved ? (
                <button
                  type="button"
                  onClick={onNextReef}
                  className={`inline-flex h-8 cursor-pointer items-center gap-1 rounded-[7px] px-3 text-[12px] font-semibold transition-colors ${
                    isDark
                      ? 'bg-[#FFFFFF] text-[#0F1117] hover:bg-[#E2E8F0]'
                      : 'bg-[#18181B] text-[#FFFFFF] hover:bg-[#27272A]'
                  }`}
                >
                  <span>下一关暗礁</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onExit}
                  className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-[7px] bg-[#047857] px-3 text-[12px] font-semibold text-white transition-colors hover:bg-[#065F46]"
                >
                  <span>查看抗礁全景图</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        )}

        {/* Strategy Input & 2 Real-World Quick-Fill Chips */}
        {!isResolved && (
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-1 text-[12px]">
              <span className="font-semibold">
                面对这个真实暗礁，你的应对方案是什么？
              </span>
              <span className={`text-[11px] ${isDark ? 'text-[#94A3B8]' : 'text-[#64748B]'}`}>
                点击常见思路一键填入，或写下你自己的硬核打法
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {quickOptions.map((opt, idx) => {
                const selected = activeOptionId === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={isSubmitting}
                    data-testid={`challenge-quick-opt-${idx}`}
                    onClick={() => {
                      setPlanText(opt.planText);
                      setActiveOptionId(opt.id);
                      textareaRef.current?.focus();
                    }}
                    className={`flex cursor-pointer items-start gap-2 rounded-[8px] border px-3 py-2 text-left text-[12px] transition-colors disabled:opacity-50 ${
                      selected
                        ? isDark
                          ? 'border-[#F8FAFC] bg-white/[0.10] text-[#F8FAFC]'
                          : 'border-[#18181B] bg-[#FFFFFF] text-[#0F172A]'
                        : isDark
                        ? 'border-white/[0.10] bg-white/[0.03] text-[#CBD5E1] hover:border-white/30 hover:text-white'
                        : 'border-[#E4E4E7] bg-[#F8FAFC] text-[#334155] hover:border-[#94A3B8] hover:bg-[#FFFFFF] hover:text-[#0F172A]'
                    }`}
                  >
                    <span
                      className={`mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded font-mono text-[10px] font-semibold tabular-nums ${
                        selected
                          ? isDark
                            ? 'bg-white text-[#0F1117]'
                            : 'bg-[#18181B] text-white'
                          : isDark
                          ? 'bg-white/[0.10] text-[#CBD5E1]'
                          : 'bg-[#E2E8F0] text-[#334155]'
                      }`}
                    >
                      {idx + 1}
                    </span>
                    <span className="line-clamp-2 font-medium leading-snug">
                      {opt.label}
                    </span>
                  </button>
                );
              })}
            </div>

            <form
              onSubmit={handleSubmit}
              className="flex flex-col gap-2 sm:flex-row sm:items-end"
            >
              <textarea
                ref={textareaRef}
                rows={2}
                value={planText}
                onChange={(e) => {
                  setPlanText(e.target.value);
                  setActiveOptionId(null);
                }}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                    e.preventDefault();
                    if (planText.trim() && !isSubmitting) {
                      onSubmitPlan(planText.trim());
                    }
                  }
                }}
                data-testid="challenge-plan-input"
                placeholder="写下你的应对策略（包含具体上限、隔离审批或止损线，Ctrl+Enter 提交）…"
                className={`min-w-0 flex-1 resize-none rounded-[8px] border px-3 py-2 text-[12.5px] leading-[1.55] transition-colors focus:outline-none ${
                  isDark
                    ? 'border-white/[0.12] bg-[#0F1117] text-[#F8FAFC] placeholder:text-[#64748B] focus:border-white/35'
                    : 'border-[#E4E4E7] bg-[#FFFFFF] text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#18181B]'
                }`}
              />
              <button
                type="submit"
                disabled={isSubmitting || planText.trim().length < 4}
                data-testid="challenge-submit-btn"
                className={`inline-flex h-[56px] shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-[8px] px-4 text-[12.5px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                  isDark
                    ? 'bg-[#FFFFFF] text-[#0F1117] hover:bg-[#E2E8F0]'
                    : 'bg-[#18181B] text-[#FFFFFF] hover:bg-[#27272A]'
                }`}
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>裁决中…</span>
                  </>
                ) : (
                  <>
                    <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                    <span>{isVulnerable ? '重新接受拷问' : '提交排雷检验'}</span>
                  </>
                )}
              </button>
            </form>

            {errorMsg && (
              <p className="text-[11.5px] font-medium text-[#B91C1C]">{errorMsg}</p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
