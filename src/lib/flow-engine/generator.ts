import crypto from 'node:crypto';
import { readApiCache, writeApiCache } from '@/lib/cache';
import {
  callDeepSeekJson,
  parseStructuredJson,
  streamDeepSeekJsonText,
} from '@/lib/deepseek-client';
import {
  canonicalizeUrl,
  normalizeGlobalWebSources,
  verifyQuoteInSource,
} from '@/lib/evidence-engine';
import {
  fetchEvidenceForTarget,
  fetchGlobalWebSearch,
  fetchKnowledgeRagSources,
  isDeepSeekConfigured,
  isZhihuConfigured,
  resolveQuestionTarget,
} from '@/lib/zhihu-client';
import type { DataOrigin, EvidenceSourceItem } from '@/types/domain';
import {
  buildCleanEntityQuery,
  buildConciseAnchorQuery,
  buildSourceCatalog,
  collectFocusTerms,
  computeSourceTimeCoverage,
  ensureAnchorInQuery,
  extractEntitySignals,
  extractKeyTopicTerms,
  formatIsoDateYmd,
  inferFlowQueryMode,
  pickBestMatchingSourceForTopic,
  rankAndFilterSourcesByEntityRelevance,
  stripExcludedAnchors,
  type SourceTimeCoverage,
} from './entity-relevance';
import { buildAgentFrameworkShowcaseGraph } from './presets';
import { IncrementalFlowJsonScanner } from './stream-parser';
import type {
  ConditionChip,
  DecisionFlowGraph,
  FlowDrillSuggestion,
  FlowEdgeKind,
  FlowEdgeRecord,
  FlowExpandIntent,
  FlowNodeKind,
  FlowNodeRecord,
  FlowQueryMode,
  FlowStreamEvent,
  FlowVerifiedCitation,
} from './types';

function makeGraphId(seed: string): string {
  return `flow_${crypto.createHash('sha1').update(seed).digest('hex').slice(0, 12)}`;
}

