'use client';

import React, { memo } from 'react';
import {
  Handle,
  Position,
  useStore,
  type Node,
  type NodeProps,
  type ReactFlowState,
} from '@xyflow/react';
import {
  AlertTriangle,
  ArrowRight,
  BadgeCheck,
  CheckCircle2,
  Compass,
  Database,
  FileText,
  Flame,
  Globe,
  Loader2,
  PenLine,
  Shield,
  ShieldCheck,
  Sparkles,
  Target,
  UserCheck,
  X,
} from 'lucide-react';
import { formatAuthorMicroBadge } from '@/lib/flow-engine/citation-display';
import type {
  FlowNodeKind,
  FlowNodeRecord,
  FlowQueryMode,
} from '@/lib/flow-engine/types';

export type CardVisualState = 'active' | 'neutral' | 'dimmed';

export interface SemanticCardNodeData extends Record<string, unknown> {
  record: FlowNodeRecord;
  queryMode?: FlowQueryMode;
  visualState: CardVisualState;
  conditionStatus: 'matched' | 'mismatched' | 'none';
  isSelected: boolean;
  isExpanding: boolean;
  isChallengeTarget?: boolean;
  isStrongDim?: boolean;
  theme: 'dark' | 'light';
  onSelect: (nodeId: string) => void;
  onQuickExpand: (nodeId: string) => void;
  onStartChallenge?: (nodeId: string) => void;
  onDelete?: (nodeId: string) => void;
}

export type SemanticFlowNode = Node<SemanticCardNodeData, 'semanticCard'>;

// Selector returns a single boolean so cards ONLY re-render when crossing the semantic LOD threshold
const selectIsCompactLod = (state: ReactFlowState): boolean =>
  state.transform[2] < 0.5;

const RESEARCH_KIND_LABELS: Record<FlowNodeKind, string> = {
  root: '查证主题',
  path: '事实线索',
  reef: '易混提示',
  bypass: '补充视角',
  web_fact: '核查证据',
  note: '手写备忘',
};

const KIND_META: Record<
  FlowNodeKind,
  {
    label: string;
    barColor: string;
    pillLight: string;
    pillDark: string;
    icon: React.ReactNode;
  }
> = {
  root: {
    label: '主问题',
    barColor: 'bg-[#18181B]',
    pillLight: 'bg-[#F4F4F5] text-[#18181B] border-[#E4E4E7]',
    pillDark: 'bg-white/[0.08] text-[#F8FAFC] border-white/[0.14]',
    icon: <Target className="h-3 w-3" aria-hidden="true" />,
  },
  path: {
    label: '顺风方案',
    barColor: 'bg-[#047857]',
    pillLight: 'bg-[#ECFDF5] text-[#065F46] border-[#A7F3D0]',
    pillDark: 'bg-[#047857]/20 text-[#6EE7B7] border-[#047857]/40',
    icon: <Compass className="h-3 w-3" aria-hidden="true" />,
  },
  reef: {
    label: '高频暗礁',
    barColor: 'bg-[#B91C1C]',
    pillLight: 'bg-[#FEF2F2] text-[#991B1B] border-[#FECACA]',
    pillDark: 'bg-[#B91C1C]/20 text-[#FCA5A5] border-[#B91C1C]/40',
    icon: <AlertTriangle className="h-3 w-3" aria-hidden="true" />,
  },
  bypass: {
    label: '破局洞察',
    barColor: 'bg-[#047857]',
    pillLight: 'bg-[#ECFDF5] text-[#065F46] border-[#A7F3D0]',
    pillDark: 'bg-[#047857]/20 text-[#6EE7B7] border-[#047857]/40',
    icon: <Sparkles className="h-3 w-3" aria-hidden="true" />,
  },
  web_fact: {
    label: '实时证据',
    barColor: 'bg-[#1D4ED8]',
    pillLight: 'bg-[#EFF6FF] text-[#1E40AF] border-[#BFDBFE]',
    pillDark: 'bg-[#1D4ED8]/20 text-[#93C5FD] border-[#1D4ED8]/40',
    icon: <Globe className="h-3 w-3" aria-hidden="true" />,
  },
  note: {
    label: '手写备忘',
    barColor: 'bg-[#D97706]',
    pillLight: 'bg-[#FFFBEB] text-[#92400E] border-[#FDE68A]',
    pillDark: 'bg-[#D97706]/20 text-[#FCD34D] border-[#D97706]/40',
    icon: <PenLine className="h-3 w-3" aria-hidden="true" />,
  },
};

