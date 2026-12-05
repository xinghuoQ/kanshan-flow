import crypto from 'node:crypto';
import type {
  EvidenceConflictItem,
  EvidenceRelevance,
  EvidenceSourceItem,
  ReaderContext,
} from '@/types/domain';
import { verifyQuoteInSource } from './citation-verifier';

export type ContextFacet =
  | 'cost_billing'
  | 'small_team_maintenance'
  | 'production_reliability'
  | 'consumer_demand'
  | 'hardware_manufacturing'
  | 'clinical_career'
  | 'clinical_execution';

interface FacetDefinition {
  id: ContextFacet;
  label: string;
  contextSignals: string[];
  sourceSignals: string[];
}

const FACET_DEFINITIONS: FacetDefinition[] = [
  {
    id: 'cost_billing',
    label: '成本、账单与预算',
    contextSignals: [
      '成本',
      '费用',
      '账单',
      '预算',
      '花钱',
      '太贵',
      '烧钱',
      '省钱',
      '价格',
      '便宜',
      '开销',
      '性价比',
      '计费',
      '单次任务',
      '调用成本',
      '执行成本',
      'token',
      'cache',
      '缓存',
      '毛利',
      '付费',
      '$',
    ],
    sourceSignals: [
      '账单',
      '成本',
      '总成本',
      'openrouter',
      'cache',
      '命中率',
      '$5',
      '$30',
      '4700',
      '美元',
      '三十块',
      '花',
      '毛利',
      '付费',
      '月费',
      '报价',
      '预算',
      '贵',
    ],
  },
  {
    id: 'small_team_maintenance',
    label: '小团队选型与长期维护',
    contextSignals: [
      '维护',
      '长期维护',
      '维护不动',
      '好维护',
      '小团队',
      '两人',
      '2人',
      '两个人',
      '3人',
      '三人',
      '几个人',
      '人手',
      '人力',
      '少踩坑',
      '选型',
      '选一个',
      '怎么选',
      '调研',
      '上手',
      '接手',
      '复杂度',
      '锁定成本',
      '换框架',
      '落地',
    ],
    sourceSignals: [
      '选型',
      '调研报告',
      '亲手扔了',
      '实际决策',
      '落地失败',
      '锁定成本',
      '剥离',
      '换框架',
      '维护',
      '学习曲线',
      '架构',
      '折腾',
      '生产环境',
      '看起来很美',
      '并行编辑',
      '加锁',
      '权限边界',
      '可控',
      '复杂',
    ],
  },
  {
    id: 'production_reliability',
    label: '生产可靠性与边界控制',
    contextSignals: [
      '可靠',
      '稳定',
      '故障',
      '死循环',
      '并发',
      '加锁',
      '权限',
      '安全',
      '审批',
      '生产环境',
      '上线',
      '翻车',
      '报错',
      '重试',
      '回滚',
    ],
    sourceSignals: [
      '可靠性',
      '失败案例',
      '权限边界',
      '人工审批',
      '删库',
      '删除生产数据库',
      '死循环',
      '重试',
      '失控',
      '并发',
      '加锁',
      'tokio',
      'harness',
      '缰绳',
      '生产环境',
      '翻车',
    ],
  },
  {
    id: 'consumer_demand',
    label: '需求真伪与用户使用场景',
    contextSignals: [
      '伪需求',
      '真需求',
      '需不需要',
      '有没有用',
      '值不值得',
      '普通人',
      '普通用户',
      '消费者',
      '买不买',
      '手机',
      '软件能做',
      '替代手机',
      '刚需',
      '电子垃圾',
      '日常使用',
      '使用场景',
    ],
    sourceSignals: [
      '伪需求',
      '真需求',
      '电子垃圾',
      '商业化入口',
      '手机',
      '电量税',
      '注意力税',
      '位置税',
      '感知',
      '在场',
      '录音',
      '眼镜',
      'plaud',
      'ai硬件',
      'ai 硬件',
      '离线',
      '套壳',
      '买东西',
    ],
  },
  {
    id: 'hardware_manufacturing',
    label: '硬件代工、认证与量产工艺',
    contextSignals: [
      '量产',
      '代工',
      '代工厂',
      '开模',
      '模具',
      '打样',
      '供应链',
      '认证',
      'srrc',
      'fcc',
      'ce',
      'pcb',
      '拼板',
      '换料',
      '验厂',
      '良率',
      'evt',
      'dvt',
      'pvt',
      'bom',
      '薄膜开关',
      '工厂',
      '工艺',
      '试产',
      '供应商',
    ],
    sourceSignals: [
      '代工',
      '打样',
      '量产',
      'evt',
      'dvt',
      'pvt',
      'pcb',
      '拼板',
      'dfm',
      'srrc',
      'cmiit',
      '射频',
      're-qual',
      '换料',
      '塑封料',
      '验厂',
      '送样',
      'bom',
      '薄膜开关',
      '供应商',
      '模具',
      '批次号',
    ],
  },
  {
    id: 'clinical_career',
    label: '临床医学生升学、求职与晋升',
    contextSignals: [
      '升学',
      '保研',
      '考研',
      '读研',
      '读博',
      '申博',
      '晋升',
      '职称',
      '找工作',
      '就业',
      '毕业',
      '大五',
      '本科',
      '值不值得搞科研',
      '意义',
    ],
    sourceSignals: [
      '保研',
      '考研',
      '申博',
      '读研',
      '读博',
      '晋升',
      '职称',
      '敲门砖',
      '就业',
      '找工作',
      '三甲',
      '主治',
      '副高',
      '筛人',
      '临床思维',
      '证据链',
    ],
  },
  {
    id: 'clinical_execution',
    label: '临床研究合规、伦理与统计实操',
    contextSignals: [
      '伦理',
      '备案',
      '脱敏',
      '原始数据',
      '统计',
      '缺失值',
      '数据清洗',
      '审稿',
      '投稿',
      '拒稿',
      '队列',
      '回顾性',
      '合规',
      '学术不端',
      '发表',
    ],
    sourceSignals: [
      '伦理',
      '备案',
      '原始数据',
      '30 年',
      '学术不端',
      '脱敏',
      '知情同意',
      '撤稿',
      '缺失',
      '队列',
      '统计',
      '混杂',
      '审稿',
      '卫健委',
      '一票否决',
    ],
  },
];

