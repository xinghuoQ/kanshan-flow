'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Download,
  ExternalLink,
  EyeOff,
  FileText,
  Link2,
  Loader2,
  Lock,
  Quote,
  RefreshCw,
  Scale,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import type { UsageFeedbackOutcome } from '@/types/domain';
import {
  buildPublicNoteMarkdown,
  compareConditionAgainstNote,
  type ConditionComparisonResult,
} from './note-export';
import type { PublicNoteView } from './types';

export interface PublicNoteViewProps {
  publicId: string;
  requestedRevision?: number;
}

const OUTCOME_OPTIONS: Array<{
  value: UsageFeedbackOutcome;
  label: string;
}> = [
  { value: 'changed_decision', label: '改变了我的选择' },
  { value: 'confirmed_decision', label: '确认原选择' },
  { value: 'need_more_verification', label: '还需查证' },
  { value: 'not_helpful', label: '对我没帮助' },
];

const OUTCOME_LABEL_MAP: Record<UsageFeedbackOutcome, string> = {
  changed_decision: '改变了选择',
  confirmed_decision: '确认原选择',
  need_more_verification: '还需查证',
  not_helpful: '对我没帮助',
};

const OUTCOME_BADGE_CLASS: Record<UsageFeedbackOutcome, string> = {
  changed_decision: 'border-wb-ok/40 bg-wb-ok-tint text-wb-ok',
  confirmed_decision: 'border-wb-brand/40 bg-wb-brand-tint text-wb-brand',
  need_more_verification: 'border-wb-amber/40 bg-wb-amber-tint text-wb-amber',
  not_helpful: 'border-wb-line bg-wb-card text-wb-body',
};

