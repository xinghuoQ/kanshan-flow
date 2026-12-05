import crypto from 'node:crypto';
import type {
  ExperienceNoteVisibility,
  NoteUsageFeedback,
  RespondentRelation,
} from '@/types/domain';
import { getExperienceNoteStore, type ExperienceNoteStore } from './store';
import type {
  ConfirmNoteInput,
  CreateInviteInput,
  CreateInviteResult,
  ExperienceNoteRecord,
  PublicNoteView,
  ReaderInviteView,
  RespondentWorkspaceView,
  SaveRespondentDraftInput,
  SubmitUsageFeedbackInput,
} from './types';

export class NoteError extends Error {
  status: number;
  code: string;
  currentRevision?: number;

  constructor(
    message: string,
    status: number,
    code: string,
    currentRevision?: number
  ) {
    super(message);
    this.name = 'NoteError';
    this.status = status;
    this.code = code;
    this.currentRevision = currentRevision;
  }
}

function generateUnguessableToken(prefix: string, bytes = 14): string {
  return `${prefix}_${crypto.randomBytes(bytes).toString('base64url')}`;
}

function sanitizeHttpLinks(links?: string[]): string[] {
  if (!Array.isArray(links)) return [];
  const valid: string[] = [];
  const seen = new Set<string>();
  for (const raw of links) {
    const trimmed = String(raw ?? '').trim();
    if (!trimmed) continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') continue;
      const clean = parsed.toString();
      if (!seen.has(clean)) {
        seen.add(clean);
        valid.push(clean);
      }
    } catch {
      // Ignore invalid URLs
    }
    if (valid.length >= 5) break;
  }
  return valid;
}

function normalizeVisibility(raw?: string): ExperienceNoteVisibility {
  if (
    raw === 'private_draft' ||
    raw === 'invite_participants' ||
    raw === 'public_case'
  ) {
    return raw;
  }
  return 'private_draft';
}

function normalizeRelation(raw?: string): RespondentRelation {
  if (
    raw === 'original_author' ||
    raw === 'peer_practitioner' ||
    raw === 'self_reported'
  ) {
    return raw;
  }
  return 'self_reported';
}

export function describeRespondentRelation(
  relation: RespondentRelation
): string {
  if (relation === 'original_author') {
    return '受访者自述为原答主/原作者（未经平台账号核验）';
  }
  if (relation === 'peer_practitioner') {
    return '受访者自述为同类场景亲历者/同行（非原答主）';
  }
  return '受访者自述（未核实身份）';
}

function projectToRespondentView(
  rec: ExperienceNoteRecord
): RespondentWorkspaceView {
  return {
    role: 'respondent',
    publicId: rec.publicId,
    publicPath: `/notes/${rec.publicId}`,
    questionId: rec.questionId,
    questionUrl: rec.questionUrl,
    questionTitle: rec.questionTitle,
    sourceId: rec.sourceId,
    sourceKind: rec.sourceKind,
    sourceKindLabel: rec.sourceKindLabel,
    excerptKind: rec.excerptKind,
    sourceTitle: rec.sourceTitle,
    sourceUrl: rec.sourceUrl,
    anchorQuote: rec.anchorQuote,
    evidenceVersion: rec.evidenceVersion,
    sharedCondition: rec.sharedCondition,
    missingCondition: rec.missingCondition,
    followUpQuestion: rec.followUpQuestion,
    distinguishes: rec.distinguishes,
    isPublicSampleSource: rec.isPublicSampleSource,
    dialogueTurns: rec.dialogueTurns,
    respondentRelation: rec.respondentRelation,
    respondentDisplayName: rec.respondentDisplayName,
    respondentOriginalText: rec.respondentOriginalText,
    confirmedSummary: rec.confirmedSummary,
    applicableConditions: rec.applicableConditions,
    exceptionConditions: rec.exceptionConditions,
    publicSupportingLinks: rec.publicSupportingLinks,
    visibility: rec.visibility,
    status: rec.status,
    revision: rec.revision,
    confirmedRevision: rec.confirmedRevision,
    createdAt: rec.createdAt,
    updatedAt: rec.updatedAt,
    confirmedAt: rec.confirmedAt,
    withdrawnAt: rec.withdrawnAt,
  };
}

