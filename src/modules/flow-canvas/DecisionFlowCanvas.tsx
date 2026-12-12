'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Background,
  BackgroundVariant,
  MarkerType,
  MiniMap,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  SelectionMode,
  applyNodeChanges,
  useReactFlow,
  type Connection,
  type NodeChange,
} from '@xyflow/react';
import {
  AlertCircle,
  BookMarked,
  CheckCircle2,
  Database,
  Download,
  ExternalLink,
  FileText,
  Hand,
  LayoutGrid,
  Loader2,
  Maximize2,
  Minus,
  MousePointer2,
  Plus,
  ShieldCheck,
  Undo2,
  X,
} from 'lucide-react';
import { computeDecisionFlowLayout } from '@/lib/flow-engine/layout';
import {
  exportToDecisionMarkdown,
  exportToObsidianCanvas,
} from '@/lib/flow-engine/exporters';
import {
  connectNodesInGraph,
  deleteNodesFromGraph,
  insertStandaloneNode,
  prunePositionsForRemoved,
} from '@/lib/flow-engine/graph-ops';
import type {
  DecisionFlowGraph,
  ExpandFlowResponse,
  FlowExpandIntent,
  FlowNodeKind,
  FlowNodeRecord,
  FlowStreamEvent,
  NodePositionMap,
  QuickCardResponse,
  ReefChallengeResponse,
} from '@/lib/flow-engine/types';
import type { ZhihuHotItem } from '@/types/domain';
import { CommandTopBar } from './CommandTopBar';
import { ConditionSwitchBar } from './ConditionSwitchBar';
import { EvidenceDrawer } from './EvidenceDrawer';
import { GeneratingOverlay } from './GeneratingOverlay';
import { LabeledFlowEdge, type SemanticFlowEdge } from './LabeledFlowEdge';
import { QuickCreatePopover } from './QuickCreatePopover';
import { ReefChallengePanel } from './ReefChallengePanel';
import {
  SemanticCardNode,
  type CardVisualState,
  type SemanticCardNodeData,
  type SemanticFlowNode,
} from './SemanticCardNode';

const nodeTypes = {
  semanticCard: SemanticCardNode,
};

const edgeTypes = {
  labeledFlow: LabeledFlowEdge,
};

/** Asymmetric viewport padding so cards never clip behind top telemetry HUD or bottom ConditionSwitchBar. */
const SAFE_FIT_VIEW_PADDING = {
  top: '68px',
  bottom: '84px',
  left: '48px',
  right: '48px',
} as const;

const TRANSIENT_HTTP_STATUSES = new Set([429, 502, 503, 504]);

async function waitMs(ms: number, signal?: AbortSignal | null): Promise<void> {
  if (signal?.aborted) return;
  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function fetchJsonWithRetry(
  url: string,
  init?: RequestInit,
  retries = 1
): Promise<{ res: Response; data: Record<string, unknown> }> {
  let lastError: unknown = null;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const res = await fetch(url, init);
      if (
        attempt < retries &&
        !init?.signal?.aborted &&
        TRANSIENT_HTTP_STATUSES.has(res.status)
      ) {
        await waitMs(700, init?.signal);
        continue;
      }
      const data = (await res.json().catch(() => ({}))) as Record<
        string,
        unknown
      >;
      return { res, data };
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError' || init?.signal?.aborted) {
        throw err;
      }
      lastError = err;
      if (attempt < retries) {
        await waitMs(700, init?.signal);
        continue;
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Network request failed');
}

function triggerFileDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function isEditableEventTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable
  );
}

interface InnerCanvasProps {
  initialGraph: DecisionFlowGraph;
}

