import type { DataOrigin, EvidenceSourceItem } from '@/types/domain';

export type FlowNodeKind = 'root' | 'path' | 'reef' | 'bypass' | 'web_fact' | 'note';

export type FlowQueryMode = 'decision' | 'research';

export type FlowEdgeKind =
  | 'condition_path'
  | 'reef_warning'
  | 'bypass_route'
  | 'drill_down'
  | 'web_verify';

export type FlowExpandIntent =
  | 'prevent_reef'
  | 'counter_case'
  | 'realtime_web'
  | 'custom';

export type ReefStatus = 'unresolved' | 'vulnerable' | 'resolved';

export interface ReefChallengeOption {
  id: string;
  label: string;
  planText: string;
}

export interface ConditionChip {
  id: string;
  label: string;
  category: 'resource' | 'risk' | 'goal' | 'background';
  hint: string;
}

export interface FlowVerifiedCitation {
  sourceId: string;
  sourceKindLabel: string;
  title: string;
  url: string;
  authorName: string | null;
  authorBadge?: string;
  voteUpCount: number | null;
  publishedAt: string | null;
  quote: string;
  verified: boolean;
}

export interface FlowDrillSuggestion {
  intent: FlowExpandIntent;
  /** Highly specific follow-up question shown on the drill button (names concrete objects / metrics). */
  label: string;
  /** Clean keyword query used directly for the next Zhihu + global search round. */
  queryHint: string;
  /** The exact fact or comparison dimension this drill must clarify (e.g. "两赛道获奖门槛与作品饱和度"). */
  drillAngle?: string;
}

export interface ReefChallengeSummary {
  verdict: 'resolved' | 'vulnerable';
  score: number;
  headline: string;
  reasoning: string;
  guardrailSummary: string;
  flawPoint?: string;
  remediationHint?: string;
  adoptablePlanText?: string;
  anchoredCitation: FlowVerifiedCitation | null;
  userPlan: string;
  challengedAt: string;
}

export interface FlowNodeRecord {
  id: string;
  kind: FlowNodeKind;
  depth: number;
  title: string;
  summary: string;
  keyTakeaway: string;
  matchingConditionIds: string[];
  mismatchConditionIds: string[];
  citations: FlowVerifiedCitation[];
  suggestedDrillPrompts: FlowDrillSuggestion[];
  expandedCount: number;
  reefStatus?: ReefStatus;
  userGuardrail?: string;
  challengeOptions?: ReefChallengeOption[];
  lastChallenge?: ReefChallengeSummary;
  isRemediationCard?: boolean;
  remediationForNodeId?: string;
  isUserNote?: boolean;
  isStandaloneCard?: boolean;
  peerNotePublicId?: string;
  peerNoteReaderPath?: string;
  peerNoteRespondentPath?: string;
  peerNoteStatus?: 'awaiting_reply' | 'confirmed';
}

export interface ReefChallengeResponse {
  nodeId: string;
  verdict: 'resolved' | 'vulnerable';
  score: number;
  headline: string;
  reasoning: string;
  guardrailSummary: string;
  flawPoint?: string;
  remediationHint?: string;
  adoptablePlanText?: string;
  anchoredCitation: FlowVerifiedCitation | null;
  remediationNode: FlowNodeRecord | null;
  remediationEdge: FlowEdgeRecord | null;
  newSources: EvidenceSourceItem[];
  dataOrigin: DataOrigin;
  challengedAt: string;
}

export interface FlowEdgeRecord {
  id: string;
  source: string;
  target: string;
  label: string;
  edgeKind: FlowEdgeKind;
  matchingConditionIds: string[];
  mismatchConditionIds: string[];
}

export interface FlowSampleStats {
  totalSources: number;
  zhihuAnswers: number;
  zhihuArticles: number;
  webSources: number;
  kbRagSources?: number;
  verifiedQuoteCount: number;
}

export interface DecisionFlowGraph {
  graphId: string;
  topic: string;
  questionId: string;
  questionUrl: string;
  questionTitle: string;
  queryMode?: FlowQueryMode;
  zhidaOverview: string;
  sampleStats: FlowSampleStats;
  isPresetShowcase: boolean;
  dataOrigin: DataOrigin;
  generatedAt: string;
  conditionChips: ConditionChip[];
  nodes: FlowNodeRecord[];
  edges: FlowEdgeRecord[];
  sources: EvidenceSourceItem[];
}

export interface NodePositionMap {
  [nodeId: string]: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
}

export interface ExpandFlowResponse {
  parentNodeId: string;
  intent: FlowExpandIntent;
  searchQuery: string;
  newNodes: FlowNodeRecord[];
  newEdges: FlowEdgeRecord[];
  newSources: EvidenceSourceItem[];
  dataOrigin: DataOrigin;
  verifiedQuoteCount: number;
}

export interface QuickCardResponse {
  node: FlowNodeRecord;
  searchQuery: string;
  newSources: EvidenceSourceItem[];
  dataOrigin: DataOrigin;
  verifiedQuoteCount: number;
}

export type FlowStreamEvent =
  | {
      type: 'status';
      stage: 'resolving' | 'fetching' | 'compiling';
      message: string;
    }
  | {
      type: 'sources_ready';
      graph: DecisionFlowGraph;
      latestDate: string | null;
      droppedNoiseCount: number;
    }
  | {
      type: 'root_ready';
      rootNode: FlowNodeRecord;
      conditionChips: ConditionChip[];
      zhidaOverview: string;
      queryMode?: FlowQueryMode;
    }
  | {
      type: 'branch_ready';
      node: FlowNodeRecord;
      edge: FlowEdgeRecord;
      branchIndex: number;
    }
  | {
      type: 'complete';
      graph: DecisionFlowGraph;
      fromCache: boolean;
    }
  | {
      type: 'error';
      error: string;
      code?: string;
    };