function projectToReaderView(rec: ExperienceNoteRecord): ReaderInviteView {
  const canReaderSeeReply =
    rec.status === 'confirmed' &&
    (rec.visibility === 'invite_participants' ||
      rec.visibility === 'public_case');

  return {
    role: 'reader',
    publicId: rec.publicId,
    publicPath: `/notes/${rec.publicId}`,
    questionId: rec.questionId,
    questionUrl: rec.questionUrl,
    questionTitle: rec.questionTitle,
    sourceId: rec.sourceId,
    sourceKindLabel: rec.sourceKindLabel,
    sourceTitle: rec.sourceTitle,
    sourceUrl: rec.sourceUrl,
    anchorQuote: rec.anchorQuote,
    evidenceVersion: rec.evidenceVersion,
    sharedCondition: rec.sharedCondition,
    missingCondition: rec.missingCondition,
    followUpQuestion: rec.followUpQuestion,
    distinguishes: rec.distinguishes,
    isPublicSampleSource: rec.isPublicSampleSource,
    status: rec.status,
    visibility: rec.visibility,
    revision: rec.revision,
    confirmedRevision: rec.confirmedRevision,
    createdAt: rec.createdAt,
    updatedAt: rec.updatedAt,
    confirmedAt: rec.confirmedAt,
    withdrawnAt: rec.withdrawnAt,
    authorizedReply: canReaderSeeReply
      ? {
          respondentRelation: rec.respondentRelation,
          respondentDisplayName: rec.respondentDisplayName || '受访者',
          respondentOriginalText: rec.respondentOriginalText,
          confirmedSummary: rec.confirmedSummary,
          applicableConditions: rec.applicableConditions,
          exceptionConditions: rec.exceptionConditions,
          publicSupportingLinks: rec.publicSupportingLinks,
        }
      : null,
    canPublishPublicly:
      rec.status === 'confirmed' && rec.visibility === 'public_case',
  };
}