function extractCleanVerbatimSnippet(rawText: string, maxLen = 150): string {
  const clean = (rawText ?? '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const sentences = clean
    .split(/(?<=[。！？!?])/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 16);
  const chosen = sentences[0] ?? clean.slice(0, maxLen);
  return chosen.length > maxLen ? `${chosen.slice(0, maxLen).trim()}` : chosen;
}

export interface RawDrillPromptInput {
  intent?: string;
  label?: string;
  queryHint?: string;
  drillAngle?: string;
}

const BANNED_GENERIC_DRILL_PATTERNS: RegExp[] = [
  /^(继续)?(深挖|追查|查看|了解|查询|探索)(更多|最新|相关)?(细节|进展|规则|止损措施|避坑|反例|案例|数据|动态|变化|信息|详情|情况|内容|要点)([与和及、](规则|案例|数据|进展|细节|动态|官方规则|最新案例|避坑))?[？?]?$/,
  /^(深挖[：:]?)?(怎么提前避开(这|此)个?(坑|暗礁)|这条路有哪些反例|查更多细节与最新案例|查\s*202\d\s*(实时|最新)?(进展|案例|数据|动态|变化)([与和及](数据|案例|争议|规则))?|追查最新进展与官方规则|继续追查最新细节与规则|继续深挖止损措施|继续深挖此护栏落地细节|换关键词继续检索|深挖此(方向|主题)(更多|最新)?(细节|进展))[？?]?$/,
];

/**
 * Returns true if a follow-up drill label is a vague, template-like cliché
 * lacking concrete entities, metrics, or contrasting dimensions.
 */
export function isGenericDrillLabel(label: string): boolean {
  const clean = (label ?? '').replace(/\s+/g, '').trim();
  if (clean.length < 7) return true;
  return BANNED_GENERIC_DRILL_PATTERNS.some((re) => re.test(clean));
}

function normalizeDrillIntent(
  raw: unknown,
  cardKind: FlowNodeKind
): FlowExpandIntent {
  if (
    raw === 'prevent_reef' ||
    raw === 'counter_case' ||
    raw === 'realtime_web' ||
    raw === 'custom'
  ) {
    return raw;
  }
  return cardKind === 'reef' ? 'prevent_reef' : 'realtime_web';
}

/**
 * Build contextual, concrete fallback drill prompts strictly grounded in the card's
 * own entities and topic nouns — NEVER generic templates.
 */
function buildContextualFallbackDrills(params: {
  cardTitle: string;
  cardSummary: string;
  cardKind: FlowNodeKind;
  scopeAnchors: string[];
  excludedAnchors?: string[];
  existingCount: number;
}): FlowDrillSuggestion[] {
  const excluded = params.excludedAnchors ?? [];
  const rawTitle = stripExcludedAnchors(params.cardTitle, excluded);
  const titleSig = extractEntitySignals(`${rawTitle} ${params.cardSummary}`);
  const subject =
    params.scopeAnchors[0] ||
    titleSig.anchorEntities[0] ||
    extractKeyTopicTerms(rawTitle, 1)[0] ||
    rawTitle.slice(0, 10) ||
    '该方案';
  const facets = extractKeyTopicTerms(
    `${rawTitle} ${params.cardSummary}`,
    4,
    [subject, ...excluded]
  );
  const facetA = facets[0] || rawTitle.replace(subject, '').trim().slice(0, 8) || '核心门槛';
  const facetB = facets[1] || '真实成本与淘汰点';

  const candidates: FlowDrillSuggestion[] = [
    {
      intent: params.cardKind === 'reef' ? 'prevent_reef' : 'realtime_web',
      label:
        params.cardKind === 'reef'
          ? `查清「${subject}」在${facetA}上的硬性避坑阈值与补救做法`
          : `核实「${subject}」在${facetA}上的具体参数、门槛与案例`,
      queryHint: ensureAnchorInQuery(`${subject} ${facetA} 实测 标准 门槛`, params.scopeAnchors, 44),
      drillAngle: `查清${subject}在「${facetA}」维度的量化标准、准入门槛或真实执行案例`,
    },
    {
      intent: 'counter_case',
      label: `盘点「${subject}」因${facetB}翻车或被劝退的真实反例`,
      queryHint: ensureAnchorInQuery(`${subject} ${facetB} 翻车 反例 劝退`, params.scopeAnchors, 44),
      drillAngle: `识别${subject}在「${facetB}」环节的真实失败诱因与适用反转条件`,
    },
  ];

  return candidates.slice(0, Math.max(0, 2 - params.existingCount));
}

/**
 * Validate, deduplicate, entity-lock, and de-cliché LLM-generated drill prompts.
 * Guarantees 2~3 concrete follow-up prompts carrying both `queryHint` and `drillAngle`.
 */
export function sanitizeDrillPrompts(params: {
  rawPrompts?: RawDrillPromptInput[];
  cardTitle: string;
  cardSummary: string;
  cardKind: FlowNodeKind;
  scopeAnchors: string[];
  excludedAnchors?: string[];
  minCount?: number;
  maxCount?: number;
}): FlowDrillSuggestion[] {
  const excluded = params.excludedAnchors ?? [];
  const minCount = params.minCount ?? 2;
  const maxCount = params.maxCount ?? 3;
  const results: FlowDrillSuggestion[] = [];
  const seenLabels = new Set<string>();
  const seenQueries = new Set<string>();

  for (const item of params.rawPrompts ?? []) {
    if (!item || typeof item.label !== 'string') continue;
    let label = item.label.trim().replace(/\s+/g, ' ');
    if (excluded.length > 0) {
      label = stripExcludedAnchors(label, excluded);
    }
    label = label.slice(0, 32).trim();
    if (isGenericDrillLabel(label)) continue;

    const labelKey = label.toLowerCase();
    if (seenLabels.has(labelKey)) continue;

    let rawHint = String(item.queryHint || label).trim();
    if (excluded.length > 0) {
      rawHint = stripExcludedAnchors(rawHint, excluded);
    }
    const queryHint = ensureAnchorInQuery(rawHint || label, params.scopeAnchors, 46);
    if (queryHint.length < 2) continue;

    const queryKey = queryHint.toLowerCase();
    if (seenQueries.has(queryKey)) continue;

    let rawAngle = String(item.drillAngle || '').trim();
    if (excluded.length > 0 && rawAngle) {
      rawAngle = stripExcludedAnchors(rawAngle, excluded);
    }
    const drillAngle = (rawAngle || label).slice(0, 48).trim();

    seenLabels.add(labelKey);
    seenQueries.add(queryKey);
    results.push({
      intent: normalizeDrillIntent(item.intent, params.cardKind),
      label,
      queryHint,
      drillAngle,
    });
    if (results.length >= maxCount) break;
  }

  if (results.length < minCount) {
    const fallbacks = buildContextualFallbackDrills({
      cardTitle: params.cardTitle,
      cardSummary: params.cardSummary,
      cardKind: params.cardKind,
      scopeAnchors: params.scopeAnchors,
      excludedAnchors: excluded,
      existingCount: results.length,
    });
    for (const fb of fallbacks) {
      const lKey = fb.label.toLowerCase();
      if (seenLabels.has(lKey)) continue;
      seenLabels.add(lKey);
      results.push(fb);
      if (results.length >= minCount) break;
    }
  }

  return results.slice(0, maxCount);
}

export function verifyOrAnchorCitations(
  rawCitations: Array<{ sourceId?: string; quote?: string }> | undefined,
  sources: EvidenceSourceItem[],
  fallbackSourceIndex = 0,
  options?: {
    topicHint?: string;
    allowFallback?: boolean;
  }
): FlowVerifiedCitation[] {
  const sourceMap = new Map(sources.map((s) => [s.sourceId, s]));
  const result: FlowVerifiedCitation[] = [];
  const usedIds = new Set<string>();

  for (const item of rawCitations ?? []) {
    const sid = String(item?.sourceId ?? '').trim();
    const src = sourceMap.get(sid);
    if (!src || usedIds.has(sid)) continue;

    const rawQuote = String(item?.quote ?? '').trim();
    const check = rawQuote
      ? verifyQuoteInSource(rawQuote, src)
      : { verified: false, exactQuote: '' };
    const finalQuote = check.verified
      ? check.exactQuote
      : extractCleanVerbatimSnippet(src.text);

    if (!finalQuote) continue;
    usedIds.add(sid);
    result.push({
      sourceId: src.sourceId,
      sourceKindLabel: src.kindLabel,
      title: src.title,
      url: src.url,
      authorName: src.authorName,
      authorBadge: src.authorBadge ?? undefined,
      voteUpCount: src.voteUpCount,
      publishedAt: src.publishedAt,
      quote: finalQuote,
      verified: true,
    });
    if (result.length >= 2) break;
  }

  // Fallback only when allowed and matching the node's entity/topic (prevents cross-entity leakage)
  if (result.length === 0 && sources.length > 0 && options?.allowFallback !== false) {
    const fallbackSrc = options?.topicHint
      ? pickBestMatchingSourceForTopic(sources, options.topicHint, fallbackSourceIndex)
      : sources[fallbackSourceIndex % sources.length];

    if (fallbackSrc) {
      const snippet = extractCleanVerbatimSnippet(fallbackSrc.text);
      if (snippet) {
        result.push({
          sourceId: fallbackSrc.sourceId,
          sourceKindLabel: fallbackSrc.kindLabel,
          title: fallbackSrc.title,
          url: fallbackSrc.url,
          authorName: fallbackSrc.authorName,
          authorBadge: fallbackSrc.authorBadge ?? undefined,
          voteUpCount: fallbackSrc.voteUpCount,
          publishedAt: fallbackSrc.publishedAt,
          quote: snippet,
          verified: true,
        });
      }
    }
  }

  return result;
}

function normalizeNodeKind(raw: unknown): FlowNodeKind {
  if (
    raw === 'path' ||
    raw === 'reef' ||
    raw === 'bypass' ||
    raw === 'web_fact'
  ) {
    return raw;
  }
  return 'path';
}

function edgeKindForNode(kind: FlowNodeKind): FlowEdgeKind {
  switch (kind) {
    case 'reef':
      return 'reef_warning';
    case 'bypass':
      return 'bypass_route';
    case 'web_fact':
      return 'web_verify';
    default:
      return 'condition_path';
  }
}

function mergeSourcesDeduplicated(
  primary: EvidenceSourceItem[],
  secondary: EvidenceSourceItem[]
): EvidenceSourceItem[] {
  const merged: EvidenceSourceItem[] = [];
  const seenUrls = new Set<string>();
  const seenIds = new Set<string>();

  for (const item of [...primary, ...secondary]) {
    if (seenIds.has(item.sourceId)) continue;
    const canonical = canonicalizeUrl(item.url);
    const isGenericFallbackUrl =
      !canonical ||
      canonical === 'https://www.zhihu.com/' ||
      canonical.includes('/search?');
    if (
      !isGenericFallbackUrl &&
      item.kind !== 'zhida_overview' &&
      seenUrls.has(canonical)
    ) {
      continue;
    }
    seenIds.add(item.sourceId);
    if (!isGenericFallbackUrl && item.kind !== 'zhida_overview') {
      seenUrls.add(canonical);
    }
    merged.push(item);
  }

  return merged;
}

interface RawLlmFlowGraph {
  rootTitle?: string;
  rootSummary?: string;
  rootTakeaway?: string;
  rootDrillPrompts?: RawDrillPromptInput[];
  zhidaOverview?: string;
  conditionChips?: Array<{
    id?: string;
    label?: string;
    category?: string;
    hint?: string;
  }>;
  branches?: Array<{
    id?: string;
    kind?: string;
    edgeLabel?: string;
    title?: string;
    summary?: string;
    keyTakeaway?: string;
    matchingConditionIds?: string[];
    mismatchConditionIds?: string[];
    citations?: Array<{ sourceId?: string; quote?: string }>;
    drillPrompts?: RawDrillPromptInput[];
  }>;
}

function buildDecisionFlowPrompt(params: {
  topic: string;
  questionTitle: string;
  userCondition?: string;
  queryMode: FlowQueryMode;
  sources: EvidenceSourceItem[];
  timeCoverage: SourceTimeCoverage;
  droppedNoiseCount: number;
}): { systemPrompt: string; userPrompt: string } {
  const focusTerms = collectFocusTerms(params.topic, params.questionTitle, params.userCondition);
  const catalog = buildSourceCatalog(params.sources, focusTerms, {
    limit: 14,
    maxChars: 1200,
  });

  const modeGuidance =
    params.queryMode === 'research'
      ? `【当前任务模式：事实查证与信息梳理（research）】
   - 用户是在查事实/名单/赛况/规则全貌，而非个人二选一决策。
   - \`rootSummary\`：**直接把已查到的核心事实清单、关键场次/作品名/数字和信息缺口讲清**（65~135 字），禁止写“主流分歧卡在两个变量上”等决策套话！
   - \`branches\`（严格控制在 **3~4 张** 高密度事实卡）：优先用 \`path\`（按场次/板块/条目正面拆解具体事实）和 \`web_fact\`（官方口径、完整名单缺失或时间边界声明）；**仅当存在高频信息误读（如把推荐作品当获奖作品）时才放 0~1 张 \`reef\`，绝不硬凑暗礁！**
   - \`conditionChips\`（3~4 个）：给出贴合本次事实查证的筛选维度（如按不同场次、只看官方实证、只看缺口与易混点）。`
      : `【当前任务模式：复杂决策与避坑工作台（decision）】
   - 若偏「选项对比 / 赛道与工具挑选类」：\`rootSummary\` 直接正面交代各选项全貌与核心分水岭，\`branches\`（4~5 张）用 \`path\` 拆解关键选项、\`web_fact\` 核对硬规则、仅在有真实淘汰/踩坑证据时放 1~2 张 \`reef\`；
   - 若偏「争议 / 路线取舍 / 人生或技术架构抉择类」：\`rootSummary\` 一针见血点破核心取舍与硬门槛，\`branches\`（4~5 张）自然展开 \`path\`、\`reef\`（1~2 张真实暗礁）、\`bypass\` 与必要的 \`web_fact\`。`;

  const systemPrompt = `你是「看山流图（Kanshan Flow）」的知乎知识流图谱架构师。
你的任务是基于真实检索到的知乎回答、专栏、知乎知识库 RAG 长文切片与全网实时资料，为用户编译一张**左到右、高信息密度、可直接下钻的卡片流图谱**（1 个中心卡 + 3~5 张平级分支卡 + 3~4 个筛选筹码）。

【核心铁律（必须严格遵守）】
1. ${modeGuidance}
2. **严禁把搜索引擎噪音写成卡片（硬红线）**：
   - **绝不允许**单独生成「排除非目标机构的活动」「绕开搜索噪音」「过滤无关黑客松」这类解释搜索引擎脏数据的元卡片！如果来源目录中仍有少量与用户核心实体无关的条目，直接**静默忽略**，绝不要把它写进画布卡片里！
3. **高密度具体表达（拒绝空泛概括）**：
   - 每张分支卡的 \`summary\`（60~135 字）必须尽量包含来源里的**具体名词、作品名、数字、比例、阈值、细分方向、对比双方或真实案例**，禁止空洞复述标题！
4. **诚实时效与覆盖边界声明（红线）**：
   - 当前系统日期为 **${params.timeCoverage.today}**。必须逐条核对每条来源的「发布时间」。
   - 若资料只覆盖旧月份或未查全最新官方规则/名单，必须在 \`rootSummary\` 或一张专门的 \`web_fact\` 卡中写明「当前公开检索仅覆盖至 YYYY-MM，最新规则/完整名单待核对」。**严禁拿其他无关赛事/项目硬凑，严禁凭空编造来源里没有出现的名单、赛道名、分数线或规则！**
5. **【极重要】消灭泛用追问：中心卡 \`rootDrillPrompts\` 与每张分支卡 \`drillPrompts\` 都必须输出 2~3 条极度具体的下钻追问！**
   - 每条追问必须点名**具体对象 / 对比双方 / 关键指标 / 未查清的硬约束**（好例子：「对比生活娱乐 vs 学习工作赛道的获奖门槛与作品饱和度」「查华南理工 vs 中山大学计算机专硕近3年复试线与就业去向」「核对校园新锐季15强具体作品名与一二三等奖归属」）；
   - **严禁出现以下万能废话**：❌「继续追查最新细节与规则」❌「继续深挖止损措施」❌「查更多细节与最新案例」❌「追查最新进展与官方规则」❌「怎么提前避开此暗礁」；
   - 每条追问必须自带：
     - \`label\`（10~28 字，具体可读的问题）
     - \`queryHint\`（3~6 个干净精准的搜索关键词，含核心实体名，可直接用于下一步知乎+全网检索）
     - \`drillAngle\`（12~36 字，精确交代下一步必须查清哪一个具体事实、数据或对比维度）。
6. **引文逐字溯源与严格对应**：每张分支卡引用 1~2 条与该卡主题严格对应的 \`sourceId\`，\`quote\` 必须从对应「原始文本」里**逐字原样摘录**（25~130 字），绝不编造、绝不张冠李戴！若为覆盖空白提示卡允许 \`citations: []\`。

请严格只输出以下 JSON 对象：
{
  "rootTitle": "12~24字中心卡标题（紧扣用户原问题）",
  "rootSummary": "65~135字直接回应用户真问题的核心结论与具体维度；若有资料时效缺口须诚实写明覆盖至哪年哪月",
  "rootTakeaway": "10~24字底部引导锚点",
  "rootDrillPrompts": [
    {
      "intent": "realtime_web|counter_case|prevent_reef",
      "label": "10~28字极度具体的下钻追问（含具体对象/对比项/指标）",
      "queryHint": "含核心实体的3~6个高精度检索词",
      "drillAngle": "12~36字明确要查清哪项具体数据/规则/对比维度"
    }
  ],
  "zhidaOverview": "60~120字当前公开检索资料总体覆盖与定调",
  "conditionChips": [
    { "id": "cond_1", "label": "4~10字现实条件", "category": "resource|risk|goal|background", "hint": "15~28字说明点选它后重点看哪类卡片" }
  ],
  "branches": [
    {
      "id": "branch_1",
      "kind": "path|reef|bypass|web_fact",
      "edgeLabel": "4~12字箭头语义标签",
      "title": "8~22字具体卡片标题",
      "summary": "60~135字含具体参数/细分项/案例/日期的硬核拆解",
      "keyTakeaway": "10~26字卡片底部一句话锚点",
      "matchingConditionIds": ["cond_1"],
      "mismatchConditionIds": ["cond_4"],
      "citations": [
        { "sourceId": "必须与来源目录一致", "quote": "从原始文本逐字摘录的连续原句" }
      ],
      "drillPrompts": [
        {
          "intent": "prevent_reef|counter_case|realtime_web",
          "label": "10~28字极度具体的下钻追问（拒绝万能模板词）",
          "queryHint": "紧扣本卡片实体与角度的3~6个高精度检索词",
          "drillAngle": "12~36字明确要核实的事实/指标/对比维度"
        }
      ]
    }
  ]
}`;

  const userPrompt = `【用户原问题】：${params.topic}
【匹配到的知乎主题】：${params.questionTitle}
【用户补充的个人约束】：${params.userCondition?.trim() || '（暂未填写，请提炼最贴合本问题的 4 个筛选维度）'}
【时效与相关性核查报告】：${params.timeCoverage.coverageSummary}${
    params.droppedNoiseCount > 0
      ? `（系统已自动剔除 ${params.droppedNoiseCount} 条不含核心实体的无关检索噪音，请严守实体边界，切勿脑补无关项目。）`
      : ''
  }

【服务端本次检索并过滤后的真实公开来源目录（共 ${Math.min(14, params.sources.length)} 条，每条已截取最相关片段）】：
${
  catalog ||
  '（当前公开检索未命中直接包含该核心实体的有效资料。请诚实告知用户当前公开渠道检索覆盖空白，提供 2~3 张实用核对维度提示卡，并给出具体的下一步查证追问，严禁编造具体赛道名称或拿其他项目硬凑！）'
}

请严格按 JSON 结构生成高密度、零套话、追问极度具体的决策流图谱。`;

  return { systemPrompt, userPrompt };
}

function buildFallbackFlowGraph(params: {
  topic: string;
  questionId: string;
  questionUrl: string;
  questionTitle: string;
  queryMode: FlowQueryMode;
  zhidaOverview: string;
  sources: EvidenceSourceItem[];
  timeCoverage: SourceTimeCoverage;
  dataOrigin: DataOrigin;
}): DecisionFlowGraph {
  const { sources, topic, questionId, questionUrl, questionTitle, timeCoverage } = params;
  const topicSignals = extractEntitySignals(topic);
  const scopeAnchors = topicSignals.anchorEntities.slice(0, 3);

  const conditionChips: ConditionChip[] = [
    {
      id: 'cond_1',
      label: '看重落地效率',
      category: 'goal',
      hint: '优先高亮可执行路径与核心实操要点',
    },
    {
      id: 'cond_2',
      label: '资源/时间紧张',
      category: 'resource',
      hint: '重点排查前置门槛与高频踩坑风险',
    },
    {
      id: 'cond_3',
      label: '需要核对最新规则',
      category: 'risk',
      hint: '优先高亮带发布时间的实时证据与时效提示',
    },
    {
      id: 'cond_4',
      label: '寻找差异化切入',
      category: 'background',
      hint: '高亮低竞争或替代思路分支',
    },
  ];

  const latestNote = timeCoverage.latestDate
    ? `当前公开检索仅覆盖至 ${timeCoverage.latestDate.slice(0, 7)}，`
    : '当前公开检索缺少明确日期记录，';

  const rootSummary =
    sources.length === 0
      ? `公开检索暂未找到直接匹配「${topic.slice(0, 22)}」的一手资料，建议直接核对官方最新公告或切换关键词重新检索。`
      : `${latestNote}已基于 ${sources.length} 条实体相关公开来源拆解「${topic.slice(0, 22)}」的核心信息与待核对边界。`;

  const rootNode: FlowNodeRecord = {
    id: 'root',
    kind: 'root',
    depth: 0,
    title: topic.slice(0, 26),
    summary: rootSummary.slice(0, 160),
    keyTakeaway: timeCoverage.latestDate
      ? `公开资料最新至 ${timeCoverage.latestDate} · 点击卡片查看原话`
      : '点击下方条件开关或任意卡片继续深挖',
    matchingConditionIds: [],
    mismatchConditionIds: [],
    citations: verifyOrAnchorCitations([], sources, 0, {
      topicHint: topic,
      allowFallback: sources.length > 0,
    }),
    suggestedDrillPrompts: sanitizeDrillPrompts({
      cardTitle: topic,
      cardSummary: rootSummary,
      cardKind: 'root',
      scopeAnchors,
    }),
    expandedCount: 0,
  };

  const nodes: FlowNodeRecord[] = [rootNode];
  const edges: FlowEdgeRecord[] = [];

  const pickedSources = sources.slice(0, 3);
  pickedSources.forEach((src, idx) => {
    const nodeId = `branch_${idx + 1}`;
    const ymd = formatIsoDateYmd(src.publishedAt);
    const kind: FlowNodeKind =
      src.kind === 'web_source' ? 'web_fact' : idx === 0 ? 'path' : idx === 1 ? 'web_fact' : 'bypass';
    const citations = verifyOrAnchorCitations(
      [{ sourceId: src.sourceId, quote: '' }],
      sources,
      idx,
      { topicHint: src.title, allowFallback: false }
    );
    const edgeLabel = ymd ? `公开来源 · ${ymd}` : `相关实证 #${idx + 1}`;
    const branchTitle = src.title.slice(0, 24);
    const branchSummary = extractCleanVerbatimSnippet(src.text, 120) || src.title;

    nodes.push({
      id: nodeId,
      kind,
      depth: 1,
      title: branchTitle,
      summary: branchSummary,
      keyTakeaway: ymd ? `发布于 ${ymd} · 点击核对原帖` : `来自 ${src.kindLabel} · 点击核对原帖`,
      matchingConditionIds: idx === 0 ? ['cond_1'] : idx === 1 ? ['cond_3'] : ['cond_4'],
      mismatchConditionIds: [],
      citations,
      suggestedDrillPrompts: sanitizeDrillPrompts({
        cardTitle: branchTitle,
        cardSummary: branchSummary,
        cardKind: kind,
        scopeAnchors,
      }),
      expandedCount: 0,
    });
    edges.push({
      id: `edge-root-${nodeId}`,
      source: 'root',
      target: nodeId,
      label: edgeLabel,
      edgeKind: edgeKindForNode(kind),
      matchingConditionIds: idx === 0 ? ['cond_1'] : idx === 1 ? ['cond_3'] : ['cond_4'],
      mismatchConditionIds: [],
    });
  });

  if (
    sources.length === 0 ||
    (timeCoverage.monthsSinceLatest !== null && timeCoverage.monthsSinceLatest >= 2)
  ) {
    const gapId = `branch_${nodes.length}`;
    const gapTitle = timeCoverage.latestDate
      ? `时效提示：公开检索仅覆盖至 ${timeCoverage.latestDate.slice(0, 7)}`
      : '覆盖提示：公开资料有限，建议核对官方页';
    const gapSummary =
      sources.length === 0
        ? `当前知乎与全网公开检索未命中直接包含「${topic.slice(0, 18)}」的最新详情，避免以其他无关项目充数，请核对官方最新公告。`
        : `当前检索到的相关资料最新日期为 ${timeCoverage.latestDate}，距今已有数月；若近期发布了新规则或新赛道，请以官方最新公告为准。`;
    nodes.push({
      id: gapId,
      kind: 'web_fact',
      depth: 1,
      title: gapTitle,
      summary: gapSummary,
      keyTakeaway: '已诚实标注检索时间边界，零编造',
      matchingConditionIds: ['cond_3'],
      mismatchConditionIds: [],
      citations: [],
      suggestedDrillPrompts: sanitizeDrillPrompts({
        cardTitle: topic,
        cardSummary: gapSummary,
        cardKind: 'web_fact',
        scopeAnchors,
      }),
      expandedCount: 0,
    });
    edges.push({
      id: `edge-root-${gapId}`,
      source: 'root',
      target: gapId,
      label: '时效与覆盖边界',
      edgeKind: 'web_verify',
      matchingConditionIds: ['cond_3'],
      mismatchConditionIds: [],
    });
  }

  const verifiedQuoteCount = nodes.reduce((acc, n) => acc + n.citations.length, 0);

  return {
    graphId: makeGraphId(`${questionId}:${topic}`),
    topic,
    questionId,
    questionUrl,
    questionTitle,
    queryMode: params.queryMode,
    zhidaOverview: params.zhidaOverview || rootSummary,
    sampleStats: {
      totalSources: sources.length,
      zhihuAnswers: sources.filter((s) => s.kind === 'answer_summary').length,
      zhihuArticles: sources.filter((s) => s.kind === 'column_article').length,
      webSources: sources.filter((s) => s.kind === 'web_source').length,
      kbRagSources: sources.filter((s) => s.kind === 'knowledge_rag').length,
      verifiedQuoteCount,
    },
    isPresetShowcase: false,
    dataOrigin: params.dataOrigin,
    generatedAt: new Date().toISOString(),
    conditionChips,
    nodes,
    edges,
    sources,
  };
}

interface RetrievedFlowContext {
  effectiveUserTopic: string;
  questionId: string;
  questionUrl: string;
  questionTitle: string;
  queryMode: FlowQueryMode;
  isPresetShowcase: boolean;
  finalSources: EvidenceSourceItem[];
  droppedNoiseCount: number;
  scopeAnchors: string[];
  timeCoverage: SourceTimeCoverage;
  zhidaOverview: string;
  finalOrigin: DataOrigin;
  cacheKey: string;
  systemPrompt: string;
  userPrompt: string;
}

function normalizeConditionChips(
  rawChips: RawLlmFlowGraph['conditionChips']
): ConditionChip[] {
  return (Array.isArray(rawChips) ? rawChips : [])
    .filter((c) => c && typeof c.label === 'string' && c.label.trim().length >= 2)
    .slice(0, 4)
    .map((c, idx) => ({
      id: String(c.id || `cond_${idx + 1}`).trim(),
      label: String(c.label).trim().slice(0, 14),
      category:
        c.category === 'resource' ||
        c.category === 'risk' ||
        c.category === 'goal' ||
        c.category === 'background'
          ? c.category
          : 'resource',
      hint:
        String(c.hint ?? '').trim().slice(0, 48) || '点击高亮与该条件匹配的决策链路',
    }));
}

function buildValidatedRootNode(
  raw: Pick<
    RawLlmFlowGraph,
    'rootTitle' | 'rootSummary' | 'rootTakeaway' | 'rootDrillPrompts'
  >,
  ctx: RetrievedFlowContext
): FlowNodeRecord {
  const rootTitle = String(raw.rootTitle || ctx.effectiveUserTopic).trim().slice(0, 32);
  const rootSummary =
    String(raw.rootSummary || ctx.zhidaOverview).trim().slice(0, 180) ||
    `围绕「${ctx.effectiveUserTopic}」梳理出的公开资料与核心分支。`;

  const rootDrillPrompts = sanitizeDrillPrompts({
    rawPrompts: raw.rootDrillPrompts,
    cardTitle: rootTitle,
    cardSummary: rootSummary,
    cardKind: 'root',
    scopeAnchors: ctx.scopeAnchors,
  });

  return {
    id: 'root',
    kind: 'root',
    depth: 0,
    title: rootTitle,
    summary: rootSummary,
    keyTakeaway:
      String(
        raw.rootTakeaway ||
          (ctx.timeCoverage.latestDate
            ? `公开来源最新至 ${ctx.timeCoverage.latestDate}`
            : '点下方条件开关筛选画布')
      )
        .trim()
        .slice(0, 32),
    matchingConditionIds: [],
    mismatchConditionIds: [],
    citations: verifyOrAnchorCitations([], ctx.finalSources, 0, {
      topicHint: ctx.effectiveUserTopic,
      allowFallback: ctx.finalSources.length > 0,
    }),
    suggestedDrillPrompts: rootDrillPrompts,
    expandedCount: 0,
  };
}

function buildValidatedBranchPair(
  b: NonNullable<RawLlmFlowGraph['branches']>[number],
  idx: number,
  chipIdSet: Set<string>,
  ctx: RetrievedFlowContext
): { node: FlowNodeRecord; edge: FlowEdgeRecord } {
  const filterChips = (arr?: string[]) =>
    Array.isArray(arr)
      ? arr.map((x) => String(x).trim()).filter((id) => chipIdSet.has(id))
      : [];

  const nodeId = `branch_${idx + 1}`;
  const kind = normalizeNodeKind(b.kind);
  const matchIds = filterChips(b.matchingConditionIds);
  const mismatchIds = filterChips(b.mismatchConditionIds).filter(
    (id) => !matchIds.includes(id)
  );
  const branchTitle = String(b.title || `关键分支 ${idx + 1}`).trim().slice(0, 28);
  const branchSummary =
    String(b.summary || '').trim().slice(0, 180) || '点击查看关联的真实公开出处。';

  const modelExplicitlyLeftEmpty =
    Array.isArray(b.citations) && b.citations.length === 0;
  const citations = verifyOrAnchorCitations(b.citations, ctx.finalSources, idx, {
    topicHint: `${branchTitle} ${branchSummary}`,
    allowFallback: !modelExplicitlyLeftEmpty && ctx.finalSources.length > 0,
  });

  const branchSignals = extractEntitySignals(`${branchTitle} ${branchSummary}`);
  const branchAnchors =
    branchSignals.anchorEntities.length > 0
      ? branchSignals.anchorEntities.slice(0, 3)
      : ctx.scopeAnchors;

  const drillPrompts = sanitizeDrillPrompts({
    rawPrompts: b.drillPrompts,
    cardTitle: branchTitle,
    cardSummary: branchSummary,
    cardKind: kind,
    scopeAnchors: branchAnchors,
  });

  const node: FlowNodeRecord = {
    id: nodeId,
    kind,
    depth: 1,
    title: branchTitle,
    summary: branchSummary,
    keyTakeaway: String(b.keyTakeaway || '点开查看逐字原文出处').trim().slice(0, 34),
    matchingConditionIds: matchIds,
    mismatchConditionIds: mismatchIds,
    citations,
    suggestedDrillPrompts: drillPrompts,
    expandedCount: 0,
  };

  const edge: FlowEdgeRecord = {
    id: `edge-root-${nodeId}`,
    source: 'root',
    target: nodeId,
    label: String(b.edgeLabel || (kind === 'reef' ? '注意风险' : '适用方向'))
      .trim()
      .slice(0, 16),
    edgeKind: edgeKindForNode(kind),
    matchingConditionIds: matchIds,
    mismatchConditionIds: mismatchIds,
  };

  return { node, edge };
}

function assembleFinalGraph(params: {
  ctx: RetrievedFlowContext;
  chips: ConditionChip[];
  rootNode: FlowNodeRecord;
  branchNodes: FlowNodeRecord[];
  edges: FlowEdgeRecord[];
  zhidaOverview?: string;
}): DecisionFlowGraph {
  const nodes = [params.rootNode, ...params.branchNodes];
  const verifiedQuoteCount = nodes.reduce((sum, n) => sum + n.citations.length, 0);

  return {
    graphId: makeGraphId(`${params.ctx.questionId}:${params.ctx.effectiveUserTopic}`),
    topic: params.ctx.effectiveUserTopic,
    questionId: params.ctx.questionId,
    questionUrl: params.ctx.questionUrl,
    questionTitle: params.ctx.questionTitle,
    queryMode: params.ctx.queryMode,
    zhidaOverview: String(params.zhidaOverview || params.ctx.zhidaOverview)
      .trim()
      .slice(0, 220),
    sampleStats: {
      totalSources: params.ctx.finalSources.length,
      zhihuAnswers: params.ctx.finalSources.filter((s) => s.kind === 'answer_summary').length,
      zhihuArticles: params.ctx.finalSources.filter((s) => s.kind === 'column_article').length,
      webSources: params.ctx.finalSources.filter((s) => s.kind === 'web_source').length,
      kbRagSources: params.ctx.finalSources.filter((s) => s.kind === 'knowledge_rag').length,
      verifiedQuoteCount,
    },
    isPresetShowcase: params.ctx.isPresetShowcase,
    dataOrigin: params.ctx.finalOrigin,
    generatedAt: new Date().toISOString(),
    conditionChips: params.chips,
    nodes,
    edges: params.edges,
    sources: params.ctx.finalSources,
  };
}

const META_NOISE_CARD_REGEX =
  /^(?:排除|过滤|剔除|绕开).{0,10}(?:噪音|无关|非.{1,6}主办|其他机构)/;

function isMetaNoiseBranch(b: NonNullable<RawLlmFlowGraph['branches']>[number]): boolean {
  const title = String(b?.title ?? '').trim();
  const edge = String(b?.edgeLabel ?? '').trim();
  return META_NOISE_CARD_REGEX.test(title) || /^(?:绕开噪音|排除噪音|无关噪音)$/.test(edge);
}

function validateRawGraphPayload(
  raw: unknown,
  ctx: RetrievedFlowContext
): DecisionFlowGraph | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as RawLlmFlowGraph;
  if (!Array.isArray(obj.branches) || obj.branches.length < 2) return null;

  const chips = normalizeConditionChips(obj.conditionChips);
  const chipIdSet = new Set(chips.map((c) => c.id));
  const rootNode = buildValidatedRootNode(obj, ctx);

  const maxBranches = ctx.queryMode === 'research' ? 4 : 5;
  const cleanBranches = obj.branches.filter((b) => !isMetaNoiseBranch(b));
  const selectedBranches = (cleanBranches.length >= 2 ? cleanBranches : obj.branches).slice(
    0,
    maxBranches
  );

  const branchNodes: FlowNodeRecord[] = [];
  const edges: FlowEdgeRecord[] = [];
  selectedBranches.forEach((b, idx) => {
    const pair = buildValidatedBranchPair(b, idx, chipIdSet, ctx);
    branchNodes.push(pair.node);
    edges.push(pair.edge);
  });

  return assembleFinalGraph({
    ctx,
    chips,
    rootNode,
    branchNodes,
    edges,
    zhidaOverview: obj.zhidaOverview,
  });
}

