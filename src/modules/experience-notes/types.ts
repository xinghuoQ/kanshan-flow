import type {
  EvidenceExcerptKind,
  EvidenceSourceKind,
  ExperienceNoteStatus,
  ExperienceNoteVisibility,
  NoteUsageFeedback,
  RespondentRelation,
  UsageFeedbackOutcome,
} from '@/types/domain';

export interface NoteDialogueTurn {
  round: 1 | 2 | 3;
  question: string;
  answer: string;
  answeredAt: string;
  clarificationAsked?: string;
  markedUnclear?: boolean;
}

export interface ExperienceNoteRecord {
  id: string;
  publicId: string;
  readerToken: string;
  respondentToken: string;
  idempotencyKey?: string;

  // Public anchor & question context (never contains reader private notes)
  questionId: string;
  questionUrl: string;
  questionTitle: string;
  sourceId: string;
  sourceKind: EvidenceSourceKind;
  sourceKindLabel: string;
  excerptKind: EvidenceExcerptKind;
  sourceTitle: string;
  sourceUrl: string;
  anchorQuote: string;
  evidenceVersion: string;
  sharedCondition: string; // Only populated when reader explicitly chose to share it
  missingCondition: string;
  followUpQuestion: string;
  distinguishes: string;
  isPublicSampleSource: boolean;

  // Respondent's dialogue & editable structured fields
  dialogueTurns: NoteDialogueTurn[];
  respondentRelation: RespondentRelation;
  respondentDisplayName: string;
  respondentOriginalText: string;
  confirmedSummary: string;
  applicableConditions: string;
  exceptionConditions: string;
  publicSupportingLinks: string[];

  // Lifecycle, visibility & optimistic version control
  visibility: ExperienceNoteVisibility;
  status: ExperienceNoteStatus;
  revision: number;
  confirmedRevision: number | null;
  createdAt: string;
  updatedAt: string;
  confirmedAt: string | null;
  withdrawnAt: string | null;

  // Third-reader voluntary usage feedback (never fabricated by system)
  usageFeedbacks: NoteUsageFeedback[];
}

export interface CreateInviteInput {
  idempotencyKey?: string;
  questionId: string;
  questionUrl: string;
  questionTitle: string;
  sourceId: string;
  sourceKind: EvidenceSourceKind;
  sourceKindLabel: string;
  excerptKind: EvidenceExcerptKind;
  sourceTitle: string;
  sourceUrl: string;
  anchorQuote: string;
  evidenceVersion: string;
  sharedCondition?: string;
  missingCondition: string;
  followUpQuestion: string;
  distinguishes: string;
  isPublicSampleSource?: boolean;
}

export interface CreateInviteResult {
  id: string;
  publicId: string;
  readerToken: string;
  respondentToken: string;
  readerPath: string;
  respondentPath: string;
  publicPath: string;
  reusedExisting: boolean;
  status: ExperienceNoteStatus;
  revision: number;
  createdAt: string;
  storageMode: 'file_persistent' | 'tmpdir_fallback';
}

export interface SaveRespondentDraftInput {
  expectedRevision: number;
  dialogueTurns?: NoteDialogueTurn[];
  respondentRelation?: RespondentRelation;
  respondentDisplayName?: string;
  respondentOriginalText?: string;
  confirmedSummary?: string;
  applicableConditions?: string;
  exceptionConditions?: string;
  publicSupportingLinks?: string[];
  visibility?: ExperienceNoteVisibility;
}

export interface ConfirmNoteInput {
  expectedRevision: number;
  visibility: ExperienceNoteVisibility;
  respondentRelation?: RespondentRelation;
  respondentDisplayName?: string;
  respondentOriginalText?: string;
  confirmedSummary?: string;
  applicableConditions?: string;
  exceptionConditions?: string;
  publicSupportingLinks?: string[];
}

export interface SubmitUsageFeedbackInput {
  readerContext?: string;
  outcome: UsageFeedbackOutcome;
  reason?: string;
  noteRevision?: number;
}

/**
 * Projected view for Respondent B (full edit, confirm, withdraw permissions).
 */
