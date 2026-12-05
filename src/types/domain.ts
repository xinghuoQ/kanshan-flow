export type KanshanMood =
  | 'idle'
  | 'wave'
  | 'computer'
  | 'sway'
  | 'sleep'
  | 'dribble';

export type WorkbenchStage = 1 | 2 | 3 | 4;

export type DataOrigin = 'live' | 'cache' | 'preset' | 'degraded';

export interface QuotaItem {
  APIID: string;
  APIName: string;
  TotalQuota: number;
  TotalUsed: number;
  RemainingQuota: number;
}

export interface CacheStats {
  totalEntries: number;
  hitCount: number;
  missCount: number;
  cacheDir: string;
}

export interface RateLimitStatus {
  allowed: boolean;
  remaining: number;
  limit: number;
  windowSeconds: number;
  resetAt: number;
  blockedCount: number;
}

export interface QuotaSummary {
  quotas: QuotaItem[];
  cacheStats: CacheStats;
  rateLimitStatus: RateLimitStatus;
  zhihuConfigured: boolean;
  deepseekConfigured: boolean;
  oauthConfigured: boolean;
  source: DataOrigin;
  updatedAt: string;
}

export interface QuestionTarget {
  questionId: string;
  questionUrl: string;
  title: string;
  originalInput: string;
  resolvedVia: 'url' | 'recommend' | 'search' | 'topic_aggregate' | 'preset';
  presetId?: string;
}

export interface ZhihuOAuthUser {
  uid: string;
  hashId: string;
  fullname: string;
  gender?: string;
  headline?: string;
  description?: string;
  avatarPath?: string;
  url?: string;
}

export interface ZhihuAuthStatus {
  configured: boolean;
  loggedIn: boolean;
  mode: 'oauth' | 'access_secret_fallback';
  user: ZhihuOAuthUser | null;
  authorizeUrl?: string;
  message?: string;
}

export type DemandStatus = 'OPEN' | 'BOUNTY_ACTIVE' | 'SOLVED';

export interface DemandBountyItem {
  id: string;
  questionId: string;
  questionUrl: string;
  title: string;
  topicTag: string;
  askCount: number;
  threshold: number;
  blindspotIndex: number;
  status: DemandStatus;
  bountySummary: string;
  unsolvedGaps: string[];
  presetId?: string;
  lastAskedAt: string;
  solvedBy?: string;
}

export interface InsiderProfile {
  id: string;
  name: string;
  role: string;
  headline: string;
  tags: string[];
  bio: string;
  presetQuestionId: string;
  avatarBadge: string;
}

export interface ZhihuHotItem {
  rank: number;
  title: string;
  url: string;
  questionId: string;
  contentType: 'question' | 'article';
  summary: string;
  thumbnailUrl?: string;
}

export interface RecommendedQuestion {
  title: string;
  url: string;
  questionId: string;
  source: 'persona' | 'topic' | 'preset';
  reason?: string;
}

export interface RadarScanResult {
  mode: 'persona' | 'topic' | 'url' | 'preset' | 'board';
  userSummary: {
    followeeCount: number;
    favoriteCount: number;
    contentCount: number;
    inferredDomains: string[];
    authMode: 'access_secret' | 'oauth' | 'preset_demo';
  };
  recommendedQuestions: RecommendedQuestion[];
  demandBoard: DemandBountyItem[];
  hotList?: ZhihuHotItem[];
  hotListSource?: DataOrigin;
  insiderProfiles: InsiderProfile[];
  triggeredBounty?: DemandBountyItem | null;
  source: DataOrigin;
}

export interface ZhihuAnswerSummary {
  contentType: string;
  contentToken: string;
  url: string;
  summary: string;
}

export interface ZhihuSearchGem {
  title: string;
  contentType: string;
  contentId: string;
  contentText: string;
  url: string;
  voteUpCount: number;
  commentCount: number;
  authorName: string;
  authorAvatar: string;
  authorBadgeText: string;
  editTime: number;
  authorityLevel: string;
  rankingScore: number;
  isLowVoteGem: boolean;
}

export interface ZhidaBaseline {
  model: string;
  content: string;
  created: number;
}

export type EvidenceSourceKind =
  | 'answer_summary'
  | 'column_article'
  | 'zhida_overview'
  | 'web_source'
  | 'knowledge_rag';

export type EvidenceExcerptKind =
  | 'summary_excerpt'
  | 'article_excerpt'
  | 'overview'
  | 'web_snippet'
  | 'kb_rag_chunk';

export type SourceFreshness = 'live' | 'cached' | 'archived_sample';