function projectToPublicView(
  rec: ExperienceNoteRecord,
  requestedRevision?: number
): PublicNoteView | null {
  // Withdrawn public notes show only a tombstone without original text
  if (rec.status === 'withdrawn') {
    return {
      role: 'public_reader',
      publicId: rec.publicId,
      questionId: rec.questionId,
      questionUrl: rec.questionUrl,
      questionTitle: rec.questionTitle,
      sourceId: rec.sourceId,
      sourceKind: rec.sourceKind,
      sourceKindLabel: rec.sourceKindLabel,
      excerptKind: rec.excerptKind,
      sourceTitle: rec.sourceTitle,
      sourceUrl: rec.sourceUrl,
      anchorQuote: rec.anchorQuote,
      evidenceVersion: rec.evidenceVersion,
      sharedCondition: rec.sharedCondition,
      missingCondition: rec.missingCondition,
      followUpQuestion: rec.followUpQuestion,
      distinguishes: rec.distinguishes,
      isPublicSampleSource: rec.isPublicSampleSource,
      status: 'withdrawn',
      revision: rec.revision,
      confirmedRevision: null,
      hasNewerUpdate: false,
      requestedRevision,
      confirmedAt: null,
      updatedAt: rec.updatedAt,
      withdrawnAt: rec.withdrawnAt,
      content: null,
      usageFeedbackSummary: {
        total: 0,
        changed_decision: 0,
        confirmed_decision: 0,
        need_more_verification: 0,
        not_helpful: 0,
      },
      recentFeedbacks: [],
    };
  }

  // Strictly block unconfirmed, private_draft, and invite_participants from anonymous public access
  if (rec.status !== 'confirmed' || rec.visibility !== 'public_case') {
    return null;
  }

  const summary = {
    total: rec.usageFeedbacks.length,
    changed_decision: 0,
    confirmed_decision: 0,
    need_more_verification: 0,
    not_helpful: 0,
  };
  for (const fb of rec.usageFeedbacks) {
    summary[fb.outcome] += 1;
  }

  const hasNewerUpdate =
    typeof requestedRevision === 'number' &&
    Number.isFinite(requestedRevision) &&
    rec.confirmedRevision !== null &&
    requestedRevision < rec.confirmedRevision;

  return {
    role: 'public_reader',
    publicId: rec.publicId,
    questionId: rec.questionId,
    questionUrl: rec.questionUrl,
    questionTitle: rec.questionTitle,
    sourceId: rec.sourceId,
    sourceKind: rec.sourceKind,
    sourceKindLabel: rec.sourceKindLabel,
    excerptKind: rec.excerptKind,
    sourceTitle: rec.sourceTitle,
    sourceUrl: rec.sourceUrl,
    anchorQuote: rec.anchorQuote,
    evidenceVersion: rec.evidenceVersion,
    sharedCondition: rec.sharedCondition,
    missingCondition: rec.missingCondition,
    followUpQuestion: rec.followUpQuestion,
    distinguishes: rec.distinguishes,
    isPublicSampleSource: rec.isPublicSampleSource,
    status: 'confirmed',
    revision: rec.revision,
    confirmedRevision: rec.confirmedRevision,
    hasNewerUpdate,
    requestedRevision,
    confirmedAt: rec.confirmedAt,
    updatedAt: rec.updatedAt,
    withdrawnAt: null,
    content: {
      respondentRelation: rec.respondentRelation,
      respondentDisplayName: rec.respondentDisplayName || '受访者（匿名）',
      identityNotice: describeRespondentRelation(rec.respondentRelation),
      respondentOriginalText: rec.respondentOriginalText,
      confirmedSummary: rec.confirmedSummary,
      applicableConditions: rec.applicableConditions,
      exceptionConditions: rec.exceptionConditions,
      publicSupportingLinks: rec.publicSupportingLinks,
    },
    usageFeedbackSummary: summary,
    recentFeedbacks: rec.usageFeedbacks.slice(0, 10).map((f) => ({
      feedbackId: f.feedbackId,
      noteRevision: f.noteRevision,
      readerContext: f.readerContext,
      outcome: f.outcome,
      ...(f.reason ? { reason: f.reason } : {}),
      recordedAt: f.recordedAt,
    })),
  };
}

