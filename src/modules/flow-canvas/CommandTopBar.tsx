'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  BookMarked,
  ChevronDown,
  Compass,
  Download,
  FileCode2,
  FileText,
  Flame,
  Loader2,
  LogIn,
  Moon,
  Search,
  Sparkles,
  Sun,
  User,
} from 'lucide-react';
import { SHOWCASE_TOPICS } from '@/lib/flow-engine/showcase-topics';
import type { ZhihuHotItem } from '@/types/domain';

export interface CommandTopBarProps {
  queryInput: string;
  isGenerating: boolean;
  isSyncingKnowledge: boolean;
  theme: 'dark' | 'light';
  activePresetId: string | null;
  hotItems: ZhihuHotItem[];
  isLoadingHot: boolean;
  oauthUser: { fullname: string; headline: string } | null;
  oauthConfigured: boolean;
  onChangeQuery: (val: string) => void;
  onSubmitQuery: (query: string, presetId?: string, hintTitle?: string) => void;
  onLoadHotList: () => void;
  onToggleTheme: () => void;
  onSyncZhihuKnowledge: () => void;
  onExportObsidian: () => void;
  onExportMarkdown: () => void;
}

export function CommandTopBar({
  queryInput,
  isGenerating,
  isSyncingKnowledge,
  theme,
  activePresetId,
  hotItems,
  isLoadingHot,
  oauthUser,
  oauthConfigured,
  onChangeQuery,
  onSubmitQuery,
  onLoadHotList,
  onToggleTheme,
  onSyncZhihuKnowledge,
  onExportObsidian,
  onExportMarkdown,
}: CommandTopBarProps) {
  const [searchMenuOpen, setSearchMenuOpen] = useState(false);
  const [hotOpen, setHotOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const isDark = theme === 'dark';

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setSearchMenuOpen(false);
        setHotOpen(false);
        setExportOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    return () => window.removeEventListener('mousedown', onPointerDown);
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!queryInput.trim() || isGenerating) return;
    setSearchMenuOpen(false);
    setHotOpen(false);
    onSubmitQuery(queryInput.trim());
  };

  const toggleHot = () => {
    const next = !hotOpen;
    setHotOpen(next);
    setSearchMenuOpen(false);
    setExportOpen(false);
    if (next && hotItems.length === 0) {
      onLoadHotList();
    }
  };

  return (
    <header
      ref={containerRef}
      className="kf-topbar relative z-40 flex h-[52px] w-full shrink-0 items-center border-b border-white/[0.08] bg-[#0F1117] px-4 text-[#F8FAFC] selection:bg-white/25 selection:text-[#F8FAFC]"
    >
      <div className="mx-auto flex w-full max-w-[1600px] items-center justify-between gap-3">
        {/* Left: Restrained Brand Mark */}
        <div className="flex shrink-0 items-center gap-2.5">
          <div className="flex h-7 w-7 items-center justify-center overflow-hidden rounded-[7px] border border-white/[0.14] bg-white/[0.06]">
            <img
              src="/kanshan/idle.gif"
              alt="刘看山"
              className="h-full w-full object-cover"
            />
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[14px] font-semibold tracking-[-0.01em] text-[#F8FAFC]">
              看山流图
            </span>
            <span className="hidden rounded-[5px] border border-white/[0.10] bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] font-medium tracking-wider text-[#94A3B8] sm:inline">
              FLOW
            </span>
          </div>
        </div>

        {/* Center: Obsidian Translucent Search Capsule + Showcase Popover + Hot List */}
        <form
          onSubmit={handleSubmit}
          className="relative flex min-w-0 flex-1 max-w-[660px] items-center gap-2"
        >
          <div className="relative min-w-0 flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#94A3B8]"
              aria-hidden="true"
            />
            <input
              type="text"
              data-testid="topbar-search-input"
              value={queryInput}
              onFocus={() => {
                setSearchMenuOpen(true);
                setHotOpen(false);
                setExportOpen(false);
              }}
              onChange={(e) => onChangeQuery(e.target.value)}
              placeholder="输入难抉择的复杂问题（如校招选 Offer / 考研避坑 / 技术选型）或粘贴知乎链接…"
              className="h-8 w-full rounded-[8px] border border-white/[0.12] bg-white/[0.06] pl-8 pr-[76px] text-[12.5px] font-normal text-[#F8FAFC] placeholder:text-[#94A3B8] selection:bg-white/25 selection:text-[#F8FAFC] transition-colors focus:border-white/30 focus:bg-white/[0.09] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => {
                setSearchMenuOpen((v) => !v);
                setHotOpen(false);
                setExportOpen(false);
              }}
              className={`absolute right-1.5 top-1/2 inline-flex h-[22px] -translate-y-1/2 cursor-pointer items-center gap-1 rounded-[5px] px-2 text-[11px] font-medium transition-colors ${
                searchMenuOpen
                  ? 'bg-white text-[#0F1117]'
                  : 'bg-white/[0.08] text-[#CBD5E1] hover:bg-white/[0.14] hover:text-white'
              }`}
              title="切换快速示范题"
            >
              <Compass className="h-3 w-3" aria-hidden="true" />
              <span>示范题</span>
            </button>

            {/* Focus Dropdown: Showcase Topics (solid opaque architectural panel) */}
            {searchMenuOpen && (
              <div className="absolute left-0 right-0 top-[38px] z-[60] rounded-[10px] border border-white/[0.12] bg-[#161922] p-2 text-[#F8FAFC] shadow-[0_20px_50px_rgba(0,0,0,0.65)]">
                <div className="mb-1.5 flex items-center justify-between px-2 text-[11px] font-medium text-[#94A3B8]">
                  <span>专为「复杂决策 & 深度调研」设计 · 切换典型示范题</span>
                  <button
                    type="button"
                    onClick={() => setSearchMenuOpen(false)}
                    className="cursor-pointer text-[#94A3B8] hover:text-[#F8FAFC]"
                  >
                    收起
                  </button>
                </div>
                <div className="grid gap-1">
                  {SHOWCASE_TOPICS.map((item) => {
                    const isActive = activePresetId === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        disabled={isGenerating}
                        onClick={() => {
                          setSearchMenuOpen(false);
                          onChangeQuery(item.query);
                          onSubmitQuery(item.query, item.id);
                        }}
                        className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-[8px] border px-3 py-2 text-left transition-colors disabled:opacity-50 ${
                          isActive
                            ? 'border-white/25 bg-white/[0.10] text-[#F8FAFC]'
                            : 'border-transparent text-[#E2E8F0] hover:border-white/[0.10] hover:bg-white/[0.06]'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="truncate text-[12.5px] font-semibold">
                            {item.label}
                          </div>
                          <div className="truncate text-[11px] text-[#94A3B8]">
                            {item.query}
                          </div>
                        </div>
                        <span className="shrink-0 rounded-[5px] border border-white/[0.10] bg-white/[0.06] px-2 py-0.5 font-mono text-[10px] font-medium text-[#CBD5E1]">
                          {item.tag}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <div className="mt-1.5 border-t border-white/[0.08] px-2 pt-1.5 text-[10.5px] leading-relaxed text-[#94A3B8]">
                  适合校招选 Offer、技术选型、立项调研等无唯一答案的复杂权衡；输入事实查证类问题将自动切换「事实查证模式」。
                </div>
              </div>
            )}
          </div>

          {/* Primary Action Button: Pure White + Obsidian Charcoal Text */}
          <button
            type="submit"
            disabled={isGenerating || !queryInput.trim()}
            className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-[8px] bg-[#FFFFFF] px-3.5 text-[12.5px] font-semibold text-[#0F1117] transition-colors hover:bg-[#E2E8F0] disabled:cursor-not-allowed disabled:opacity-45"
          >
            {isGenerating ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">{isGenerating ? '生成中…' : '生成暗礁流'}</span>
          </button>

          {/* Hot List Popover Trigger */}
          <div className="relative">
            <button
              type="button"
              onClick={toggleHot}
              className={`inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-[8px] border px-2.5 text-[12px] font-medium transition-colors ${
                hotOpen
                  ? 'border-white/30 bg-white/[0.14] text-[#F8FAFC]'
                  : 'border-white/[0.12] bg-white/[0.06] text-[#CBD5E1] hover:bg-white/[0.11] hover:text-[#F8FAFC]'
              }`}
              title="从知乎实时热榜一键生成决策暗礁流"
            >
              <Flame className="h-3.5 w-3.5 text-[#CBD5E1]" aria-hidden="true" />
              <span className="hidden md:inline">热榜</span>
            </button>

            {hotOpen && (
              <div className="kf-scroll absolute right-0 top-[38px] z-[60] max-h-96 w-80 overflow-y-auto rounded-[10px] border border-white/[0.12] bg-[#161922] p-2 text-[#F8FAFC] shadow-[0_20px_50px_rgba(0,0,0,0.65)] sm:w-96">
                <div className="flex items-center justify-between px-2.5 py-1.5 text-[11px] font-medium text-[#94A3B8]">
                  <span className="inline-flex items-center gap-1.5 text-[#E2E8F0]">
                    <Flame className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>知乎实时热榜 · 点击即生成暗礁流</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setHotOpen(false)}
                    className="cursor-pointer text-[#94A3B8] hover:text-[#F8FAFC]"
                  >
                    关闭
                  </button>
                </div>

                {isLoadingHot ? (
                  <div className="flex items-center justify-center gap-2 py-8 text-xs text-[#94A3B8]">
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>正在拉取知乎今日热榜…</span>
                  </div>
                ) : hotItems.length === 0 ? (
                  <div className="px-3 py-6 text-center text-xs text-[#94A3B8]">
                    暂无热榜缓存，请直接输入你关心的问题。
                  </div>
                ) : (
                  <ul className="space-y-0.5">
                    {hotItems.map((item) => (
                      <li key={item.url}>
                        <button
                          type="button"
                          onClick={() => {
                            setHotOpen(false);
                            onChangeQuery(item.title);
                            onSubmitQuery(item.url || item.title, undefined, item.title);
                          }}
                          className="flex w-full cursor-pointer items-start gap-2.5 rounded-[7px] px-2.5 py-2 text-left text-[12px] text-[#E2E8F0] transition-colors hover:bg-white/[0.08]"
                        >
                          <span className="mt-0.5 flex h-4 w-5 shrink-0 items-center justify-center rounded bg-white/[0.08] font-mono text-[10px] font-medium tabular-nums text-[#CBD5E1]">
                            {item.rank}
                          </span>
                          <span className="line-clamp-2 leading-snug">{item.title}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        </form>

        {/* Right Controls: Save / Export (Zhihu-First), Theme Toggle, OAuth */}
        <div className="flex shrink-0 items-center gap-2">
          {/* Save / Export Dropdown */}
          <div className="relative">
            <button
              type="button"
              data-testid="export-menu-btn"
              onClick={() => {
                setExportOpen((v) => !v);
                setHotOpen(false);
                setSearchMenuOpen(false);
              }}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] border border-white/[0.14] bg-white/[0.06] px-3 text-[12px] font-medium text-[#F8FAFC] transition-colors hover:bg-white/[0.12]"
              title="沉淀到知乎知识库，或导出决策备忘录 / 开放画布"
            >
              {isSyncingKnowledge ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#CBD5E1]" aria-hidden="true" />
              ) : (
                <Download className="h-3.5 w-3.5 text-[#CBD5E1]" aria-hidden="true" />
              )}
              <span className="hidden sm:inline">保存 / 导出</span>
              <ChevronDown className="h-3 w-3 text-[#94A3B8]" aria-hidden="true" />
            </button>

            {exportOpen && (
              <div
                data-testid="save-export-dropdown"
                className="absolute right-0 top-[38px] z-[60] w-72 rounded-[10px] border border-white/[0.12] bg-[#161922] p-1.5 text-[#F8FAFC] shadow-[0_20px_50px_rgba(0,0,0,0.65)]"
              >
                <button
                  type="button"
                  data-testid="sync-zhihu-kb-btn"
                  disabled={isSyncingKnowledge}
                  onClick={() => {
                    setExportOpen(false);
                    onSyncZhihuKnowledge();
                  }}
                  className="flex w-full cursor-pointer items-start gap-2.5 rounded-[7px] border border-white/[0.08] bg-white/[0.04] px-3 py-2.5 text-left transition-colors hover:border-white/20 hover:bg-white/[0.09] disabled:opacity-50"
                >
                  {isSyncingKnowledge ? (
                    <Loader2
                      className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-[#93C5FD]"
                      aria-hidden="true"
                    />
                  ) : (
                    <BookMarked
                      className="mt-0.5 h-4 w-4 shrink-0 text-[#93C5FD]"
                      aria-hidden="true"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12.5px] font-semibold text-[#F8FAFC]">
                        沉淀到知乎知识库
                      </span>
                      <span className="shrink-0 rounded-[4px] border border-[#1D4ED8]/40 bg-[#1D4ED8]/20 px-1.5 py-0.5 font-mono text-[9.5px] font-medium text-[#93C5FD]">
                        知乎生态
                      </span>
                    </div>
                    <div className="mt-0.5 text-[11px] leading-snug text-[#94A3B8]">
                      将当前作战图 Markdown 同步至知乎知识库并获取真实回执
                    </div>
                  </div>
                </button>

                <div className="my-1 h-px bg-white/[0.08]" aria-hidden="true" />

                <button
                  type="button"
                  data-testid="export-markdown-btn"
                  onClick={() => {
                    setExportOpen(false);
                    onExportMarkdown();
                  }}
                  className="flex w-full cursor-pointer items-start gap-2.5 rounded-[7px] px-3 py-2.5 text-left transition-colors hover:bg-white/[0.08]"
                >
                  <FileText
                    className="mt-0.5 h-4 w-4 shrink-0 text-[#CBD5E1]"
                    aria-hidden="true"
                  />
                  <div>
                    <div className="text-[12.5px] font-semibold text-[#F8FAFC]">
                      导出决策作战备忘录 (.md)
                    </div>
                    <div className="mt-0.5 text-[11px] leading-snug text-[#94A3B8]">
                      通用 Markdown，适配飞书 / Notion / 语雀，含护栏与逐字出处
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  data-testid="export-obsidian-canvas-btn"
                  onClick={() => {
                    setExportOpen(false);
                    onExportObsidian();
                  }}
                  className="flex w-full cursor-pointer items-start gap-2.5 rounded-[7px] px-3 py-2.5 text-left transition-colors hover:bg-white/[0.08]"
                >
                  <FileCode2
                    className="mt-0.5 h-4 w-4 shrink-0 text-[#CBD5E1]"
                    aria-hidden="true"
                  />
                  <div>
                    <div className="text-[12.5px] font-semibold text-[#F8FAFC]">
                      导出开放画布 (.canvas · 兼容 Obsidian)
                    </div>
                    <div className="mt-0.5 text-[11px] leading-snug text-[#94A3B8]">
                      JSON Canvas 1.0 开放格式，保留排雷绿卡、连线与逐字引文
                    </div>
                  </div>
                </button>
              </div>
            )}
          </div>

          {/* Theme Toggle */}
          <button
            type="button"
            onClick={onToggleTheme}
            className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-[8px] border border-white/[0.12] bg-white/[0.06] text-[#CBD5E1] transition-colors hover:bg-white/[0.12] hover:text-[#F8FAFC]"
            title={isDark ? '切换为精密浅灰工作台' : '切换为深炭灰暗夜工作台'}
            aria-label="切换画布明暗主题"
          >
            {isDark ? (
              <Sun className="pointer-events-none h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Moon className="pointer-events-none h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>

          {/* OAuth Status / Button */}
          {oauthUser ? (
            <span
              className="inline-flex h-8 items-center gap-1.5 rounded-[8px] border border-white/[0.14] bg-white/[0.08] px-2.5 text-[12px] font-medium text-[#F8FAFC]"
              title={oauthUser.headline || '已通过知乎 OAuth 登录'}
            >
              <User className="h-3.5 w-3.5 text-[#94A3B8]" aria-hidden="true" />
              <span className="max-w-[76px] truncate">{oauthUser.fullname}</span>
            </span>
          ) : oauthConfigured ? (
            <a
              href="/api/auth/zhihu?login=1"
              target="_top"
              rel="noreferrer"
              className="inline-flex h-8 items-center gap-1.5 rounded-[8px] border border-white/[0.12] bg-white/[0.06] px-2.5 text-[12px] font-medium text-[#E2E8F0] transition-colors hover:bg-white/[0.12] hover:text-white"
            >
              <LogIn className="h-3.5 w-3.5 text-[#94A3B8]" aria-hidden="true" />
              <span className="hidden md:inline">知乎登录</span>
            </a>
          ) : null}
        </div>
      </div>
    </header>
  );
}
