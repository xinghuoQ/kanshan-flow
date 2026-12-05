'use client';

import React, { memo } from 'react';
import {
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  type Edge,
  type EdgeProps,
} from '@xyflow/react';
import type { FlowEdgeKind } from '@/lib/flow-engine/types';
import type { CardVisualState } from './SemanticCardNode';

export interface LabeledFlowEdgeData extends Record<string, unknown> {
  label: string;
  edgeKind: FlowEdgeKind;
  visualState: CardVisualState;
  isResolvedReefEdge?: boolean;
  theme: 'dark' | 'light';
}

export type SemanticFlowEdge = Edge<LabeledFlowEdgeData, 'labeledFlow'>;

// Understated dot accents for minimalist white/charcoal path labels
const EDGE_DOT_COLOR: Record<FlowEdgeKind, string> = {
  condition_path: 'bg-[#047857]',
  reef_warning: 'bg-[#B91C1C]',
  bypass_route: 'bg-[#047857]',
  drill_down: 'bg-[#18181B]',
  web_verify: 'bg-[#1D4ED8]',
};

function LabeledFlowEdgeBase({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  markerEnd,
  data,
}: EdgeProps<SemanticFlowEdge>) {
  const [edgePath, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
    curvature: 0.34,
  });

  const isResolvedReefEdge = Boolean(data?.isResolvedReefEdge);
  const edgeKind: FlowEdgeKind = isResolvedReefEdge
    ? 'condition_path'
    : data?.edgeKind ?? 'condition_path';
  const visualState = data?.visualState ?? 'neutral';
  const isDark = (data?.theme ?? 'light') === 'dark';

  const isActive = visualState === 'active';
  const isDimmed = visualState === 'dimmed';

  // Exact Linear × Figma stroke discipline: cool gray default, obsidian charcoal on active path
  const strokeColor = isDark
    ? isResolvedReefEdge
      ? '#10B981'
      : isActive
      ? '#F8FAFC'
      : '#334155'
    : isResolvedReefEdge
    ? '#047857'
    : isActive
    ? '#18181B'
    : '#CBD5E1';

  const strokeWidth = isActive || isResolvedReefEdge ? 2 : 1.5;
  const strokeOpacity = isDimmed ? 0.4 : 1;

  const dotClass = isResolvedReefEdge
    ? 'bg-[#047857]'
    : EDGE_DOT_COLOR[edgeKind];

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        markerEnd={markerEnd}
        style={{
          stroke: strokeColor,
          strokeWidth,
          strokeOpacity,
          transition: 'stroke 200ms ease, stroke-opacity 200ms ease, stroke-width 200ms ease',
        }}
      />

      {/* Minimalist Path Label Capsule: Pure White + 1px #E2E8F0 + #475569 text */}
      {data?.label && (
        <EdgeLabelRenderer>
          <div
            style={{
              position: 'absolute',
              transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
              pointerEvents: 'none',
            }}
            className={`transition-opacity duration-200 ${
              isDimmed ? 'opacity-45' : 'opacity-100'
            }`}
          >
            <span
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-medium shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors duration-200 ${
                isDark
                  ? isActive || isResolvedReefEdge
                    ? 'border-white/30 bg-[#181B22] text-[#F8FAFC]'
                    : 'border-white/[0.10] bg-[#161922] text-[#94A3B8]'
                  : isActive
                  ? 'border-[#18181B] bg-[#FFFFFF] text-[#0F172A]'
                  : isResolvedReefEdge
                  ? 'border-[#A7F3D0] bg-[#FFFFFF] text-[#065F46]'
                  : 'border-[#E2E8F0] bg-[#FFFFFF] text-[#475569]'
              }`}
            >
              <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotClass}`} />
              <span>{isResolvedReefEdge ? `✓ ${data.label}` : data.label}</span>
            </span>
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

export const LabeledFlowEdge = memo(LabeledFlowEdgeBase);