export async function createExperienceInvite(
  input: CreateInviteInput,
  store: ExperienceNoteStore = getExperienceNoteStore()
): Promise<CreateInviteResult> {
  const anchorQuote = (input.anchorQuote ?? '').trim();
  const followUpQuestion = (input.followUpQuestion ?? '').trim();
  const sourceId = (input.sourceId ?? '').trim();

  if (!anchorQuote || !followUpQuestion || !sourceId) {
    throw new NoteError(
      '创建追问邀请必须包含来源编号、公开原句和具体追问问题。',
      400,
      'INVALID_INVITE_INPUT'
    );
  }

  // Idempotent return on repeated click or network retry
  const cleanIdempotency = input.idempotencyKey?.trim();
  if (cleanIdempotency) {
    const existing = await store.findByIdempotencyKey(cleanIdempotency);
    if (existing) {
      return {
        id: existing.id,
        publicId: existing.publicId,
        readerToken: existing.readerToken,
        respondentToken: existing.respondentToken,
        readerPath: `/invite/${existing.readerToken}`,
        respondentPath: `/reply/${existing.respondentToken}`,
        publicPath: `/notes/${existing.publicId}`,
        reusedExisting: true,
        status: existing.status,
        revision: existing.revision,
        createdAt: existing.createdAt,
        storageMode: store.storageMode,
      };
    }
  }

  const now = new Date().toISOString();
  const id = generateUnguessableToken('inv', 10);
  const publicId = generateUnguessableToken('note', 12);
  const readerToken = generateUnguessableToken('rdr', 16);
  const respondentToken = generateUnguessableToken('rsp', 16);

  const record: ExperienceNoteRecord = {
    id,
    publicId,
    readerToken,
    respondentToken,
    ...(cleanIdempotency ? { idempotencyKey: cleanIdempotency } : {}),
    questionId: (input.questionId ?? '').trim() || 'topic',
    questionUrl: (input.questionUrl ?? '').trim() || 'https://www.zhihu.com',
    questionTitle: (input.questionTitle ?? '').trim() || '知乎原文追问',
    sourceId,
    sourceKind: input.sourceKind || 'answer_summary',
    sourceKindLabel: (input.sourceKindLabel ?? '').trim() || '回答摘要',
    excerptKind: input.excerptKind || 'summary_excerpt',
    sourceTitle: (input.sourceTitle ?? '').trim() || input.questionTitle || '原文出处',
    sourceUrl: (input.sourceUrl ?? '').trim() || input.questionUrl || 'https://www.zhihu.com',
    anchorQuote: anchorQuote.slice(0, 600),
    evidenceVersion: (input.evidenceVersion ?? '').trim() || 'ev_unknown',
    sharedCondition: (input.sharedCondition ?? '').trim().slice(0, 240),
    missingCondition: (input.missingCondition ?? '').trim().slice(0, 300),
    followUpQuestion: followUpQuestion.slice(0, 300),
    distinguishes: (input.distinguishes ?? '').trim().slice(0, 300),
    isPublicSampleSource: Boolean(input.isPublicSampleSource),
    dialogueTurns: [],
    respondentRelation: 'self_reported',
    respondentDisplayName: '',
    respondentOriginalText: '',
    confirmedSummary: '',
    applicableConditions: '',
    exceptionConditions: '',
    publicSupportingLinks: [],
    visibility: 'private_draft',
    status: 'pending_reply',
    revision: 1,
    confirmedRevision: null,
    createdAt: now,
    updatedAt: now,
    confirmedAt: null,
    withdrawnAt: null,
    usageFeedbacks: [],
  };

  await store.saveRecord(record);

  return {
    id: record.id,
    publicId: record.publicId,
    readerToken: record.readerToken,
    respondentToken: record.respondentToken,
    readerPath: `/invite/${record.readerToken}`,
    respondentPath: `/reply/${record.respondentToken}`,
    publicPath: `/notes/${record.publicId}`,
    reusedExisting: false,
    status: record.status,
    revision: record.revision,
    createdAt: record.createdAt,
    storageMode: store.storageMode,
  };
}

export async function getReaderInviteView(
  readerToken: string,
  store: ExperienceNoteStore = getExperienceNoteStore()
): Promise<ReaderInviteView | null> {
  const rec = await store.findByReaderToken(readerToken);
  if (!rec) return null;
  return projectToReaderView(rec);
}

export async function getRespondentWorkspaceView(
  respondentToken: string,
  store: ExperienceNoteStore = getExperienceNoteStore()
): Promise<RespondentWorkspaceView | null> {
  const rec = await store.findByRespondentToken(respondentToken);
  if (!rec) return null;
  return projectToRespondentView(rec);
}

export async function getPublicNoteView(
  publicId: string,
  requestedRevision?: number,
  store: ExperienceNoteStore = getExperienceNoteStore()
): Promise<PublicNoteView | null> {
  const rec = await store.findByPublicId(publicId);
  if (!rec) return null;
  return projectToPublicView(rec, requestedRevision);
}