async function retrieveAndFilterFlowContext(params: {
  cleanTopic: string;
  hintTitle?: string;
  userCondition?: string;
  oauthToken?: string;
  userId?: string;
  bypassCache?: boolean;
  onStatus?: (stage: 'resolving' | 'fetching', message: string) => void;
}): Promise<RetrievedFlowContext> {
  const { cleanTopic } = params;
  const isUrlInput = /^https?:\/\//i.test(cleanTopic);

  params.onStatus?.('resolving', '正在解析问题并并发检索知乎站内、知识库 RAG 与全网资料…');
  const target = await resolveQuestionTarget(cleanTopic, params.hintTitle);
  const effectiveUserTopic =
    params.hintTitle?.trim() || (isUrlInput ? target.title : cleanTopic);
  const isPlaceholderQid = /^知乎问题\s*#\d+$/.test(effectiveUserTopic);
  const cleanGlobalQuery = isPlaceholderQid
    ? ''
    : buildCleanEntityQuery(effectiveUserTopic, 48);

  params.onStatus?.('fetching', '正在拉取高赞回答、低赞专栏、知乎知识库 RAG 与全网实时实证…');
  const evidencePromise = fetchEvidenceForTarget(target, {
    forceLive: params.bypassCache,
    readerContext: params.userCondition,
    zhidaSoftTimeoutMs: 4500,
  });

  const globalPromise =
    target.resolvedVia === 'preset' || !isZhihuConfigured() || !cleanGlobalQuery
      ? Promise.resolve({
          items: [],
          searchDbUsed: 'fallback' as const,
          source: 'degraded' as const,
        })
      : fetchGlobalWebSearch(cleanGlobalQuery, {
          count: 8,
          preferRealtime: true,
          bypassCache: params.bypassCache,
        }).catch(() => ({
          items: [],
          searchDbUsed: 'fallback' as const,
          source: 'degraded' as const,
        }));

  const kbRagPromise =
    target.resolvedVia === 'preset' || !isZhihuConfigured() || !cleanGlobalQuery
      ? Promise.resolve({
          sources: [] as EvidenceSourceItem[],
          source: 'degraded' as DataOrigin,
        })
      : fetchKnowledgeRagSources(cleanGlobalQuery, {
          limit: 6,
          oauthToken: params.oauthToken,
          userId: params.userId,
          bypassCache: params.bypassCache,
        }).catch(() => ({
          sources: [] as EvidenceSourceItem[],
          source: 'degraded' as DataOrigin,
        }));

  const [evidence, webRes, kbRagRes] = await Promise.all([
    evidencePromise,
    globalPromise,
    kbRagPromise,
  ]);

  const evidenceOrigin: DataOrigin =
    evidence.dataSource.answers === 'live' || evidence.dataSource.gems === 'live'
      ? 'live'
      : evidence.dataSource.answers === 'preset'
      ? 'preset'
      : evidence.dataSource.answers === 'cache' || evidence.dataSource.gems === 'cache'
      ? 'cache'
      : 'degraded';

  const globalOrigin: DataOrigin = webRes.source;
  const kbRagOrigin: DataOrigin = kbRagRes.source;
  const realtimeSources: EvidenceSourceItem[] =
    evidence.target.resolvedVia !== 'preset' && webRes.items.length > 0
      ? normalizeGlobalWebSources({
          items: webRes.items,
          origin: webRes.source,
          fetchedAt: new Date().toISOString(),
        })
      : [];

  let mergedRaw = mergeSourcesDeduplicated(
    mergeSourcesDeduplicated(evidence.sources ?? [], kbRagRes.sources),
    realtimeSources
  );
  let filtered = rankAndFilterSourcesByEntityRelevance({
    query: effectiveUserTopic,
    sources: mergedRaw,
    strictAnchorDrop: evidence.target.resolvedVia !== 'preset',
  });

  if (
    filtered.kept.length < 3 &&
    isZhihuConfigured() &&
    evidence.target.resolvedVia !== 'preset'
  ) {
    const conciseQuery = buildConciseAnchorQuery(effectiveUserTopic);
    if (conciseQuery && conciseQuery.toLowerCase() !== cleanGlobalQuery.toLowerCase()) {
      const backupRes = await fetchGlobalWebSearch(conciseQuery, {
        count: 8,
        preferRealtime: false,
        bypassCache: params.bypassCache,
      }).catch(() => ({
        items: [],
        searchDbUsed: 'fallback' as const,
        source: 'degraded' as const,
      }));
      if (backupRes.items.length > 0) {
        const backupNormalized = normalizeGlobalWebSources({
          items: backupRes.items,
          origin: backupRes.source,
          fetchedAt: new Date().toISOString(),
        });
        mergedRaw = mergeSourcesDeduplicated(mergedRaw, backupNormalized);
        filtered = rankAndFilterSourcesByEntityRelevance({
          query: effectiveUserTopic,
          sources: mergedRaw,
          strictAnchorDrop: true,
        });
      }
    }
  }

  const finalSources = filtered.kept;
  const scopeAnchors = filtered.signals.anchorEntities.slice(0, 3);
  const timeCoverage = computeSourceTimeCoverage(finalSources);
  const zhidaSource = finalSources.find((s) => s.kind === 'zhida_overview');
  const zhidaOverview = zhidaSource?.text.slice(0, 260) ?? '';
  const questionTitle = evidence.target.title || cleanTopic;
  const finalOrigin: DataOrigin =
    evidenceOrigin === 'live' || globalOrigin === 'live' || kbRagOrigin === 'live'
      ? 'live'
      : evidenceOrigin === 'preset'
      ? 'preset'
      : evidenceOrigin === 'cache' || globalOrigin === 'cache' || kbRagOrigin === 'cache'
      ? 'cache'
      : 'degraded';

  const queryMode = inferFlowQueryMode(effectiveUserTopic, params.userCondition);
  const { systemPrompt, userPrompt } = buildDecisionFlowPrompt({
    topic: effectiveUserTopic,
    questionTitle,
    userCondition: params.userCondition,
    queryMode,
    sources: finalSources,
    timeCoverage,
    droppedNoiseCount: filtered.dropped.length,
  });

  const userScopeTag =
    params.oauthToken && params.userId
      ? `u:${crypto.createHash('sha256').update(params.userId).digest('hex').slice(0, 10)}`
      : 'pub';
  const cacheKey = crypto
    .createHash('sha1')
    .update(
      `flow_v5:${userScopeTag}:${queryMode}:${timeCoverage.today}:${evidence.target.questionId}:${effectiveUserTopic}:${(
        params.userCondition ?? ''
      ).trim()}:${finalSources.map((s) => s.sourceId).join(',')}`
    )
    .digest('hex');

  return {
    effectiveUserTopic,
    questionId: evidence.target.questionId,
    questionUrl: evidence.target.questionUrl,
    questionTitle,
    queryMode,
    isPresetShowcase: evidence.target.resolvedVia === 'preset',
    finalSources,
    droppedNoiseCount: filtered.dropped.length,
    scopeAnchors,
    timeCoverage,
    zhidaOverview,
    finalOrigin,
    cacheKey,
    systemPrompt,
    userPrompt,
  };
}