const STOP_WORDS = new Set([
  '的',
  '了',
  '吗',
  '呢',
  '吧',
  '啊',
  '和',
  '与',
  '或',
  '及',
  '在',
  '是',
  '有',
  '没',
  '不',
  '很',
  '都',
  '就',
  '也',
  '还',
  '要',
  '想',
  '问',
  '说',
  '看',
  '用',
  '做',
  '怎么',
  '如何',
  '什么',
  '哪些',
  '哪个',
  '为什么',
  '是不是',
  '到底',
  '可以',
  '应该',
  '需要',
  '一个',
  '这个',
  '那个',
  '我们',
  '你们',
  '他们',
  '自己',
  '情况',
  '问题',
  '经验',
  '回答',
  '知乎',
  '有人',
  '调研过',
  '各大公司',
]);

export interface ParsedReaderContext {
  normalized: ReaderContext;
  isEmpty: boolean;
  facets: ContextFacet[];
  terms: string[];
  fingerprint: string;
}

export function normalizeReaderContext(
  input?: string | Partial<ReaderContext> | null
): ReaderContext {
  if (!input) {
    return { rawText: '' };
  }
  if (typeof input === 'string') {
    const clean = input.replace(/\s+/g, ' ').trim();
    return { rawText: clean, goal: clean || undefined };
  }
  const goal = (input.goal ?? '').replace(/\s+/g, ' ').trim();
  const constraints = (input.constraints ?? '').replace(/\s+/g, ' ').trim();
  const rawProvided = (input.rawText ?? '').replace(/\s+/g, ' ').trim();
  const rawText =
    rawProvided ||
    [goal, constraints].filter(Boolean).join('；');

  return {
    rawText,
    ...(goal ? { goal } : {}),
    ...(constraints ? { constraints } : {}),
    ...(input.sessionScopeId?.trim()
      ? { sessionScopeId: input.sessionScopeId.trim() }
      : {}),
  };
}