export async function saveRespondentDraft(
  respondentToken: string,
  input: SaveRespondentDraftInput,
  store: ExperienceNoteStore = getExperienceNoteStore()
): Promise<RespondentWorkspaceView> {
  const current = await store.findByRespondentToken(respondentToken);
  if (!current) {
    throw new NoteError('无效或已失效的受访者入口链接。', 404, 'NOT_FOUND');
  }
  if (current.status === 'withdrawn') {
    throw new NoteError(
      '该条补充已被本人撤回，无法继续编辑。',
      409,
      'ALREADY_WITHDRAWN',
      current.revision
    );
  }
  if (
    typeof input.expectedRevision !== 'number' ||
    input.expectedRevision !== current.revision
  ) {
    throw new NoteError(
      `内容已更新至第 ${current.revision} 版，请先刷新获取最新草稿后再保存，避免互相覆盖。`,
      409,
      'REVISION_CONFLICT',
      current.revision
    );
  }

  const nextOriginalText =
    input.respondentOriginalText !== undefined
      ? input.respondentOriginalText.trim().slice(0, 3000)
      : current.respondentOriginalText;
  const nextSummary =
    input.confirmedSummary !== undefined
      ? input.confirmedSummary.trim().slice(0, 500)
      : current.confirmedSummary;
  const nextApplicable =
    input.applicableConditions !== undefined
      ? input.applicableConditions.trim().slice(0, 600)
      : current.applicableConditions;
  const nextException =
    input.exceptionConditions !== undefined
      ? input.exceptionConditions.trim().slice(0, 600)
      : current.exceptionConditions;
  const nextLinks =
    input.publicSupportingLinks !== undefined
      ? sanitizeHttpLinks(input.publicSupportingLinks)
      : current.publicSupportingLinks;
  const nextDialogue =
    Array.isArray(input.dialogueTurns)
      ? input.dialogueTurns.slice(0, 3)
      : current.dialogueTurns;
  const nextRelation =
    input.respondentRelation !== undefined
      ? normalizeRelation(input.respondentRelation)
      : current.respondentRelation;
  const nextDisplayName =
    input.respondentDisplayName !== undefined
      ? input.respondentDisplayName.trim().slice(0, 40)
      : current.respondentDisplayName;
  const nextVisibility =
    input.visibility !== undefined
      ? normalizeVisibility(input.visibility)
      : current.visibility;

  const contentAffectingConclusionChanged =
    nextOriginalText !== current.respondentOriginalText ||
    nextSummary !== current.confirmedSummary ||
    nextApplicable !== current.applicableConditions ||
    nextException !== current.exceptionConditions ||
    JSON.stringify(nextLinks) !== JSON.stringify(current.publicSupportingLinks);

  const hasAnyReplyContent =
    nextOriginalText.length > 0 ||
    nextSummary.length > 0 ||
    nextDialogue.some((t) => t.answer.trim().length > 0);

  // Editing conclusion-affecting text invalidates prior confirmation until respondent re-confirms
  const nextStatus = !hasAnyReplyContent
    ? 'pending_reply'
    : current.status === 'confirmed' && !contentAffectingConclusionChanged
    ? 'confirmed'
    : 'replied_unconfirmed';

  const now = new Date().toISOString();
  const updated = await store.mutateRecord(current.id, (rec) => {
    if (rec.revision !== input.expectedRevision) {
      throw new NoteError(
        `内容已更新至第 ${rec.revision} 版，请先刷新后再保存。`,
        409,
        'REVISION_CONFLICT',
        rec.revision
      );
    }
    return {
      ...rec,
      dialogueTurns: nextDialogue,
      respondentRelation: nextRelation,
      respondentDisplayName: nextDisplayName,
      respondentOriginalText: nextOriginalText,
      confirmedSummary: nextSummary,
      applicableConditions: nextApplicable,
      exceptionConditions: nextException,
      publicSupportingLinks: nextLinks,
      visibility: nextVisibility,
      status: nextStatus,
      revision: rec.revision + 1,
      confirmedRevision:
        nextStatus === 'confirmed' ? rec.confirmedRevision : null,
      confirmedAt: nextStatus === 'confirmed' ? rec.confirmedAt : null,
      updatedAt: now,
    };
  });

  if (!updated) {
    throw new NoteError('记录不存在。', 404, 'NOT_FOUND');
  }
  return projectToRespondentView(updated);
}