export type EvidenceRelevance =
  | 'direct'
  | 'supporting'
  | 'background'
  | 'unrelated';

export type AssessmentVerdict =
  | 'answered'
  | 'missing_condition'
  | 'insufficient_evidence';

export type AssessmentServiceStatus =
  | 'ok'
  | 'empty_search'
  | 'service_unavailable'
  | 'offline_sample_rules';

export interface ReaderContext {
  rawText: string;
  goal?: string;
  constraints?: string;
  sessionScopeId?: string;
}

export interface EvidenceSourceItem {
  sourceId: string;
  kind: EvidenceSourceKind;
  excerptKind: EvidenceExcerptKind;
  kindLabel: string;
  title: string;
  url: string;
  text: string;
  fetchedAt: string;
  freshness: SourceFreshness;
  isPublicSample: boolean;
  authorName: string | null;
  authorBadge: string | null;
  voteUpCount: number | null;
  commentCount: number | null;
  publishedAt: string | null;
  host: string;
  belongsToQuestion: boolean;
}

export interface VerifiedCitation {
  sourceId: string;
  sourceKind: EvidenceSourceKind;
  excerptKind: EvidenceExcerptKind;
  sourceKindLabel: string;
  sourceTitle: string;
  sourceUrl: string;
  quote: string;
  matchStart: number;
  matchEnd: number;
  relevance: EvidenceRelevance;
  applicabilityCondition: string;
  relationToContext: string;
  verified: true;
}

export interface EvidenceConflictItem {
  summary: string;
  sideA: {
    sourceId: string;
    condition: string;
    claim: string;
  };
  sideB: {
    sourceId: string;
    condition: string;
    claim: string;
  };
}

export interface FollowUpQuestion {
  id: string;
  sourceId: string;
  anchorQuote: string;
  matchStart: number;
  matchEnd: number;
  missingCondition: string;
  question: string;
  distinguishes: string;
  resolvedByLookup?: boolean;
  resolvedBySourceId?: string;
  resolvedExplanation?: string;
}

export interface EvidenceAssessment {
  schemaVersion: 'route-a-v1';
  questionId: string;
  questionUrl: string;
  questionTitle: string;
  evidenceVersion: string;
  readerContext: ReaderContext;
  verdict: AssessmentVerdict;
  serviceStatus: AssessmentServiceStatus;
  scopeNotice: string;
  summary: string;
  citations: VerifiedCitation[];
  applicableConditions: string[];
  missingConditions: string[];
  hasConflict: boolean;
  conflicts: EvidenceConflictItem[];
  followUp: FollowUpQuestion | null;
  droppedUnverifiedCount: number;
  isPublicSample: boolean;
  analyzedAt: string;
  analysisMode: 'llm_verified' | 'rule_engine_verified';
  source: DataOrigin;
}

export type ExperienceNoteVisibility =
  | 'private_draft'
  | 'invite_participants'
  | 'public_case';

export type ExperienceNoteStatus =
  | 'pending_reply'
  | 'replied_unconfirmed'
  | 'confirmed'
  | 'withdrawn';

export type RespondentRelation =
  | 'original_author'
  | 'peer_practitioner'
  | 'self_reported';

export interface ExperienceNote {
  noteId: string;
  questionId: string;
  questionUrl: string;
  questionTitle: string;
  sourceId: string;
  anchorQuote: string;
  evidenceVersion: string;
  followUpQuestion: string;
  respondentOriginalText: string;
  confirmedSummary: string;
  applicableConditions: string;
  exceptionConditions: string;
  publicSupportingLinks: string[];
  visibility: ExperienceNoteVisibility;
  status: ExperienceNoteStatus;
  revision: number;
  respondentRelation: RespondentRelation;
  respondentDisplayName: string;
  updatedAt: string;
  confirmedAt?: string;
}

export type UsageFeedbackOutcome =
  | 'changed_decision'
  | 'confirmed_decision'
  | 'need_more_verification'
  | 'not_helpful';

export interface NoteUsageFeedback {
  feedbackId: string;
  noteId: string;
  noteRevision: number;
  readerContext: string;
  outcome: UsageFeedbackOutcome;
  reason?: string;
  recordedAt: string;
}

export interface EvidencePayload {
  target: QuestionTarget;
  answers: ZhihuAnswerSummary[];
  gems: ZhihuSearchGem[];
  zhida: ZhidaBaseline;
  fetchedAt: string;
  dataSource: {
    answers: DataOrigin;
    gems: DataOrigin;
    zhida: DataOrigin;
  };
  bountyItem?: DemandBountyItem;
  sources?: EvidenceSourceItem[];
  evidenceVersion?: string;
  isPublicSample?: boolean;
  readerContext?: ReaderContext;
  serviceStatus?: AssessmentServiceStatus;
}