export function extractSearchTerms(text: string): string[] {
  const lower = (text ?? '').toLowerCase();
  if (!lower.trim()) return [];

  const tokens = new Set<string>();

  // 1. ASCII words / models / numbers with units
  const asciiMatches = lower.match(/[a-z][a-z0-9_+.-]{1,24}|\$?\d+(?:\.\d+)?[a-z%]*/g) ?? [];
  for (const m of asciiMatches) {
    if (m.length >= 2 && !STOP_WORDS.has(m)) {
      tokens.add(m);
    }
  }

  // 2. Chinese segments: add segment + sliding bigrams/trigrams for domain-agnostic overlap
  const zhSegments = lower.match(/[\u4e00-\u9fff]{2,}/g) ?? [];
  for (const seg of zhSegments) {
    if (seg.length <= 6 && !STOP_WORDS.has(seg)) {
      tokens.add(seg);
    }
    for (let i = 0; i <= seg.length - 2; i += 1) {
      const bi = seg.slice(i, i + 2);
      if (!STOP_WORDS.has(bi)) {
        tokens.add(bi);
      }
      if (i <= seg.length - 3) {
        const tri = seg.slice(i, i + 3);
        if (!STOP_WORDS.has(tri)) {
          tokens.add(tri);
        }
      }
    }
  }

  return Array.from(tokens).slice(0, 48);
}

export function detectFacetsFromText(
  text: string,
  field: 'contextSignals' | 'sourceSignals'
): Map<ContextFacet, number> {
  const lower = (text ?? '').toLowerCase();
  const scores = new Map<ContextFacet, number>();

  for (const def of FACET_DEFINITIONS) {
    let hits = 0;
    for (const signal of def[field]) {
      if (lower.includes(signal.toLowerCase())) {
        hits += 1;
      }
    }
    if (hits > 0) {
      scores.set(def.id, hits);
    }
  }
  return scores;
}

export function parseReaderContext(
  input?: string | Partial<ReaderContext> | null
): ParsedReaderContext {
  const normalized = normalizeReaderContext(input);
  const raw = normalized.rawText;
  const isEmpty = raw.length === 0;
  const facetHits = detectFacetsFromText(raw, 'contextSignals');
  const facets = Array.from(facetHits.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([facet]) => facet);
  const terms = extractSearchTerms(raw);

  const canonicalText = raw
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, ' ')
    .trim();
  const fingerprint = isEmpty
    ? 'ctx_none'
    : `ctx_${crypto.createHash('sha256').update(canonicalText).digest('hex').slice(0, 14)}`;

  return {
    normalized,
    isEmpty,
    facets,
    terms,
    fingerprint,
  };
}

export interface RankedSourceCandidate {
  source: EvidenceSourceItem;
  score: number;
  relevance: EvidenceRelevance;
  matchedFacets: ContextFacet[];
  sourceDominantFacet: ContextFacet | null;
  matchedContextTerms: string[];
  matchedQuestionTerms: string[];
  bestQuote: string;
  matchStart: number;
  matchEnd: number;
  applicabilityCondition: string;
  relationToContext: string;
}

function splitIntoCandidateSentences(text: string): string[] {
  const rawLines = text
    .split(/\n+/)
    .map((line) => line.trim())
    .filter((line) => line.length >= 10);

  const clauses: string[] = [];
  for (const line of rawLines) {
    const parts = line
      .split(/(?<=[。！？!?])/)
      .map((p) => p.trim())
      .filter((p) => p.length >= 10);
    if (parts.length === 0) {
      clauses.push(line);
      continue;
    }
    for (let i = 0; i < parts.length; i += 1) {
      clauses.push(parts[i]);
      if (i + 1 < parts.length) {
        const pair = `${parts[i]}${parts[i + 1]}`;
        if (pair.length <= 180) {
          clauses.push(pair);
        }
      }
    }
  }

  return clauses.length > 0 ? clauses : [text.trim().slice(0, 140)];
}