export async function confirmExperienceNote(
  respondentToken: string,
  input: ConfirmNoteInput,
  store: ExperienceNoteStore = getExperienceNoteStore()
): Promise<{ view: RespondentWorkspaceView; alreadyConfirmed: boolean }> {
  const current = await store.findByRespondentToken(respondentToken);
  if (!current) {
    throw new NoteError('无效的受访者确认权限链接。', 404, 'NOT_FOUND');
  }
  if (current.status === 'withdrawn') {
    throw new NoteError(
      '该条补充已被撤回，无法重新确认。',
      409,
      'ALREADY_WITHDRAWN',
      current.revision
    );
  }
  if (
    typeof input.expectedRevision !== 'number' ||
    input.expectedRevision !== current.revision
  ) {
    throw new NoteError(
      `当前页面版本（第 ${input.expectedRevision} 版）已过期，最新为第 ${current.revision} 版，请先刷新核对后再确认。`,
      409,
      'REVISION_CONFLICT',
      current.revision
    );
  }

  const nextVisibility = normalizeVisibility(input.visibility);
  const nextOriginalText =
    input.respondentOriginalText !== undefined
      ? input.respondentOriginalText.trim().slice(0, 3000)
      : current.respondentOriginalText;
  const nextSummary =
    input.confirmedSummary !== undefined
      ? input.confirmedSummary.trim().slice(0, 500)
      : current.confirmedSummary || nextOriginalText.slice(0, 200);
  const nextApplicable =
    input.applicableConditions !== undefined
      ? input.applicableConditions.trim().slice(0, 600)
      : current.applicableConditions;
  const nextException =
    input.exceptionConditions !== undefined
      ? input.exceptionConditions.trim().slice(0, 600)
      : current.exceptionConditions;
  const nextLinks =
    input.publicSupportingLinks !== undefined
      ? sanitizeHttpLinks(input.publicSupportingLinks)
      : current.publicSupportingLinks;
  const nextRelation =
    input.respondentRelation !== undefined
      ? normalizeRelation(input.respondentRelation)
      : current.respondentRelation;
  const nextDisplayName =
    input.respondentDisplayName !== undefined
      ? input.respondentDisplayName.trim().slice(0, 40)
      : current.respondentDisplayName;

  if (!nextOriginalText && !nextSummary) {
    throw new NoteError(
      '请先写下你的真实经历或一句话补充，再执行确认。',
      400,
      'EMPTY_CONTENT'
    );
  }

  // Idempotent double-confirm on the exact same revision & identical content/visibility
  const sameContent =
    nextOriginalText === current.respondentOriginalText &&
    nextSummary === current.confirmedSummary &&
    nextApplicable === current.applicableConditions &&
    nextException === current.exceptionConditions &&
    nextVisibility === current.visibility &&
    nextRelation === current.respondentRelation &&
    nextDisplayName === current.respondentDisplayName &&
    JSON.stringify(nextLinks) === JSON.stringify(current.publicSupportingLinks);

  if (
    current.status === 'confirmed' &&
    current.confirmedRevision === input.expectedRevision &&
    sameContent
  ) {
    return { view: projectToRespondentView(current), alreadyConfirmed: true };
  }

  const now = new Date().toISOString();
  const updated = await store.mutateRecord(current.id, (rec) => {
    if (rec.revision !== input.expectedRevision) {
      throw new NoteError(
        `版本已更新至第 ${rec.revision} 版，请先刷新核对后再确认。`,
        409,
        'REVISION_CONFLICT',
        rec.revision
      );
    }
    const nextRevision = sameContent ? rec.revision : rec.revision + 1;
    const isPrivateOnly = nextVisibility === 'private_draft';
    return {
      ...rec,
      respondentRelation: nextRelation,
      respondentDisplayName: nextDisplayName,
      respondentOriginalText: nextOriginalText,
      confirmedSummary: nextSummary,
      applicableConditions: nextApplicable,
      exceptionConditions: nextException,
      publicSupportingLinks: nextLinks,
      visibility: nextVisibility,
      status: isPrivateOnly ? 'replied_unconfirmed' : 'confirmed',
      revision: nextRevision,
      confirmedRevision: isPrivateOnly ? null : nextRevision,
      confirmedAt: isPrivateOnly ? null : now,
      updatedAt: now,
    };
  });

  if (!updated) {
    throw new NoteError('记录不存在。', 404, 'NOT_FOUND');
  }
  return { view: projectToRespondentView(updated), alreadyConfirmed: false };
}