export interface RespondentWorkspaceView {
  role: 'respondent';
  publicId: string;
  publicPath: string;
  questionId: string;
  questionUrl: string;
  questionTitle: string;
  sourceId: string;
  sourceKind: EvidenceSourceKind;
  sourceKindLabel: string;
  excerptKind: EvidenceExcerptKind;
  sourceTitle: string;
  sourceUrl: string;
  anchorQuote: string;
  evidenceVersion: string;
  sharedCondition: string;
  missingCondition: string;
  followUpQuestion: string;
  distinguishes: string;
  isPublicSampleSource: boolean;
  dialogueTurns: NoteDialogueTurn[];
  respondentRelation: RespondentRelation;
  respondentDisplayName: string;
  respondentOriginalText: string;
  confirmedSummary: string;
  applicableConditions: string;
  exceptionConditions: string;
  publicSupportingLinks: string[];
  visibility: ExperienceNoteVisibility;
  status: ExperienceNoteStatus;
  revision: number;
  confirmedRevision: number | null;
  createdAt: string;
  updatedAt: string;
  confirmedAt: string | null;
  withdrawnAt: string | null;
}

/**
 * Projected view for Reader A (read-only progress & authorized reply; NEVER contains respondentToken).
 */
export interface ReaderInviteView {
  role: 'reader';
  publicId: string;
  publicPath: string;
  questionId: string;
  questionUrl: string;
  questionTitle: string;
  sourceId: string;
  sourceKindLabel: string;
  sourceTitle: string;
  sourceUrl: string;
  anchorQuote: string;
  evidenceVersion: string;
  sharedCondition: string;
  missingCondition: string;
  followUpQuestion: string;
  distinguishes: string;
  isPublicSampleSource: boolean;
  status: ExperienceNoteStatus;
  visibility: ExperienceNoteVisibility;
  revision: number;
  confirmedRevision: number | null;
  createdAt: string;
  updatedAt: string;
  confirmedAt: string | null;
  withdrawnAt: string | null;
  // Populated ONLY when B confirmed and chose invite_participants or public_case (never private_draft or withdrawn)
  authorizedReply: {
    respondentRelation: RespondentRelation;
    respondentDisplayName: string;
    respondentOriginalText: string;
    confirmedSummary: string;
    applicableConditions: string;
    exceptionConditions: string;
    publicSupportingLinks: string[];
  } | null;
  canPublishPublicly: boolean;
}

/**
 * Projected public view for Third Reader C (strictly read-only, zero private tokens).
 */
export interface PublicNoteView {
  role: 'public_reader';
  publicId: string;
  questionId: string;
  questionUrl: string;
  questionTitle: string;
  sourceId: string;
  sourceKind: EvidenceSourceKind;
  sourceKindLabel: string;
  excerptKind: EvidenceExcerptKind;
  sourceTitle: string;
  sourceUrl: string;
  anchorQuote: string;
  evidenceVersion: string;
  sharedCondition: string;
  missingCondition: string;
  followUpQuestion: string;
  distinguishes: string;
  isPublicSampleSource: boolean;
  status: 'confirmed' | 'withdrawn';
  revision: number;
  confirmedRevision: number | null;
  hasNewerUpdate: boolean;
  requestedRevision?: number;
  confirmedAt: string | null;
  updatedAt: string;
  withdrawnAt: string | null;
  // Null when status === 'withdrawn' — withdrawn original text is NEVER returned
  content: {
    respondentRelation: RespondentRelation;
    respondentDisplayName: string;
    identityNotice: string;
    respondentOriginalText: string;
    confirmedSummary: string;
    applicableConditions: string;
    exceptionConditions: string;
    publicSupportingLinks: string[];
  } | null;
  usageFeedbackSummary: {
    total: number;
    changed_decision: number;
    confirmed_decision: number;
    need_more_verification: number;
    not_helpful: number;
  };
  recentFeedbacks: Array<{
    feedbackId: string;
    noteRevision: number;
    readerContext: string;
    outcome: UsageFeedbackOutcome;
    reason?: string;
    recordedAt: string;
  }>;
}