export function extractBestVerbatimExcerpt(params: {
  source: EvidenceSourceItem;
  contextTerms: string[];
  questionTerms: string[];
  activeFacets: ContextFacet[];
}): { quote: string; matchStart: number; matchEnd: number } {
  const { source, contextTerms, questionTerms, activeFacets } = params;
  const sentences = splitIntoCandidateSentences(source.text);

  const facetSignals = new Set<string>();
  for (const fId of activeFacets) {
    const def = FACET_DEFINITIONS.find((d) => d.id === fId);
    if (def) {
      for (const s of def.sourceSignals) facetSignals.add(s.toLowerCase());
    }
  }

  let bestSentence = sentences[0] ?? source.text.slice(0, 140);
  let bestScore = -1;

  for (const sentence of sentences) {
    if (sentence.length > 220) continue;
    const lower = sentence.toLowerCase();
    let score = 0;
    for (const term of contextTerms) {
      if (lower.includes(term)) score += 3;
    }
    for (const signal of facetSignals) {
      if (lower.includes(signal)) score += 4;
    }
    for (const qTerm of questionTerms) {
      if (lower.includes(qTerm)) score += 1;
    }
    // Prefer informative standalone sentences (~30-150 chars), no vote/number bias
    if (sentence.length >= 26 && sentence.length <= 165) {
      score += 1.5;
    }
    if (/^(先说结论|谢邀|大家好|关注|点击|http)/i.test(sentence)) {
      score -= 1;
    }

    if (score > bestScore) {
      bestScore = score;
      bestSentence = sentence;
    }
  }

  const trimmed = bestSentence.slice(0, 180).trim();
  const verified = verifyQuoteInSource(trimmed, source);
  if (verified.verified) {
    return {
      quote: verified.exactQuote,
      matchStart: verified.matchStart,
      matchEnd: verified.matchEnd,
    };
  }

  const fallbackSlice = source.text.trim().slice(0, 120).trim();
  const fallbackMatch = verifyQuoteInSource(fallbackSlice, source);
  return {
    quote: fallbackMatch.verified ? fallbackMatch.exactQuote : fallbackSlice,
    matchStart: fallbackMatch.verified ? fallbackMatch.matchStart : 0,
    matchEnd: fallbackMatch.verified ? fallbackMatch.matchEnd : fallbackSlice.length,
  };
}

function describeApplicability(
  source: EvidenceSourceItem,
  dominantFacet: ContextFacet | null
): string {
  const originTag = source.belongsToQuestion
    ? source.kind === 'zhida_overview'
      ? '知乎直答对该问题的综合概述（非个人一手实测）'
      : '原问题下的回答摘要（仅含摘要片段，作者/赞数/全文细节未知）'
    : `站内/站外${source.kindLabel}（并非本问题下的直接回答）`;

  if (dominantFacet === 'cost_billing') {
    return `${originTag}；仅反映作者在特定测试任务与计费设置下的账单对比条件`;
  }
  if (dominantFacet === 'hardware_manufacturing') {
    return `${originTag}；讨论硬件打样、认证或量产制造工艺，适用前提为已确定要做硬件并进入供应链环节`;
  }
  if (dominantFacet === 'small_team_maintenance') {
    return `${originTag}；聚焦框架落地选型与可维护性经验，未完整交代具体团队规模或预算约束`;
  }
  if (dominantFacet === 'production_reliability') {
    return `${originTag}；聚焦生产环境并发、权限与容错边界，需对照自身业务风险等级`;
  }
  if (dominantFacet === 'consumer_demand') {
    return `${originTag}；基于特定产品形态与高频使用场景判断需求是否成立`;
  }
  if (dominantFacet === 'clinical_execution') {
    return `${originTag}；适用前提为涉及真实临床数据、伦理审批或期刊投稿流程`;
  }
  if (dominantFacet === 'clinical_career') {
    return `${originTag}；适用前提为临床医学生的升学、求职或职称晋升路径`;
  }

  return originTag;
}