export default function PublicNoteViewClient({
  publicId,
  requestedRevision,
}: PublicNoteViewProps) {
  const [note, setNote] = useState<PublicNoteView | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Third reader's optional condition comparison (strictly labeled as "系统解释")
  const [compareInput, setCompareInput] = useState('');
  const [comparison, setComparison] =
    useState<ConditionComparisonResult | null>(null);

  // Third reader's voluntary feedback state (system NEVER pre-fills or submits on reader's behalf)
  const [myContext, setMyContext] = useState('');
  const [selectedOutcome, setSelectedOutcome] =
    useState<UsageFeedbackOutcome | null>(null);
  const [reason, setReason] = useState('');
  const [isSubmittingFeedback, setIsSubmittingFeedback] = useState(false);
  const [feedbackSuccess, setFeedbackSuccess] = useState(false);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [copiedNote, setCopiedNote] = useState(false);

  const loadNote = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const qs =
        typeof requestedRevision === 'number' ? `?rev=${requestedRevision}` : '';
      const res = await fetch(
        `/api/notes/public/${encodeURIComponent(publicId)}${qs}`,
        { cache: 'no-store' }
      );
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || '该补注尚未公开，或仅限邀约双方查看。');
        return;
      }
      setNote(data as PublicNoteView);
    } catch {
      setError('加载公开补注失败，请稍后重试。');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void loadNote();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [publicId, requestedRevision]);

  const handleSubmitFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOutcome || !note || isSubmittingFeedback) return;
    setIsSubmittingFeedback(true);
    setFeedbackError(null);
    try {
      const res = await fetch(
        `/api/notes/public/${encodeURIComponent(publicId)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            readerContext: (myContext || compareInput).trim(),
            outcome: selectedOutcome,
            reason: reason.trim(),
            noteRevision: note.confirmedRevision ?? note.revision,
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        setFeedbackError(data.error || '提交反馈失败。');
        return;
      }
      setNote(data as PublicNoteView);
      setFeedbackSuccess(true);
      setSelectedOutcome(null);
      setMyContext('');
      setReason('');
    } catch {
      setFeedbackError('提交网络异常，请重试。');
    } finally {
      setIsSubmittingFeedback(false);
    }
  };

  const handleCopyMarkdown = async () => {
    if (!note || !note.content) return;
    const md = buildPublicNoteMarkdown(note);
    try {
      await navigator.clipboard.writeText(md);
      setCopiedNote(true);
      setTimeout(() => setCopiedNote(false), 2000);
    } catch {
      try {
        const textarea = document.createElement('textarea');
        textarea.value = md;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.left = '-9999px';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
        setCopiedNote(true);
        setTimeout(() => setCopiedNote(false), 2000);
      } catch {
        // ignore
      }
    }
  };

  const handleDownloadMarkdown = () => {
    if (!note || !note.content) return;
    const md = buildPublicNoteMarkdown(note);
    const rev = note.confirmedRevision ?? note.revision;
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kanshan-note-${note.publicId}-v${rev}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleCompareCondition = (e: React.FormEvent) => {
    e.preventDefault();
    if (!note) return;
    const res = compareConditionAgainstNote(compareInput, note);
    setComparison(res);
    if (!myContext.trim() && compareInput.trim()) {
      setMyContext(compareInput.trim());
    }
  };

  if (isLoading) {
    return (
      <div className="mx-auto max-w-2xl rounded-xl border border-wb-line bg-wb-card p-8 text-center shadow-wb-card">
        <Loader2 className="mx-auto h-6 w-6 animate-spin text-wb-brand" aria-hidden="true" />
        <p className="mt-3 text-xs text-wb-meta">正在读取公开补注…</p>
      </div>
    );
  }

  if (error || !note) {
    return (
      <div className="mx-auto max-w-xl rounded-xl border border-wb-line bg-wb-card p-6 text-center shadow-wb-card space-y-3">
        <AlertTriangle className="mx-auto h-7 w-7 text-wb-amber" aria-hidden="true" />
        <h2 className="text-base font-bold text-wb-ink">此补注未对外公开</h2>
        <p className="text-xs leading-relaxed text-wb-body">
          {error || '受访者尚未确认或仅选择向发起追问的读者共享。'}
        </p>
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 rounded-lg bg-wb-brand px-4 py-2 text-xs font-semibold text-white"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>去首页用自己的问题试试</span>
        </Link>
      </div>
    );
  }

  if (note.status === 'withdrawn' || !note.content) {
    return (
      <div className="mx-auto max-w-2xl rounded-xl border border-wb-line bg-wb-card p-6 shadow-wb-card space-y-3">
        <div className="flex items-start gap-3">
          <EyeOff className="mt-0.5 h-5 w-5 shrink-0 text-wb-meta" aria-hidden="true" />
          <div>
            <h2 className="text-base font-bold text-wb-ink">
              受访者已撤回此条补充
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-wb-body">
              依据授权与撤回规则，受访者原话及补充内容已不再展示。你可以继续查看原本的知乎公开问题。
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 border-t border-wb-line/70 pt-3">
          <a
            href={note.sourceUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 rounded-lg border border-wb-line bg-wb-paper px-3 py-1.5 text-xs font-semibold text-wb-ink hover:text-wb-brand"
          >
            <span>查看原知乎链接</span>
            <ExternalLink className="h-3 w-3" aria-hidden="true" />
          </a>
          <Link
            href="/"
            className="inline-flex items-center gap-1 rounded-lg bg-wb-brand px-3.5 py-1.5 text-xs font-semibold text-white"
          >
            <span>返回首页</span>
          </Link>
        </div>
      </div>
    );
  }

  const revNumber = note.confirmedRevision ?? note.revision;

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      {/* Header Bar: Distinct actions (Read-only public status vs Copy/Download; Personal KB isolated) */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-wb-line bg-wb-card px-4 py-3 shadow-wb-card">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Link
            href="/"
            className="inline-flex items-center gap-1 rounded-lg border border-wb-line bg-wb-paper px-2.5 py-1 font-semibold text-wb-ink hover:border-wb-brand hover:text-wb-brand"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>看山破壁首页</span>
          </Link>
          <span className="inline-flex items-center gap-1 rounded border border-wb-ok/40 bg-wb-ok-tint px-2 py-0.5 font-semibold text-wb-ok">
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              受访者已确认 · 第 {revNumber} 版（只读公开展示）
            </span>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => void handleCopyMarkdown()}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-wb-line bg-wb-paper px-3 py-1.5 text-xs font-semibold text-wb-ink hover:border-wb-brand hover:text-wb-brand"
          >
            {copiedNote ? (
              <Check className="h-3.5 w-3.5 text-wb-ok" aria-hidden="true" />
            ) : (
              <ClipboardCopy className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{copiedNote ? '已复制补注' : '复制到剪贴板'}</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadMarkdown}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-wb-line bg-wb-paper px-3 py-1.5 text-xs font-semibold text-wb-ink hover:border-wb-brand hover:text-wb-brand"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>下载 .md</span>
          </button>
        </div>
      </div>

      {/* Stale share-link update banner */}
      {note.hasNewerUpdate && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-xl border border-wb-amber/40 bg-wb-amber-tint px-4 py-2.5 text-xs font-semibold text-wb-amber"
        >
          <span>
            提示：你打开的是第 {note.requestedRevision} 版旧分享链接，受访者已更新并重新确认至第{' '}
            {note.confirmedRevision} 版，下方已展示最新确认版本。
          </span>
          <button
            type="button"
            onClick={() => void loadNote()}
            className="inline-flex shrink-0 cursor-pointer items-center gap-1 underline"
          >
            <RefreshCw className="h-3 w-3" aria-hidden="true" />
            刷新
          </button>
        </div>
      )}

      {/* 1. 公开材料 */}
      <section className="rounded-xl border border-wb-line bg-wb-card p-4 shadow-wb-card sm:p-5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 font-bold text-wb-ink">
            <FileText className="h-4 w-4 text-wb-brand" aria-hidden="true" />
            <span>
              公开材料 · 原文怎样说（{note.sourceKindLabel} · {note.sourceId}）
            </span>
          </span>
          <a
            href={note.sourceUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 font-semibold text-wb-brand hover:underline"
          >
            <span>回到知乎原链接</span>
            <ExternalLink className="h-3 w-3" aria-hidden="true" />
          </a>
        </div>

        <h1 className="text-base font-bold text-wb-ink sm:text-lg">
          {note.questionTitle}
        </h1>

        <blockquote className="rounded-r-lg border-l-[3px] border-wb-brand bg-wb-paper px-3.5 py-2.5 text-xs leading-relaxed text-wb-ink sm:text-sm">
          <Quote className="mr-1 inline h-3.5 w-3.5 text-wb-brand" aria-hidden="true" />
          “{note.anchorQuote}”
        </blockquote>

        <p className="text-xs text-wb-body">
          <strong className="text-wb-ink">读者当时的追问：</strong>
          {note.followUpQuestion}
        </p>
      </section>

      {/* 2. 受访者自述 & 3. 其他证据（严格分栏） */}
      <section className="rounded-xl border border-wb-line bg-wb-card p-4 shadow-wb-card sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 font-bold text-wb-ink">
            <UserCheck className="h-4 w-4 text-wb-ok" aria-hidden="true" />
            <span>受访者自述 · 谁补了哪一句（本人确认第 {revNumber} 版）</span>
          </span>
          <span className="font-mono text-[11px] text-wb-meta">
            确认时间：{note.confirmedAt ? `${note.confirmedAt.slice(0, 10)} (UTC)` : '未知'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded border border-wb-line bg-wb-paper px-2 py-0.5 font-semibold text-wb-ink">
            {note.content.respondentDisplayName}
          </span>
          <span className="text-wb-meta">{note.content.identityNotice}</span>
        </div>

        <div className="rounded-xl border border-wb-ok/40 bg-wb-ok-tint/40 p-3.5">
          <div className="text-[11px] font-bold text-wb-ok">经本人确认的一句补充：</div>
          <p className="mt-1 text-sm font-bold leading-relaxed text-wb-ink sm:text-base">
            {note.content.confirmedSummary}
          </p>
        </div>

        <div className="grid gap-3 lg:grid-cols-12">
          <div className="rounded-lg border border-wb-line bg-wb-paper p-3.5 text-xs lg:col-span-7">
            <div className="font-bold text-wb-ink">受访者自述原话：</div>
            <p className="mt-1.5 whitespace-pre-line leading-relaxed text-wb-body">
              {note.content.respondentOriginalText}
            </p>
          </div>

          <div className="rounded-lg border border-wb-line bg-wb-noise p-3.5 text-xs lg:col-span-5">
            <div className="inline-flex items-center gap-1 font-bold text-wb-ink">
              <Link2 className="h-3.5 w-3.5 text-wb-meta" aria-hidden="true" />
              <span>其他证据（受访者主动提供的公开依据）：</span>
            </div>
            {note.content.publicSupportingLinks.length > 0 ? (
              <ul className="mt-1.5 space-y-1.5">
                {note.content.publicSupportingLinks.map((link) => (
                  <li key={link}>
                    <a
                      href={link}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 break-all font-medium text-wb-brand hover:underline"
                    >
                      <span>{link}</span>
                      <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                    </a>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1.5 text-wb-meta">
                暂无其他独立公开证据（当前仅含上述公开原文与受访者自述经验）。
              </p>
            )}
          </div>
        </div>
      </section>

      {/* 4. 系统解释：适用/例外条件 + 换作另一处境对照 */}
      <section className="rounded-xl border border-wb-line bg-wb-card p-4 shadow-wb-card sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="inline-flex items-center gap-1.5 text-sm font-bold text-wb-ink">
            <Scale className="h-4 w-4 text-wb-brand" aria-hidden="true" />
            <span>系统解释 · 适用范围、例外边界与处境对照（仅供参考）</span>
          </h2>
          <span className="rounded bg-wb-paper px-2 py-0.5 text-[11px] font-medium text-wb-meta">
            单人经验，非行业规律
          </span>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 text-xs">
          <div className="rounded-lg border border-wb-ok/30 bg-wb-ok-tint/30 p-3">
            <div className="font-bold text-wb-ok">适用条件：</div>
            <p className="mt-1 leading-relaxed text-wb-ink">
              {note.content.applicableConditions || '受访者未额外限定适用条件，请结合原话判断。'}
            </p>
          </div>
          <div className="rounded-lg border border-wb-amber/30 bg-wb-amber-tint/30 p-3">
            <div className="font-bold text-wb-amber">例外 / 不适用条件：</div>
            <p className="mt-1 leading-relaxed text-wb-ink">
              {note.content.exceptionConditions || '受访者未填写例外条件；若你的前提差异较大，仍建议进一步核查。'}
            </p>
          </div>
        </div>

        {/* Compare another reader condition against this note */}
        <form
          onSubmit={handleCompareCondition}
          className="rounded-lg border border-wb-line bg-wb-paper p-3 space-y-2"
        >
          <label
            htmlFor="compare-reader-condition"
            className="flex items-center gap-1.5 text-xs font-semibold text-wb-ink"
          >
            <Sparkles className="h-3.5 w-3.5 text-wb-brand" aria-hidden="true" />
            <span>换成你的另一处境试一下：这条补充对你还适用吗？</span>
          </label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              id="compare-reader-condition"
              type="text"
              value={compareInput}
              onChange={(e) => setCompareInput(e.target.value)}
              placeholder="例如：我们有专职平台团队和 20 人研发 / 我们也是 2 人小团队没运维"
              className="min-w-0 flex-1 rounded-lg border border-wb-line bg-wb-card px-3 py-1.5 text-xs text-wb-ink focus:border-wb-brand focus:outline-none focus:ring-2 focus:ring-wb-brand/20"
            />
            <button
              type="submit"
              disabled={!compareInput.trim()}
              className="shrink-0 cursor-pointer rounded-lg bg-wb-brand px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-wb-brand-deep disabled:cursor-not-allowed disabled:opacity-50"
            >
              对照我的处境
            </button>
          </div>

          {comparison && (
            <div
              role="status"
              aria-live="polite"
              className={`rounded-lg border p-2.5 text-xs ${
                comparison.verdict === 'applicable'
                  ? 'border-wb-ok/40 bg-wb-ok-tint/50 text-wb-ink'
                  : comparison.verdict === 'counterexample'
                  ? 'border-wb-amber/50 bg-wb-amber-tint/50 text-wb-ink'
                  : 'border-wb-line bg-wb-card text-wb-body'
              }`}
            >
              <div className="flex flex-wrap items-center gap-2 font-bold">
                <span className="rounded bg-wb-card px-2 py-0.5 text-[11px] text-wb-ink border border-wb-line">
                  系统解释：{comparison.label}
                </span>
                <span className="text-[11px] font-normal text-wb-meta">
                  （仅按关键词对照适用/例外边界，不替代你核对原文）
                </span>
              </div>
              <p className="mt-1 leading-relaxed">{comparison.explanation}</p>
            </div>
          )}
        </form>

        <div className="flex items-start gap-1.5 text-[11px] text-wb-meta">
          <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>
            边界与隐私说明：公开案例仅作只读参考，导出动作只写入你本地剪贴板或下载文件，不会读写任何人的知乎个人知识库。
          </span>
        </div>
      </section>

      {/* 5. Third Reader Voluntary Feedback */}
      <section className="rounded-xl border border-wb-line bg-wb-card p-4 shadow-wb-card sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-wb-ink">
              换作你的处境，这条补注有用吗？（自愿反馈，可不提交）
            </h2>
            <p className="text-xs text-wb-meta">
              系统不会替你选择；觉得没有帮助也可以如实记录，帮助下一位读者判断。
            </p>
          </div>
          <span className="font-mono text-xs text-wb-meta">
            已收真实反馈：{note.usageFeedbackSummary.total} 条
          </span>
        </div>

        {note.usageFeedbackSummary.total > 0 && (
          <div className="grid grid-cols-2 gap-2 text-center text-xs sm:grid-cols-4">
            <div className="rounded-lg bg-wb-paper p-2">
              <div className="text-[11px] text-wb-meta">改变了选择</div>
              <div className="font-mono font-bold text-wb-ink">
                {note.usageFeedbackSummary.changed_decision}
              </div>
            </div>
            <div className="rounded-lg bg-wb-paper p-2">
              <div className="text-[11px] text-wb-meta">确认原选择</div>
              <div className="font-mono font-bold text-wb-ink">
                {note.usageFeedbackSummary.confirmed_decision}
              </div>
            </div>
            <div className="rounded-lg bg-wb-paper p-2">
              <div className="text-[11px] text-wb-meta">还需查证</div>
              <div className="font-mono font-bold text-wb-ink">
                {note.usageFeedbackSummary.need_more_verification}
              </div>
            </div>
            <div className="rounded-lg bg-wb-paper p-2">
              <div className="text-[11px] text-wb-meta">无帮助</div>
              <div className="font-mono font-bold text-wb-ink">
                {note.usageFeedbackSummary.not_helpful}
              </div>
            </div>
          </div>
        )}

        {note.recentFeedbacks.length > 0 && (
          <div className="space-y-2 border-t border-wb-line/70 pt-3">
            <div className="text-[11px] font-bold text-wb-meta">
              最近真实读者反馈（按提交时间倒序，最多展示 10 条）
            </div>
            <ul className="space-y-2">
              {note.recentFeedbacks.map((fb) => (
                <li
                  key={fb.feedbackId}
                  className="rounded-lg border border-wb-line bg-wb-paper p-2.5 text-xs space-y-1"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center rounded border px-2 py-0.5 text-[11px] font-semibold ${OUTCOME_BADGE_CLASS[fb.outcome]}`}
                    >
                      {OUTCOME_LABEL_MAP[fb.outcome]}
                    </span>
                    <span className="font-mono text-[11px] text-wb-meta">
                      针对第 {fb.noteRevision} 版 · {fb.recordedAt.slice(0, 10)}
                    </span>
                  </div>
                  <div className="text-wb-body">
                    <span className="font-semibold text-wb-ink">读者处境：</span>
                    <span>{fb.readerContext || '未填写具体处境'}</span>
                  </div>
                  {fb.reason && (
                    <div className="text-wb-body">
                      <span className="font-semibold text-wb-ink">补充说明：</span>
                      <span>{fb.reason}</span>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        <form onSubmit={handleSubmitFeedback} className="space-y-3 border-t border-wb-line/70 pt-3">
          <div>
            <label
              htmlFor="third-reader-context"
              className="block text-xs font-semibold text-wb-ink"
            >
              你的处境或限制（可选）
            </label>
            <input
              id="third-reader-context"
              type="text"
              value={myContext}
              onChange={(e) => setMyContext(e.target.value)}
              placeholder="例如：我们有 5 人团队，但没有专职测试…"
              className="mt-1 w-full rounded-lg border border-wb-line bg-wb-card px-3 py-2 text-xs text-wb-ink focus:border-wb-brand focus:outline-none focus:ring-2 focus:ring-wb-brand/20"
            />
          </div>

          <div className="flex flex-wrap gap-2" role="group" aria-label="选择你的使用结果">
            {OUTCOME_OPTIONS.map((opt) => {
              const active = selectedOutcome === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSelectedOutcome(opt.value)}
                  className={`inline-flex cursor-pointer items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                    active
                      ? 'border-wb-brand bg-wb-brand text-white'
                      : 'border-wb-line bg-wb-paper text-wb-ink hover:border-wb-brand hover:text-wb-brand'
                  }`}
                >
                  {active && <Check className="h-3 w-3" aria-hidden="true" />}
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>

          <div>
            <label
              htmlFor="third-reader-reason"
              className="block text-xs font-semibold text-wb-ink"
            >
              一句话原因或仍缺什么资料（可选）
            </label>
            <input
              id="third-reader-reason"
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="例如：那句交接维护前提刚好命中我们的担心 / 没解决我的预算问题"
              className="mt-1 w-full rounded-lg border border-wb-line bg-wb-card px-3 py-2 text-xs text-wb-ink focus:border-wb-brand focus:outline-none focus:ring-2 focus:ring-wb-brand/20"
            />
          </div>

          {feedbackError && (
            <p className="text-xs font-semibold text-wb-rose">{feedbackError}</p>
          )}
          {feedbackSuccess && (
            <p className="text-xs font-semibold text-wb-ok">
              已记录你的真实使用反馈，谢谢！
            </p>
          )}

          <button
            type="submit"
            disabled={!selectedOutcome || isSubmittingFeedback}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-wb-ink px-4 py-2 text-xs font-semibold text-white hover:bg-wb-brand disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSubmittingFeedback && (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            )}
            <span>提交我的判断反馈</span>
          </button>
        </form>
      </section>
    </div>
  );
}