export interface BlindSpotGap {
  id: string;
  title: string;
  whyMissed: string;
  evidenceCue: string;
  interviewHook: string;
  severity: 'critical' | 'high' | 'medium';
}

export interface BlindSpotReport {
  questionId: string;
  questionUrl: string;
  questionTitle: string;
  consensusPoints: string[];
  kanshanRoast: string;
  blindSpots: BlindSpotGap[];
  bountyBulletin: string;
  generatedAt: string;
  source?: DataOrigin;
  assessment?: EvidenceAssessment;
  sources?: EvidenceSourceItem[];
}

export interface GlobalWebEvidenceItem {
  title: string;
  url: string;
  host: string;
  snippet: string;
  authorName?: string;
  editTime?: number;
  authorityLevel?: string;
  isExternal: boolean;
}

export interface BlindSpotWebLookupResult {
  blindSpotId: string;
  blindSpotTitle: string;
  searchQuery: string;
  searchDbUsed: 'realtime' | 'all' | 'fallback';
  directSummary: string;
  keyFindings: string[];
  stillUnanswered: string;
  sources: GlobalWebEvidenceItem[];
  source: DataOrigin;
  fetchedAt: string;
  readerContext?: ReaderContext;
  verifiedSources?: EvidenceSourceItem[];
  verifiedCitations?: VerifiedCitation[];
  closesFollowUp?: boolean;
  closedBySourceId?: string;
  closureReason?: string;
  droppedUnverifiedCount?: number;
  serviceStatus?: AssessmentServiceStatus;
}

export interface AntiSlopAudit {
  specificityScore: number;
  passed: boolean;
  blocked: boolean;
  verdict: 'REAL_INSIDER' | 'BORDERLINE' | 'AI_SLOP_SUSPECT';
  reasons: string[];
  followUpChallenge: string;
  extractedFacts: string[];
}

export interface InterviewTurn {
  round: 1 | 2 | 3;
  question: string;
  quickCapsules: string[];
  slopSample?: string;
  insiderSample?: string;
  userAnswer?: string;
  audit?: AntiSlopAudit;
}

export interface InterviewState {
  questionId: string;
  questionTitle?: string;
  blindSpotId: string;
  blindSpotTitle?: string;
  currentRound: 1 | 2 | 3;
  turns: InterviewTurn[];
  completed: boolean;
  attachedKnowledgeIds: string[];
  kanshanMood?: KanshanMood;
  kanshanLine?: string;
  source?: DataOrigin;
}

export interface KnowledgeDelta {
  poeScore: number;
  informationGainScore: number;
  gatePassed: boolean;
  zhidaVagueClaims: string[];
  addedFirstHandFacts: string[];
  auditComment: string;
}

export type AnswerTone = 'sharp_veteran' | 'hardcore_architect' | 'sincere_peer';

export interface SynthesizeResult {
  draftMarkdown: string;
  tone: AnswerTone;
  delta: KnowledgeDelta;
  traceabilityFooter: string;
  canPublish: boolean;
  source?: DataOrigin;
}

export interface KnowledgeBaseSummary {
  knowledgeBaseId: string;
  name: string;
  description: string;
  isDefault: boolean;
  contentCount: number;
  visibility: string;
}

export interface KnowledgeSnippet {
  id: string;
  title: string;
  summary: string;
  metricsTag: string;
  source: 'zhihu_kb' | 'verified_vault' | 'insider_note';
  updatedAt: string;
}

export interface KnowledgeSyncResult {
  synced: boolean;
  zhihuSynced: boolean;
  knowledgeBaseId: string;
  recallContentId?: string;
  fileName: string;
  bountyStatus: DemandStatus;
  updatedBoard: DemandBountyItem[];
  vaultEntry: KnowledgeSnippet;
  message: string;
}

export interface ExtensionModule {
  id: string;
  name: string;
  badge?: string;
  description: string;
  entryStage: WorkbenchStage;
  enabled: boolean;
  order: number;
}

export interface PresetDataset {
  id: string;
  topicTag: string;
  searchQuery: string;
  target: QuestionTarget;
  evidence: Omit<EvidencePayload, 'bountyItem'>;
}

export interface PresetsIndexFile {
  version: string;
  generatedAt: string;
  insiderProfiles: InsiderProfile[];
  demandBoard: DemandBountyItem[];
  presets: PresetDataset[];
}
