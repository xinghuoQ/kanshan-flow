'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Clock,
  ExternalLink,
  EyeOff,
  Loader2,
  Lock,
  Quote,
  RefreshCw,
} from 'lucide-react';
import type { ReaderInviteView } from './types';

export interface ReaderProgressViewProps {
  readerToken: string;
}

export default function ReaderProgressView({
  readerToken,
}: ReaderProgressViewProps) {
  const [view, setView] = useState<ReaderInviteView | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedSummary, setCopiedSummary] = useState(false);

  const loadProgress = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/notes/reader/${encodeURIComponent(readerToken)}`,
        { cache: 'no-store' }
      );
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || '未能找到对应的追问邀请记录。');
        return;
      }
      setView(data as ReaderInviteView);
    } catch {
      setError('加载追问进度失败，请稍后重试。');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void loadProgress();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readerToken]);

  const handleCopyCurrentRecord = async () => {
    if (!view) return;
    const now = new Date().toISOString();
    const lines = [
      `# 知乎原文追问记录（导出时间：${now} · 版本 rev ${view.revision}）`,
      `- 原问题：${view.questionTitle} (${view.questionUrl})`,
      `- 原文出处：${view.sourceTitle} (${view.sourceUrl})`,
      `- 锚定原句：「${view.anchorQuote}」`,
      ...(view.sharedCondition ? [`- 我的条件：${view.sharedCondition}`] : []),
      `- 追问问题：${view.followUpQuestion}`,
      `- 当前状态：${
        view.status === 'withdrawn'
          ? '受访者已撤回，原话不再展示'
          : view.authorizedReply
          ? `受访者已确认（rev ${view.confirmedRevision}）`
          : '待受访者回复或确认'
      }`,
      ...(view.authorizedReply
        ? [
            `- 受访者补充（${view.authorizedReply.respondentDisplayName} · 受访者自述）：${view.authorizedReply.confirmedSummary}`,
            `- 受访者原话：${view.authorizedReply.respondentOriginalText}`,
            ...(view.authorizedReply.applicableConditions
              ? [`- 适用条件：${view.authorizedReply.applicableConditions}`]
              : []),
            ...(view.authorizedReply.exceptionConditions
              ? [`- 例外条件：${view.authorizedReply.exceptionConditions}`]
              : []),
          ]
        : []),
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedSummary(true);
      setTimeout(() => setCopiedSummary(false), 2000);
    } catch {
      // ignore
    }
  };

  if (isLoading) {
    return (
      <div className="mx-auto max-w-2xl rounded-xl border border-wb-line bg-wb-card p-8 text-center shadow-wb-card">
        <Loader2 className="mx-auto h-6 w-6 animate-spin text-wb-brand" aria-hidden="true" />
        <p className="mt-3 text-xs text-wb-meta">正在读取追问邀请进度…</p>
      </div>
    );
  }

  if (error || !view) {
    return (
      <div className="mx-auto max-w-xl rounded-xl border border-wb-line bg-wb-card p-6 text-center shadow-wb-card">
        <AlertTriangle className="mx-auto h-7 w-7 text-wb-amber" aria-hidden="true" />
        <h2 className="mt-3 text-base font-bold text-wb-ink">未找到追问进度</h2>
        <p className="mt-1.5 text-xs text-wb-body">{error}</p>
        <Link
          href="/"
          className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-wb-brand px-4 py-2 text-xs font-semibold text-white"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>返回首页</span>
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-wb-line bg-wb-card px-4 py-3 shadow-wb-card">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Link
            href="/"
            className="inline-flex items-center gap-1 rounded-lg border border-wb-line bg-wb-paper px-2.5 py-1 font-semibold text-wb-ink hover:border-wb-brand hover:text-wb-brand"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>返回工作台</span>
          </Link>
          <span className="rounded border border-wb-line bg-wb-paper px-2 py-0.5 font-semibold text-wb-body">
            发起人进度视角（只读 · 不能代受访者确认）
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadProgress()}
            className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-wb-line bg-wb-paper px-2.5 py-1 text-xs font-semibold text-wb-body hover:text-wb-brand"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>刷新状态</span>
          </button>
          <button
            type="button"
            onClick={() => void handleCopyCurrentRecord()}
            className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-wb-brand px-3 py-1 text-xs font-semibold text-white hover:bg-wb-brand-deep"
          >
            {copiedSummary ? (
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ClipboardCopy className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{copiedSummary ? '已复制当前记录' : '复制带日期记录'}</span>
          </button>
        </div>
      </div>

      {/* Status Card */}
      <section className="rounded-xl border border-wb-line bg-wb-card p-5 shadow-wb-card space-y-3">
        {view.status === 'withdrawn' ? (
          <div className="flex items-start gap-2.5 rounded-lg border border-wb-line bg-wb-paper p-3.5 text-xs">
            <EyeOff className="mt-0.5 h-4 w-4 shrink-0 text-wb-meta" aria-hidden="true" />
            <div>
              <div className="font-bold text-wb-ink">受访者已撤回此条补充</div>
              <p className="mt-1 text-wb-body">
                依据撤回机制，受访者原话与补充结论已停止展示。你仍可查阅下方的知乎公开原文和问题链接。
              </p>
            </div>
          </div>
        ) : view.authorizedReply ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-wb-ok/40 bg-wb-ok-tint px-2.5 py-1 text-xs font-bold text-wb-ok">
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                <span>
                  亲历者已回复并本人确认（第 {view.confirmedRevision} 版 ·{' '}
                  {view.visibility === 'public_case' ? '已同意公开' : '仅邀约双方可见'}）
                </span>
              </span>
              {view.canPublishPublicly && (
                <Link
                  href={`${view.publicPath}?rev=${view.confirmedRevision ?? view.revision}`}
                  className="inline-flex items-center gap-1 rounded-lg bg-wb-brand px-3 py-1.5 text-xs font-semibold text-white hover:bg-wb-brand-deep"
                >
                  <span>打开公开只读补注页</span>
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </Link>
              )}
            </div>

            <div className="rounded-xl border border-wb-brand/30 bg-wb-brand-tint/40 p-4 space-y-2 text-xs sm:text-sm">
              <div className="text-xs text-wb-meta">
                补充人：<strong className="text-wb-ink">{view.authorizedReply.respondentDisplayName}</strong>（受访者自述）
              </div>
              <p className="font-bold text-wb-ink">
                {view.authorizedReply.confirmedSummary}
              </p>
              <div className="rounded-lg bg-wb-card p-3 text-xs text-wb-body whitespace-pre-line">
                <strong className="block text-wb-ink mb-1">受访者原话：</strong>
                {view.authorizedReply.respondentOriginalText}
              </div>
              {view.authorizedReply.applicableConditions && (
                <div className="text-xs text-wb-body">
                  <strong className="text-wb-ink">适用条件：</strong>
                  {view.authorizedReply.applicableConditions}
                </div>
              )}
              {view.authorizedReply.exceptionConditions && (
                <div className="text-xs text-wb-body">
                  <strong className="text-wb-ink">例外 / 不适用条件：</strong>
                  {view.authorizedReply.exceptionConditions}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="flex items-start gap-2.5 rounded-lg border border-wb-amber/40 bg-wb-amber-tint/50 p-3.5 text-xs">
            {view.status === 'replied_unconfirmed' ? (
              <Lock className="mt-0.5 h-4 w-4 shrink-0 text-wb-amber" aria-hidden="true" />
            ) : (
              <Clock className="mt-0.5 h-4 w-4 shrink-0 text-wb-amber" aria-hidden="true" />
            )}
            <div>
              <div className="font-bold text-wb-ink">
                {view.status === 'replied_unconfirmed'
                  ? '受访者已开始撰写草稿，尚未确认共享范围'
                  : '待亲历者回复（尚未收到确认答复）'}
              </div>
              <p className="mt-1 text-wb-body leading-relaxed">
                在等待对方回复期间，你依然可以点击下方知乎原文自查，或点击右上角复制带日期的当前查证记录。
              </p>
            </div>
          </div>
        )}

        {/* Always-available Original Anchor */}
        <div className="border-t border-wb-line/70 pt-3 space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold text-wb-ink">
              原知乎问题：{view.questionTitle}
            </span>
            <a
              href={view.sourceUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-semibold text-wb-brand hover:underline"
            >
              <span>查看原文 ({view.sourceId})</span>
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
          </div>
          <blockquote className="rounded-r-lg border-l-[3px] border-wb-brand bg-wb-paper px-3 py-2 text-wb-body">
            <Quote className="mb-1 inline h-3 w-3 text-wb-brand mr-1" aria-hidden="true" />
            “{view.anchorQuote}”
          </blockquote>
          <p className="text-wb-body">
            <strong className="text-wb-ink">发出的追问：</strong>
            {view.followUpQuestion}
          </p>
        </div>
      </section>
    </div>
  );
}