function describeRelationToContext(params: {
  source: EvidenceSourceItem;
  relevance: EvidenceRelevance;
  readerContext: ParsedReaderContext;
  dominantFacet: ContextFacet | null;
  matchedContextTerms?: string[];
  matchedQuestionTerms?: string[];
}): string {
  const {
    source,
    relevance,
    readerContext,
    dominantFacet,
    matchedContextTerms = [],
    matchedQuestionTerms = [],
  } = params;

  const hitCue =
    matchedContextTerms.length > 0
      ? `（命中线索：${matchedContextTerms.slice(0, 3).join('、')}）`
      : matchedQuestionTerms.length > 0
      ? `（涉及主题：${matchedQuestionTerms.slice(0, 3).join('、')}）`
      : '';

  if (relevance === 'unrelated') {
    if (dominantFacet === 'hardware_manufacturing') {
      return '该专栏文章主要讲工厂制造、换料或认证规范，不能直接回答你的需求真伪问题。';
    }
    return '与你当前关注的条件关联较弱，仅作原始检索记录保留，不作为当前判断依据。';
  }

  if (readerContext.isEmpty) {
    if (source.kind === 'zhida_overview') {
      return `作为当前问题的已知共识参照${hitCue}，便于看出已有讨论还缺什么前提条件。`;
    }
    if (source.belongsToQuestion) {
      return `来自原问题下的回答摘要${hitCue}，呈现了一线观点但部分关键前提仍待追问。`;
    }
    return `站内相关专栏文章《${source.title.slice(0, 18)}》${hitCue}，可作为补充视角，但与原题场景存在差异。`;
  }

  if (relevance === 'direct') {
    if (
      readerContext.facets.includes('cost_billing') &&
      dominantFacet === 'cost_billing'
    ) {
      return `直接命中你关注的成本/账单条件${hitCue}，给出了具体测量条件下的对比数据。`;
    }
    if (
      readerContext.facets.includes('small_team_maintenance') &&
      source.belongsToQuestion
    ) {
      return `直接涉及框架选型与落地决策反思${hitCue}，但尚未交代小团队长期维护的具体取舍条件。`;
    }
    if (source.kind === 'zhida_overview') {
      return `知乎直答概述覆盖了你关心的方向${hitCue}，可作整体参照，具体落地边界仍需对照一线来源。`;
    }
    if (source.kind === 'column_article') {
      return `站内专栏《${source.title.slice(0, 18)}》直接涉及你提出的条件${hitCue}，注意其为独立文章而非原题回答。`;
    }
    return `原问题下的该条回答摘要直接回应了你关心的条件${hitCue}，可结合原文链接核对具体前提。`;
  }

  if (relevance === 'supporting') {
    if (
      readerContext.facets.includes('small_team_maintenance') &&
      dominantFacet === 'cost_billing'
    ) {
      return '仅作旁证：这篇专栏主要比较特定工具执行账单，并未直接回答小团队长期维护问题。';
    }
    return `提供侧面参考或反例线索${hitCue}，需结合你的具体约束进一步核对。`;
  }

  return `可作背景阅读${hitCue}，无法直接覆盖你当前最关心的限制条件。`;
}

/**
 * Rank retrieved EvidenceSourceItems strictly by relevance to the reader's
 * question and condition — NEVER by low-vote count, length, or numeric density.
 */