export async function withdrawExperienceNote(
  respondentToken: string,
  store: ExperienceNoteStore = getExperienceNoteStore()
): Promise<RespondentWorkspaceView> {
  const current = await store.findByRespondentToken(respondentToken);
  if (!current) {
    throw new NoteError('无效的受访者撤回权限链接。', 404, 'NOT_FOUND');
  }
  if (current.status === 'withdrawn') {
    return projectToRespondentView(current);
  }

  const now = new Date().toISOString();
  const updated = await store.mutateRecord(current.id, (rec) => ({
    ...rec,
    status: 'withdrawn',
    visibility: 'private_draft',
    // Clear respondent text immediately so withdrawn words cannot leak after reload
    respondentOriginalText: '',
    confirmedSummary: '',
    applicableConditions: '',
    exceptionConditions: '',
    publicSupportingLinks: [],
    dialogueTurns: [],
    confirmedRevision: null,
    confirmedAt: null,
    withdrawnAt: now,
    revision: rec.revision + 1,
    updatedAt: now,
  }));

  if (!updated) {
    throw new NoteError('记录不存在。', 404, 'NOT_FOUND');
  }
  return projectToRespondentView(updated);
}

export async function submitPublicUsageFeedback(
  publicId: string,
  input: SubmitUsageFeedbackInput,
  store: ExperienceNoteStore = getExperienceNoteStore()
): Promise<PublicNoteView> {
  const current = await store.findByPublicId(publicId);
  if (!current || current.status !== 'confirmed' || current.visibility !== 'public_case') {
    throw new NoteError(
      '仅已确认并公开展示的补注接受使用反馈。',
      404,
      'NOT_PUBLIC'
    );
  }

  const validOutcomes = new Set([
    'changed_decision',
    'confirmed_decision',
    'need_more_verification',
    'not_helpful',
  ]);
  if (!validOutcomes.has(input.outcome)) {
    throw new NoteError('无效的使用结果选项。', 400, 'INVALID_OUTCOME');
  }

  const feedback: NoteUsageFeedback = {
    feedbackId: generateUnguessableToken('fb', 8),
    noteId: current.publicId,
    noteRevision:
      typeof input.noteRevision === 'number' && Number.isFinite(input.noteRevision)
        ? input.noteRevision
        : current.confirmedRevision ?? current.revision,
    readerContext: (input.readerContext ?? '').trim().slice(0, 200) || '未填写具体处境',
    outcome: input.outcome,
    ...(input.reason?.trim() ? { reason: input.reason.trim().slice(0, 300) } : {}),
    recordedAt: new Date().toISOString(),
  };

  const updated = await store.mutateRecord(current.id, (rec) => ({
    ...rec,
    usageFeedbacks: [feedback, ...rec.usageFeedbacks].slice(0, 50),
  }));

  const view = updated ? projectToPublicView(updated) : null;
  if (!view) {
    throw new NoteError('记录不再公开。', 404, 'NOT_PUBLIC');
  }
  return view;
}
