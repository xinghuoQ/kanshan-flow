'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  ArrowRight,
  Clock,
  Compass,
  FileCode2,
  GitBranch,
  Play,
  RotateCcw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';

interface PitchSlide {
  badge: string;
  title: string;
  subtitle: string;
  points: string[];
  highlight: string;
}

const SLIDES: PitchSlide[] = [
  {
    badge: '01 · 真痛点',
    title: '高赞经验为什么照搬就翻车？',
    subtitle: '文字是线性的，但现实决策是带前提条件的分叉树。',
    points: [
      '用户在知乎搜「小团队选型 / 考研 vs 工作 / 30 岁转行」，刷 50 篇高赞反而更焦虑。',
      '高赞往往默认大厂人手、充裕预算或特定年份红利，真正致命的「翻车暗礁」藏在低赞实录和碎片细节里。',
      '通用大模型直接吐一篇四平八稳的长报告，既无法直观对比条件，又容易编造假案例。',
    ],
    highlight: '核心洞察：人们缺的不是更多文字，而是一张能按自己条件实时高亮改道的「决策暗礁地图」。',
  },
  {
    badge: '02 · 核心产品',
    title: '看山流图（Kanshan Flow）',
    subtitle: '把知乎海量过来人回答，编译为可互动的「决策暗礁流画布」。',
    points: [
      '四类语义卡片：中心决策路口 → 🟢 顺风路径 / 🔴 高频暗礁 / 🟣 破局旁路 / 🔵 2026 实时事实。',
      '带条件标签的有向发光连线：一眼看清「什么条件触发哪条路、哪一步会翻车」，突破传统节点图谱“看不懂关系”的瓶颈。',
      '0 毫秒条件脉冲变轨：点击顶部个人约束筹码，画布像电路板一样实时亮灯改道、自动淡化前提不符的高赞路径。',
    ],
    highlight: '15 秒上手：单人即开即玩，无需冷启动，无需填冗长表单。',
  },
  {
    badge: '03 · 三大技术护城河',
    title: '酷炫前台 × 零幻觉硬核后台',
    subtitle: '所有知乎开放能力深度串联，而不是套壳问答。',
    points: [
      '知乎多源融合：`question_answers`（多回答样本）+ `zhihu_search`（专栏低赞神贴）+ `global_search`（2026 实时事实）+ `hot_list`（热榜一键入画布）+ OAuth。',
      '任意节点实时生长：点击画布上任意一张红色暗礁卡，实时触发知乎 + 全网定向深挖，在画布上平滑长出下一层防坑与止损分支。',
      '服务端逐字引文核验：每一张卡片背后均经逐字原文校验，点开抽屉直达知乎原帖，绝不编造虚假经历；并支持一键导出 Obsidian 原生 `.canvas` 文件！',
    ],
    highlight: '红色暗礁卡还内置轻量化「请懂行朋友补一句」跨设备通道，打通“公开资料 + 真人亲历补全”闭环。',
  },
  {
    badge: '04 · 现场实机演示路线',
    title: '3 分钟高燃现场 Demo 脚本',
    subtitle: '零 PPT 假图，全程在线真数据实时跑通。',
    points: [
      '第 1 幕（0:30）：打开即见暗夜画布《小团队选 AI Agent 框架》，切换「仅 1–2 人无运维」→ 看光流瞬间切向红卡暗礁与极简 Harness 破局路。',
      '第 2 幕（1:15）：点击红卡「失控重试账单黑洞」→ 点「深挖」，现场实时调知乎 + 全网长出 2–3 张新卡片，点开抽屉展示逐字核验原话。',
      '第 3 幕（2:15）：现场输入评委随口提的纠结决策题（或点击知乎实时热榜）生成全新画布 → 一键导出 Obsidian `.canvas` 原生文件！',
    ],
    highlight: '立刻点击右上角「进入实时画布」，开始 15 秒现场体验！',
  },
];