function SemanticCardNodeBase({ data, selected }: NodeProps<SemanticFlowNode>) {
  const {
    record,
    queryMode = 'decision',
    visualState,
    conditionStatus,
    isSelected,
    isExpanding,
    isChallengeTarget,
    isStrongDim,
    theme,
    onSelect,
    onQuickExpand,
    onStartChallenge,
    onDelete,
  } = data;

  const isZoomedOutLod = useStore(selectIsCompactLod);
  const isDark = theme === 'dark';
  const isResearchMode = queryMode === 'research';
  const isRoot = record.kind === 'root';
  const isResolvedReef = record.kind === 'reef' && record.reefStatus === 'resolved';
  const isVulnerableReef = record.kind === 'reef' && record.reefStatus === 'vulnerable';
  const isRemediation = Boolean(record.isRemediationCard);
  const isFocused = isSelected || Boolean(selected) || Boolean(isChallengeTarget);

  // Semantic Zoom LOD: when very zoomed out (< 0.50) and not actively focused,
  // elevate title clarity and hide verbose summary & secondary action buttons
  const compactOverview = isZoomedOutLod && !isFocused && !isResolvedReef;

  const baseMeta = KIND_META[record.kind];
  const meta = isResolvedReef
    ? {
        label: '已排雷',
        barColor: 'bg-[#047857]',
        pillLight: 'bg-[#ECFDF5] text-[#065F46] border-[#A7F3D0]',
        pillDark: 'bg-[#047857]/25 text-[#6EE7B7] border-[#047857]/50',
        icon: <ShieldCheck className="h-3 w-3" aria-hidden="true" />,
      }
    : isRemediation
    ? {
        label: '补救护栏',
        barColor: 'bg-[#1D4ED8]',
        pillLight: 'bg-[#EFF6FF] text-[#1E40AF] border-[#BFDBFE]',
        pillDark: 'bg-[#1D4ED8]/25 text-[#93C5FD] border-[#1D4ED8]/50',
        icon: <Shield className="h-3 w-3" aria-hidden="true" />,
      }
    : isResearchMode
    ? {
        ...baseMeta,
        label: RESEARCH_KIND_LABELS[record.kind],
      }
    : baseMeta;

  const authorBadge = formatAuthorMicroBadge(record.citations);
  const hasKbRagCitation = record.citations.some((c) =>
    c.sourceKindLabel.includes('知识库')
  );

  const opacityClass =
    visualState === 'dimmed'
      ? isStrongDim
        ? 'opacity-45 hover:opacity-90'
        : 'opacity-[0.78] hover:opacity-100'
      : 'opacity-100';

  const surfaceClass = isDark
    ? 'bg-[#181B22] text-[#F8FAFC]'
    : 'bg-[#FFFFFF] text-[#0F172A]';

  const borderAndShadowClass = isFocused
    ? isDark
      ? 'border-[1.5px] border-[#F8FAFC] shadow-wk-selected-dark'
      : 'border-[1.5px] border-[#18181B] shadow-wk-selected'
    : visualState === 'active'
    ? isDark
      ? 'border border-white/30 shadow-[0_6px_22px_rgba(0,0,0,0.45)]'
      : 'border border-[#94A3B8] shadow-wk-card-hover'
    : isDark
    ? 'border border-white/[0.10] shadow-[0_4px_16px_rgba(0,0,0,0.35)] hover:border-white/25'
    : 'border border-[#E4E4E7] shadow-wk-card hover:border-[#CBD5E1] hover:shadow-wk-card-hover';

  return (
    <div
      data-node-id={record.id}
      data-node-kind={record.kind}
      data-reef-status={record.reefStatus ?? 'none'}
      data-lod={compactOverview ? 'compact' : 'full'}
      className={`group relative w-[368px] cursor-pointer overflow-hidden rounded-[10px] transition-[opacity,border-color,box-shadow,background-color] duration-200 ${surfaceClass} ${borderAndShadowClass} ${opacityClass} ${
        isResolvedReef ? 'kf-reef-resolved' : ''
      } ${isChallengeTarget && !isResolvedReef ? 'kf-spotlight-reef' : ''} ${
        isRemediation || record.depth >= 1 ? 'kf-card-spawn' : ''
      }`}
    >
      {/* Restrained 3px Left Semantic Accent Bar */}
      <div
        className={`absolute bottom-0 left-0 top-0 w-[3px] ${meta.barColor}`}
        aria-hidden="true"
      />

      {!isRoot && (
        <Handle
          type="target"
          position={Position.Left}
          className={`!h-2 !w-2 !border-[1.5px] ${
            isFocused
              ? isDark
                ? '!border-[#181B22] !bg-[#F8FAFC]'
                : '!border-white !bg-[#18181B]'
              : isDark
              ? '!border-[#181B22] !bg-[#64748B]'
              : '!border-white !bg-[#94A3B8]'
          }`}
        />
      )}

      <div className="space-y-2 py-3.5 pl-[18px] pr-4">
        {/* Top Row: Category Capsule + Status Pills */}
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <span
            className={`inline-flex items-center gap-1 rounded-[5px] border px-2 py-0.5 text-[11px] font-medium ${
              isDark ? meta.pillDark : meta.pillLight
            }`}
          >
            {meta.icon}
            <span>{meta.label}</span>
          </span>

          <div className="flex items-center gap-1.5">
            {isVulnerableReef && (
              <span
                className={`rounded-[5px] border px-1.5 py-0.5 text-[10.5px] font-medium ${
                  isDark
                    ? 'border-[#B91C1C]/45 bg-[#B91C1C]/20 text-[#FCA5A5]'
                    : 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]'
                }`}
              >
                待补漏洞
              </span>
            )}
            {conditionStatus === 'matched' && (
              <span
                className={`inline-flex items-center gap-0.5 rounded-[5px] border px-1.5 py-0.5 text-[10.5px] font-medium ${
                  isDark
                    ? 'border-[#047857]/45 bg-[#047857]/20 text-[#6EE7B7]'
                    : 'border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46]'
                }`}
              >
                <CheckCircle2 className="h-2.5 w-2.5" aria-hidden="true" />
                <span>命中条件</span>
              </span>
            )}
            {conditionStatus === 'mismatched' && (
              <span
                className={`rounded-[5px] border px-1.5 py-0.5 text-[10.5px] font-medium ${
                  isDark
                    ? 'border-white/[0.10] bg-white/[0.04] text-[#94A3B8]'
                    : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#64748B]'
                }`}
              >
                前提不符
              </span>
            )}
            {hasKbRagCitation && (
              <span
                data-testid="card-kb-rag-pill"
                className={`inline-flex items-center gap-0.5 rounded-[5px] border px-1.5 py-0.5 text-[10.5px] font-medium ${
                  isDark
                    ? 'border-[#6366F1]/45 bg-[#6366F1]/20 text-[#C7D2FE]'
                    : 'border-[#C7D2FE] bg-[#EEF2FF] text-[#4338CA]'
                }`}
              >
                <Database className="h-2.5 w-2.5" aria-hidden="true" />
                <span>知识库 RAG</span>
              </span>
            )}
            {record.peerNoteStatus === 'confirmed' && (
              <span
                className={`inline-flex items-center gap-0.5 rounded-[5px] border px-1.5 py-0.5 text-[10.5px] font-medium ${
                  isDark
                    ? 'border-[#1D4ED8]/45 bg-[#1D4ED8]/20 text-[#93C5FD]'
                    : 'border-[#BFDBFE] bg-[#EFF6FF] text-[#1E40AF]'
                }`}
              >
                <UserCheck className="h-2.5 w-2.5" aria-hidden="true" />
                <span>真人补注</span>
              </span>
            )}
            {!isRoot && onDelete && (
              <button
                type="button"
                data-testid={`delete-node-${record.id}`}
                aria-label="删除卡片"
                title="删除此卡片（快捷键 Delete）"
                onClick={(e) => {
                  e.stopPropagation();
                  onDelete(record.id);
                }}
                className={`nodrag nopan flex h-5 w-5 cursor-pointer items-center justify-center rounded-[5px] transition-all ${
                  isFocused
                    ? 'opacity-90'
                    : 'opacity-0 group-hover:opacity-100 focus:opacity-100'
                } ${
                  isDark
                    ? 'text-[#94A3B8] hover:bg-white/[0.12] hover:text-[#FCA5A5]'
                    : 'text-[#94A3B8] hover:bg-[#FEF2F2] hover:text-[#B91C1C]'
                }`}
              >
                <X className="pointer-events-none h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {/* Title: scales slightly larger in compact overview LOD for effortless scanning */}
        <h3
          className={`line-clamp-2 font-bold tracking-[-0.01em] ${
            compactOverview
              ? 'text-[16.5px] leading-[1.35]'
              : 'text-[15px] leading-[1.38]'
          } ${isDark ? 'text-[#F8FAFC]' : 'text-[#0F172A]'}`}
        >
          {record.title}
        </h3>

        {/* Body Summary: 3 lines for concrete numbers/thresholds directly on canvas (hidden in compact LOD) */}
        {!compactOverview && (
          <p
            className={`line-clamp-3 text-[12.5px] leading-[1.54] ${
              isDark ? 'text-[#CBD5E1]' : 'text-[#334155]'
            }`}
          >
            {record.summary}
          </p>
        )}

        {/* Resolved Personal Guardrail Strip (always shown when a reef has been conquered) */}
        {isResolvedReef && record.userGuardrail && (
          <div
            data-testid={`card-guardrail-${record.id}`}
            className={`rounded-[7px] border-l-[3px] border-[#047857] px-2.5 py-1.5 text-[12px] leading-[1.5] ${
              isDark
                ? 'bg-[#047857]/15 text-[#D1FAE5]'
                : 'bg-[#ECFDF5] text-[#065F46]'
            }`}
          >
            <span className="font-semibold">你的破局护栏：</span>
            <span className="line-clamp-2">{record.userGuardrail}</span>
          </div>
        )}

        {/* Single-Row Unified Footer: Author Micro-Badge (Left) + Compact Actions (Right) */}
        <div
          className={`flex items-center justify-between gap-2 border-t pt-2.5 ${
            isDark ? 'border-white/[0.08]' : 'border-[#F1F5F9]'
          }`}
        >
          {/* Real Zhihu Author & Vote Micro-Badge */}
          {authorBadge ? (
            <div
              data-testid={`author-badge-${record.id}`}
              className="flex min-w-0 items-center gap-1.5 text-[11px]"
            >
              <span
                className={`inline-flex max-w-[132px] items-center gap-1 truncate rounded-[5px] border px-1.5 py-0.5 font-medium ${
                  isDark
                    ? 'border-white/[0.10] bg-white/[0.04] text-[#CBD5E1]'
                    : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#334155]'
                }`}
                title={`${authorBadge.primaryText}${
                  authorBadge.secondaryTag ? ` · ${authorBadge.secondaryTag}` : ''
                }`}
              >
                {authorBadge.isVerifiedOrg && (
                  <BadgeCheck
                    className={`h-3 w-3 shrink-0 ${
                      isDark ? 'text-[#93C5FD]' : 'text-[#1D4ED8]'
                    }`}
                    aria-hidden="true"
                  />
                )}
                <span className="truncate">{authorBadge.primaryText}</span>
              </span>

              {authorBadge.secondaryTag && (
                <span
                  className={`inline-flex shrink-0 items-center gap-0.5 font-mono text-[10.5px] tabular-nums ${
                    authorBadge.isLowVoteGem
                      ? isDark
                        ? 'text-[#FCD34D]'
                        : 'text-[#92400E]'
                      : isDark
                      ? 'text-[#94A3B8]'
                      : 'text-[#64748B]'
                  }`}
                >
                  {authorBadge.isLowVoteGem && (
                    <Flame className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                  )}
                  <span className="max-w-[74px] truncate">{authorBadge.secondaryTag}</span>
                </span>
              )}
            </div>
          ) : record.isUserNote || record.kind === 'note' ? (
            <span
              className={`inline-flex items-center gap-1 rounded-[5px] border px-1.5 py-0.5 text-[11px] font-medium ${
                isDark
                  ? 'border-white/[0.10] bg-white/[0.04] text-[#CBD5E1]'
                  : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#475569]'
              }`}
            >
              <PenLine className="h-2.5 w-2.5" aria-hidden="true" />
              <span>手写备忘</span>
            </span>
          ) : (
            <span
              className={`font-mono text-[10.5px] ${
                isDark ? 'text-[#94A3B8]' : 'text-[#64748B]'
              }`}
            >
              时效/边界提示
            </span>
          )}

          {/* Action Buttons (compact overview hides non-essential buttons to keep card clean) */}
          {!compactOverview ? (
            <div className="nodrag nopan flex shrink-0 items-center gap-1">
              {!isResearchMode && record.kind === 'reef' && onStartChallenge && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onStartChallenge(record.id);
                  }}
                  className={`nodrag nopan inline-flex h-[26px] cursor-pointer items-center gap-1 rounded-[6px] px-2 text-[11px] font-semibold transition-colors ${
                    isResolvedReef
                      ? isDark
                        ? 'border border-[#047857]/50 bg-[#047857]/20 text-[#6EE7B7] hover:bg-[#047857]/30'
                        : 'border border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46] hover:bg-[#D1FAE5]'
                      : isDark
                      ? 'bg-[#F8FAFC] text-[#0F1117] hover:bg-[#E2E8F0]'
                      : 'bg-[#18181B] text-[#FFFFFF] hover:bg-[#27272A]'
                  }`}
                  title="拿你的方案针对此暗礁接受知乎实证排雷拷问"
                >
                  <Shield className="h-3 w-3" aria-hidden="true" />
                  <span>{isResolvedReef ? '复盘' : '排雷'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelect(record.id);
                }}
                className={`nodrag nopan inline-flex h-[26px] cursor-pointer items-center gap-1 rounded-[6px] border px-2 text-[11px] font-medium transition-colors ${
                  isDark
                    ? 'border-white/[0.12] bg-white/[0.04] text-[#CBD5E1] hover:border-white/30 hover:text-white'
                    : 'border-[#E4E4E7] bg-[#F8FAFC] text-[#334155] hover:border-[#18181B] hover:bg-white hover:text-[#0F172A]'
                }`}
                title="查看逐字核验原文与出处"
              >
                <FileText className="h-3 w-3" aria-hidden="true" />
                <span>原话</span>
              </button>

              <button
                type="button"
                disabled={isExpanding}
                onClick={(e) => {
                  e.stopPropagation();
                  onQuickExpand(record.id);
                }}
                className={`nodrag nopan inline-flex h-[26px] cursor-pointer items-center gap-1 rounded-[6px] border px-2 text-[11px] font-medium transition-colors disabled:opacity-50 ${
                  isDark
                    ? 'border-white/[0.12] bg-white/[0.06] text-[#F8FAFC] hover:border-white/30 hover:bg-white/[0.12]'
                    : 'border-[#E4E4E7] bg-white text-[#0F172A] hover:border-[#18181B] hover:bg-[#F8FAFC]'
                }`}
                title="顺着这张卡片实时调知乎/全网长出下一层卡片"
              >
                {isExpanding ? (
                  <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                ) : (
                  <ArrowRight className="h-3 w-3" aria-hidden="true" />
                )}
                <span>{isExpanding ? '生长' : '深挖'}</span>
              </button>
            </div>
          ) : (
            <span
              className={`shrink-0 font-mono text-[10.5px] tabular-nums ${
                isDark ? 'text-[#94A3B8]' : 'text-[#64748B]'
              }`}
            >
              {record.citations.length} 出处
            </span>
          )}
        </div>
      </div>

      {/* Right outgoing handle */}
      <Handle
        type="source"
        position={Position.Right}
        className={`!h-2 !w-2 !border-[1.5px] ${
          isFocused
            ? isDark
              ? '!border-[#181B22] !bg-[#F8FAFC]'
              : '!border-white !bg-[#18181B]'
            : isDark
            ? '!border-[#181B22] !bg-[#64748B]'
            : '!border-white !bg-[#94A3B8]'
        }`}
      />
    </div>
  );
}

export const SemanticCardNode = memo(SemanticCardNodeBase);
