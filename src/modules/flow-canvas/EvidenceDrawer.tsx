'use client';

import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  Check,
  ClipboardCopy,
  Database,
  ExternalLink,
  GitBranch,
  Globe,
  Loader2,
  Quote,
  Send,
  ShieldCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { formatIsoDateYmd } from '@/lib/flow-engine/entity-relevance';
import type {
  DecisionFlowGraph,
  FlowExpandIntent,
  FlowNodeKind,
  FlowNodeRecord,
} from '@/lib/flow-engine/types';

export interface EvidenceDrawerProps {
  graph: DecisionFlowGraph;
  node: FlowNodeRecord | null;
  incomingLabel: string | null;
  isExpanding: boolean;
  theme: 'dark' | 'light';
  onClose: () => void;
  onExpandNode: (
    nodeId: string,
    intent: FlowExpandIntent,
    queryHint?: string,
    customPrompt?: string,
    drillLabel?: string,
    drillAngle?: string
  ) => void;
  onStartChallenge?: (nodeId: string) => void;
  onPeerInviteCreated: (
    nodeId: string,
    info: { publicId: string; readerPath: string; respondentPath: string }
  ) => void;
}

const KIND_CATEGORY_LABEL: Record<FlowNodeKind, string> = {
  root: '主问题 · DECISION ROOT',
  path: '顺风方案 · VIABLE PATH',
  reef: '高频暗礁 · RISK REEF',
  bypass: '破局洞察 · BYPASS INSIGHT',
  web_fact: '实时证据 · LIVE EVIDENCE',
  note: '手写备忘 · USER NOTE',
};

const RESEARCH_KIND_CATEGORY_LABEL: Record<FlowNodeKind, string> = {
  root: '查证主题 · FACT RESEARCH',
  path: '事实线索 · VERIFIED FACT',
  reef: '易混提示 · DISAMBIGUATION',
  bypass: '补充视角 · EXTRA CONTEXT',
  web_fact: '核查证据 · LIVE EVIDENCE',
  note: '手写备忘 · USER NOTE',
};