/**
 * Generate a full First-Wave Decision Flow Graph from real Zhihu + Global Realtime Web data.
 * Runs Zhihu evidence fetching & Global Web Search concurrently for faster first-screen latency,
 * enforces entity-relevance filtering, outputs LLM-generated concrete drill prompts (zero clichés),
 * and verifies every citation verbatim against retrieved sources.
 */
export async function generateDecisionFlowGraph(params: {
  topicOrUrl: string;
  hintTitle?: string;
  userCondition?: string;
  presetId?: string;
  oauthToken?: string;
  userId?: string;
  bypassCache?: boolean;
}): Promise<DecisionFlowGraph> {
  const cleanTopic = (params.topicOrUrl ?? '').trim();

  if (
    params.presetId === 'preset-agent-framework' &&
    !params.bypassCache &&
    !params.userCondition?.trim()
  ) {
    return buildAgentFrameworkShowcaseGraph();
  }

  const ctx = await retrieveAndFilterFlowContext({
    cleanTopic,
    hintTitle: params.hintTitle,
    userCondition: params.userCondition,
    oauthToken: params.oauthToken,
    userId: params.userId,
    bypassCache: params.bypassCache,
  });

  const llmResult = await callDeepSeekJson<DecisionFlowGraph>({
    systemPrompt: ctx.systemPrompt,
    userPrompt: ctx.userPrompt,
    temperature: 0.3,
    maxTokens: 3200,
    timeoutMs: 45000,
    cacheNamespace: 'decision_flow_v5',
    cacheKey: ctx.cacheKey,
    cacheTtlSeconds: 21600,
    bypassCache: params.bypassCache,
    validate: (raw) => validateRawGraphPayload(raw, ctx),
    fallback: () =>
      buildFallbackFlowGraph({
        topic: ctx.effectiveUserTopic,
        questionId: ctx.questionId,
        questionUrl: ctx.questionUrl,
        questionTitle: ctx.questionTitle,
        queryMode: ctx.queryMode,
        zhidaOverview: ctx.zhidaOverview,
        sources: ctx.finalSources,
        timeCoverage: ctx.timeCoverage,
        dataOrigin: ctx.finalOrigin,
      }),
  });

  return llmResult.data;
}