export function rankSourcesForContext(params: {
  questionTitle: string;
  sources: EvidenceSourceItem[];
  readerContext: ParsedReaderContext;
}): RankedSourceCandidate[] {
  const { questionTitle, sources, readerContext } = params;
  const questionTerms = extractSearchTerms(questionTitle);
  const questionFacets = Array.from(
    detectFacetsFromText(questionTitle, 'contextSignals').keys()
  );

  // Active facets come primarily from readerContext; fall back to question facets only when reader skipped context
  const activeFacets: ContextFacet[] =
    readerContext.facets.length > 0
      ? readerContext.facets
      : readerContext.isEmpty
      ? questionFacets
      : [];

  const ranked = sources.map((source): RankedSourceCandidate => {
    // Only include title in matching haystack for independent articles/web pages;
    // answer_summary and zhida_overview inherit the question title synthetically.
    const haystack = (
      source.belongsToQuestion ? source.text : `${source.title}\n${source.text}`
    ).toLowerCase();
    const sourceFacetMap = detectFacetsFromText(haystack, 'sourceSignals');
    const sortedSourceFacets = Array.from(sourceFacetMap.entries()).sort(
      (a, b) => b[1] - a[1]
    );
    const sourceDominantFacet = sortedSourceFacets[0]?.[0] ?? null;

    const matchedFacets = activeFacets.filter((f) => (sourceFacetMap.get(f) ?? 0) > 0);
    const matchedContextTerms = readerContext.terms.filter((t) => haystack.includes(t));
    const matchedQuestionTerms = questionTerms.filter((t) => haystack.includes(t));

    // Base score: strictly relevance-driven (NO vote count / length / number bonus!)
    let score = 0;

    // 1. Direct context term overlap
    const contextRatio =
      readerContext.terms.length > 0
        ? matchedContextTerms.length / Math.min(8, readerContext.terms.length)
        : 0;
    score += Math.min(20, matchedContextTerms.length * 3.4) + contextRatio * 10;

    // 2. Active facet alignment & dominant-topic match
    const primaryActiveFacet = activeFacets[0] ?? null;
    for (const f of activeFacets) {
      const hits = sourceFacetMap.get(f) ?? 0;
      if (hits > 0) {
        score += 10 + Math.min(24, hits * 3.5);
      }
    }
    if (
      primaryActiveFacet &&
      sourceDominantFacet === primaryActiveFacet &&
      (sourceFacetMap.get(primaryActiveFacet) ?? 0) >= 3
    ) {
      score += 8;
    }

    // 3. Question topic overlap (smaller weight when specific reader context is given)
    score += readerContext.isEmpty
      ? Math.min(12, matchedQuestionTerms.length * 1.8)
      : Math.min(6, matchedQuestionTerms.length * 1.0);

    // 4. True provenance awareness (answers under the question vs broad overview vs tangential articles)
    if (source.belongsToQuestion && source.kind === 'answer_summary') {
      score += readerContext.isEmpty ? 9 : 3;
    } else if (source.kind === 'zhida_overview') {
      // Zhida serves as baseline reference; avoid artificially outranking a source focused directly on the reader's condition
      score += readerContext.isEmpty ? 7 : 0;
    }

    // 5. Strict cross-facet mismatch guardrails (prevents irrelevant articles overriding direct evidence)
    const isManufacturingOnlyArticle =
      !source.belongsToQuestion &&
      sourceDominantFacet === 'hardware_manufacturing' &&
      (sourceFacetMap.get('consumer_demand') ?? 0) === 0;

    const askingDemandNotManufacturing =
      activeFacets.includes('consumer_demand') &&
      !activeFacets.includes('hardware_manufacturing');

    let forcedRelevance: EvidenceRelevance | null = null;

    if (askingDemandNotManufacturing && isManufacturingOnlyArticle) {
      score = Math.min(score, 3);
      forcedRelevance = 'unrelated';
    }

    const askingMaintenanceNotCost =
      activeFacets.includes('small_team_maintenance') &&
      !activeFacets.includes('cost_billing');
    const isBillingHeavyColumn =
      source.kind === 'column_article' &&
      sourceDominantFacet === 'cost_billing' &&
      (sourceFacetMap.get('cost_billing') ?? 0) >= 4;

    if (askingMaintenanceNotCost && isBillingHeavyColumn) {
      // Billing comparison article is only supporting/background for a small-team maintenance decision
      score = Math.min(score, 14);
      forcedRelevance = 'supporting';
    }

    // Boost genuine decision/failure-reflection answers when asking small_team_maintenance
    if (
      askingMaintenanceNotCost &&
      source.belongsToQuestion &&
      (haystack.includes('调研报告') ||
        haystack.includes('锁定成本') ||
        haystack.includes('落地失败'))
    ) {
      score += 14;
    }

    // Penalize generic course promo / unrelated ads when specific context is given
    if (
      !source.belongsToQuestion &&
      (haystack.includes('课程详细介绍') || haystack.includes('严选直播'))
    ) {
      score -= 10;
    }

    // Determine final relevance label
    let relevance: EvidenceRelevance;
    if (forcedRelevance) {
      relevance = forcedRelevance;
    } else if (!readerContext.isEmpty) {
      const hasAnyContextSignal =
        matchedFacets.length > 0 || matchedContextTerms.length >= 2;
      if (score >= 22 && hasAnyContextSignal) {
        relevance = 'direct';
      } else if (score >= 12 && (matchedFacets.length > 0 || matchedContextTerms.length >= 1)) {
        relevance = 'supporting';
      } else if (matchedQuestionTerms.length >= 2 || source.belongsToQuestion) {
        relevance = 'background';
      } else {
        relevance = 'unrelated';
      }
    } else {
      // No reader context entered: judge strictly against question topic
      if (score >= 15 && (source.belongsToQuestion || matchedFacets.length > 0 || matchedQuestionTerms.length >= 3)) {
        relevance = 'direct';
      } else if (score >= 9 && (matchedQuestionTerms.length >= 2 || matchedFacets.length > 0)) {
        relevance = 'supporting';
      } else if (matchedQuestionTerms.length >= 1) {
        relevance = 'background';
      } else {
        relevance = 'unrelated';
      }
    }

    const excerpt = extractBestVerbatimExcerpt({
      source,
      contextTerms: readerContext.terms,
      questionTerms,
      activeFacets,
    });

    return {
      source,
      score: Math.round(score * 10) / 10,
      relevance,
      matchedFacets,
      sourceDominantFacet,
      matchedContextTerms,
      matchedQuestionTerms,
      bestQuote: excerpt.quote,
      matchStart: excerpt.matchStart,
      matchEnd: excerpt.matchEnd,
      applicabilityCondition: describeApplicability(source, sourceDominantFacet),
      relationToContext: describeRelationToContext({
        source,
        relevance,
        readerContext,
        dominantFacet: sourceDominantFacet,
        matchedContextTerms,
        matchedQuestionTerms,
      }),
    };
  });

  // Sort strictly by relevance tier -> score -> deterministic sourceId (never by votes)
  const tierWeight: Record<EvidenceRelevance, number> = {
    direct: 3,
    supporting: 2,
    background: 1,
    unrelated: 0,
  };

  return ranked.sort((a, b) => {
    if (tierWeight[a.relevance] !== tierWeight[b.relevance]) {
      return tierWeight[b.relevance] - tierWeight[a.relevance];
    }
    if (a.score !== b.score) {
      return b.score - a.score;
    }
    return a.source.sourceId.localeCompare(b.source.sourceId);
  });
}

