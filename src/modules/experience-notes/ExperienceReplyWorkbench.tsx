'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ClipboardCopy,
  ExternalLink,
  Eye,
  EyeOff,
  Globe,
  HelpCircle,
  Loader2,
  Lock,
  MessageSquare,
  Quote,
  RefreshCw,
  Save,
  Send,
  Trash2,
  Users,
} from 'lucide-react';
import type {
  ExperienceNoteVisibility,
  RespondentRelation,
} from '@/types/domain';
import type { GentleFollowUpResult } from './follow-up-guide';
import type { RespondentWorkspaceView } from './types';

export interface ExperienceReplyWorkbenchProps {
  respondentToken: string;
  initialWorkspace?: RespondentWorkspaceView | null;
  standalone?: boolean;
  onBack?: () => void;
  onConfirmedPublic?: (workspace: RespondentWorkspaceView) => void;
}

const RELATION_OPTIONS: Array<{
  value: RespondentRelation;
  label: string;
  desc: string;
}> = [
  {
    value: 'peer_practitioner',
    label: '另一位亲历者 / 同行',
    desc: '我不是原答主，但在同类场景亲身经历过',
  },
  {
    value: 'original_author',
    label: '原答主 / 原作者本人（自述）',
    desc: '对外仍标注「受访者自述」，未经平台账号强制核验',
  },
  {
    value: 'self_reported',
    label: '其他亲历者（受访者自述）',
    desc: '仅以你填写的称呼展示为「受访者自述」',
  },
];

