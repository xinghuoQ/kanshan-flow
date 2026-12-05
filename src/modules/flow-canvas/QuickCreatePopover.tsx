'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  Loader2,
  PenLine,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import type { FlowNodeKind } from '@/lib/flow-engine/types';

export interface QuickCreatePopoverProps {
  screenX: number;
  screenY: number;
  theme: 'dark' | 'light';
  isSearching: boolean;
  errorMsg: string | null;
  onClose: () => void;
  onCreateNote: (payload: {
    title: string;
    summary: string;
    kind: Extract<FlowNodeKind, 'note' | 'path' | 'reef'>;
  }) => void;
  onCreateSearchCard: (topic: string) => void;
}

export function QuickCreatePopover({
  screenX,
  screenY,
  theme,
  isSearching,
  errorMsg,
  onClose,
  onCreateNote,
  onCreateSearchCard,
}: QuickCreatePopoverProps) {
  const [mode, setMode] = useState<'note' | 'search'>('note');
  const [noteTitle, setNoteTitle] = useState('');
  const [noteBody, setNoteBody] = useState('');
  const [noteKind, setNoteKind] = useState<'note' | 'path' | 'reef'>('note');
  const [searchTopic, setSearchTopic] = useState('');

  const panelRef = useRef<HTMLDivElement | null>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const isDark = theme === 'dark';

  useEffect(() => {
    if (mode === 'note') {
      titleInputRef.current?.focus();
    } else {
      searchInputRef.current?.focus();
    }
  }, [mode]);

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        if (!isSearching) onClose();
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    return () => window.removeEventListener('mousedown', onPointerDown);
  }, [isSearching, onClose]);

  const handleNoteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const title = noteTitle.trim();
    if (!title) return;
    onCreateNote({
      title,
      summary: noteBody.trim() || '自定义想法与备忘记录，支持拖拽连线或点击「深挖」检索印证。',
      kind: noteKind,
    });
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const topic = searchTopic.trim();
    if (topic.length < 2 || isSearching) return;
    onCreateSearchCard(topic);
  };

  return (
    <div
      ref={panelRef}
      data-testid="quick-create-popover"
      style={{ left: screenX, top: screenY }}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      className={`kf-card-spawn pointer-events-auto absolute z-50 w-[332px] rounded-[12px] border p-3.5 ${
        isDark
          ? 'border-white/[0.14] bg-[#161922] text-[#F8FAFC] shadow-[0_20px_54px_rgba(0,0,0,0.62)]'
          : 'border-[#E2E8F0] bg-[#FFFFFF] text-[#0F172A] shadow-wk-panel'
      }`}
    >
      {/* Header: Mode Segmented Tabs + Close */}
      <div className="mb-3 flex items-center justify-between gap-2">
        <div
          className={`inline-flex rounded-[8px] border p-0.5 ${
            isDark
              ? 'border-white/[0.10] bg-white/[0.04]'
              : 'border-[#E4E4E7] bg-[#F8FAFC]'
          }`}
        >
          <button
            type="button"
            data-testid="quick-create-tab-note"
            disabled={isSearching}
            onClick={() => setMode('note')}
            className={`inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-[6px] px-2.5 text-[11.5px] font-semibold transition-colors ${
              mode === 'note'
                ? isDark
                  ? 'bg-[#F8FAFC] text-[#0F1117]'
                  : 'bg-[#18181B] text-[#FFFFFF]'
                : isDark
                ? 'text-[#94A3B8] hover:text-[#F8FAFC]'
                : 'text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            <PenLine className="h-3 w-3" aria-hidden="true" />
            <span>手写想法卡</span>
          </button>
          <button
            type="button"
            data-testid="quick-create-tab-search"
            disabled={isSearching}
            onClick={() => setMode('search')}
            className={`inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-[6px] px-2.5 text-[11.5px] font-semibold transition-colors ${
              mode === 'search'
                ? isDark
                  ? 'bg-[#F8FAFC] text-[#0F1117]'
                  : 'bg-[#18181B] text-[#FFFFFF]'
                : isDark
                ? 'text-[#94A3B8] hover:text-[#F8FAFC]'
                : 'text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            <Search className="h-3 w-3" aria-hidden="true" />
            <span>新主题检索卡</span>
          </button>
        </div>

        <button
          type="button"
          disabled={isSearching}
          onClick={onClose}
          aria-label="关闭新建浮窗"
          className={`flex h-7 w-7 cursor-pointer items-center justify-center rounded-[6px] transition-colors disabled:opacity-40 ${
            isDark
              ? 'text-[#94A3B8] hover:bg-white/[0.08] hover:text-white'
              : 'text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A]'
          }`}
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      {mode === 'note' ? (
        <form onSubmit={handleNoteSubmit} className="space-y-2.5">
          <input
            ref={titleInputRef}
            type="text"
            data-testid="quick-note-title-input"
            value={noteTitle}
            onChange={(e) => setNoteTitle(e.target.value)}
            maxLength={40}
            placeholder="卡片标题（如：我的备选方案 / 关键约束）"
            className={`h-8.5 w-full rounded-[8px] border px-2.5 py-1.5 text-[12.5px] font-medium focus:outline-none ${
              isDark
                ? 'border-white/[0.12] bg-white/[0.05] text-[#F8FAFC] placeholder:text-[#64748B] focus:border-white/35'
                : 'border-[#E4E4E7] bg-[#FFFFFF] text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#18181B]'
            }`}
          />

          <textarea
            rows={3}
            data-testid="quick-note-body-input"
            value={noteBody}
            onChange={(e) => setNoteBody(e.target.value)}
            maxLength={220}
            placeholder="写下你的判断、备忘细节或待核对条件（落卡后可拖拽连线、深挖或导出）…"
            className={`w-full resize-none rounded-[8px] border px-2.5 py-2 text-[12px] leading-[1.55] focus:outline-none ${
              isDark
                ? 'border-white/[0.12] bg-white/[0.05] text-[#F8FAFC] placeholder:text-[#64748B] focus:border-white/35'
                : 'border-[#E4E4E7] bg-[#F8FAFC] text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#18181B] focus:bg-white'
            }`}
          />

          <div className="flex items-center justify-between gap-2 pt-0.5">
            <div className="flex items-center gap-1">
              {(
                [
                  { id: 'note', label: '备忘' },
                  { id: 'path', label: '方案' },
                  { id: 'reef', label: '风险' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setNoteKind(opt.id)}
                  className={`cursor-pointer rounded-[6px] border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                    noteKind === opt.id
                      ? isDark
                        ? 'border-white/35 bg-white/[0.12] text-[#F8FAFC]'
                        : 'border-[#18181B] bg-[#18181B] text-[#FFFFFF]'
                      : isDark
                      ? 'border-white/[0.10] text-[#94A3B8] hover:text-white'
                      : 'border-[#E4E4E7] bg-[#F8FAFC] text-[#475569] hover:border-[#94A3B8]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <button
              type="submit"
              data-testid="quick-note-submit-btn"
              disabled={!noteTitle.trim()}
              className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[7px] px-3 text-[12px] font-semibold transition-colors disabled:opacity-40 ${
                isDark
                  ? 'bg-[#FFFFFF] text-[#0F1117] hover:bg-[#E2E8F0]'
                  : 'bg-[#18181B] text-[#FFFFFF] hover:bg-[#27272A]'
              }`}
            >
              <PenLine className="h-3.5 w-3.5" aria-hidden="true" />
              <span>落卡到画布</span>
            </button>
          </div>
        </form>
      ) : (
        <form onSubmit={handleSearchSubmit} className="space-y-2.5">
          <p
            className={`text-[11.5px] leading-[1.5] ${
              isDark ? 'text-[#94A3B8]' : 'text-[#64748B]'
            }`}
          >
            输入任意独立新主题，现场拉取知乎与全网实时出处，原地生成带逐字原话的证据卡片（绝不与当前主问题串台）。
          </p>

          <input
            ref={searchInputRef}
            type="text"
            data-testid="quick-search-topic-input"
            value={searchTopic}
            onChange={(e) => setSearchTopic(e.target.value)}
            maxLength={80}
            disabled={isSearching}
            placeholder="例如：Cursor 定价对比 / TRAE 赛道规则"
            className={`h-9 w-full rounded-[8px] border px-2.5 text-[12.5px] focus:outline-none disabled:opacity-50 ${
              isDark
                ? 'border-white/[0.12] bg-white/[0.05] text-[#F8FAFC] placeholder:text-[#64748B] focus:border-white/35'
                : 'border-[#E4E4E7] bg-[#FFFFFF] text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#18181B]'
            }`}
          />

          {errorMsg && (
            <p className="text-[11.5px] text-[#B91C1C]">{errorMsg}</p>
          )}

          <div className="flex items-center justify-end gap-2 pt-0.5">
            <button
              type="submit"
              data-testid="quick-search-submit-btn"
              disabled={searchTopic.trim().length < 2 || isSearching}
              className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[7px] px-3.5 text-[12px] font-semibold transition-colors disabled:opacity-45 ${
                isDark
                  ? 'bg-[#FFFFFF] text-[#0F1117] hover:bg-[#E2E8F0]'
                  : 'bg-[#18181B] text-[#FFFFFF] hover:bg-[#27272A]'
              }`}
            >
              {isSearching ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{isSearching ? '检索生成中…' : '就地检索并生卡'}</span>
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