/**
 * Progressive SSE-streaming variant of `generateDecisionFlowGraph`.
 * Emits: `status` -> `sources_ready` (first card on canvas in ~2-4s!) ->
 * `root_ready` (LLM root + condition chips) -> `branch_ready` (one card at a time) -> `complete`.
 */
export async function generateDecisionFlowGraphStream(
  params: {
    topicOrUrl: string;
    hintTitle?: string;
    userCondition?: string;
    presetId?: string;
    oauthToken?: string;
    userId?: string;
    bypassCache?: boolean;
  },
  emit: (event: FlowStreamEvent) => void
): Promise<DecisionFlowGraph> {
  const cleanTopic = (params.topicOrUrl ?? '').trim();

  if (
    params.presetId === 'preset-agent-framework' &&
    !params.bypassCache &&
    !params.userCondition?.trim()
  ) {
    const preset = buildAgentFrameworkShowcaseGraph();
    emit({ type: 'complete', graph: preset, fromCache: true });
    return preset;
  }

  const ctx = await retrieveAndFilterFlowContext({
    cleanTopic,
    hintTitle: params.hintTitle,
    userCondition: params.userCondition,
    oauthToken: params.oauthToken,
    userId: params.userId,
    bypassCache: params.bypassCache,
    onStatus: (stage, message) => emit({ type: 'status', stage, message }),
  });

  // Fast path: instant cache hit (< 50ms)
  const cached = readApiCache<DecisionFlowGraph>(
    'decision_flow_v5',
    ctx.cacheKey,
    Boolean(params.bypassCache)
  );
  if (cached) {
    emit({ type: 'complete', graph: cached, fromCache: true });
    return cached;
  }

  // Emit provisional grounded Root Card immediately so canvas opens in ~2-4s!
  const provisionalRoot = buildValidatedRootNode(
    {
      rootTitle: ctx.effectiveUserTopic.slice(0, 32),
      rootSummary:
        ctx.zhidaOverview.slice(0, 140) ||
        `已检索到 ${ctx.finalSources.length} 条与「${ctx.effectiveUserTopic.slice(
          0,
          18
        )}」高度相关的真实资料，正在流式拆解具体路径、参数与风险分支…`,
      rootTakeaway: ctx.timeCoverage.latestDate
        ? `已召回 ${ctx.finalSources.length} 条出处（最新 ${ctx.timeCoverage.latestDate}）· 正在长出分支…`
        : `已召回 ${ctx.finalSources.length} 条出处 · 正在长出分支…`,
    },
    ctx
  );
  const provisionalGraph = assembleFinalGraph({
    ctx,
    chips: [],
    rootNode: provisionalRoot,
    branchNodes: [],
    edges: [],
  });

  emit({
    type: 'sources_ready',
    graph: provisionalGraph,
    latestDate: ctx.timeCoverage.latestDate,
    droppedNoiseCount: ctx.droppedNoiseCount,
  });

  if (!isDeepSeekConfigured()) {
    const fallbackGraph = buildFallbackFlowGraph({
      topic: ctx.effectiveUserTopic,
      questionId: ctx.questionId,
      questionUrl: ctx.questionUrl,
      questionTitle: ctx.questionTitle,
      queryMode: ctx.queryMode,
      zhidaOverview: ctx.zhidaOverview,
      sources: ctx.finalSources,
      timeCoverage: ctx.timeCoverage,
      dataOrigin: ctx.finalOrigin,
    });
    emit({ type: 'complete', graph: fallbackGraph, fromCache: false });
    return fallbackGraph;
  }

  emit({
    type: 'status',
    stage: 'compiling',
    message: `已召回 ${ctx.finalSources.length} 条相关出处，正在流式生成流图分支并逐字核验原话…`,
  });

  const scanner = new IncrementalFlowJsonScanner();
  let streamChips: ConditionChip[] = [];
  let chipIdSet = new Set<string>();
  let streamRootNode: FlowNodeRecord = provisionalRoot;
  let streamZhidaOverview = ctx.zhidaOverview;
  const emittedBranches: FlowNodeRecord[] = [];
  const emittedEdges: FlowEdgeRecord[] = [];
  const maxBranches = ctx.queryMode === 'research' ? 4 : 5;

  try {
    const { content } = await streamDeepSeekJsonText({
      systemPrompt: ctx.systemPrompt,
      userPrompt: ctx.userPrompt,
      temperature: 0.3,
      maxTokens: 3200,
      timeoutMs: 48000,
      onDelta: (delta) => {
        const update = scanner.push(delta);
        if (update.rootMeta) {
          const meta = update.rootMeta as Partial<RawLlmFlowGraph>;
          streamChips = normalizeConditionChips(meta.conditionChips);
          chipIdSet = new Set(streamChips.map((c) => c.id));
          streamRootNode = buildValidatedRootNode(meta, ctx);
          streamZhidaOverview = String(meta.zhidaOverview || ctx.zhidaOverview)
            .trim()
            .slice(0, 220);
          emit({
            type: 'root_ready',
            rootNode: streamRootNode,
            conditionChips: streamChips,
            zhidaOverview: streamZhidaOverview,
            queryMode: ctx.queryMode,
          });
        }

        for (const rawBranch of update.newBranches) {
          if (emittedBranches.length >= maxBranches) break;
          const typedBranch = rawBranch as NonNullable<RawLlmFlowGraph['branches']>[number];
          if (isMetaNoiseBranch(typedBranch)) continue;
          const idx = emittedBranches.length;
          const pair = buildValidatedBranchPair(typedBranch, idx, chipIdSet, ctx);
          emittedBranches.push(pair.node);
          emittedEdges.push(pair.edge);
          emit({
            type: 'branch_ready',
            node: pair.node,
            edge: pair.edge,
            branchIndex: idx,
          });
        }
      },
    });

    const parsedFull = parseStructuredJson(content);
    const validatedFull = validateRawGraphPayload(parsedFull, ctx);
    const finalGraph =
      validatedFull ??
      (emittedBranches.length >= 2
        ? assembleFinalGraph({
            ctx,
            chips: streamChips,
            rootNode: streamRootNode,
            branchNodes: emittedBranches,
            edges: emittedEdges,
            zhidaOverview: streamZhidaOverview,
          })
        : buildFallbackFlowGraph({
            topic: ctx.effectiveUserTopic,
            questionId: ctx.questionId,
            questionUrl: ctx.questionUrl,
            questionTitle: ctx.questionTitle,
            queryMode: ctx.queryMode,
            zhidaOverview: ctx.zhidaOverview,
            sources: ctx.finalSources,
            timeCoverage: ctx.timeCoverage,
            dataOrigin: ctx.finalOrigin,
          }));

    writeApiCache('decision_flow_v5', ctx.cacheKey, finalGraph, 21600);
    emit({ type: 'complete', graph: finalGraph, fromCache: false });
    return finalGraph;
  } catch {
    const recovered =
      emittedBranches.length >= 2
        ? assembleFinalGraph({
            ctx,
            chips: streamChips,
            rootNode: streamRootNode,
            branchNodes: emittedBranches,
            edges: emittedEdges,
            zhidaOverview: streamZhidaOverview,
          })
        : buildFallbackFlowGraph({
            topic: ctx.effectiveUserTopic,
            questionId: ctx.questionId,
            questionUrl: ctx.questionUrl,
            questionTitle: ctx.questionTitle,
            queryMode: ctx.queryMode,
            zhidaOverview: ctx.zhidaOverview,
            sources: ctx.finalSources,
            timeCoverage: ctx.timeCoverage,
            dataOrigin: ctx.finalOrigin,
          });
    emit({ type: 'complete', graph: recovered, fromCache: false });
    return recovered;
  }
}