function DecisionFlowCanvasInner({ initialGraph }: InnerCanvasProps) {
  const reactFlow = useReactFlow<SemanticFlowNode, SemanticFlowEdge>();

  const [graph, setGraph] = useState<DecisionFlowGraph>(initialGraph);
  const [positions, setPositions] = useState<NodePositionMap>(() =>
    computeDecisionFlowLayout(initialGraph.nodes, initialGraph.edges)
  );
  const [queryInput, setQueryInput] = useState(initialGraph.topic);
  const [activePresetId, setActivePresetId] = useState<string | null>(
    initialGraph.graphId
  );

  // Condition pulse switching (0ms track shifting)
  const [activeConditionIds, setActiveConditionIds] = useState<string[]>([]);
  const [customCondition, setCustomCondition] = useState('');

  // Focus & drawer state (local-graph lineage highlighting)
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);

  // Reef Stress-Test Challenge Mode state
  const [challengeMode, setChallengeMode] = useState(false);
  const [challengeQueue, setChallengeQueue] = useState<string[]>([]);
  const [challengeIndex, setChallengeIndex] = useState(0);
  const [isChallenging, setIsChallenging] = useState(false);
  const [activeVerdict, setActiveVerdict] = useState<ReefChallengeResponse | null>(null);
  const [challengeError, setChallengeError] = useState<string | null>(null);
  const [autoAdvancePending, setAutoAdvancePending] = useState(false);
  const [showVictoryBanner, setShowVictoryBanner] = useState(false);

  // Live async states
  const [isGenerating, setIsGenerating] = useState(false);
  const [showBlockingOverlay, setShowBlockingOverlay] = useState(false);
  const [streamingStatusMsg, setStreamingStatusMsg] = useState<string | null>(null);
  const [expandingNodeId, setExpandingNodeId] = useState<string | null>(null);
  const [isSyncingKnowledge, setIsSyncingKnowledge] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Figma / Heptabase Canvas Interaction states (Select V / Hand H, Delete+Undo, Double-Click Quick Create)
  const [interactionMode, setInteractionMode] = useState<'select' | 'pan'>('select');
  const [isSpacePressed, setIsSpacePressed] = useState(false);
  const [undoSnapshot, setUndoSnapshot] = useState<{
    graph: DecisionFlowGraph;
    positions: NodePositionMap;
    deletedCount: number;
    label: string;
  } | null>(null);
  const [quickCreate, setQuickCreate] = useState<{
    screenX: number;
    screenY: number;
    flowX: number;
    flowY: number;
  } | null>(null);
  const [isCreatingQuickCard, setIsCreatingQuickCard] = useState(false);
  const [quickCreateError, setQuickCreateError] = useState<string | null>(null);

  // Precision Workbench default: crisp light gray #ECEEF2 canvas + obsidian #0F1117 top bar
  const [theme, setTheme] = useState<'dark' | 'light'>('light');
  const [hotItems, setHotItems] = useState<ZhihuHotItem[]>([]);
  const [isLoadingHot, setIsLoadingHot] = useState(false);
  const [oauthUser, setOauthUser] = useState<{
    fullname: string;
    headline: string;
  } | null>(null);
  const [oauthConfigured, setOauthConfigured] = useState(false);

  const canvasStageRef = useRef<HTMLElement | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoAdvanceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastPaneClickRef = useRef<{ time: number; x: number; y: number } | null>(null);
  const lastQuickOpenRef = useRef<number>(0);
  const rfNodesRef = useRef<SemanticFlowNode[]>([]);
  const streamAbortRef = useRef<AbortController | null>(null);

  const clearAutoAdvance = useCallback(() => {
    if (autoAdvanceTimerRef.current) {
      clearTimeout(autoAdvanceTimerRef.current);
      autoAdvanceTimerRef.current = null;
    }
    setAutoAdvancePending(false);
  }, []);

  const clearHoverTimer = useCallback(() => {
    if (hoverTimerRef.current) {
      clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
  }, []);

  const clearUndoTimer = useCallback(() => {
    if (undoTimerRef.current) {
      clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
  }, []);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMsg(null), 3600);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
      if (autoAdvanceTimerRef.current) clearTimeout(autoAdvanceTimerRef.current);
      if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
      streamAbortRef.current?.abort();
    };
  }, []);

  // Load OAuth profile cleanly on mount
  useEffect(() => {
    fetch('/api/profile/tags', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!data) return;
        setOauthConfigured(Boolean(data.envStatus?.oauthConfigured));
        if (data.signedIn && data.user) {
          setOauthUser({
            fullname: data.user.fullname,
            headline: data.user.headline || '',
          });
        }
      })
      .catch(() => {});
  }, []);

  // Viewport-adaptive spotlight camera helper: places the spotlighted reef card
  // (and any grown remediation card) dead-center in the visible zone above ReefChallengePanel
  // across 1440×900, 1366×768, and 1280×800 without vertical or horizontal clipping.
  const focusCameraOnReef = useCallback(
    (
      posMap: NodePositionMap,
      reefId: string,
      companionNodeId?: string
    ) => {
      const primary = posMap[reefId];
      if (!primary) return;

      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          const stageH = canvasStageRef.current?.clientHeight || 820;
          const stageW = canvasStageRef.current?.clientWidth || 1360;
          const topClearance = 60; // Survival HUD height + top margin

          if (companionNodeId && posMap[companionNodeId]) {
            const companion = posMap[companionNodeId];
            const minX = Math.min(primary.x, companion.x);
            const maxX = Math.max(primary.x + primary.width, companion.x + companion.width);
            const spanX = Math.max(820, maxX - minX);
            const maxH = Math.max(primary.height, companion.height);
            const midX = (minX + maxX) / 2;
            const midY =
              (primary.y + primary.height / 2 + companion.y + companion.height / 2) / 2;

            // Vulnerable verdict expands duel panel to ~410px tall
            const bottomReserved = Math.min(430, Math.max(350, stageH * 0.5));
            const availH = Math.max(180, stageH - topClearance - bottomReserved);
            const targetScreenY = topClearance + availH / 2;
            const offsetScreenY = stageH / 2 - targetScreenY;
            const zoom = Math.max(
              0.62,
              Math.min(0.84, (stageW - 96) / (spanX + 80), (availH - 20) / maxH)
            );
            void reactFlow.setCenter(midX, midY + offsetScreenY / zoom, {
              zoom,
              duration: 500,
            });
          } else {
            const cx = primary.x + primary.width / 2;
            const cy = primary.y + primary.height / 2;
            const bottomReserved = Math.min(340, Math.max(305, stageH * 0.43));
            const availH = Math.max(200, stageH - topClearance - bottomReserved);
            const targetScreenY = topClearance + availH / 2;
            const offsetScreenY = stageH / 2 - targetScreenY;
            const zoom = Math.max(
              0.72,
              Math.min(0.94, (availH - 28) / Math.max(200, primary.height))
            );
            void reactFlow.setCenter(cx, cy + offsetScreenY / zoom, {
              zoom,
              duration: 500,
            });
          }
        });
      });
    },
    [reactFlow]
  );

  // Exit challenge mode and smoothly return to panoramic view
  const handleExitChallenge = useCallback(() => {
    clearAutoAdvance();
    setChallengeMode(false);
    setActiveVerdict(null);
    setChallengeError(null);
    requestAnimationFrame(() => {
      void reactFlow.fitView({
        padding: SAFE_FIT_VIEW_PADDING,
        duration: 480,
        maxZoom: 0.88,
      });
    });
  }, [clearAutoAdvance, reactFlow]);

  // Delete non-root nodes (cascading orphaned children & connected edges) with 4-second Undo
  const handleDeleteNodes = useCallback(
    (targetIds: string[]) => {
      if (challengeMode || targetIds.length === 0) return;
      const nonRootIds = targetIds.filter((id) => id !== 'root');
      if (nonRootIds.length === 0) {
        showToast('主问题根节点不可删除');
        return;
      }

      const firstTitle =
        graph.nodes.find((n) => n.id === nonRootIds[0])?.title ?? '卡片';
      const { graph: nextGraph, removedIds } = deleteNodesFromGraph(graph, nonRootIds);
      if (removedIds.length === 0) return;

      const removedSet = new Set(removedIds);
      const nextPositions = prunePositionsForRemoved(positions, removedIds);

      clearUndoTimer();
      setUndoSnapshot({
        graph,
        positions,
        deletedCount: removedIds.length,
        label:
          removedIds.length === 1
            ? `已删除「${firstTitle.slice(0, 14)}」`
            : `已删除 ${removedIds.length} 张卡片（含关联子节点）`,
      });
      undoTimerRef.current = setTimeout(() => {
        setUndoSnapshot(null);
        undoTimerRef.current = null;
      }, 4200);

      setGraph(nextGraph);
      setPositions(nextPositions);
      if (selectedNodeId && removedSet.has(selectedNodeId)) {
        setSelectedNodeId(null);
      }
      if (hoveredNodeId && removedSet.has(hoveredNodeId)) {
        setHoveredNodeId(null);
      }
    },
    [
      challengeMode,
      clearUndoTimer,
      graph,
      hoveredNodeId,
      positions,
      selectedNodeId,
      showToast,
    ]
  );

  const handleUndoDelete = useCallback(() => {
    if (!undoSnapshot) return;
    clearUndoTimer();
    setGraph(undoSnapshot.graph);
    setPositions(undoSnapshot.positions);
    setUndoSnapshot(null);
    showToast('已撤销删除并还原卡片与连线');
  }, [clearUndoTimer, showToast, undoSnapshot]);

  // Allow connecting any card's right handle to another card's left handle
  const handleConnect = useCallback(
    (connection: Connection) => {
      if (challengeMode || !connection.source || !connection.target) return;
      const { graph: nextGraph, addedEdge } = connectNodesInGraph(
        graph,
        connection.source,
        connection.target
      );
      if (!addedEdge) return;
      setGraph(nextGraph);
      showToast('已建立卡片有向连线');
    },
    [challengeMode, graph, showToast]
  );

  const openQuickCreateAtClientPoint = useCallback(
    (clientX: number, clientY: number) => {
      if (challengeMode) return;
      const now = Date.now();
      if (now - lastQuickOpenRef.current < 260) return;
      lastQuickOpenRef.current = now;

      const stageRect = canvasStageRef.current?.getBoundingClientRect();
      const stageW = stageRect?.width ?? 1280;
      const stageH = stageRect?.height ?? 760;
      const rawX = stageRect ? clientX - stageRect.left : clientX;
      const rawY = stageRect ? clientY - stageRect.top : clientY;
      const screenX = Math.max(14, Math.min(stageW - 348, rawX - 20));
      const screenY = Math.max(14, Math.min(stageH - 280, rawY - 16));
      const flowPos = reactFlow.screenToFlowPosition({
        x: clientX,
        y: clientY,
      });
      setSelectedNodeId(null);
      setQuickCreateError(null);
      setQuickCreate({
        screenX,
        screenY,
        flowX: flowPos.x,
        flowY: flowPos.y,
      });
    },
    [challengeMode, reactFlow]
  );

  // Double-click blank canvas pane to open in-place Quick Create Popover
  const handlePaneClick = useCallback(
    (e: React.MouseEvent) => {
      if (challengeMode) return;
      const now = Date.now();
      const prev = lastPaneClickRef.current;
      const isDoubleClick =
        e.detail >= 2 ||
        (prev !== null &&
          now - prev.time < 360 &&
          Math.hypot(e.clientX - prev.x, e.clientY - prev.y) < 16);

      if (isDoubleClick) {
        lastPaneClickRef.current = null;
        openQuickCreateAtClientPoint(e.clientX, e.clientY);
        return;
      }

      lastPaneClickRef.current = { time: now, x: e.clientX, y: e.clientY };
      setSelectedNodeId(null);
      if (quickCreate && !isCreatingQuickCard) {
        setQuickCreate(null);
        setQuickCreateError(null);
      }
    },
    [challengeMode, isCreatingQuickCard, openQuickCreateAtClientPoint, quickCreate]
  );

  const handleStageDoubleClick = useCallback(
    (e: React.MouseEvent) => {
      if (challengeMode) return;
      const target = e.target as HTMLElement | null;
      if (!target) return;
      // Only trigger when double-clicking empty canvas background (never inside a card, button, or panel)
      if (
        target.closest('.react-flow__node') ||
        target.closest('.react-flow__panel') ||
        target.closest('.react-flow__minimap') ||
        target.closest('[data-testid="quick-create-popover"]')
      ) {
        return;
      }
      if (
        target.classList.contains('react-flow__pane') ||
        target.classList.contains('react-flow__selectionpane') ||
        Boolean(target.closest('.react-flow__renderer'))
      ) {
        openQuickCreateAtClientPoint(e.clientX, e.clientY);
      }
    },
    [challengeMode, openQuickCreateAtClientPoint]
  );

  // Mode ①: Create a handwritten idea / memo card right at double-click cursor
  const handleCreateHandwrittenNote = useCallback(
    (payload: {
      title: string;
      summary: string;
      kind: Extract<FlowNodeKind, 'note' | 'path' | 'reef'>;
    }) => {
      if (!quickCreate) return;
      const noteId = `note_${Date.now().toString(36)}_${Math.random()
        .toString(36)
        .slice(2, 6)}`;
      const newNode: FlowNodeRecord = {
        id: noteId,
        kind: payload.kind,
        depth: 1,
        title: payload.title.slice(0, 32),
        summary: payload.summary.slice(0, 160),
        keyTakeaway: '手写卡片 · 支持拖拽连线、深挖或导出',
        matchingConditionIds: [],
        mismatchConditionIds: [],
        citations: [],
        suggestedDrillPrompts: [
          {
            intent: 'realtime_web',
            label: '检索知乎与全网印证此想法',
            queryHint: payload.title.slice(0, 32),
          },
        ],
        expandedCount: 0,
        isUserNote: true,
        isStandaloneCard: true,
      };
      const inserted = insertStandaloneNode({
        graph,
        positions,
        node: newNode,
        flowX: quickCreate.flowX,
        flowY: quickCreate.flowY,
      });
      setGraph(inserted.graph);
      setPositions(inserted.positions);
      setQuickCreate(null);
      setQuickCreateError(null);
      showToast(`已在画布原地落卡「${newNode.title.slice(0, 14)}」`);
    },
    [graph, positions, quickCreate, showToast]
  );

  // Mode ②: Fire standalone Zhihu + Web search right at double-click cursor
  const handleCreateQuickSearchCard = useCallback(
    async (topic: string) => {
      if (!quickCreate || isCreatingQuickCard) return;
      const anchorPos = { flowX: quickCreate.flowX, flowY: quickCreate.flowY };
      setIsCreatingQuickCard(true);
      setQuickCreateError(null);

      try {
        const { res, data } = await fetchJsonWithRetry(
          '/api/flow/quick-card',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ topic }),
          },
          1
        );
        if (!res.ok) {
          setQuickCreateError(
            (typeof data.error === 'string' && data.error) ||
              '检索卡片生成失败，请稍后重试。'
          );
          return;
        }
        const payload = data as unknown as QuickCardResponse;
        const mergedSources = [...graph.sources];
        const seenSrc = new Set(mergedSources.map((s) => s.sourceId));
        for (const s of payload.newSources ?? []) {
          if (!seenSrc.has(s.sourceId)) {
            seenSrc.add(s.sourceId);
            mergedSources.push(s);
          }
        }

        const inserted = insertStandaloneNode({
          graph: {
            ...graph,
            sources: mergedSources,
            sampleStats: {
              ...graph.sampleStats,
              totalSources: mergedSources.length,
              webSources: mergedSources.filter((s) => s.kind === 'web_source').length,
            },
          },
          positions,
          node: payload.node,
          flowX: anchorPos.flowX,
          flowY: anchorPos.flowY,
        });

        setGraph(inserted.graph);
        setPositions(inserted.positions);
        setQuickCreate(null);
        setQuickCreateError(null);
        setSelectedNodeId(payload.node.id);
        showToast(
          `已原地生成独立检索卡「${payload.node.title.slice(0, 14)}」（${payload.verifiedQuoteCount} 条出处）`
        );
      } catch {
        setQuickCreateError('网络异常，无法创建检索卡片。');
      } finally {
        setIsCreatingQuickCard(false);
      }
    },
    [graph, isCreatingQuickCard, positions, quickCreate, showToast]
  );

  // Global Figma-grade keyboard shortcuts: Escape, Delete/Backspace, Ctrl/Cmd+Z undo, V/H mode, Space temp hand
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (quickCreate && !isCreatingQuickCard) {
          setQuickCreate(null);
          setQuickCreateError(null);
        } else if (challengeMode) {
          handleExitChallenge();
        } else if (selectedNodeId) {
          setSelectedNodeId(null);
        }
        return;
      }

      if (isEditableEventTarget(e.target)) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        if (undoSnapshot) {
          e.preventDefault();
          handleUndoDelete();
        }
        return;
      }

      if (e.ctrlKey || e.metaKey || e.altKey) return;

      if (!challengeMode && !quickCreate) {
        if (e.key === 'Delete' || e.key === 'Backspace') {
          const boxSelectedIds = rfNodesRef.current
            .filter((n) => n.selected && n.id !== 'root')
            .map((n) => n.id);
          const candidateIds = new Set<string>(boxSelectedIds);
          if (selectedNodeId && selectedNodeId !== 'root') {
            candidateIds.add(selectedNodeId);
          }
          if (candidateIds.size > 0) {
            e.preventDefault();
            handleDeleteNodes(Array.from(candidateIds));
          }
          return;
        }

        const lowerKey = e.key.toLowerCase();
        if (lowerKey === 'v') {
          setInteractionMode('select');
          return;
        }
        if (lowerKey === 'h') {
          setInteractionMode('pan');
          return;
        }
        if (e.code === 'Space' && !e.repeat) {
          e.preventDefault();
          setIsSpacePressed(true);
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setIsSpacePressed(false);
      }
    };

    const onBlur = () => {
      setIsSpacePressed(false);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [
    challengeMode,
    handleDeleteNodes,
    handleExitChallenge,
    handleUndoDelete,
    isCreatingQuickCard,
    quickCreate,
    selectedNodeId,
    undoSnapshot,
  ]);

  // Keep layout synced whenever graph structure changes and smoothly fit view
  const relayoutGraph = useCallback(
    (nextGraph: DecisionFlowGraph, focusNodeId?: string) => {
      const nextPos = computeDecisionFlowLayout(nextGraph.nodes, nextGraph.edges);
      setPositions(nextPos);
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          if (focusNodeId && nextPos[focusNodeId]) {
            const p = nextPos[focusNodeId];
            void reactFlow.setCenter(p.x + p.width / 2 + 110, p.y + p.height / 2, {
              zoom: 0.84,
              duration: 520,
            });
          } else {
            void reactFlow.fitView({
              padding: SAFE_FIT_VIEW_PADDING,
              duration: 480,
              maxZoom: 0.88,
            });
          }
        });
      });
    },
    [reactFlow]
  );

  // Compute condition matching per node (0ms reactive pulse switching)
  const conditionEval = useMemo(() => {
    const hasChips = activeConditionIds.length > 0;
    const kw = customCondition.trim().toLowerCase();
    const hasFilter = hasChips || kw.length >= 2;

    const statusByNode: Record<string, 'matched' | 'mismatched' | 'none'> = {};
    let matchedCount = 0;
    let mismatchedCount = 0;

    for (const node of graph.nodes) {
      if (!hasFilter || node.kind === 'root') {
        statusByNode[node.id] = 'none';
        continue;
      }

      const chipMatch =
        hasChips &&
        node.matchingConditionIds.some((id) => activeConditionIds.includes(id));
      const chipMismatch =
        hasChips &&
        !chipMatch &&
        node.mismatchConditionIds.some((id) => activeConditionIds.includes(id));
      const kwMatch =
        kw.length >= 2 &&
        `${node.title} ${node.summary} ${node.keyTakeaway}`
          .toLowerCase()
          .includes(kw);

      if (chipMatch || kwMatch) {
        statusByNode[node.id] = 'matched';
        matchedCount += 1;
      } else if (chipMismatch || hasFilter) {
        statusByNode[node.id] = chipMismatch ? 'mismatched' : 'none';
        if (chipMismatch) mismatchedCount += 1;
      } else {
        statusByNode[node.id] = 'none';
      }
    }

    return { hasFilter, statusByNode, matchedCount, mismatchedCount };
  }, [graph.nodes, activeConditionIds, customCondition]);

  // Target reef nodes for the current canvas / active condition filter
  const targetReefNodes = useMemo(() => {
    const allReefs = graph.nodes.filter((n) => n.kind === 'reef');
    if (conditionEval.hasFilter) {
      const matchedReefs = allReefs.filter(
        (n) => conditionEval.statusByNode[n.id] === 'matched'
      );
      if (matchedReefs.length > 0) return matchedReefs;
    }
    return allReefs;
  }, [graph.nodes, conditionEval]);

  const targetReefResolvedCount = useMemo(
    () => targetReefNodes.filter((n) => n.reefStatus === 'resolved').length,
    [targetReefNodes]
  );

  // Enter Spotlight Reef Stress-Test mode
  const handleStartChallenge = useCallback(
    (specificNodeId?: string) => {
      clearAutoAdvance();
      const allReefs = graph.nodes.filter((n) => n.kind === 'reef');
      if (allReefs.length === 0) {
        showToast('当前画布暂无暗礁卡，试试切换条件或输入新问题。');
        return;
      }

      let queue: FlowNodeRecord[];
      if (specificNodeId) {
        const clicked = allReefs.find((r) => r.id === specificNodeId);
        const rest = allReefs.filter((r) => r.id !== specificNodeId);
        queue = clicked ? [clicked, ...rest] : allReefs;
      } else {
        const basePool = targetReefNodes.length > 0 ? targetReefNodes : allReefs;
        const unresolved = basePool.filter((r) => r.reefStatus !== 'resolved');
        const resolved = basePool.filter((r) => r.reefStatus === 'resolved');
        queue = [...unresolved, ...resolved];
      }

      const queueIds = queue.map((r) => r.id);
      const firstId = queueIds[0];
      if (!firstId) return;

      setSelectedNodeId(null);
      setHoveredNodeId(null);
      setShowVictoryBanner(false);
      setChallengeQueue(queueIds);
      setChallengeIndex(0);
      setActiveVerdict(null);
      setChallengeError(null);
      setChallengeMode(true);

      const existingRemediation = graph.nodes.find(
        (n) => n.remediationForNodeId === firstId
      );
      focusCameraOnReef(positions, firstId, existingRemediation?.id);
    },
    [
      clearAutoAdvance,
      focusCameraOnReef,
      graph.nodes,
      positions,
      showToast,
      targetReefNodes,
    ]
  );

  const activeChallengeNodeId = challengeMode
    ? challengeQueue[challengeIndex] ?? null
    : null;

  const activeChallengeNode = useMemo(
    () =>
      activeChallengeNodeId
        ? graph.nodes.find((n) => n.id === activeChallengeNodeId) ?? null
        : null,
    [activeChallengeNodeId, graph.nodes]
  );

  const navigateChallengeStage = useCallback(
    (nextIdx: number) => {
      clearAutoAdvance();
      if (challengeQueue.length === 0) return;
      const wrapped =
        ((nextIdx % challengeQueue.length) + challengeQueue.length) %
        challengeQueue.length;
      const nextId = challengeQueue[wrapped];
      setChallengeIndex(wrapped);
      setActiveVerdict(null);
      setChallengeError(null);
      if (nextId) {
        const companion = graph.nodes.find((n) => n.remediationForNodeId === nextId);
        focusCameraOnReef(positions, nextId, companion?.id);
      }
    },
    [challengeQueue, clearAutoAdvance, focusCameraOnReef, graph.nodes, positions]
  );

  // Anti-Sycophancy Challenge Submission Handler
  const handleSubmitChallengePlan = useCallback(
    async (planText: string) => {
      if (!activeChallengeNode || isChallenging) return;
      clearAutoAdvance();
      setIsChallenging(true);
      setChallengeError(null);

      try {
        const activeConditionLabels = graph.conditionChips
          .filter((c) => activeConditionIds.includes(c.id))
          .map((c) => c.label);

        const { res, data } = await fetchJsonWithRetry(
          '/api/flow/challenge',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              graphTitle: graph.questionTitle,
              reefNode: activeChallengeNode,
              userPlan: planText,
              activeConditions: activeConditionLabels,
              existingNodeTitles: graph.nodes.map((n) => n.title),
              existingSources: graph.sources.slice(0, 10),
            }),
          },
          1
        );

        if (!res.ok) {
          setChallengeError(
            (typeof data.error === 'string' && data.error) ||
              '排雷裁决请求失败，请稍后重试。'
          );
          return;
        }

        const verdictRes = data as unknown as ReefChallengeResponse;
        setActiveVerdict(verdictRes);

        const mergedSources = [...graph.sources];
        const seenSrc = new Set(mergedSources.map((s) => s.sourceId));
        for (const s of verdictRes.newSources ?? []) {
          if (!seenSrc.has(s.sourceId)) {
            seenSrc.add(s.sourceId);
            mergedSources.push(s);
          }
        }

        const challengeSummary = {
          verdict: verdictRes.verdict,
          score: verdictRes.score,
          headline: verdictRes.headline,
          reasoning: verdictRes.reasoning,
          guardrailSummary: verdictRes.guardrailSummary,
          flawPoint: verdictRes.flawPoint,
          remediationHint: verdictRes.remediationHint,
          adoptablePlanText: verdictRes.adoptablePlanText,
          anchoredCitation: verdictRes.anchoredCitation,
          userPlan: planText,
          challengedAt: verdictRes.challengedAt,
        };

        if (verdictRes.verdict === 'resolved') {
          const nextNodes: FlowNodeRecord[] = graph.nodes.map((n) =>
            n.id === activeChallengeNode.id
              ? {
                  ...n,
                  reefStatus: 'resolved',
                  userGuardrail: verdictRes.guardrailSummary,
                  lastChallenge: challengeSummary,
                }
              : n
          );
          const nextGraph: DecisionFlowGraph = {
            ...graph,
            nodes: nextNodes,
            sources: mergedSources,
            sampleStats: {
              ...graph.sampleStats,
              totalSources: mergedSources.length,
            },
          };
          const nextPos = computeDecisionFlowLayout(nextGraph.nodes, nextGraph.edges);
          setGraph(nextGraph);
          setPositions(nextPos);
          showToast(
            `排雷成功：「${activeChallengeNode.title.slice(0, 14)}」已翻绿并写入护栏`
          );

          const nextUnresolvedIdx = challengeQueue.findIndex((id, idx) => {
            if (idx === challengeIndex) return false;
            const found = nextNodes.find((n) => n.id === id);
            return found && found.reefStatus !== 'resolved';
          });

          setAutoAdvancePending(true);
          autoAdvanceTimerRef.current = setTimeout(() => {
            setAutoAdvancePending(false);
            if (nextUnresolvedIdx >= 0) {
              const nextId = challengeQueue[nextUnresolvedIdx];
              setChallengeIndex(nextUnresolvedIdx);
              setActiveVerdict(null);
              const companion = nextNodes.find((n) => n.remediationForNodeId === nextId);
              focusCameraOnReef(nextPos, nextId, companion?.id);
            } else {
              setChallengeMode(false);
              setActiveVerdict(null);
              setShowVictoryBanner(true);
              requestAnimationFrame(() => {
                void reactFlow.fitView({ padding: 0.16, duration: 560, maxZoom: 0.88 });
              });
            }
          }, 1350);
        } else {
          let nextNodes: FlowNodeRecord[] = graph.nodes.map((n) =>
            n.id === activeChallengeNode.id
              ? {
                  ...n,
                  reefStatus: 'vulnerable',
                  lastChallenge: challengeSummary,
                }
              : n
          );
          let nextEdges = [...graph.edges];
          let spawnedNodeId: string | undefined;

          if (verdictRes.remediationNode && verdictRes.remediationEdge) {
            const remNode = verdictRes.remediationNode;
            const remEdge = verdictRes.remediationEdge;
            spawnedNodeId = remNode.id;

            const existsIdx = nextNodes.findIndex((n) => n.id === remNode.id);
            if (existsIdx >= 0) {
              nextNodes = nextNodes.map((n, idx) => (idx === existsIdx ? remNode : n));
            } else {
              nextNodes = [...nextNodes, remNode];
            }
            if (!nextEdges.some((e) => e.id === remEdge.id)) {
              nextEdges = [...nextEdges, remEdge];
            }
          }

          const nextGraph: DecisionFlowGraph = {
            ...graph,
            nodes: nextNodes,
            edges: nextEdges,
            sources: mergedSources,
            sampleStats: {
              ...graph.sampleStats,
              totalSources: mergedSources.length,
              verifiedQuoteCount:
                graph.sampleStats.verifiedQuoteCount +
                (verdictRes.remediationNode?.citations.length ?? 0),
            },
          };

          const nextPos = computeDecisionFlowLayout(nextGraph.nodes, nextGraph.edges);
          setGraph(nextGraph);
          setPositions(nextPos);
          focusCameraOnReef(nextPos, activeChallengeNode.id, spawnedNodeId);
          showToast('方案仍有硬伤：已在右侧长出补救护栏卡，可采纳重闯');
        }
      } catch {
        setChallengeError('网络请求异常，请重试排雷检验。');
      } finally {
        setIsChallenging(false);
      }
    },
    [
      activeChallengeNode,
      activeConditionIds,
      challengeIndex,
      challengeQueue,
      clearAutoAdvance,
      focusCameraOnReef,
      graph,
      isChallenging,
      positions,
      reactFlow,
      showToast,
    ]
  );

  // Generate brand new decision flow via SSE streaming (root card lands in ~2-4s, branches sprout live)
  const handleGenerateGraph = useCallback(
    async (topicOrUrl: string, presetId?: string, hintTitle?: string) => {
      const clean = topicOrUrl.trim();
      if (!clean || isGenerating) return;
      clearAutoAdvance();
      clearUndoTimer();
      streamAbortRef.current?.abort();
      const abortController = new AbortController();
      streamAbortRef.current = abortController;

      setUndoSnapshot(null);
      setQuickCreate(null);
      setQuickCreateError(null);
      setIsGenerating(true);
      setShowBlockingOverlay(true);
      setStreamingStatusMsg('正在并发检索知乎站内、公共知识库 RAG 与全网实时资料…');
      setErrorBanner(null);
      setSelectedNodeId(null);
      setHoveredNodeId(null);
      setChallengeMode(false);
      setActiveVerdict(null);
      setShowVictoryBanner(false);
      setActiveConditionIds([]);
      setCustomCondition('');
      setActivePresetId(presetId ?? null);

      let workingGraph: DecisionFlowGraph | null = null;
      let receivedComplete = false;
      let receivedError = false;

      const runFallbackJsonGenerate = async (): Promise<boolean> => {
        if (abortController.signal.aborted) return false;
        setShowBlockingOverlay(!workingGraph);
        setStreamingStatusMsg('流式通道波动，已自动切换稳定通道继续生成…');

        const { res: fbRes, data: fbData } = await fetchJsonWithRetry(
          '/api/flow/generate',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              topicOrUrl: clean,
              hintTitle: hintTitle?.trim() || undefined,
              presetId,
            }),
            signal: abortController.signal,
          },
          1
        );

        if (!fbRes.ok) {
          setErrorBanner(
            (typeof fbData.error === 'string' && fbData.error) ||
              '暂时无法为该问题生成决策流，请尝试换个核心词。'
          );
          return false;
        }

        const fallbackGraph = fbData as unknown as DecisionFlowGraph;
        receivedComplete = true;
        setShowBlockingOverlay(false);
        setStreamingStatusMsg(null);
        setGraph(fallbackGraph);
        relayoutGraph(fallbackGraph);
        const kbCount = fallbackGraph.sampleStats.kbRagSources ?? 0;
        showToast(
          `已基于 ${fallbackGraph.sampleStats.totalSources} 条真实资料${
            kbCount > 0 ? `（含 ${kbCount} 条知乎知识库 RAG）` : ''
          }生成决策流（核验 ${fallbackGraph.sampleStats.verifiedQuoteCount} 处原话）`
        );
        return true;
      };

      try {
        let res: Response | null = null;
        try {
          res = await fetch('/api/flow/generate/stream', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              topicOrUrl: clean,
              hintTitle: hintTitle?.trim() || undefined,
              presetId,
            }),
            signal: abortController.signal,
          });
        } catch (streamFetchErr) {
          if (
            (streamFetchErr as { name?: string })?.name === 'AbortError' ||
            abortController.signal.aborted
          ) {
            return;
          }
          await runFallbackJsonGenerate();
          return;
        }

        if (!res.ok) {
          if (TRANSIENT_HTTP_STATUSES.has(res.status)) {
            await runFallbackJsonGenerate();
            return;
          }
          const errData = (await res.json().catch(() => ({}))) as {
            error?: string;
          };
          setErrorBanner(
            errData.error || '暂时无法为该问题生成决策流，请尝试换个核心词。'
          );
          return;
        }

        const contentType = res.headers.get('content-type') || '';
        if (!contentType.includes('text/event-stream') || !res.body) {
          const fallbackGraph = (await res.json()) as DecisionFlowGraph;
          setGraph(fallbackGraph);
          relayoutGraph(fallbackGraph);
          const kbCount = fallbackGraph.sampleStats.kbRagSources ?? 0;
          showToast(
            `已基于 ${fallbackGraph.sampleStats.totalSources} 条真实资料${
              kbCount > 0 ? `（含 ${kbCount} 条知乎知识库 RAG）` : ''
            }生成决策流（核验 ${fallbackGraph.sampleStats.verifiedQuoteCount} 处原话）`
          );
          return;
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let sseBuffer = '';
        let streamedBranches = 0;

        const handleEvent = (ev: FlowStreamEvent) => {
          if (ev.type === 'status') {
            setStreamingStatusMsg(ev.message);
            return;
          }

          if (ev.type === 'sources_ready') {
            workingGraph = ev.graph;
            setGraph(ev.graph);
            const initPos = computeDecisionFlowLayout(ev.graph.nodes, ev.graph.edges);
            setPositions(initPos);
            setShowBlockingOverlay(false);
            const kbCount = ev.graph.sampleStats.kbRagSources ?? 0;
            setStreamingStatusMsg(
              `已召回 ${ev.graph.sampleStats.totalSources} 条实体相关资料${
                kbCount > 0 ? `（含 ${kbCount} 条知识库 RAG）` : ''
              }${
                ev.latestDate ? ` · 最新 ${ev.latestDate}` : ''
              } · 正在流式长出决策分支…`
            );
            requestAnimationFrame(() => {
              void reactFlow.fitView({ padding: 0.24, duration: 360, maxZoom: 0.92 });
            });
            return;
          }

          if (ev.type === 'root_ready' && workingGraph) {
            const nextNodes = workingGraph.nodes.map((n) =>
              n.id === 'root' ? ev.rootNode : n
            );
            const nextGraph: DecisionFlowGraph = {
              ...workingGraph,
              queryMode: ev.queryMode ?? workingGraph.queryMode,
              zhidaOverview: ev.zhidaOverview || workingGraph.zhidaOverview,
              conditionChips: ev.conditionChips,
              nodes: nextNodes,
              sampleStats: {
                ...workingGraph.sampleStats,
                verifiedQuoteCount: nextNodes.reduce(
                  (sum, n) => sum + n.citations.length,
                  0
                ),
              },
            };
            workingGraph = nextGraph;
            setGraph(nextGraph);
            setStreamingStatusMsg('中心结论与筛选维度已就绪，正在逐张长出分支卡片…');
            return;
          }

          if (ev.type === 'branch_ready' && workingGraph) {
            streamedBranches += 1;
            const existsNode = workingGraph.nodes.some((n) => n.id === ev.node.id);
            const existsEdge = workingGraph.edges.some((e) => e.id === ev.edge.id);
            const nextNodes = existsNode
              ? workingGraph.nodes.map((n) => (n.id === ev.node.id ? ev.node : n))
              : [...workingGraph.nodes, ev.node];
            const nextEdges = existsEdge
              ? workingGraph.edges.map((e) => (e.id === ev.edge.id ? ev.edge : e))
              : [...workingGraph.edges, ev.edge];
            const nextGraph: DecisionFlowGraph = {
              ...workingGraph,
              nodes: nextNodes,
              edges: nextEdges,
              sampleStats: {
                ...workingGraph.sampleStats,
                verifiedQuoteCount: nextNodes.reduce(
                  (sum, n) => sum + n.citations.length,
                  0
                ),
              },
            };
            workingGraph = nextGraph;
            setGraph(nextGraph);
            const nextPos = computeDecisionFlowLayout(nextGraph.nodes, nextGraph.edges);
            setPositions(nextPos);
            setStreamingStatusMsg(
              `正在逐张长出分支卡片并核验原话（已生成 ${streamedBranches} 张）…`
            );
            requestAnimationFrame(() => {
              void reactFlow.fitView({
                padding: SAFE_FIT_VIEW_PADDING,
                duration: 360,
                maxZoom: 0.88,
              });
            });
            return;
          }

          if (ev.type === 'complete') {
            receivedComplete = true;
            workingGraph = ev.graph;
            setShowBlockingOverlay(false);
            setStreamingStatusMsg(null);
            setGraph(ev.graph);
            relayoutGraph(ev.graph);
            const kbCount = ev.graph.sampleStats.kbRagSources ?? 0;
            showToast(
              `已基于 ${ev.graph.sampleStats.totalSources} 条真实资料${
                kbCount > 0 ? `（含 ${kbCount} 条知乎知识库 RAG）` : ''
              }生成决策流（核验 ${ev.graph.sampleStats.verifiedQuoteCount} 处原话）`
            );
            return;
          }

          if (ev.type === 'error') {
            receivedError = true;
            setShowBlockingOverlay(false);
            setStreamingStatusMsg(null);
            setErrorBanner(
              ev.error || '暂时无法为该问题生成决策流，请尝试换个核心词。'
            );
          }
        };

        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            sseBuffer += decoder.decode(value, { stream: true });
            const frames = sseBuffer.split('\n\n');
            sseBuffer = frames.pop() ?? '';

            for (const frame of frames) {
              for (const rawLine of frame.split(/\r?\n/)) {
                const line = rawLine.trim();
                if (!line.startsWith('data:')) continue;
                const payloadStr = line.slice(5).trim();
                if (!payloadStr) continue;
                try {
                  handleEvent(JSON.parse(payloadStr) as FlowStreamEvent);
                } catch {
                  // ignore malformed frame
                }
              }
            }
          }
        } catch (readErr) {
          if (
            (readErr as { name?: string })?.name === 'AbortError' ||
            abortController.signal.aborted
          ) {
            return;
          }
        }

        if (abortController.signal.aborted) {
          return;
        }

        if (!receivedComplete && !receivedError) {
          await runFallbackJsonGenerate();
        }
      } catch (err) {
        if ((err as { name?: string })?.name !== 'AbortError' && !abortController.signal.aborted) {
          setErrorBanner('生成请求暂时超时，请稍后再试。');
        }
      } finally {
        if (streamAbortRef.current === abortController) {
          streamAbortRef.current = null;
        }
        setIsGenerating(false);
        setShowBlockingOverlay(false);
        setStreamingStatusMsg(null);
      }
    },
    [clearAutoAdvance, clearUndoTimer, isGenerating, reactFlow, relayoutGraph, showToast]
  );

  // Live Node Drill-Down Expansion
  const handleExpandNode = useCallback(
    async (
      nodeId: string,
      intent: FlowExpandIntent,
      queryHint?: string,
      customPrompt?: string,
      drillLabel?: string,
      drillAngle?: string
    ) => {
      const targetNode = graph.nodes.find((n) => n.id === nodeId);
      if (!targetNode || expandingNodeId) return;

      setExpandingNodeId(nodeId);
      setErrorBanner(null);

      try {
        const { res, data } = await fetchJsonWithRetry(
          '/api/flow/expand',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              graphTitle: graph.questionTitle,
              parentNode: targetNode,
              intent,
              queryHint,
              customPrompt,
              drillLabel,
              drillAngle,
              existingNodeTitles: graph.nodes.map((n) => n.title),
              existingSources: graph.sources.slice(0, 8),
            }),
          },
          1
        );
        if (!res.ok) {
          setErrorBanner(
            (typeof data.error === 'string' && data.error) ||
              '节点深挖失败，请重试。'
          );
          return;
        }

        const payload = data as unknown as ExpandFlowResponse;
        const existingIds = new Set(graph.nodes.map((n) => n.id));
        const freshNodes = payload.newNodes.filter((n) => !existingIds.has(n.id));
        const freshEdges = payload.newEdges.filter(
          (e) => !graph.edges.some((oe) => oe.id === e.id)
        );
        const mergedSources = [...graph.sources];
        const seenSrc = new Set(mergedSources.map((s) => s.sourceId));
        for (const s of payload.newSources) {
          if (!seenSrc.has(s.sourceId)) {
            seenSrc.add(s.sourceId);
            mergedSources.push(s);
          }
        }

        const nextNodes: FlowNodeRecord[] = [
          ...graph.nodes.map((n) =>
            n.id === nodeId ? { ...n, expandedCount: n.expandedCount + 1 } : n
          ),
          ...freshNodes,
        ];
        const nextEdges = [...graph.edges, ...freshEdges];
        const nextGraph: DecisionFlowGraph = {
          ...graph,
          nodes: nextNodes,
          edges: nextEdges,
          sources: mergedSources,
          sampleStats: {
            ...graph.sampleStats,
            totalSources: mergedSources.length,
            webSources: mergedSources.filter((s) => s.kind === 'web_source').length,
            verifiedQuoteCount:
              graph.sampleStats.verifiedQuoteCount + payload.verifiedQuoteCount,
          },
        };

        setGraph(nextGraph);
        const focusId = freshNodes[0]?.id ?? nodeId;
        relayoutGraph(nextGraph, focusId);
        showToast(
          `已沿「${targetNode.title.slice(0, 14)}」实时长出 ${freshNodes.length} 张新卡片`
        );
      } catch {
        setErrorBanner('网络请求异常，节点深挖未能完成。');
      } finally {
        setExpandingNodeId(null);
      }
    },
    [expandingNodeId, graph, relayoutGraph, showToast]
  );

  const handleQuickExpand = useCallback(
    (nodeId: string) => {
      const targetNode = graph.nodes.find((n) => n.id === nodeId);
      if (!targetNode) return;
      const firstPrompt = targetNode.suggestedDrillPrompts[0];
      void handleExpandNode(
        nodeId,
        firstPrompt?.intent ?? (targetNode.kind === 'reef' ? 'prevent_reef' : 'counter_case'),
        firstPrompt?.queryHint,
        undefined,
        firstPrompt?.label,
        firstPrompt?.drillAngle
      );
    },
    [graph.nodes, handleExpandNode]
  );

  const handleLoadHotList = useCallback(async () => {
    setIsLoadingHot(true);
    try {
      const { res, data } = await fetchJsonWithRetry('/api/hot?limit=12', undefined, 1);
      if (res.ok && Array.isArray(data.items)) {
        setHotItems(data.items as ZhihuHotItem[]);
      }
    } catch {
      // ignore
    } finally {
      setIsLoadingHot(false);
    }
  }, []);

  const handleToggleChip = useCallback((chipId: string) => {
    setActiveConditionIds((prev) =>
      prev.includes(chipId) ? prev.filter((id) => id !== chipId) : [...prev, chipId]
    );
  }, []);

  const handlePeerInviteCreated = useCallback(
    (
      nodeId: string,
      info: { publicId: string; readerPath: string; respondentPath: string }
    ) => {
      setGraph((prev) => ({
        ...prev,
        nodes: prev.nodes.map((n) =>
          n.id === nodeId
            ? {
                ...n,
                peerNotePublicId: info.publicId,
                peerNoteReaderPath: info.readerPath,
                peerNoteRespondentPath: info.respondentPath,
                peerNoteStatus: 'awaiting_reply',
              }
            : n
        ),
      }));
      showToast('已生成跨设备亲历者追问链接，复制发送即可！');
    },
    [showToast]
  );

  // Spotlight set during Challenge Mode
  const challengeSpotlightSet = useMemo(() => {
    if (!challengeMode || !activeChallengeNodeId) return null;
    const set = new Set<string>([activeChallengeNodeId]);
    for (const n of graph.nodes) {
      if (n.remediationForNodeId === activeChallengeNodeId) {
        set.add(n.id);
      }
    }
    return set;
  }, [challengeMode, activeChallengeNodeId, graph.nodes]);

  // Lineage set when hovering or selecting a card
  const focusLineageSet = useMemo(() => {
    if (challengeMode) return null;
    const focusId = hoveredNodeId || selectedNodeId;
    if (!focusId) return null;
    const related = new Set<string>([focusId]);
    let cursor: string | undefined = focusId;
    let guard = 0;
    while (cursor && guard < 12) {
      guard += 1;
      const incoming = graph.edges.find((e) => e.target === cursor);
      if (incoming) {
        related.add(incoming.source);
        cursor = incoming.source;
      } else {
        break;
      }
    }
    for (const e of graph.edges) {
      if (e.source === focusId) {
        related.add(e.target);
      }
    }
    return related;
  }, [challengeMode, hoveredNodeId, selectedNodeId, graph.edges]);

  // Store React Flow nodes properly via state so measured dimensions & MiniMap persist cleanly
  const [rfNodes, setRfNodes] = useState<SemanticFlowNode[]>(() => {
    const initPos = computeDecisionFlowLayout(initialGraph.nodes, initialGraph.edges);
    return initialGraph.nodes.map((rec) => {
      const pos = initPos[rec.id] ?? { x: rec.depth * 480, y: 0, width: 344, height: 244 };
      return {
        id: rec.id,
        type: 'semanticCard',
        position: { x: pos.x, y: pos.y },
        initialWidth: pos.width,
        initialHeight: pos.height,
        data: {
          record: rec,
          queryMode: initialGraph.queryMode ?? 'decision',
          visualState: 'neutral',
          conditionStatus: 'none',
          isSelected: false,
          isExpanding: false,
          isChallengeTarget: false,
          isStrongDim: false,
          theme: 'light',
          onSelect: () => {},
          onQuickExpand: () => {},
          onStartChallenge: () => {},
        },
      };
    });
  });

  // Sync visual states, records, and layout positions into rfNodes WITHOUT destroying React Flow's measured cache
  useEffect(() => {
    setRfNodes((prevNodes) => {
      const prevMap = new Map(prevNodes.map((n) => [n.id, n]));
      return graph.nodes.map((rec) => {
        const existing = prevMap.get(rec.id);
        const pos = positions[rec.id] ?? { x: rec.depth * 480, y: 0, width: 344, height: 244 };
        const cStatus = conditionEval.statusByNode[rec.id] ?? 'none';

        let visualState: CardVisualState = 'neutral';
        let isStrongDim = false;
        if (challengeSpotlightSet) {
          visualState = challengeSpotlightSet.has(rec.id) ? 'active' : 'dimmed';
          isStrongDim = !challengeSpotlightSet.has(rec.id);
        } else if (focusLineageSet) {
          visualState = focusLineageSet.has(rec.id) ? 'active' : 'dimmed';
          isStrongDim = false; // subtle 0.78 opacity for secondary nodes
        } else if (conditionEval.hasFilter) {
          visualState = rec.kind === 'root' || cStatus === 'matched' ? 'active' : 'dimmed';
          isStrongDim = cStatus === 'mismatched';
        }

        return {
          ...(existing ?? {}),
          id: rec.id,
          type: 'semanticCard' as const,
          position: { x: pos.x, y: pos.y },
          initialWidth: pos.width,
          initialHeight: pos.height,
          data: {
            record: rec,
            queryMode: graph.queryMode ?? 'decision',
            visualState,
            conditionStatus: cStatus,
            isSelected: selectedNodeId === rec.id,
            isExpanding: expandingNodeId === rec.id,
            isChallengeTarget: challengeMode && activeChallengeNodeId === rec.id,
            isStrongDim,
            theme,
            onSelect: (id: string) => {
              if (!challengeMode) setSelectedNodeId(id);
            },
            onQuickExpand: handleQuickExpand,
            onStartChallenge: handleStartChallenge,
            onDelete: challengeMode ? undefined : (id: string) => handleDeleteNodes([id]),
          },
        };
      });
    });
  }, [
    graph.nodes,
    graph.queryMode,
    positions,
    conditionEval,
    challengeSpotlightSet,
    focusLineageSet,
    selectedNodeId,
    expandingNodeId,
    challengeMode,
    activeChallengeNodeId,
    theme,
    handleDeleteNodes,
    handleQuickExpand,
    handleStartChallenge,
  ]);

  useEffect(() => {
    rfNodesRef.current = rfNodes;
  }, [rfNodes]);

  const flowEdges: SemanticFlowEdge[] = useMemo(() => {
    const nodeMap = new Map(graph.nodes.map((n) => [n.id, n]));
    const dark = theme === 'dark';
    return graph.edges.map((edge) => {
      const targetNode = nodeMap.get(edge.target);
      const isResolvedReefEdge =
        targetNode?.kind === 'reef' && targetNode.reefStatus === 'resolved';
      const targetStatus = conditionEval.statusByNode[edge.target] ?? 'none';

      let visualState: CardVisualState = 'neutral';
      if (challengeSpotlightSet) {
        const connectsSpotlight =
          edge.target === activeChallengeNodeId ||
          (edge.source === activeChallengeNodeId && challengeSpotlightSet.has(edge.target));
        visualState = connectsSpotlight ? 'active' : 'dimmed';
      } else if (focusLineageSet) {
        visualState =
          focusLineageSet.has(edge.source) && focusLineageSet.has(edge.target)
            ? 'active'
            : 'dimmed';
      } else if (conditionEval.hasFilter) {
        visualState = targetStatus === 'matched' ? 'active' : 'dimmed';
      }

      const arrowColor = dark
        ? isResolvedReefEdge
          ? '#10B981'
          : visualState === 'active'
          ? '#F8FAFC'
          : '#334155'
        : isResolvedReefEdge
        ? '#047857'
        : visualState === 'active'
        ? '#18181B'
        : '#CBD5E1';

      return {
        id: edge.id,
        source: edge.source,
        target: edge.target,
        type: 'labeledFlow',
        markerEnd: {
          type: MarkerType.ArrowClosed,
          width: 16,
          height: 16,
          color: arrowColor,
        },
        data: {
          label: edge.label,
          edgeKind: edge.edgeKind,
          visualState,
          isResolvedReefEdge,
          theme,
        },
      };
    });
  }, [
    graph.edges,
    graph.nodes,
    conditionEval,
    challengeSpotlightSet,
    activeChallengeNodeId,
    focusLineageSet,
    theme,
  ]);

  const handleNodesChange = useCallback(
    (changes: NodeChange<SemanticFlowNode>[]) => {
      setRfNodes((nds) => applyNodeChanges(changes, nds));
      const positionChanges = changes.filter(
        (c) => c.type === 'position' && c.position && !c.dragging
      );
      if (positionChanges.length > 0) {
        setPositions((prev) => {
          const next = { ...prev };
          for (const ch of positionChanges) {
            if (ch.type === 'position' && ch.position && next[ch.id]) {
              next[ch.id] = {
                ...next[ch.id],
                x: Math.round(ch.position.x),
                y: Math.round(ch.position.y),
              };
            }
          }
          return next;
        });
      }
    },
    []
  );

  const selectedNode = useMemo(
    () => graph.nodes.find((n) => n.id === selectedNodeId) ?? null,
    [graph.nodes, selectedNodeId]
  );

  const selectedIncomingLabel = useMemo(() => {
    if (!selectedNodeId) return null;
    return graph.edges.find((e) => e.target === selectedNodeId)?.label ?? null;
  }, [graph.edges, selectedNodeId]);

  const handleExportObsidian = useCallback(() => {
    const json = exportToObsidianCanvas(graph, positions);
    const slug = graph.questionId || graph.graphId;
    triggerFileDownload(
      `kanshan-flow-${slug}.canvas`,
      json,
      'application/json;charset=utf-8'
    );
    showToast('已导出开放画布 (.canvas · 兼容 Obsidian)，含绿卡状态与逐字引文');
  }, [graph, positions, showToast]);

  const handleExportMarkdown = useCallback(() => {
    const md = exportToDecisionMarkdown(graph, activeConditionIds);
    const slug = graph.questionId || graph.graphId;
    triggerFileDownload(
      `kanshan-decision-${slug}.md`,
      md,
      'text/markdown;charset=utf-8'
    );
    showToast('已导出决策作战备忘录 (.md)，可直接粘贴至飞书/Notion/语雀');
  }, [graph, activeConditionIds, showToast]);

  const handleSyncZhihuKnowledge = useCallback(async () => {
    if (isSyncingKnowledge) return;
    setIsSyncingKnowledge(true);
    setErrorBanner(null);

    try {
      const md = exportToDecisionMarkdown(graph, activeConditionIds);
      const slug = graph.questionId || graph.graphId;
      const reefCount = graph.nodes.filter((n) => n.kind === 'reef').length;
      const resolvedCount = graph.nodes.filter(
        (n) => n.kind === 'reef' && n.reefStatus === 'resolved'
      ).length;

      const res = await fetch('/api/knowledge/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: graph.questionTitle,
          fileName: `kanshan-decision-${slug}.md`,
          markdownContent: md,
          metricsTag:
            reefCount > 0
              ? `已排雷 ${resolvedCount}/${reefCount} · ${graph.sampleStats.verifiedQuoteCount} 处核验原话`
              : `${graph.nodes.length} 张流图卡 · ${graph.sampleStats.verifiedQuoteCount} 处核验原话`,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorBanner(data.error || '知乎知识库沉淀失败，请稍后重试。');
        return;
      }
      showToast(data.message || '已沉淀至知乎知识库档案');
    } catch {
      setErrorBanner('网络请求异常，无法完成知识库沉淀。');
    } finally {
      setIsSyncingKnowledge(false);
    }
  }, [activeConditionIds, graph, isSyncingKnowledge, showToast]);

  // Challenge survival HUD stats
  const queueResolvedCount = useMemo(
    () =>
      challengeQueue.filter(
        (id) => graph.nodes.find((n) => n.id === id)?.reefStatus === 'resolved'
      ).length,
    [challengeQueue, graph.nodes]
  );

  const hasNextUnresolvedInQueue = useMemo(
    () =>
      challengeQueue.some((id, idx) => {
        if (idx === challengeIndex) return false;
        const found = graph.nodes.find((n) => n.id === id);
        return found && found.reefStatus !== 'resolved';
      }),
    [challengeIndex, challengeQueue, graph.nodes]
  );

  const isDark = theme === 'dark';
  const isPanActive = interactionMode === 'pan' || isSpacePressed;

  return (
    <div
      className={`flex h-screen w-screen flex-col overflow-hidden ${
        isDark
          ? 'kf-dark bg-[#111318] text-[#F8FAFC]'
          : 'kf-light bg-[#ECEEF2] text-[#0F172A]'
      }`}
    >
      {/* Fixed 52px Deep Obsidian Top Navigation Bar */}
      <CommandTopBar
        queryInput={queryInput}
        isGenerating={isGenerating}
        isSyncingKnowledge={isSyncingKnowledge}
        theme={theme}
        activePresetId={activePresetId}
        hotItems={hotItems}
        isLoadingHot={isLoadingHot}
        oauthUser={oauthUser}
        oauthConfigured={oauthConfigured}
        onChangeQuery={setQueryInput}
        onSubmitQuery={(q, presetId, hintTitle) =>
          void handleGenerateGraph(q, presetId, hintTitle)
        }
        onLoadHotList={() => void handleLoadHotList()}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        onSyncZhihuKnowledge={() => void handleSyncZhihuKnowledge()}
        onExportObsidian={handleExportObsidian}
        onExportMarkdown={handleExportMarkdown}
      />

      {/* Precision Architectural Infinite Canvas Stage */}
      <main
        ref={canvasStageRef}
        onDoubleClick={handleStageDoubleClick}
        className="relative flex-1 min-h-0"
      >
        <ReactFlow
          nodes={rfNodes}
          edges={flowEdges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          onNodesChange={handleNodesChange}
          onConnect={handleConnect}
          onNodeClick={(_, node) => {
            if (!challengeMode) {
              clearHoverTimer();
              setQuickCreate(null);
              setSelectedNodeId(node.id);
            }
          }}
          onNodeMouseEnter={(_, node) => {
            if (challengeMode) return;
            clearHoverTimer();
            hoverTimerRef.current = setTimeout(() => {
              setHoveredNodeId(node.id);
            }, 160);
          }}
          onNodeMouseLeave={() => {
            clearHoverTimer();
            if (!challengeMode) setHoveredNodeId(null);
          }}
          onPaneClick={handlePaneClick}
          selectionOnDrag={!isPanActive}
          panOnDrag={isPanActive ? true : [1, 2]}
          selectionMode={SelectionMode.Partial}
          zoomOnDoubleClick={false}
          deleteKeyCode={null}
          fitView
          fitViewOptions={{ padding: SAFE_FIT_VIEW_PADDING, maxZoom: 0.88 }}
          minZoom={0.35}
          maxZoom={1.65}
          proOptions={{ hideAttribution: true }}
          className={`${isDark ? 'bg-[#111318]' : 'bg-[#ECEEF2]'} ${
            isPanActive
              ? '[&_.react-flow__pane]:cursor-grab [&_.react-flow__pane:active]:cursor-grabbing'
              : ''
          }`}
        >
          <Background
            variant={BackgroundVariant.Dots}
            gap={18}
            size={1.25}
            color={isDark ? '#252936' : '#D4D8E0'}
          />

          {/* Bottom-Left Unified Figma Mode Switcher (V / H) + Zoom Stack */}
          <Panel position="bottom-left" className="!m-3 flex flex-col items-start gap-2">
            {/* Select (V) vs Hand (H) Switcher */}
            <div
              data-testid="canvas-mode-switcher"
              role="group"
              aria-label="画布鼠标交互模式切换"
              className={`inline-flex items-center rounded-[10px] border p-0.5 backdrop-blur-md ${
                isDark
                  ? 'border-white/[0.12] bg-[#181B22]/95 shadow-[0_8px_24px_rgba(0,0,0,0.45)]'
                  : 'border-[#E2E8F0] bg-white/[0.96] shadow-[0_4px_14px_rgba(15,23,42,0.06)]'
              }`}
            >
              <button
                type="button"
                data-testid="mode-select-btn"
                aria-pressed={!isPanActive}
                onClick={() => setInteractionMode('select')}
                title="选择与框选模式 (V) · 按住 Space 可临时抓手平移，双击空白新建卡片"
                className={`inline-flex h-7 cursor-pointer items-center gap-1 rounded-[7px] px-2 text-[11px] font-semibold transition-colors ${
                  !isPanActive
                    ? isDark
                      ? 'bg-[#F8FAFC] text-[#0F1117]'
                      : 'bg-[#18181B] text-[#FFFFFF]'
                    : isDark
                    ? 'text-[#CBD5E1] hover:bg-white/[0.08] hover:text-white'
                    : 'text-[#475569] hover:bg-[#F1F5F9] hover:text-[#0F172A]'
                }`}
              >
                <MousePointer2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>选择</span>
                <kbd className="font-mono text-[9.5px] opacity-70">V</kbd>
              </button>
              <button
                type="button"
                data-testid="mode-pan-btn"
                aria-pressed={isPanActive}
                onClick={() => setInteractionMode('pan')}
                title="抓手平移模式 (H) · 左键拖动画布平移，双击空白新建卡片"
                className={`inline-flex h-7 cursor-pointer items-center gap-1 rounded-[7px] px-2 text-[11px] font-semibold transition-colors ${
                  isPanActive
                    ? isDark
                      ? 'bg-[#F8FAFC] text-[#0F1117]'
                      : 'bg-[#18181B] text-[#FFFFFF]'
                    : isDark
                    ? 'text-[#CBD5E1] hover:bg-white/[0.08] hover:text-white'
                    : 'text-[#475569] hover:bg-[#F1F5F9] hover:text-[#0F172A]'
                }`}
              >
                <Hand className="h-3.5 w-3.5" aria-hidden="true" />
                <span>抓手</span>
                <kbd className="font-mono text-[9.5px] opacity-70">H</kbd>
              </button>
            </div>

            {/* Crisp Zoom Controls (0px overlap with mode switcher) */}
            <div
              className={`flex flex-col overflow-hidden rounded-[10px] border backdrop-blur-md ${
                isDark
                  ? 'border-white/[0.12] bg-[#181B22]/95 shadow-[0_8px_24px_rgba(0,0,0,0.45)]'
                  : 'border-[#E2E8F0] bg-white/[0.96] shadow-[0_4px_14px_rgba(15,23,42,0.06)]'
              }`}
            >
              <button
                type="button"
                onClick={() => void reactFlow.zoomIn({ duration: 200 })}
                aria-label="放大画布"
                title="放大画布"
                className={`flex h-7 w-7 cursor-pointer items-center justify-center border-b transition-colors ${
                  isDark
                    ? 'border-white/[0.08] text-[#CBD5E1] hover:bg-white/[0.08] hover:text-white'
                    : 'border-[#F1F5F9] text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A]'
                }`}
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => void reactFlow.zoomOut({ duration: 200 })}
                aria-label="缩小画布"
                title="缩小画布"
                className={`flex h-7 w-7 cursor-pointer items-center justify-center border-b transition-colors ${
                  isDark
                    ? 'border-white/[0.08] text-[#CBD5E1] hover:bg-white/[0.08] hover:text-white'
                    : 'border-[#F1F5F9] text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A]'
                }`}
              >
                <Minus className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() =>
                  void reactFlow.fitView({
                    padding: SAFE_FIT_VIEW_PADDING,
                    duration: 360,
                    maxZoom: 0.88,
                  })
                }
                aria-label="适配全景视口"
                title="适配全景视口"
                className={`flex h-7 w-7 cursor-pointer items-center justify-center transition-colors ${
                  isDark
                    ? 'text-[#CBD5E1] hover:bg-white/[0.08] hover:text-white'
                    : 'text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A]'
                }`}
              >
                <Maximize2 className="h-3 w-3" aria-hidden="true" />
              </button>
            </div>
          </Panel>

          <MiniMap
            position="bottom-right"
            pannable
            zoomable
            style={{ width: 164, height: 112 }}
            nodeColor={(n) => {
              const rec = (n.data as SemanticCardNodeData | undefined)?.record;
              if (!rec) return '#94A3B8';
              if (rec.kind === 'reef' && rec.reefStatus === 'resolved') return '#047857';
              if (rec.kind === 'root') return isDark ? '#F8FAFC' : '#18181B';
              if (rec.kind === 'path') return '#047857';
              if (rec.kind === 'reef') return '#B91C1C';
              if (rec.kind === 'bypass') return '#047857';
              if (rec.kind === 'note') return '#D97706';
              return '#1D4ED8';
            }}
            maskColor={isDark ? 'rgba(17, 19, 24, 0.72)' : 'rgba(236, 238, 242, 0.74)'}
          />

          {/* Top-Left Compact Telemetry & Legend Pill (auto-hides during Challenge Mode so Survival HUD has 0 overlap) */}
          {!challengeMode && (
            <Panel position="top-left" className="!m-3 hidden sm:block">
              <div
                className={`flex flex-wrap items-center gap-2 rounded-[9px] border px-3 py-1.5 text-[11.5px] backdrop-blur-md ${
                  isDark
                    ? 'border-white/[0.10] bg-[#181B22]/92 text-[#CBD5E1]'
                    : 'border-[#E2E8F0] bg-white/[0.92] text-[#334155] shadow-[0_2px_10px_rgba(15,23,42,0.04)]'
                }`}
              >
                <a
                  href={graph.questionUrl}
                  target="_blank"
                  rel="noreferrer"
                  className={`inline-flex max-w-[180px] items-center gap-1 truncate font-semibold hover:underline xl:max-w-[240px] ${
                    isDark ? 'text-[#F8FAFC]' : 'text-[#0F172A]'
                  }`}
                  title={graph.questionTitle}
                >
                  <span className="truncate">知乎原题：{graph.questionTitle}</span>
                  <ExternalLink className="h-3 w-3 shrink-0 text-[#64748B]" aria-hidden="true" />
                </a>
                <span className={isDark ? 'text-white/15' : 'text-[#CBD5E1]'}>|</span>
                <span
                  className={`font-mono text-[11px] tabular-nums ${
                    isDark ? 'text-[#94A3B8]' : 'text-[#64748B]'
                  }`}
                >
                  {graph.sampleStats.totalSources} 来源 ·{' '}
                  <strong className={isDark ? 'text-[#F8FAFC]' : 'text-[#0F172A]'}>
                    {graph.sampleStats.verifiedQuoteCount} 原话
                  </strong>
                </span>
                {(graph.sampleStats.kbRagSources ?? 0) > 0 && (
                  <span
                    data-testid="kb-rag-count-pill"
                    className={`inline-flex items-center gap-1 rounded-[5px] border px-1.5 py-0.5 font-mono text-[10.5px] font-medium tabular-nums ${
                      isDark
                        ? 'border-[#6366F1]/45 bg-[#6366F1]/20 text-[#C7D2FE]'
                        : 'border-[#C7D2FE] bg-[#EEF2FF] text-[#4338CA]'
                    }`}
                    title="本次检索已并发召回知乎知识库长文 RAG 切片"
                  >
                    <Database className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                    <span>含 {graph.sampleStats.kbRagSources} 条知识库 RAG</span>
                  </span>
                )}
                <span className={`hidden xl:inline ${isDark ? 'text-white/15' : 'text-[#CBD5E1]'}`}>
                  |
                </span>
                <span
                  className={`hidden items-center gap-2.5 text-[11px] xl:inline-flex ${
                    isDark ? 'text-[#CBD5E1]' : 'text-[#64748B]'
                  }`}
                >
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2 w-2 rounded-full bg-[#047857]" />
                    {graph.queryMode === 'research' ? '事实线索' : '方案/已排雷'}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2 w-2 rounded-full bg-[#B91C1C]" />
                    {graph.queryMode === 'research' ? '易混提示' : '暗礁'}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2 w-2 rounded-full bg-[#1D4ED8]" />
                    {graph.queryMode === 'research' ? '核查证据' : '证据/护栏'}
                  </span>
                </span>
              </div>
            </Panel>
          )}

          {/* Top-Right Canvas Utility Buttons */}
          <Panel position="top-right" className="!m-3 flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => relayoutGraph(graph)}
              className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] border px-2.5 text-[11.5px] font-medium backdrop-blur-md transition-colors ${
                isDark
                  ? 'border-white/[0.12] bg-[#181B22]/92 text-[#CBD5E1] hover:border-white/30 hover:text-white'
                  : 'border-[#E2E8F0] bg-white/[0.94] text-[#334155] shadow-[0_2px_8px_rgba(15,23,42,0.04)] hover:border-[#18181B] hover:text-[#0F172A]'
              }`}
              title="自动整理全部卡片排版并居中"
            >
              <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
              <span>自动整理</span>
            </button>
            <button
              type="button"
              onClick={() =>
                void reactFlow.fitView({
                  padding: SAFE_FIT_VIEW_PADDING,
                  duration: 420,
                  maxZoom: 0.88,
                })
              }
              className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] border px-2.5 text-[11.5px] font-medium backdrop-blur-md transition-colors ${
                isDark
                  ? 'border-white/[0.12] bg-[#181B22]/92 text-[#CBD5E1] hover:border-white/30 hover:text-white'
                  : 'border-[#E2E8F0] bg-white/[0.94] text-[#334155] shadow-[0_2px_8px_rgba(15,23,42,0.04)] hover:border-[#18181B] hover:text-[#0F172A]'
              }`}
              title="缩放以适配全图"
            >
              <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>全景</span>
            </button>
          </Panel>
        </ReactFlow>

        {/* Top-Center Survival Progress Bar (shown ONLY during Challenge Mode) */}
        {challengeMode && challengeQueue.length > 0 && (
          <div
            data-testid="challenge-survival-hud"
            className={`pointer-events-auto absolute left-1/2 top-3 z-30 flex -translate-x-1/2 items-center gap-3 rounded-[10px] border px-3.5 py-2 backdrop-blur-md ${
              isDark
                ? 'border-white/[0.14] bg-[#161922]/95 text-[#F8FAFC] shadow-[0_10px_30px_rgba(0,0,0,0.45)]'
                : 'border-[#E2E8F0] bg-white/95 text-[#0F172A] shadow-wk-dock'
            }`}
          >
            <div className="flex items-center gap-1.5 text-[12px] font-semibold">
              <ShieldCheck className="h-4 w-4 text-[#047857]" aria-hidden="true" />
              <span>方案抗礁存活度</span>
              <span
                className={`font-mono tabular-nums ${
                  isDark ? 'text-[#6EE7B7]' : 'text-[#047857]'
                }`}
              >
                {queueResolvedCount}/{challengeQueue.length} 已排雷
              </span>
            </div>

            <div
              className={`h-1.5 w-24 overflow-hidden rounded-full ${
                isDark ? 'bg-white/10' : 'bg-[#E2E8F0]'
              }`}
            >
              <div
                className="h-full rounded-full bg-[#047857] transition-all duration-500"
                style={{
                  width: `${Math.round(
                    (queueResolvedCount / Math.max(1, challengeQueue.length)) * 100
                  )}%`,
                }}
              />
            </div>

            <div className="flex items-center gap-1.5">
              {challengeQueue.map((id, idx) => {
                const node = graph.nodes.find((n) => n.id === id);
                const resolved = node?.reefStatus === 'resolved';
                const vulnerable = node?.reefStatus === 'vulnerable';
                const current = idx === challengeIndex;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => navigateChallengeStage(idx)}
                    title={node?.title ?? `第 ${idx + 1} 关`}
                    aria-label={`切换到第 ${idx + 1} 关：${node?.title ?? '暗礁卡'}`}
                    className={`h-2.5 w-2.5 cursor-pointer rounded-full transition-all ${
                      resolved
                        ? 'bg-[#047857]'
                        : vulnerable
                        ? 'bg-[#B45309]'
                        : 'bg-[#B91C1C]'
                    } ${
                      current
                        ? isDark
                          ? 'scale-125 ring-2 ring-white/80'
                          : 'scale-125 ring-2 ring-[#18181B]'
                        : 'opacity-55 hover:opacity-100'
                    }`}
                  />
                );
              })}
            </div>
          </div>
        )}

        {/* Concise Victory Card once ALL reefs are conquered (top-left open quadrant, 0px overlap) */}
        {showVictoryBanner && !challengeMode && (
          <div
            data-testid="battle-map-victory-banner"
            className={`pointer-events-auto absolute left-3 top-[54px] z-30 flex w-[340px] flex-col gap-3 overflow-hidden rounded-[10px] border p-4 ${
              isDark
                ? 'border-white/[0.14] bg-[#161922] text-[#F8FAFC] shadow-[0_14px_40px_rgba(0,0,0,0.5)]'
                : 'border-[#E2E8F0] bg-[#FFFFFF] text-[#0F172A] shadow-wk-panel'
            }`}
          >
            <div className="absolute bottom-0 left-0 top-0 w-[3px] bg-[#047857]" aria-hidden="true" />
            <div className="flex items-start justify-between gap-2 pl-1">
              <div className="flex items-center gap-2.5">
                <img
                  src="/kanshan/wave.gif"
                  alt="刘看山庆祝排雷通关"
                  className={`h-9 w-9 shrink-0 rounded-[8px] border object-contain p-0.5 ${
                    isDark
                      ? 'border-white/[0.10] bg-white/[0.04]'
                      : 'border-[#E4E4E7] bg-[#F8FAFC]'
                  }`}
                />
                <div>
                  <div
                    className={`flex items-center gap-1 text-[13px] font-bold ${
                      isDark ? 'text-[#6EE7B7]' : 'text-[#065F46]'
                    }`}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>决策抗礁作战图已成型！</span>
                  </div>
                  <p
                    className={`mt-0.5 text-[11.5px] leading-[1.5] ${
                      isDark ? 'text-[#94A3B8]' : 'text-[#475569]'
                    }`}
                  >
                    全部暗礁已翻绿并写入护栏，可一键沉淀至知乎知识库或导出带走。
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowVictoryBanner(false)}
                aria-label="关闭通关提示"
                className={`shrink-0 cursor-pointer rounded-[6px] p-1 transition-colors ${
                  isDark
                    ? 'text-[#94A3B8] hover:bg-white/[0.08] hover:text-white'
                    : 'text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A]'
                }`}
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>

            <div className="flex items-center gap-1.5 pl-1">
              <button
                type="button"
                onClick={() => void handleSyncZhihuKnowledge()}
                className={`inline-flex h-8 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-[7px] px-2.5 text-[12px] font-semibold transition-colors ${
                  isDark
                    ? 'bg-[#FFFFFF] text-[#0F1117] hover:bg-[#E2E8F0]'
                    : 'bg-[#18181B] text-[#FFFFFF] hover:bg-[#27272A]'
                }`}
              >
                <BookMarked className="h-3.5 w-3.5" aria-hidden="true" />
                <span>沉淀知乎知识库</span>
              </button>
              <button
                type="button"
                onClick={handleExportMarkdown}
                className={`inline-flex h-8 cursor-pointer items-center gap-1 rounded-[7px] border px-2.5 text-[12px] font-medium transition-colors ${
                  isDark
                    ? 'border-white/[0.14] bg-white/[0.04] text-[#CBD5E1] hover:border-white/30'
                    : 'border-[#E4E4E7] bg-[#F8FAFC] text-[#334155] hover:border-[#18181B] hover:bg-white hover:text-[#0F172A]'
                }`}
                title="导出通用 Markdown 备忘录"
              >
                <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                <span>.md</span>
              </button>
              <button
                type="button"
                onClick={handleExportObsidian}
                className={`inline-flex h-8 cursor-pointer items-center gap-1 rounded-[7px] border px-2.5 text-[12px] font-medium transition-colors ${
                  isDark
                    ? 'border-white/[0.14] bg-white/[0.04] text-[#CBD5E1] hover:border-white/30'
                    : 'border-[#E4E4E7] bg-[#F8FAFC] text-[#334155] hover:border-[#18181B] hover:bg-white hover:text-[#0F172A]'
                }`}
                title="导出开放画布 JSON Canvas 1.0"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>.canvas</span>
              </button>
            </div>
          </div>
        )}

        {/* Floating Bottom Frosted White Condition Switcher + Charcoal Reef CTA */}
        {!challengeMode && (
          <ConditionSwitchBar
            queryMode={graph.queryMode ?? 'decision'}
            chips={graph.conditionChips}
            activeIds={activeConditionIds}
            customCondition={customCondition}
            matchedCount={conditionEval.matchedCount}
            mismatchedCount={conditionEval.mismatchedCount}
            targetReefTotal={targetReefNodes.length}
            targetReefResolved={targetReefResolvedCount}
            theme={theme}
            onToggleChip={handleToggleChip}
            onChangeCustomCondition={setCustomCondition}
            onReset={() => {
              setActiveConditionIds([]);
              setCustomCondition('');
            }}
            onStartChallenge={() => handleStartChallenge()}
          />
        )}

        {/* Bottom Floating Spotlight Reef Challenge Duel Panel */}
        {challengeMode && activeChallengeNode && (
          <ReefChallengePanel
            reefNode={activeChallengeNode}
            stageIndex={challengeIndex}
            totalStages={challengeQueue.length}
            hasNextUnresolved={hasNextUnresolvedInQueue}
            isSubmitting={isChallenging}
            verdict={activeVerdict}
            errorMsg={challengeError}
            autoAdvancePending={autoAdvancePending}
            theme={theme}
            onSubmitPlan={(plan) => void handleSubmitChallengePlan(plan)}
            onNextReef={() => navigateChallengeStage(challengeIndex + 1)}
            onPrevReef={() => navigateChallengeStage(challengeIndex - 1)}
            onExit={handleExitChallenge}
          />
        )}

        {/* Live Generation Blocking Overlay (dismisses automatically as soon as first card lands in ~2-4s) */}
        {isGenerating && showBlockingOverlay && (
          <GeneratingOverlay
            isDark={isDark}
            topic={queryInput}
            liveStatus={streamingStatusMsg}
          />
        )}

        {/* Non-blocking Live Streaming Pill while branches sprout card-by-card on canvas */}
        {isGenerating && !showBlockingOverlay && streamingStatusMsg && (
          <div
            data-testid="streaming-progress-pill"
            role="status"
            aria-live="polite"
            className={`pointer-events-none absolute left-1/2 top-[56px] z-40 flex max-w-[90vw] -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-[10px] border border-l-[3px] border-l-[#1D4ED8] px-3.5 py-2 text-[12px] font-medium shadow-wk-dock backdrop-blur-md ${
              isDark
                ? 'border-white/[0.14] bg-[#161922]/95 text-[#F8FAFC]'
                : 'border-[#E2E8F0] bg-white/95 text-[#0F172A]'
            }`}
          >
            <Loader2
              className={`h-3.5 w-3.5 shrink-0 animate-spin ${
                isDark ? 'text-[#93C5FD]' : 'text-[#1D4ED8]'
              }`}
              aria-hidden="true"
            />
            <span>{streamingStatusMsg}</span>
          </div>
        )}

        {/* Error Toast Banner */}
        {errorBanner && (
          <div
            className={`pointer-events-auto absolute left-1/2 top-[56px] z-50 flex max-w-lg -translate-x-1/2 items-center gap-2.5 rounded-[10px] border border-l-[3px] border-l-[#B91C1C] px-4 py-2.5 text-[12.5px] font-medium shadow-wk-dock ${
              isDark
                ? 'border-white/[0.12] bg-[#161922] text-[#FECACA]'
                : 'border-[#E2E8F0] bg-[#FFFFFF] text-[#7F1D1D]'
            }`}
          >
            <AlertCircle className="h-4 w-4 shrink-0 text-[#B91C1C]" aria-hidden="true" />
            <span>{errorBanner}</span>
            <button
              type="button"
              onClick={() => setErrorBanner(null)}
              className={`ml-2 cursor-pointer text-[11.5px] font-semibold ${
                isDark ? 'text-[#94A3B8] hover:text-white' : 'text-[#64748B] hover:text-[#0F172A]'
              }`}
            >
              关闭
            </button>
          </div>
        )}

        {/* Double-Click In-Place Quick Create Popover */}
        {quickCreate && !challengeMode && (
          <QuickCreatePopover
            screenX={quickCreate.screenX}
            screenY={quickCreate.screenY}
            theme={theme}
            isSearching={isCreatingQuickCard}
            errorMsg={quickCreateError}
            onClose={() => {
              if (!isCreatingQuickCard) {
                setQuickCreate(null);
                setQuickCreateError(null);
              }
            }}
            onCreateNote={handleCreateHandwrittenNote}
            onCreateSearchCard={(topic) => void handleCreateQuickSearchCard(topic)}
          />
        )}

        {/* Undo Deletion Floating Toast Bar (4-second recovery window) */}
        {undoSnapshot && !errorBanner && (
          <div
            data-testid="undo-delete-toast"
            role="status"
            aria-live="polite"
            className={`pointer-events-auto absolute left-1/2 top-[56px] z-50 flex -translate-x-1/2 items-center gap-3 rounded-[10px] border border-l-[3px] border-l-[#18181B] px-3.5 py-2 text-[12.5px] font-medium shadow-wk-dock ${
              isDark
                ? 'border-white/[0.14] border-l-[#F8FAFC] bg-[#161922] text-[#F8FAFC]'
                : 'border-[#E2E8F0] bg-[#FFFFFF] text-[#0F172A]'
            }`}
          >
            <span>{undoSnapshot.label}</span>
            <button
              type="button"
              data-testid="undo-delete-btn"
              onClick={handleUndoDelete}
              className={`inline-flex h-6.5 cursor-pointer items-center gap-1 rounded-[6px] px-2.5 py-0.5 text-[11.5px] font-semibold transition-colors ${
                isDark
                  ? 'bg-[#FFFFFF] text-[#0F1117] hover:bg-[#E2E8F0]'
                  : 'bg-[#18181B] text-[#FFFFFF] hover:bg-[#27272A]'
              }`}
            >
              <Undo2 className="h-3 w-3" aria-hidden="true" />
              <span>撤销</span>
            </button>
          </div>
        )}

        {/* Success Toast (properly centered with -translate-x-1/2 and stacked cleanly below Survival HUD in challengeMode) */}
        {toastMsg && !errorBanner && !undoSnapshot && (
          <div
            role="status"
            aria-live="polite"
            className={`pointer-events-none absolute left-1/2 top-[56px] z-40 max-w-[90vw] -translate-x-1/2 whitespace-nowrap rounded-[10px] border border-l-[3px] border-l-[#047857] px-4 py-2 text-[12.5px] font-medium shadow-wk-dock ${
              isDark
                ? 'border-white/[0.12] bg-[#161922] text-[#F8FAFC]'
                : 'border-[#E2E8F0] bg-[#FFFFFF] text-[#0F172A]'
            }`}
          >
            {toastMsg}
          </div>
        )}
      </main>

      {/* Right Slide-Over Pure White Inspector Drawer */}
      <EvidenceDrawer
        graph={graph}
        node={challengeMode ? null : selectedNode}
        incomingLabel={selectedIncomingLabel}
        isExpanding={expandingNodeId === selectedNode?.id}
        theme={theme}
        onClose={() => setSelectedNodeId(null)}
        onExpandNode={(id, intent, hint, custom, label, angle) =>
          void handleExpandNode(id, intent, hint, custom, label, angle)
        }
        onStartChallenge={(id) => handleStartChallenge(id)}
        onPeerInviteCreated={handlePeerInviteCreated}
      />
    </div>
  );
}

export function DecisionFlowCanvas({ initialGraph }: InnerCanvasProps) {
  return (
    <ReactFlowProvider>
      <DecisionFlowCanvasInner initialGraph={initialGraph} />
    </ReactFlowProvider>
  );
}