const VISIBILITY_OPTIONS: Array<{
  value: ExperienceNoteVisibility;
  label: string;
  desc: string;
  icon: React.ReactNode;
}> = [
  {
    value: 'private_draft',
    label: '仅保留私有草稿',
    desc: '只保存在你自己的链接里，发起人和外人都看不到',
    icon: <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />,
  },
  {
    value: 'invite_participants',
    label: '仅给发起追问的读者查看',
    desc: '只有持有进度链接的发起人能看到，不进入公开案例，外人无法打开',
    icon: <Users className="h-4 w-4 shrink-0" aria-hidden="true" />,
  },
  {
    value: 'public_case',
    label: '同意作为公开案例展示',
    desc: '确认后生成只读公开页，供其他处境相近的读者复用和参考（随时可撤回）',
    icon: <Globe className="h-4 w-4 shrink-0" aria-hidden="true" />,
  },
];

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export default function ExperienceReplyWorkbench({
  respondentToken,
  initialWorkspace = null,
  standalone = true,
  onBack,
  onConfirmedPublic,
}: ExperienceReplyWorkbenchProps) {
  const [workspace, setWorkspace] = useState<RespondentWorkspaceView | null>(
    initialWorkspace
  );
  const [isLoading, setIsLoading] = useState(!initialWorkspace);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Step 1: 1-3 round gentle dialogue
  const [replyDraft, setReplyDraft] = useState('');
  const [isSubmittingTurn, setIsSubmittingTurn] = useState(false);
  const [lastEvaluation, setLastEvaluation] =
    useState<GentleFollowUpResult | null>(null);
  const [showReviewPanel, setShowReviewPanel] = useState(
    Boolean(
      initialWorkspace &&
        (initialWorkspace.dialogueTurns.length > 0 ||
          initialWorkspace.respondentOriginalText ||
          initialWorkspace.status === 'confirmed')
    )
  );

  // Step 2: Review, edit & versioned confirmation form
  const [relation, setRelation] = useState<RespondentRelation>(
    initialWorkspace?.respondentRelation ?? 'peer_practitioner'
  );
  const [displayName, setDisplayName] = useState(
    initialWorkspace?.respondentDisplayName ?? ''
  );
  const [originalText, setOriginalText] = useState(
    initialWorkspace?.respondentOriginalText ?? ''
  );
  const [confirmedSummary, setConfirmedSummary] = useState(
    initialWorkspace?.confirmedSummary ?? ''
  );
  const [applicableConditions, setApplicableConditions] = useState(
    initialWorkspace?.applicableConditions ?? ''
  );
  const [exceptionConditions, setExceptionConditions] = useState(
    initialWorkspace?.exceptionConditions ?? ''
  );
  const [linksText, setLinksText] = useState(
    (initialWorkspace?.publicSupportingLinks ?? []).join('\n')
  );
  const [visibility, setVisibility] = useState<ExperienceNoteVisibility>(
    initialWorkspace?.visibility ?? 'private_draft'
  );

  const [isSaving, setIsSaving] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const [isWithdrawing, setIsWithdrawing] = useState(false);
  const [confirmWithdrawOpen, setConfirmWithdrawOpen] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [revisionConflict, setRevisionConflict] = useState<number | null>(null);
  const [copiedPublicUrl, setCopiedPublicUrl] = useState(false);

  const syncFormFromWorkspace = (ws: RespondentWorkspaceView) => {
    setWorkspace(ws);
    setRelation(ws.respondentRelation);
    setDisplayName(ws.respondentDisplayName);
    setOriginalText(ws.respondentOriginalText);
    setConfirmedSummary(ws.confirmedSummary);
    setApplicableConditions(ws.applicableConditions);
    setExceptionConditions(ws.exceptionConditions);
    setLinksText(ws.publicSupportingLinks.join('\n'));
    setVisibility(ws.visibility);
    if (
      ws.dialogueTurns.length > 0 ||
      ws.respondentOriginalText ||
      ws.status === 'confirmed'
    ) {
      setShowReviewPanel(true);
    }
  };

  const fetchWorkspace = async () => {
    setIsLoading(true);
    setLoadError(null);
    setRevisionConflict(null);
    try {
      const res = await fetch(
        `/api/notes/respondent/${encodeURIComponent(respondentToken)}`,
        { cache: 'no-store' }
      );
      const data = await res.json();
      if (!res.ok) {
        setLoadError(data.error || '未能找到对应的受访者回复链接。');
        return;
      }
      syncFormFromWorkspace(data as RespondentWorkspaceView);
    } catch {
      setLoadError('加载追问内容失败，请检查网络后重试。');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (!initialWorkspace) {
      void fetchWorkspace();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [respondentToken]);

  if (isLoading) {
    return (
      <div className="rounded-xl border border-wb-line bg-wb-card p-8 text-center shadow-wb-card">
        <Loader2 className="mx-auto h-6 w-6 animate-spin text-wb-brand" aria-hidden="true" />
        <p className="mt-3 text-xs text-wb-meta">正在读取追问原句与当前版本…</p>
      </div>
    );
  }

  if (loadError || !workspace) {
    return (
      <div className="mx-auto max-w-xl rounded-xl border border-wb-line bg-wb-card p-6 text-center shadow-wb-card">
        <AlertTriangle className="mx-auto h-7 w-7 text-wb-amber" aria-hidden="true" />
        <h2 className="mt-3 text-base font-bold text-wb-ink">无法打开受访者回复页</h2>
        <p className="mt-1.5 text-xs text-wb-body">{loadError || '链接无效或已过期。'}</p>
        <div className="mt-4">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-lg bg-wb-brand px-4 py-2 text-xs font-semibold text-white hover:bg-wb-brand-deep"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>返回看山破壁首页</span>
          </Link>
        </div>
      </div>
    );
  }

  // Withdrawn terminal state
  if (workspace.status === 'withdrawn') {
    return (
      <div className="mx-auto max-w-2xl rounded-xl border border-wb-line bg-wb-card p-6 shadow-wb-card space-y-4">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-wb-line bg-wb-paper text-wb-meta">
            <EyeOff className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <span className="rounded border border-wb-line bg-wb-paper px-2 py-0.5 text-[11px] font-semibold text-wb-body">
              状态：已撤回（版本 rev {workspace.revision}）
            </span>
            <h2 className="mt-2 text-base font-bold text-wb-ink">
              你已撤回这条原文补充
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-wb-body">
              你的原话、补充结论与适用条件已立即停止对外展示（撤回时间：
              <span className="font-mono">
                {workspace.withdrawnAt
                  ? `${workspace.withdrawnAt.slice(0, 19).replace('T', ' ')} UTC`
                  : '刚才'}
              </span>
              ）。公开链接与发起人进度页刷新后均不再显示你的回复文字。
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 border-t border-wb-line/70 pt-3">
          <a
            href={workspace.sourceUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 rounded-lg border border-wb-line bg-wb-paper px-3 py-1.5 text-xs font-semibold text-wb-body hover:text-wb-brand"
          >
            <span>查看原知乎出处</span>
            <ExternalLink className="h-3 w-3" aria-hidden="true" />
          </a>
          <Link
            href="/"
            className="inline-flex items-center gap-1 rounded-lg bg-wb-brand px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-wb-brand-deep"
          >
            <span>回到首页</span>
          </Link>
        </div>
      </div>
    );
  }

  const completedRounds = workspace.dialogueTurns.length;
  const nextRound = Math.min(3, completedRounds + 1) as 1 | 2 | 3;
  const canAddMoreTurns = completedRounds < 3;
  const activeQuestion =
    completedRounds === 0
      ? workspace.followUpQuestion
      : lastEvaluation?.nextQuestion ||
        workspace.dialogueTurns[completedRounds - 1]?.clarificationAsked ||
        '如果还有一条容易被忽略的适用前提或例外情况，可以补一句（也可以直接跳到下方核对确认）：';

  const parsedLinks = linksText
    .split(/\n+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const handleSubmitReplyTurn = async (overrideText?: string) => {
    const answerText = (overrideText ?? replyDraft).trim();
    if (!answerText || isSubmittingTurn) return;

    setIsSubmittingTurn(true);
    setActionError(null);
    setStatusMessage(null);
    setRevisionConflict(null);

    try {
      const res = await fetch(
        `/api/notes/respondent/${encodeURIComponent(respondentToken)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'reply_turn',
            expectedRevision: workspace.revision,
            round: nextRound,
            question: activeQuestion,
            answer: answerText,
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 409 && data.code === 'REVISION_CONFLICT') {
          setRevisionConflict(data.currentRevision ?? null);
        }
        setActionError(data.error || '提交回复失败，请重试。');
        return;
      }
      const nextWs = data.workspace as RespondentWorkspaceView;
      const evalRes = data.evaluation as GentleFollowUpResult;
      syncFormFromWorkspace(nextWs);
      setLastEvaluation(evalRes);
      setReplyDraft('');
      setShowReviewPanel(true);
      setStatusMessage(evalRes.gentleNote);
    } catch {
      setActionError('网络请求异常，请重试。');
    } finally {
      setIsSubmittingTurn(false);
    }
  };

  const handleSaveDraft = async () => {
    if (isSaving) return;
    setIsSaving(true);
    setActionError(null);
    setStatusMessage(null);
    setRevisionConflict(null);

    try {
      const res = await fetch(
        `/api/notes/respondent/${encodeURIComponent(respondentToken)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            expectedRevision: workspace.revision,
            respondentRelation: relation,
            respondentDisplayName: displayName,
            respondentOriginalText: originalText,
            confirmedSummary,
            applicableConditions,
            exceptionConditions,
            publicSupportingLinks: parsedLinks,
            visibility,
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 409 && data.code === 'REVISION_CONFLICT') {
          setRevisionConflict(data.currentRevision ?? null);
        }
        setActionError(data.error || '保存草稿失败。');
        return;
      }
      const updated = data as RespondentWorkspaceView;
      syncFormFromWorkspace(updated);
      setStatusMessage(
        updated.status === 'replied_unconfirmed'
          ? `已保存为第 ${updated.revision} 版草稿（尚未对外生效；如已修改结论，请点击下方确认按钮）。`
          : `已保存第 ${updated.revision} 版。`
      );
    } catch {
      setActionError('保存草稿网络异常，请重试。');
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmVersion = async () => {
    if (isConfirming) return;
    setIsConfirming(true);
    setActionError(null);
    setStatusMessage(null);
    setRevisionConflict(null);

    try {
      const res = await fetch(
        `/api/notes/respondent/${encodeURIComponent(respondentToken)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'confirm',
            expectedRevision: workspace.revision,
            visibility,
            respondentRelation: relation,
            respondentDisplayName: displayName,
            respondentOriginalText: originalText,
            confirmedSummary,
            applicableConditions,
            exceptionConditions,
            publicSupportingLinks: parsedLinks,
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 409 && data.code === 'REVISION_CONFLICT') {
          setRevisionConflict(data.currentRevision ?? null);
        }
        setActionError(data.error || '确认失败，请重试。');
        return;
      }
      const updated = data as RespondentWorkspaceView & {
        alreadyConfirmed?: boolean;
      };
      syncFormFromWorkspace(updated);
      if (updated.visibility === 'private_draft') {
        setStatusMessage(
          `已按「仅保留私有草稿」保存第 ${updated.revision} 版（未对外共享给发起人或外人）。`
        );
      } else if (updated.alreadyConfirmed) {
        setStatusMessage(
          `第 ${updated.confirmedRevision} 版已经确认过，未重复提交。`
        );
      } else {
        setStatusMessage(
          updated.visibility === 'public_case'
            ? `已确认第 ${updated.confirmedRevision} 版并设为公开只读案例！你随时可以修改重新确认或一键撤回。`
            : `已确认第 ${updated.confirmedRevision} 版，仅对发起追问的读者可见（匿名外人看不到）。`
        );
        if (updated.visibility === 'public_case') {
          onConfirmedPublic?.(updated);
        }
      }
    } catch {
      setActionError('确认提交网络异常，请重试。');
    } finally {
      setIsConfirming(false);
    }
  };

  const handleWithdraw = async () => {
    if (isWithdrawing) return;
    setIsWithdrawing(true);
    setActionError(null);
    try {
      const res = await fetch(
        `/api/notes/respondent/${encodeURIComponent(respondentToken)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'withdraw' }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        setActionError(data.error || '撤回失败，请重试。');
        return;
      }
      setWorkspace(data as RespondentWorkspaceView);
      setConfirmWithdrawOpen(false);
    } catch {
      setActionError('撤回请求网络异常，请重试。');
    } finally {
      setIsWithdrawing(false);
    }
  };

  const publicShareUrl =
    typeof window !== 'undefined' && workspace.confirmedRevision
      ? `${window.location.origin}${workspace.publicPath}?rev=${workspace.confirmedRevision}`
      : `${workspace.publicPath}${workspace.confirmedRevision ? `?rev=${workspace.confirmedRevision}` : ''}`;

  const statusBadgeText =
    workspace.status === 'confirmed'
      ? workspace.visibility === 'public_case'
        ? `已确认（第 ${workspace.confirmedRevision} 版 · 公开案例）`
        : `已确认（第 ${workspace.confirmedRevision} 版 · 仅双方可见）`
      : workspace.status === 'replied_unconfirmed'
      ? `草稿待确认（第 ${workspace.revision} 版）`
      : `待回复（第 ${workspace.revision} 版）`;

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-wb-line bg-wb-card px-4 py-3 shadow-wb-card">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {onBack ? (
            <button
              type="button"
              onClick={onBack}
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-wb-line bg-wb-paper px-2.5 py-1 font-semibold text-wb-ink hover:border-wb-brand hover:text-wb-brand"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>返回原文阅读</span>
            </button>
          ) : (
            standalone && (
              <Link
                href="/"
                className="inline-flex items-center gap-1 rounded-lg border border-wb-line bg-wb-paper px-2.5 py-1 font-semibold text-wb-ink hover:border-wb-brand hover:text-wb-brand"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>看山破壁首页</span>
              </Link>
            )
          )}
          <span className="rounded border border-wb-brand/30 bg-wb-brand-tint px-2 py-0.5 font-semibold text-wb-brand">
            受访者专属回复与确认台
          </span>
        </div>

        <span className="rounded border border-wb-line bg-wb-paper px-2.5 py-1 font-mono text-[11px] font-semibold text-wb-body">
          {statusBadgeText}
        </span>
      </div>

      {/* Anchored Original Context Card */}
      <section className="rounded-xl border border-wb-line bg-wb-card p-4 shadow-wb-card sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-wb-meta">
          <span>原知乎问题：{workspace.questionTitle}</span>
          <a
            href={workspace.sourceUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 font-semibold text-wb-brand hover:underline"
          >
            <span>查看知乎原文 ({workspace.sourceId})</span>
            <ExternalLink className="h-3 w-3" aria-hidden="true" />
          </a>
        </div>

        <div className="rounded-r-lg border-l-[3px] border-wb-brand bg-wb-paper px-3.5 py-2.5">
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-wb-ink">
            <Quote className="h-3.5 w-3.5 text-wb-brand" aria-hidden="true" />
            <span>
              锚定原文（{workspace.sourceKindLabel} · {workspace.sourceTitle}）
            </span>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-wb-ink sm:text-sm">
            “{workspace.anchorQuote}”
          </p>
        </div>

        {workspace.sharedCondition && (
          <div className="rounded-lg bg-wb-paper px-3 py-2 text-xs text-wb-body">
            <strong className="text-wb-ink">提问读者确认分享的处境条件：</strong>
            {workspace.sharedCondition}
          </div>
        )}

        <div className="rounded-lg border border-wb-brand/30 bg-wb-brand-tint/40 p-3 text-xs sm:text-sm">
          <div className="font-bold text-wb-ink">想向你核实的一个条件：</div>
          <p className="mt-1 font-semibold text-wb-brand">
            {workspace.followUpQuestion}
          </p>
          {workspace.distinguishes && (
            <p className="mt-1 text-xs text-wb-body">
              回答意义：{workspace.distinguishes}
            </p>
          )}
        </div>
      </section>

      {/* Banners */}
      {revisionConflict !== null && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-wb-amber/50 bg-wb-amber-tint px-4 py-3 text-xs text-wb-amber"
        >
          <span className="font-semibold">
            版本冲突：另一处已更新至第 {revisionConflict} 版，为防互相覆盖已拦下本次提交。
          </span>
          <button
            type="button"
            onClick={() => void fetchWorkspace()}
            className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-wb-amber px-3 py-1 font-semibold text-white"
          >
            <RefreshCw className="h-3 w-3" aria-hidden="true" />
            <span>刷新获取最新版</span>
          </button>
        </div>
      )}

      {actionError && (
        <div
          role="alert"
          className="rounded-xl border border-wb-rose/40 bg-wb-rose-tint px-4 py-2.5 text-xs font-semibold text-wb-rose"
        >
          {actionError}
        </div>
      )}

      {statusMessage && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-xl border border-wb-ok/40 bg-wb-ok-tint px-4 py-2.5 text-xs font-semibold text-wb-ok"
        >
          {statusMessage}
        </div>
      )}

      {/* STEP 1: Gentle 1–3 Round Dialogue (Round 1 can finish immediately; qualitative friendly) */}
      <section className="rounded-xl border border-wb-line bg-wb-card p-4 shadow-wb-card sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <MessageSquare className="h-4 w-4 text-wb-brand" aria-hidden="true" />
            <h2 className="text-sm font-bold text-wb-ink sm:text-base">
              第一步：用大白话回答这一个条件（最多 3 轮，第 1 轮即可结束）
            </h2>
          </div>
          <span className="font-mono text-xs text-wb-meta">
            已答 {completedRounds}/3 轮
          </span>
        </div>

        <p className="text-xs leading-relaxed text-wb-meta">
          不必强凑数字，具体的定性经历同样有效（例如“当时唯一能值班的人离开后，我们才换方案”）。记不清也可以直接点「记不清」。
        </p>

        {/* Prior dialogue turns */}
        {workspace.dialogueTurns.length > 0 && (
          <div className="space-y-2.5">
            {workspace.dialogueTurns.map((turn) => (
              <div
                key={turn.round}
                className="rounded-lg border border-wb-line bg-wb-paper p-3 text-xs space-y-1"
              >
                <div className="font-semibold text-wb-meta">
                  第 {turn.round} 轮 · {turn.question}
                </div>
                <p className="whitespace-pre-line font-medium text-wb-ink leading-relaxed">
                  {turn.answer}
                </p>
              </div>
            ))}
          </div>
        )}

        {canAddMoreTurns && (
          <div className="space-y-2.5">
            <label
              htmlFor="respondent-reply-textarea"
              className="block text-xs font-semibold text-wb-ink"
            >
              第 {nextRound} 轮提问：{activeQuestion}
            </label>

            {lastEvaluation?.questionHintOnly && (
              <div className="flex items-start gap-1.5 rounded-lg bg-wb-paper px-3 py-2 text-[11px] text-wb-meta">
                <HelpCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{lastEvaluation.questionHintOnly}</span>
              </div>
            )}

            <textarea
              id="respondent-reply-textarea"
              rows={3}
              value={replyDraft}
              onChange={(e) => setReplyDraft(e.target.value)}
              placeholder="说说当时的真实前提、踩坑经过或为什么换了做法…"
              className="w-full rounded-lg border border-wb-line bg-wb-card px-3 py-2 text-sm text-wb-ink placeholder:text-wb-meta/80 focus:border-wb-brand focus:outline-none focus:ring-2 focus:ring-wb-brand/20"
            />

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!replyDraft.trim() || isSubmittingTurn}
                onClick={() => void handleSubmitReplyTurn()}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-wb-brand px-4 py-2 text-xs font-semibold text-white hover:bg-wb-brand-deep disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isSubmittingTurn ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Send className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>提交第 {nextRound} 轮回复</span>
              </button>

              <button
                type="button"
                disabled={isSubmittingTurn}
                onClick={() => void handleSubmitReplyTurn('记不清具体细节了')}
                className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-wb-line bg-wb-paper px-3 py-2 text-xs font-semibold text-wb-body hover:text-wb-ink disabled:opacity-50"
              >
                <span>记不清</span>
              </button>

              {!showReviewPanel && (
                <button
                  type="button"
                  onClick={() => setShowReviewPanel(true)}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-wb-line bg-wb-card px-3 py-2 text-xs font-semibold text-wb-body hover:border-wb-brand hover:text-wb-brand"
                >
                  <span>直接填写核对表并确认</span>
                </button>
              )}
            </div>
          </div>
        )}
      </section>

      {/* STEP 2: Review, Edit, Choose Visibility & Versioned Confirmation */}
      {showReviewPanel && (
        <section className="rounded-xl border border-wb-line bg-wb-card p-4 shadow-wb-card sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-wb-line/70 pb-3">
            <div>
              <h2 className="text-sm font-bold text-wb-ink sm:text-base">
                第二步：核对原话、改写一句补充并确认共享范围
              </h2>
              <p className="mt-0.5 text-xs text-wb-meta">
                确认表示「本人认可以下表述」；你可任意改写，改动影响结论的文字后将生成新版本并需重新确认。
              </p>
            </div>
            <span className="font-mono text-xs font-semibold text-wb-ink">
              当前编辑：第 {workspace.revision} 版
            </span>
          </div>

          {/* Identity relation & optional display alias */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <span className="block text-xs font-semibold text-wb-ink">
                你与知乎原文作者的关系（如实标注）
              </span>
              <div className="mt-1.5 space-y-1.5">
                {RELATION_OPTIONS.map((opt) => {
                  const selected = relation === opt.value;
                  return (
                    <label
                      key={opt.value}
                      className={`flex cursor-pointer items-start gap-2 rounded-lg border p-2.5 text-xs ${
                        selected
                          ? 'border-wb-brand bg-wb-brand-tint/60'
                          : 'border-wb-line bg-wb-paper/60'
                      }`}
                    >
                      <input
                        type="radio"
                        name="respondent-relation"
                        value={opt.value}
                        checked={selected}
                        onChange={() => setRelation(opt.value)}
                        className="mt-0.5"
                      />
                      <span>
                        <strong className="block text-wb-ink">{opt.label}</strong>
                        <span className="text-[11px] text-wb-meta">{opt.desc}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <label
                  htmlFor="respondent-alias"
                  className="block text-xs font-semibold text-wb-ink"
                >
                  对外展示称呼（可选，不填则显示「受访者（匿名）」）
                </label>
                <input
                  id="respondent-alias"
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="例如：后端开发 / 两位成员创业团队"
                  className="mt-1.5 w-full rounded-lg border border-wb-line bg-wb-card px-3 py-2 text-xs text-wb-ink focus:border-wb-brand focus:outline-none focus:ring-2 focus:ring-wb-brand/20"
                />
              </div>

              <div>
                <label
                  htmlFor="respondent-public-links"
                  className="block text-xs font-semibold text-wb-ink"
                >
                  主动提供的公开依据链接（可选，每行一条 https:// 链接）
                </label>
                <textarea
                  id="respondent-public-links"
                  rows={3}
                  value={linksText}
                  onChange={(e) => setLinksText(e.target.value)}
                  placeholder="仅填写你主动同意对外公开展示的网页、文档或 issue 链接，可留空"
                  className="mt-1.5 w-full rounded-lg border border-wb-line bg-wb-card px-3 py-2 text-xs text-wb-ink focus:border-wb-brand focus:outline-none focus:ring-2 focus:ring-wb-brand/20"
                />
              </div>
            </div>
          </div>

          {/* Original text & Confirmed one-sentence supplement */}
          <div className="space-y-3">
            <div>
              <label
                htmlFor="review-original-text"
                className="block text-xs font-semibold text-wb-ink"
              >
                我的原话（可继续修改或补充）
              </label>
              <textarea
                id="review-original-text"
                rows={3}
                value={originalText}
                onChange={(e) => setOriginalText(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-wb-line bg-wb-card px-3 py-2 text-xs leading-relaxed text-wb-ink focus:border-wb-brand focus:outline-none focus:ring-2 focus:ring-wb-brand/20 sm:text-sm"
              />
            </div>

            <div>
              <label
                htmlFor="review-confirmed-summary"
                className="block text-xs font-semibold text-wb-ink"
              >
                拟展示的一句核心补充（可自行改写为最准确的表达）
              </label>
              <textarea
                id="review-confirmed-summary"
                rows={2}
                value={confirmedSummary}
                onChange={(e) => setConfirmedSummary(e.target.value)}
                placeholder="用一两句话概括这条补充给下一位读者的核心提醒…"
                className="mt-1.5 w-full rounded-lg border border-wb-line bg-wb-card px-3 py-2 text-xs leading-relaxed text-wb-ink focus:border-wb-brand focus:outline-none focus:ring-2 focus:ring-wb-brand/20 sm:text-sm"
              />
            </div>

            {workspace.dialogueTurns.length >= 2 && (
              <p className="text-[11px] text-wb-meta">
                你在上方第 2–3 轮对话里写下的条件原话已自动带入下方两框，确认前可自由编辑或互换位置。
              </p>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="review-applicable-cond"
                  className="block text-xs font-semibold text-wb-ink"
                >
                  适用条件（什么情况下这条补充算数？）
                </label>
                <textarea
                  id="review-applicable-cond"
                  rows={2}
                  value={applicableConditions}
                  onChange={(e) => setApplicableConditions(e.target.value)}
                  placeholder="例如：3 人以内没有专职运维的小团队…"
                  className="mt-1.5 w-full rounded-lg border border-wb-line bg-wb-card px-3 py-2 text-xs text-wb-ink focus:border-wb-brand focus:outline-none focus:ring-2 focus:ring-wb-brand/20"
                />
              </div>

              <div>
                <label
                  htmlFor="review-exception-cond"
                  className="block text-xs font-semibold text-wb-ink"
                >
                  例外 / 不适用条件（换成什么情况就不算数？）
                </label>
                <textarea
                  id="review-exception-cond"
                  rows={2}
                  value={exceptionConditions}
                  onChange={(e) => setExceptionConditions(e.target.value)}
                  placeholder="例如：如果有专职平台工程师或需要复杂跨部门编排，则不适用…"
                  className="mt-1.5 w-full rounded-lg border border-wb-line bg-wb-card px-3 py-2 text-xs text-wb-ink focus:border-wb-brand focus:outline-none focus:ring-2 focus:ring-wb-brand/20"
                />
              </div>
            </div>
          </div>

          {/* Visibility Scope Radio Group */}
          <div>
            <span className="block text-xs font-semibold text-wb-ink">
              选择这条补充的共享范围（随时可更改或撤回）
            </span>
            <div className="mt-2 grid gap-2 sm:grid-cols-3">
              {VISIBILITY_OPTIONS.map((opt) => {
                const selected = visibility === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setVisibility(opt.value)}
                    className={`flex cursor-pointer flex-col items-start rounded-xl border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wb-brand ${
                      selected
                        ? 'border-wb-brand bg-wb-brand-tint text-wb-brand ring-1 ring-wb-brand/30'
                        : 'border-wb-line bg-wb-paper text-wb-body hover:border-wb-brand/50'
                    }`}
                  >
                    <div className="flex w-full items-center justify-between gap-1.5">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold">
                        {opt.icon}
                        <span>{opt.label}</span>
                      </span>
                      {selected && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                    </div>
                    <p className="mt-1.5 text-[11px] leading-relaxed text-wb-body">
                      {opt.desc}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Action Row: Save Draft / Confirm Version / Withdraw */}
          <div className="flex flex-col gap-2.5 border-t border-wb-line/70 pt-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={isConfirming || (!originalText.trim() && !confirmedSummary.trim())}
                onClick={() => void handleConfirmVersion()}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-wb-ok px-4 py-2 text-xs font-semibold text-white transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wb-ok focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isConfirming ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>
                  {visibility === 'private_draft'
                    ? `保存私有草稿（第 ${workspace.revision} 版）`
                    : `确认本人认可第 ${workspace.revision} 版`}
                </span>
              </button>

              <button
                type="button"
                disabled={isSaving}
                onClick={() => void handleSaveDraft()}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-wb-line bg-wb-paper px-3.5 py-2 text-xs font-semibold text-wb-ink hover:border-wb-brand hover:text-wb-brand disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{isSaving ? '保存中…' : '仅存草稿'}</span>
              </button>
            </div>

            <div>
              {!confirmWithdrawOpen ? (
                <button
                  type="button"
                  onClick={() => setConfirmWithdrawOpen(true)}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-wb-rose/30 bg-wb-rose-tint px-3 py-2 text-xs font-semibold text-wb-rose hover:bg-wb-rose hover:text-white"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>撤回此条补充</span>
                </button>
              ) : (
                <div className="flex flex-wrap items-center gap-2 rounded-lg border border-wb-rose/40 bg-wb-rose-tint px-3 py-1.5 text-xs">
                  <span className="font-semibold text-wb-rose">
                    确认立即撤回并停止对外展示原话？
                  </span>
                  <button
                    type="button"
                    disabled={isWithdrawing}
                    onClick={() => void handleWithdraw()}
                    className="cursor-pointer rounded bg-wb-rose px-2.5 py-1 font-semibold text-white disabled:opacity-50"
                  >
                    {isWithdrawing ? '撤回中…' : '确认撤回'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmWithdrawOpen(false)}
                    className="cursor-pointer rounded bg-wb-card px-2 py-1 text-wb-body"
                  >
                    取消
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Public Read-Only Link Preview (only when confirmed + public_case) */}
          {workspace.status === 'confirmed' &&
            workspace.visibility === 'public_case' && (
              <div className="rounded-xl border border-wb-ok/40 bg-wb-ok-tint/50 p-3.5 text-xs space-y-2">
                <div className="flex items-center gap-1.5 font-bold text-wb-ok">
                  <Eye className="h-4 w-4" aria-hidden="true" />
                  <span>
                    已公开只读链接（第 {workspace.confirmedRevision} 版 · 匿名读者可参考但不可编辑）
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <code className="min-w-0 flex-1 truncate rounded bg-wb-card px-2.5 py-1.5 font-mono text-[11px] text-wb-ink">
                    {publicShareUrl}
                  </code>
                  <button
                    type="button"
                    onClick={async () => {
                      if (await copyText(publicShareUrl)) {
                        setCopiedPublicUrl(true);
                        setTimeout(() => setCopiedPublicUrl(false), 2000);
                      }
                    }}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-wb-card px-3 py-1.5 font-semibold text-wb-ink border border-wb-line hover:border-wb-brand"
                  >
                    {copiedPublicUrl ? (
                      <Check className="h-3.5 w-3.5 text-wb-ok" aria-hidden="true" />
                    ) : (
                      <ClipboardCopy className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>{copiedPublicUrl ? '已复制' : '复制公开链接'}</span>
                  </button>
                  <Link
                    href={`${workspace.publicPath}?rev=${workspace.confirmedRevision ?? workspace.revision}`}
                    className="inline-flex items-center gap-1 rounded-lg bg-wb-brand px-3 py-1.5 font-semibold text-white hover:bg-wb-brand-deep"
                  >
                    <span>预览第三人视角</span>
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </Link>
                </div>
              </div>
            )}
        </section>
      )}
    </div>
  );
}