export function EvidenceDrawer({
  graph,
  node,
  incomingLabel,
  isExpanding,
  theme,
  onClose,
  onExpandNode,
  onStartChallenge,
  onPeerInviteCreated,
}: EvidenceDrawerProps) {
  const [customDrill, setCustomDrill] = useState('');
  const [isCreatingInvite, setIsCreatingInvite] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [copiedReply, setCopiedReply] = useState(false);

  if (!node) return null;

  const isDark = theme === 'dark';
  const isResearchMode = graph.queryMode === 'research';
  const isResolvedReef = node.kind === 'reef' && node.reefStatus === 'resolved';

  const handleCustomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customDrill.trim() || isExpanding) return;
    onExpandNode(node.id, 'custom', undefined, customDrill.trim());
    setCustomDrill('');
  };

  const handleCreatePeerInvite = async () => {
    if (isCreatingInvite) return;
    setIsCreatingInvite(true);
    setInviteError(null);
    try {
      const primaryCitation = node.citations[0];
      const res = await fetch('/api/notes/invites', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idempotencyKey: `kf_${graph.graphId}_${node.id}`,
          questionId: graph.questionId,
          questionUrl: graph.questionUrl,
          questionTitle: graph.questionTitle,
          sourceId: primaryCitation?.sourceId ?? node.id,
          sourceKind: 'answer_summary',
          sourceKindLabel: primaryCitation?.sourceKindLabel ?? '回答摘要',
          excerptKind: 'summary_excerpt',
          sourceTitle: primaryCitation?.title ?? graph.questionTitle,
          sourceUrl: primaryCitation?.url ?? graph.questionUrl,
          anchorQuote: primaryCitation?.quote ?? node.summary,
          evidenceVersion: graph.graphId,
          sharedCondition: incomingLabel ?? '',
          missingCondition: node.title,
          followUpQuestion: `围绕「${node.title}」这个风险或分支，在你的真实亲历里，究竟在什么条件下会踩坑，或者换成什么条件就能避开？`,
          distinguishes: node.keyTakeaway,
          isPublicSampleSource: graph.isPresetShowcase,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setInviteError(data.error || '生成亲历者补注链接失败');
        return;
      }
      onPeerInviteCreated(node.id, {
        publicId: data.publicId,
        readerPath: data.readerPath,
        respondentPath: data.respondentPath,
      });
    } catch {
      setInviteError('网络异常，暂时无法创建亲历者链接');
    } finally {
      setIsCreatingInvite(false);
    }
  };

  const copyFullUrl = async (relativePath: string) => {
    const full =
      typeof window !== 'undefined'
        ? `${window.location.origin}${relativePath}`
        : relativePath;
    try {
      await navigator.clipboard.writeText(full);
      setCopiedReply(true);
      setTimeout(() => setCopiedReply(false), 2000);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const categoryText = isResolvedReef
    ? '已排雷暗礁 · RESOLVED REEF'
    : node.isRemediationCard
    ? '补救护栏 · REMEDIATION GUARDRAIL'
    : isResearchMode
    ? RESEARCH_KIND_CATEGORY_LABEL[node.kind]
    : KIND_CATEGORY_LABEL[node.kind];

  const calloutStyle = isResolvedReef
    ? isDark
      ? 'border-l-[3px] border-[#047857] bg-[#047857]/15 text-[#D1FAE5]'
      : 'border-l-[3px] border-[#047857] bg-[#ECFDF5] text-[#065F46]'
    : node.kind === 'reef'
    ? isDark
      ? 'border-l-[3px] border-[#B91C1C] bg-[#B91C1C]/15 text-[#FECACA]'
      : 'border-l-[3px] border-[#B91C1C] bg-[#FEF2F2] text-[#7F1D1D]'
    : isDark
    ? 'border-l-[3px] border-[#1D4ED8] bg-[#1D4ED8]/15 text-[#DBEAFE]'
    : 'border-l-[3px] border-[#1D4ED8] bg-[#F8FAFC] text-[#1E293B]';

  return (
    <aside
      aria-label="卡片证据与深挖面板"
      data-testid="evidence-inspector-drawer"
      className={`kf-scroll fixed bottom-0 right-0 top-[52px] z-40 flex w-full max-w-[416px] flex-col overflow-y-auto border-l transition-transform ${
        isDark
          ? 'border-white/[0.10] bg-[#161922] text-[#F8FAFC] shadow-[-12px_0_32px_rgba(0,0,0,0.45)]'
          : 'border-[#E2E8F0] bg-[#FFFFFF] text-[#0F172A] shadow-wk-drawer'
      }`}
    >
      {/* Top Header: Clean Category Tag + Bold Dark Title + Minimal Close Button */}
      <div
        className={`sticky top-0 z-10 flex items-start justify-between gap-4 border-b px-6 py-5 ${
          isDark
            ? 'border-white/[0.08] bg-[#161922]'
            : 'border-[#F1F5F9] bg-[#FFFFFF]'
        }`}
      >
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`font-mono text-[10.5px] font-medium uppercase tracking-wider ${
                isDark ? 'text-[#94A3B8]' : 'text-[#64748B]'
              }`}
            >
              {categoryText}
            </span>
            {incomingLabel && (
              <span
                className={`inline-flex items-center gap-1 rounded-[5px] border px-2 py-0.5 text-[11px] font-medium ${
                  isDark
                    ? 'border-white/[0.10] bg-white/[0.04] text-[#CBD5E1]'
                    : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#475569]'
                }`}
              >
                <GitBranch className="h-3 w-3" aria-hidden="true" />
                <span>{incomingLabel}</span>
              </span>
            )}
          </div>
          <h2
            className={`text-[17px] font-bold leading-[1.35] tracking-[-0.01em] ${
              isDark ? 'text-[#F8FAFC]' : 'text-[#0F172A]'
            }`}
          >
            {node.title}
          </h2>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="关闭证据抽屉"
          className={`relative z-20 flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-[7px] transition-colors ${
            isDark
              ? 'text-[#CBD5E1] hover:bg-white/[0.08] hover:text-[#F8FAFC]'
              : 'text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A]'
          }`}
        >
          <X className="pointer-events-none h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {/* Main Content with Generous Whitespace & Clear Sections */}
      <div className="space-y-6 px-6 py-5">
        {/* Core Summary + Risk/Key Takeaway Callout */}
        <div className="space-y-3.5">
          <p
            className={`text-[13.5px] leading-[1.65] ${
              isDark ? 'text-[#CBD5E1]' : 'text-[#334155]'
            }`}
          >
            {node.summary}
          </p>

          {/* Subtle Tinted Callout with 3px Left Accent Bar */}
          <div className={`rounded-r-[8px] px-3.5 py-2.5 text-[12.5px] leading-[1.55] ${calloutStyle}`}>
            <span className="font-semibold">
              {isResolvedReef && node.userGuardrail
                ? '我的破局护栏：'
                : node.kind === 'reef'
                ? isResearchMode
                  ? '易混淆提醒：'
                  : '核心暗礁红线：'
                : '一句话锚点：'}
            </span>
            <span>
              {isResolvedReef && node.userGuardrail
                ? node.userGuardrail
                : node.keyTakeaway}
            </span>
          </div>

          {/* Primary Charcoal CTA for Reef Challenge (Decision Mode only) */}
          {!isResearchMode && node.kind === 'reef' && onStartChallenge && (
            <button
              type="button"
              onClick={() => onStartChallenge(node.id)}
              className={`flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-[8px] px-4 text-[13px] font-semibold transition-colors ${
                isResolvedReef
                  ? isDark
                    ? 'border border-[#047857]/50 bg-[#047857]/20 text-[#D1FAE5] hover:bg-[#047857]/30'
                    : 'border border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46] hover:bg-[#D1FAE5]'
                  : isDark
                  ? 'bg-[#FFFFFF] text-[#0F1117] hover:bg-[#E2E8F0]'
                  : 'bg-[#18181B] text-[#FFFFFF] hover:bg-[#27272A]'
              }`}
            >
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              <span>
                {isResolvedReef
                  ? '复盘或重新检验此暗礁护栏'
                  : '拿我的方案排雷闯关（聚光灯拷问）'}
              </span>
            </button>
          )}
        </div>

        {/* Section 1: Live Drill-Down Suggestions */}
        <section
          className={`space-y-3 border-t pt-5 ${
            isDark ? 'border-white/[0.08]' : 'border-[#F1F5F9]'
          }`}
        >
          <div className="flex items-center justify-between">
            <h3
              className={`text-[12px] font-semibold tracking-wide ${
                isDark ? 'text-[#94A3B8]' : 'text-[#64748B]'
              }`}
            >
              继续深挖 · 实时生长下层分支
            </h3>
          </div>

          <div className="grid gap-2">
            {node.suggestedDrillPrompts.map((prompt, idx) => (
              <button
                key={`${prompt.intent}-${idx}`}
                type="button"
                data-testid={`drill-prompt-btn-${idx}`}
                disabled={isExpanding}
                onClick={() =>
                  onExpandNode(
                    node.id,
                    prompt.intent,
                    prompt.queryHint,
                    undefined,
                    prompt.label,
                    prompt.drillAngle
                  )
                }
                className={`group flex w-full cursor-pointer items-start justify-between gap-2.5 rounded-[8px] border px-3.5 py-2.5 text-left transition-all disabled:opacity-50 ${
                  isDark
                    ? 'border-white/[0.10] bg-white/[0.03] text-[#E2E8F0] hover:border-white/35 hover:bg-white/[0.07]'
                    : 'border-[#E4E4E7] bg-[#F8FAFC] text-[#0F172A] hover:border-[#18181B] hover:bg-[#FFFFFF]'
                }`}
              >
                <span className="flex min-w-0 flex-1 items-start gap-2">
                  {prompt.intent === 'realtime_web' ? (
                    <Globe
                      className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                        isDark ? 'text-[#93C5FD]' : 'text-[#1D4ED8]'
                      }`}
                      aria-hidden="true"
                    />
                  ) : (
                    <AlertTriangle
                      className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                        isDark ? 'text-[#FCA5A5]' : 'text-[#B91C1C]'
                      }`}
                      aria-hidden="true"
                    />
                  )}
                  <span className="min-w-0 flex-1 space-y-0.5">
                    <span className="block text-[12.5px] font-semibold leading-[1.4]">
                      {prompt.label}
                    </span>
                    {prompt.drillAngle && prompt.drillAngle !== prompt.label && (
                      <span
                        data-testid={`drill-angle-text-${idx}`}
                        className={`block text-[11px] font-normal leading-[1.45] ${
                          isDark ? 'text-[#94A3B8]' : 'text-[#64748B]'
                        }`}
                      >
                        查证焦点：{prompt.drillAngle}
                      </span>
                    )}
                  </span>
                </span>
                {isExpanding ? (
                  <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin text-[#64748B]" aria-hidden="true" />
                ) : (
                  <ArrowRight
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#64748B] transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-[#0F172A]"
                    aria-hidden="true"
                  />
                )}
              </button>
            ))}
          </div>

          <form onSubmit={handleCustomSubmit} className="flex gap-2 pt-1">
            <input
              type="text"
              value={customDrill}
              onChange={(e) => setCustomDrill(e.target.value)}
              placeholder="输入自定义追问，现场长出新分支…"
              className={`h-9 min-w-0 flex-1 rounded-[8px] border px-3 text-[12.5px] transition-colors focus:outline-none ${
                isDark
                  ? 'border-white/[0.12] bg-white/[0.04] text-[#F8FAFC] placeholder:text-[#64748B] focus:border-white/35'
                  : 'border-[#E4E4E7] bg-[#FFFFFF] text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#18181B]'
              }`}
            />
            <button
              type="submit"
              disabled={!customDrill.trim() || isExpanding}
              className={`inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-[8px] px-3.5 text-[12.5px] font-semibold transition-colors disabled:opacity-45 ${
                isDark
                  ? 'bg-[#FFFFFF] text-[#0F1117] hover:bg-[#E2E8F0]'
                  : 'bg-[#18181B] text-[#FFFFFF] hover:bg-[#27272A]'
              }`}
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              <span>生长</span>
            </button>
          </form>
        </section>

        {/* Section 2: Associated Evidence / Verbatim Sources */}
        <section
          className={`space-y-3 border-t pt-5 ${
            isDark ? 'border-white/[0.08]' : 'border-[#F1F5F9]'
          }`}
        >
          <div className="flex items-center justify-between">
            <h3
              className={`inline-flex items-center gap-1.5 text-[12px] font-semibold tracking-wide ${
                isDark ? 'text-[#94A3B8]' : 'text-[#64748B]'
              }`}
            >
              <ShieldCheck
                className={`h-3.5 w-3.5 ${isDark ? 'text-[#6EE7B7]' : 'text-[#047857]'}`}
                aria-hidden="true"
              />
              <span>关联证据与逐字原话（零编造核验）</span>
            </h3>
            <span
              className={`font-mono text-[11px] tabular-nums ${
                isDark ? 'text-[#94A3B8]' : 'text-[#64748B]'
              }`}
            >
              {node.citations.length} 条出处
            </span>
          </div>

          {node.citations.length === 0 ? (
            <p className={`text-[12.5px] ${isDark ? 'text-[#94A3B8]' : 'text-[#64748B]'}`}>
              此节点为综合结构引导卡，点击具体分支节点可查看逐字核验原话。
            </p>
          ) : (
            <div className="space-y-3">
              {node.citations.map((c) => {
                const pubDate = formatIsoDateYmd(c.publishedAt);
                const isKbRag = c.sourceKindLabel.includes('知识库');
                return (
                <article
                  key={`${c.sourceId}-${c.quote.slice(0, 12)}`}
                  className={`space-y-2.5 rounded-[10px] border p-3.5 ${
                    isDark
                      ? 'border-white/[0.10] bg-white/[0.03]'
                      : 'border-[#E4E4E7] bg-[#FFFFFF]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        data-testid={isKbRag ? 'citation-kb-rag-badge' : undefined}
                        className={`inline-flex items-center gap-1 rounded-[5px] border px-2 py-0.5 font-mono text-[10.5px] font-medium ${
                          isKbRag
                            ? isDark
                              ? 'border-[#6366F1]/45 bg-[#6366F1]/20 text-[#C7D2FE]'
                              : 'border-[#C7D2FE] bg-[#EEF2FF] text-[#4338CA]'
                            : isDark
                            ? 'border-white/[0.10] bg-white/[0.06] text-[#CBD5E1]'
                            : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#334155]'
                        }`}
                      >
                        {isKbRag && (
                          <Database className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                        )}
                        <span>{c.sourceKindLabel}</span>
                      </span>
                      {pubDate && (
                        <span
                          data-testid="citation-published-date"
                          className={`inline-flex items-center gap-1 rounded-[5px] border px-1.5 py-0.5 font-mono text-[10.5px] tabular-nums ${
                            isDark
                              ? 'border-white/[0.10] bg-white/[0.04] text-[#94A3B8]'
                              : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#475569]'
                          }`}
                          title={`原始发布/编辑日期：${pubDate}`}
                        >
                          <Calendar className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                          <span>{pubDate}</span>
                        </span>
                      )}
                    </div>
                    <span
                      className={`font-mono text-[11px] tabular-nums ${
                        isDark ? 'text-[#94A3B8]' : 'text-[#64748B]'
                      }`}
                    >
                      {c.authorName ? c.authorName : '回答摘要'}
                      {c.authorBadge ? ` · ${c.authorBadge}` : ''}
                      {c.voteUpCount !== null ? ` · ${c.voteUpCount} 赞` : ''}
                    </span>
                  </div>

                  <div
                    className={`text-[13px] font-semibold leading-snug ${
                      isDark ? 'text-[#F8FAFC]' : 'text-[#0F172A]'
                    }`}
                  >
                    {c.title}
                  </div>

                  <blockquote
                    className={`rounded-r-[7px] border-l-[2px] py-2 pl-3 pr-2 text-[12.5px] leading-[1.6] ${
                      isDark
                        ? 'border-white/25 bg-white/[0.03] text-[#CBD5E1]'
                        : 'border-[#CBD5E1] bg-[#F8FAFC] text-[#334155]'
                    }`}
                  >
                    <Quote
                      className="mb-1 h-3 w-3 text-[#94A3B8]"
                      aria-hidden="true"
                    />
                    「{c.quote}」
                  </blockquote>

                  <div className="flex items-center justify-between pt-0.5">
                    <span
                      className={`font-mono text-[10.5px] tabular-nums ${
                        isDark ? 'text-[#94A3B8]' : 'text-[#64748B]'
                      }`}
                    >
                      ID: {c.sourceId}
                    </span>
                    <a
                      href={c.url}
                      target="_blank"
                      rel="noreferrer"
                      className={`inline-flex items-center gap-1 text-[11.5px] font-medium hover:underline ${
                        isDark ? 'text-[#93C5FD]' : 'text-[#1D4ED8]'
                      }`}
                    >
                      <span>打开原帖核对</span>
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </a>
                  </div>
                </article>
                );
              })}
            </div>
          )}
        </section>

        {/* Section 3: Optional Lightweight Peer-Note Hook for Reef / Bypass Cards */}
        {(node.kind === 'reef' || node.kind === 'bypass') && (
          <section
            className={`space-y-2.5 rounded-[10px] border p-4 ${
              isDark
                ? 'border-white/[0.10] bg-white/[0.03]'
                : 'border-[#E4E4E7] bg-[#F8FAFC]'
            }`}
          >
            <div
              className={`flex items-center gap-1.5 text-[12.5px] font-semibold ${
                isDark ? 'text-[#F8FAFC]' : 'text-[#0F172A]'
              }`}
            >
              <UserPlus className="h-3.5 w-3.5 text-[#64748B]" aria-hidden="true" />
              <span>公开资料仍缺细节？请懂行朋友补一句</span>
            </div>
            <p
              className={`text-[12px] leading-[1.55] ${
                isDark ? 'text-[#94A3B8]' : 'text-[#64748B]'
              }`}
            >
              无需登录，生成一条带当前暗礁原句的专属链接发给亲历者；对方 1 分钟补完并确认后，可沉淀为公开补注卡。
            </p>

            {node.peerNoteRespondentPath ? (
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => void copyFullUrl(node.peerNoteRespondentPath!)}
                  className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[7px] px-3 text-[12px] font-semibold transition-colors ${
                    isDark
                      ? 'bg-[#FFFFFF] text-[#0F1117] hover:bg-[#E2E8F0]'
                      : 'bg-[#18181B] text-[#FFFFFF] hover:bg-[#27272A]'
                  }`}
                >
                  {copiedReply ? (
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <ClipboardCopy className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>{copiedReply ? '已复制亲历者回复链接' : '复制发给朋友的链接'}</span>
                </button>
                {node.peerNoteReaderPath && (
                  <a
                    href={node.peerNoteReaderPath}
                    target="_blank"
                    rel="noreferrer"
                    className={`inline-flex h-8 items-center gap-1 rounded-[7px] border px-3 text-[12px] font-medium transition-colors ${
                      isDark
                        ? 'border-white/[0.14] text-[#E2E8F0] hover:border-white/35'
                        : 'border-[#E4E4E7] bg-white text-[#334155] hover:border-[#18181B] hover:text-[#0F172A]'
                    }`}
                  >
                    <span>查看进度页</span>
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                )}
              </div>
            ) : (
              <button
                type="button"
                disabled={isCreatingInvite}
                onClick={() => void handleCreatePeerInvite()}
                className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[7px] border px-3 text-[12px] font-medium transition-colors disabled:opacity-50 ${
                  isDark
                    ? 'border-white/[0.14] bg-white/[0.06] text-[#F8FAFC] hover:border-white/35'
                    : 'border-[#E4E4E7] bg-white text-[#0F172A] hover:border-[#18181B]'
                }`}
              >
                {isCreatingInvite ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>生成给亲历者的 1 句追问链接</span>
              </button>
            )}
            {inviteError && <p className="text-[11.5px] text-[#B91C1C]">{inviteError}</p>}
          </section>
        )}
      </div>
    </aside>
  );
}