/**
 * Detect genuine opposing viewpoints among relevant sources while preserving
 * each side's condition and sourceId.
 */
export function detectSourceConflicts(
  ranked: RankedSourceCandidate[]
): EvidenceConflictItem[] {
  const usable = ranked.filter((r) => r.relevance !== 'unrelated').slice(0, 6);
  if (usable.length < 2) return [];

  const conflicts: EvidenceConflictItem[] = [];

  const negativeStance = usable.find((r) =>
    /(99%会成为电子垃圾|伪需求|没有意义|就是为了筛人|亲手扔了|行不通|是个陷阱)/.test(
      r.source.text
    )
  );
  const positiveStance = usable.find(
    (r) =>
      r.source.sourceId !== negativeStance?.source.sourceId &&
      /(不是伪需求|闷声赚钱|硬通货|不可替代|事实标杆|价值)/.test(r.source.text)
  );

  if (negativeStance && positiveStance) {
    conflicts.push({
      summary: '现有公开材料对核心结论存在明显分歧，分别对应不同的前提条件与使用场景。',
      sideA: {
        sourceId: negativeStance.source.sourceId,
        condition: negativeStance.applicabilityCondition,
        claim: negativeStance.bestQuote.slice(0, 90),
      },
      sideB: {
        sourceId: positiveStance.source.sourceId,
        condition: positiveStance.applicabilityCondition,
        claim: positiveStance.bestQuote.slice(0, 90),
      },
    });
  }

  return conflicts;
}