export default function PitchPage() {
  const [idx, setIdx] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState(300);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => {
      setSecondsLeft((s) => (s > 0 ? s - 1 : 0));
    }, 1000);
    return () => clearInterval(t);
  }, [running]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' || e.key === ' ') {
        setIdx((i) => Math.min(SLIDES.length - 1, i + 1));
      } else if (e.key === 'ArrowLeft') {
        setIdx((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const slide = SLIDES[idx];
  const mins = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const secs = String(secondsLeft % 60).padStart(2, '0');

  return (
    <div className="flex min-h-screen flex-col bg-[#090B12] text-slate-100">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/90 bg-[#0D111E]/95 px-6 py-3.5">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-violet-500"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>进入实时画布演示</span>
          </Link>
          <span className="text-xs font-semibold text-slate-400">
            知乎黑客松 S3 · 看山流图（Kanshan Flow）决赛路演模式
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 font-mono text-xs font-bold text-cyan-300">
            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {mins}:{secs}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setRunning((r) => !r)}
            className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-violet-400"
          >
            <Play className="h-3 w-3" aria-hidden="true" />
            <span>{running ? '暂停' : '计时'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setRunning(false);
              setSecondsLeft(300);
            }}
            className="inline-flex cursor-pointer items-center rounded-xl border border-slate-700 bg-slate-900 p-1.5 text-slate-400 hover:text-white"
            aria-label="重置计时器"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col justify-center px-6 py-10">
        <div className="rounded-3xl border border-slate-800 bg-gradient-to-br from-[#13192C] to-[#0E1220] p-8 shadow-[0_24px_80px_-20px_rgba(139,92,246,0.28)] sm:p-12 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-violet-500/40 bg-violet-500/15 px-3 py-1 text-xs font-bold text-violet-200">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{slide.badge}</span>
            </span>
            <span className="font-mono text-xs text-slate-500">
              {idx + 1} / {SLIDES.length}
            </span>
          </div>

          <div className="space-y-2">
            <h1 className="text-2xl font-black tracking-tight text-white sm:text-4xl">
              {slide.title}
            </h1>
            <p className="text-sm text-cyan-300 sm:text-base">{slide.subtitle}</p>
          </div>

          <ul className="space-y-3.5 pt-2">
            {slide.points.map((pt, i) => (
              <li
                key={i}
                className="flex items-start gap-3 rounded-2xl border border-slate-800/90 bg-slate-950/50 p-4 text-sm leading-relaxed text-slate-200"
              >
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-violet-500/20 font-mono text-xs font-bold text-violet-300">
                  {i + 1}
                </span>
                <span>{pt}</span>
              </li>
            ))}
          </ul>

          <div className="rounded-2xl border border-emerald-500/35 bg-emerald-500/10 p-4 text-sm font-semibold text-emerald-200">
            {slide.highlight}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800/80 pt-5">
            <div className="flex flex-wrap gap-3 text-xs text-slate-400">
              <span className="inline-flex items-center gap-1">
                <GitBranch className="h-3.5 w-3.5 text-violet-400" aria-hidden="true" />
                条件光流变轨
              </span>
              <span className="inline-flex items-center gap-1">
                <Compass className="h-3.5 w-3.5 text-rose-400" aria-hidden="true" />
                节点无限深挖
              </span>
              <span className="inline-flex items-center gap-1">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                逐字引文防伪
              </span>
              <span className="inline-flex items-center gap-1">
                <FileCode2 className="h-3.5 w-3.5 text-cyan-400" aria-hidden="true" />
                Obsidian .canvas 导出
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={idx === 0}
                onClick={() => setIdx((i) => Math.max(0, i - 1))}
                className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:border-slate-500 disabled:opacity-40"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>上一页</span>
              </button>
              <button
                type="button"
                disabled={idx === SLIDES.length - 1}
                onClick={() => setIdx((i) => Math.min(SLIDES.length - 1, i + 1))}
                className="inline-flex cursor-pointer items-center gap-1 rounded-xl bg-violet-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-violet-500 disabled:opacity-40"
              >
                <span>下一页</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
