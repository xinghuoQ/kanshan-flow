import crypto from 'node:crypto';
import { callDeepSeekJson } from '@/lib/deepseek-client';
import {
  canonicalizeUrl,
  normalizeGlobalWebSources,
} from '@/lib/evidence-engine';
import {
  fetchGlobalWebSearch,
  isZhihuConfigured,
  searchZhihuSources,
} from '@/lib/zhihu-client';
import type { DataOrigin, EvidenceSourceItem } from '@/types/domain';
import {
  buildCleanEntityQuery,
  buildSourceCatalog,
  collectFocusTerms,
  computeSourceTimeCoverage,
  extractEntitySignals,
  extractKeyTopicTerms,
  formatIsoDateYmd,
  planDrillQueries,
  rankAndFilterSourcesByEntityRelevance,
  resolveDrillEntityScope,
} from './entity-relevance';
import {
  sanitizeDrillPrompts,
  verifyOrAnchorCitations,
  type RawDrillPromptInput,
} from './generator';
import type {
  ExpandFlowResponse,
  FlowDrillSuggestion,
  FlowEdgeKind,
  FlowEdgeRecord,
  FlowExpandIntent,
  FlowNodeKind,
  FlowNodeRecord,
  QuickCardResponse,
} from './types';

interface RawExpandLlm {
  children?: Array<{
    kind?: string;
    edgeLabel?: string;
    title?: string;
    summary?: string;
    keyTakeaway?: string;
    citations?: Array<{ sourceId?: string; quote?: string }>;
    drillPrompts?: RawDrillPromptInput[];
  }>;
}

interface RawQuickCardLlm {
  kind?: string;
  title?: string;
  summary?: string;
  keyTakeaway?: string;
  citations?: Array<{ sourceId?: string; quote?: string }>;
  drillPrompts?: RawDrillPromptInput[];
}

function dedupeSources(items: EvidenceSourceItem[]): EvidenceSourceItem[] {
  const out: EvidenceSourceItem[] = [];
  const seenIds = new Set<string>();
  const seenUrls = new Set<string>();
  for (const s of items) {
    if (seenIds.has(s.sourceId)) continue;
    const canonical = canonicalizeUrl(s.url);
    if (canonical && seenUrls.has(canonical)) continue;
    seenIds.add(s.sourceId);
    if (canonical) seenUrls.add(canonical);
    out.push(s);
  }
  return out;
}

function normalizeChildKind(raw: unknown, intent: FlowExpandIntent): FlowNodeKind {
  if (raw === 'path' || raw === 'reef' || raw === 'bypass' || raw === 'web_fact') {
    return raw;
  }
  if (intent === 'realtime_web') return 'web_fact';
  if (intent === 'prevent_reef') return 'bypass';
  return 'path';
}

function edgeKindForDrill(kind: FlowNodeKind): FlowEdgeKind {
  if (kind === 'reef') return 'reef_warning';
  if (kind === 'bypass') return 'bypass_route';
  if (kind === 'web_fact') return 'web_verify';
  return 'drill_down';
}

/**
 * Recover the originating FlowDrillSuggestion (carrying `label` and `drillAngle`)
 * even when the caller only passed `intent` and `queryHint`.
 */
function findMatchingParentSuggestion(params: {
  parentNode: FlowNodeRecord;
  intent: FlowExpandIntent;
  queryHint?: string;
}): FlowDrillSuggestion | undefined {
  const prompts = params.parentNode.suggestedDrillPrompts ?? [];
  if (prompts.length === 0) return undefined;
  const cleanHint = (params.queryHint ?? '').trim().toLowerCase();
  if (cleanHint) {
    const exact = prompts.find((p) => p.queryHint.trim().toLowerCase() === cleanHint);
    if (exact) return exact;
  }
  if (params.intent !== 'custom') {
    return prompts.find((p) => p.intent === params.intent);
  }
  return undefined;
}

/**
 * Derive a complementary second query when a drill compares multiple options or asks for
 * specific metrics/rules, so concurrent retrieval surfaces deeper real numbers and cases.
 */
function buildComplementaryAngleQuery(params: {
  scopeAnchors: string[];
  parentNode: FlowNodeRecord;
  intent: FlowExpandIntent;
  drillAngle?: string;
  customPrompt?: string;
}): string[] {
  const focusText = `${params.customPrompt ?? ''} ${params.drillAngle ?? ''} ${params.parentNode.title}`.trim();
  const terms = extractKeyTopicTerms(focusText, 4, params.scopeAnchors);
  if (terms.length === 0) return [];

  const angleQualifier =
    params.intent === 'prevent_reef'
      ? '避坑 阈值 复盘'
      : params.intent === 'counter_case'
      ? '反例 劝退 对比'
      : '实测 数据 细则';

  const anchorPrefix = params.scopeAnchors.slice(0, 2).join(' ');
  const q = `${anchorPrefix} ${terms.slice(0, 2).join(' ')} ${angleQualifier}`
    .replace(/\s+/g, ' ')
    .trim();
  return q.length >= 4 ? [q] : [];
}

/**
 * Live node drill-down: click ANY card on the canvas to run lightweight query planning +
 * concurrent multi-query Zhihu & Global Web Search, growing 2~3 high-specificity child cards
 * with strict entity isolation, 1200-char focused excerpts, verbatim citations, publication dates,
 * and LLM-generated concrete next-level `drillPrompts`.
 */
export async function expandDecisionFlowNode(params: {
  graphTitle: string;
  parentNode: FlowNodeRecord;
  intent: FlowExpandIntent;
  queryHint?: string;
  customPrompt?: string;
  drillLabel?: string;
  drillAngle?: string;
  existingNodeTitles?: string[];
  existingSources?: EvidenceSourceItem[];
  bypassCache?: boolean;
}): Promise<ExpandFlowResponse> {
  const matchedSuggestion = findMatchingParentSuggestion({
    parentNode: params.parentNode,
    intent: params.intent,
    queryHint: params.queryHint,
  });
  const effectiveLabel =
    (params.drillLabel ?? '').trim() ||
    (params.intent === 'custom' ? (params.customPrompt ?? '').trim() : matchedSuggestion?.label) ||
    '';
  const effectiveAngle =
    (params.drillAngle ?? '').trim() || matchedSuggestion?.drillAngle || '';

  const scope = resolveDrillEntityScope({
    graphTitle: params.graphTitle,
    parentNode: params.parentNode,
    intent: params.intent,
    queryHint: params.queryHint,
    customPrompt: params.customPrompt,
  });

  const extraQueries = buildComplementaryAngleQuery({
    scopeAnchors: scope.scopeAnchors,
    parentNode: params.parentNode,
    intent: params.intent,
    drillAngle: effectiveAngle,
    customPrompt: params.customPrompt,
  });
  const plannedQueries = planDrillQueries({
    scope,
    drillLabel: effectiveLabel,
    drillAngle: effectiveAngle,
    extraQueries,
  });
  const searchQuery = plannedQueries[0] || scope.searchQuery;
  const relevanceQuery = scope.scopeSubject || searchQuery;

  let zhihuSources: EvidenceSourceItem[] = [];
  let webSources: EvidenceSourceItem[] = [];
  let dataOrigin: DataOrigin = 'cache';

  if (isZhihuConfigured() && plannedQueries.length > 0) {
    // Primary query hits both Zhihu Search + Global Realtime Search in parallel;
    // complementary 2nd angle query adds targeted Global Search (staggered gently to respect QPS).
    const primaryQ = plannedQueries[0];
    const secondaryQ = plannedQueries[1];
    const fetchedAt = new Date().toISOString();

    const [zPrimary, wPrimary, wSecondary] = await Promise.all([
      searchZhihuSources(primaryQ, 6, params.bypassCache).catch(() => ({
        items: [] as EvidenceSourceItem[],
        source: 'degraded' as DataOrigin,
      })),
      fetchGlobalWebSearch(primaryQ, {
        count: 6,
        preferRealtime: true,
        bypassCache: params.bypassCache,
      }).catch(() => ({
        items: [],
        searchDbUsed: 'fallback' as const,
        source: 'degraded' as DataOrigin,
      })),
      secondaryQ && secondaryQ.toLowerCase() !== primaryQ.toLowerCase()
        ? new Promise<{
            items: Awaited<ReturnType<typeof fetchGlobalWebSearch>>['items'];
            searchDbUsed: 'realtime' | 'all' | 'fallback';
            source: DataOrigin;
          }>((resolve) =>
            setTimeout(() => {
              void fetchGlobalWebSearch(secondaryQ, {
                count: 5,
                preferRealtime: true,
                bypassCache: params.bypassCache,
              })
                .then(resolve)
                .catch(() =>
                  resolve({
                    items: [],
                    searchDbUsed: 'fallback',
                    source: 'degraded',
                  })
                );
            }, 220)
          )
        : Promise.resolve({
            items: [],
            searchDbUsed: 'fallback' as const,
            source: 'degraded' as DataOrigin,
          }),
    ]);

    zhihuSources = zPrimary.items;
    webSources = [
      ...normalizeGlobalWebSources({
        items: wPrimary.items,
        origin: wPrimary.source,
        fetchedAt,
      }),
      ...normalizeGlobalWebSources({
        items: wSecondary.items,
        origin: wSecondary.source,
        fetchedAt,
      }),
    ];
    const sourcesUsed: DataOrigin[] = [zPrimary.source, wPrimary.source, wSecondary.source];
    dataOrigin = sourcesUsed.includes('live')
      ? 'live'
      : sourcesUsed.includes('cache')
      ? 'cache'
      : 'degraded';
  }

  const combinedFresh = dedupeSources([...zhihuSources, ...webSources]);
  let freshFiltered = rankAndFilterSourcesByEntityRelevance({
    query: relevanceQuery,
    sources: combinedFresh,
    strictAnchorDrop: true,
  });

  // If overly narrow queries (e.g. containing a future year like 2027) yielded 0 entity-matched hits,
  // run one broadened retry stripping the year token while staying strictly locked on scopeAnchors.
  if (freshFiltered.kept.length === 0 && isZhihuConfigured() && searchQuery) {
    const broadened = searchQuery
      .replace(/\b202\d\b/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .split(' ')
      .slice(0, 4)
      .join(' ')
      .trim();
    if (broadened.length >= 3 && broadened.toLowerCase() !== searchQuery.toLowerCase()) {
      const [zRetry, wRetry] = await Promise.all([
        searchZhihuSources(broadened, 5, params.bypassCache).catch(() => ({
          items: [] as EvidenceSourceItem[],
          source: 'degraded' as DataOrigin,
        })),
        fetchGlobalWebSearch(broadened, {
          count: 5,
          preferRealtime: false,
          bypassCache: params.bypassCache,
        }).catch(() => ({
          items: [],
          searchDbUsed: 'fallback' as const,
          source: 'degraded' as DataOrigin,
        })),
      ]);
      const retryCombined = dedupeSources([
        ...combinedFresh,
        ...zRetry.items,
        ...normalizeGlobalWebSources({
          items: wRetry.items,
          origin: wRetry.source,
          fetchedAt: new Date().toISOString(),
        }),
      ]);
      freshFiltered = rankAndFilterSourcesByEntityRelevance({
        query: relevanceQuery,
        sources: retryCombined,
        strictAnchorDrop: true,
      });
      if (zRetry.source === 'live' || wRetry.source === 'live') {
        dataOrigin = 'live';
      }
    }
  }

  // Never fall back to unrelated root sources when drilling into an isolated entity!
  let candidatePool: EvidenceSourceItem[] = freshFiltered.kept;
  if (candidatePool.length === 0 && (params.existingSources ?? []).length > 0) {
    const existingFiltered = rankAndFilterSourcesByEntityRelevance({
      query: relevanceQuery,
      sources: params.existingSources ?? [],
      strictAnchorDrop: true,
    });
    candidatePool = existingFiltered.kept.slice(0, 6);
  }

  const newSources: EvidenceSourceItem[] = freshFiltered.kept;
  const timeCoverage = computeSourceTimeCoverage(candidatePool);

  const focusTerms = collectFocusTerms(
    scope.scopeSubject,
    effectiveLabel,
    effectiveAngle,
    params.customPrompt,
    params.parentNode.title
  );
  const catalog = buildSourceCatalog(candidatePool, focusTerms, {
    limit: 12,
    maxChars: 1200,
  });

  const intentDesc =
    effectiveLabel && effectiveAngle && effectiveAngle !== effectiveLabel
      ? `精准回应追问「${effectiveLabel}」，重点查清：${effectiveAngle}`
      : effectiveLabel
      ? `精准回应追问「${effectiveLabel}」，拆解具体参数、规则、案例或对比边界`
      : params.intent === 'prevent_reef'
      ? '针对这个风险点，挖出 2~3 条带量化阈值/机制的「前置避坑措施或止损动作」'
      : params.intent === 'counter_case'
      ? '针对这个判断，挖出 2~3 条带具体诱因的「反例翻车案例或前提反转边界」'
      : '针对这个节点，整理 2~3 条带日期的「最新实测数据、规则细则或对比核查」';

  const systemPrompt = `你是「看山流图」的节点实时深挖引擎。
用户点击了画布上的某张卡片并选中了具体追问，希望沿着该卡片自身主题继续向深处长出 2~3 张**高具体度、带真实数据/规则/案例**的子卡片，并为每张新子卡片继续生成极度具体的下一层追问！

【铁律（必须严格遵守）】
1. **严格实体隔离，绝对禁止引文串台**：每张新长出的子卡片及其引用的来源必须与该子卡片主题严格对应！严禁把 A 项目/A 赛事/A 学校的文章引作 B 项目的证据！
2. **高密度具体作答，拒绝泛泛而谈**：每张子卡片的 \`summary\`（60~140 字）必须尽量给出召回原文里的**具体数字、规则条款、对比项、案例名称、门槛或操作步骤**，禁止用空话复述父卡片！
3. **诚实时效标注**：当前系统日期为 **${timeCoverage.today}**。请核对来源目录中的「发布时间」；若召回来源只覆盖历史日期或缺少最新官方信息，须在卡片中诚实注明日期范围（如「据 YYYY-MM 公开资料」），严禁凭空编造！
4. **【极重要】每张子卡片必须输出 2~3 条极度具体的下一层 \`drillPrompts\`**：
   - 每条追问必须点名该子卡片中的**具体对象、关键参数、对比双方或待核实的边界条件**（例如：「核对 48 小时赛制下硬件交互赛道的样机验收硬指标」「对比两校实验室硕导放实习政策与秋招大厂比例」）；
   - **严禁输出万能模板废话**：❌「继续追查最新细节与规则」❌「继续深挖止损措施」❌「查更多细节与最新案例」；
   - 每条追问必须同时输出 \`label\`（10~28 字）、\`queryHint\`（3~6 个含本卡片实体的干净检索词）、\`drillAngle\`（12~36 字明确要查清的具体事实/指标/对比维度）。
5. **引文逐字溯源**：每张子卡片引用 1~2 条下方【召回来源目录】中与本子卡片严格匹配的 \`sourceId\`，\`quote\` 必须逐字摘录（25~130 字）！若目录为空或为覆盖空白提示卡，允许 \`citations: []\`。

请严格只输出以下 JSON 对象：
{
  "children": [
    {
      "kind": "path|reef|bypass|web_fact",
      "edgeLabel": "4~12字箭头语义标签",
      "title": "8~22字具体子卡片标题",
      "summary": "60~140字含具体数字/规则/案例/对比的硬核洞察（有日期则标明年月）",
      "keyTakeaway": "10~26字底部行动锚点",
      "citations": [
        { "sourceId": "必须与来源目录一致且主题严格匹配", "quote": "逐字摘录原句" }
      ],
      "drillPrompts": [
        {
          "intent": "prevent_reef|counter_case|realtime_web",
          "label": "10~28字极度具体的下一层追问（禁止万能模板词）",
          "queryHint": "含本子卡片实体的3~6个精准检索词",
          "drillAngle": "12~36字明确要核实的事实/指标/对比维度"
        }
      ]
    }
  ]
}`;

  const topicHeader = scope.isolated
    ? `【当前独立深挖主题】：${scope.scopeSubject}（本节点为独立实体/子主题，严禁混入原画布其他无关项目${
        scope.excludedAnchors.length > 0 ? `，严禁出现：${scope.excludedAnchors.join('、')}` : ''
      }！）`
    : `【所属决策主题】：${params.graphTitle}`;

  const userPrompt = `${topicHeader}
【当前要深挖的父卡片】：[${params.parentNode.kind}] ${params.parentNode.title}
【父卡片摘要】：${params.parentNode.summary}
【本次下钻意图与具体维度】：${intentDesc}
【本次并发规划检索词】：${plannedQueries.join('  |  ')}
【时效与覆盖检查】：${timeCoverage.coverageSummary}
【画布已有标题（避免重复）】：${(params.existingNodeTitles ?? []).join(' / ') || '无'}

【实时召回且已做实体过滤的来源目录（共 ${candidatePool.length} 条，每条已提取最相关片段）】：
${
  catalog ||
  '（本次未召回直接包含本节点核心实体的新来源。严格红线：绝对禁止凭记忆编造任何人数、比例、分数线或具体数字！请只输出 1~2 张诚实的检索覆盖空白提示卡，说明当前公开渠道查无实证并给出具体可核对的下一层 drillPrompts，citations 置为空数组！）'
}

请输出 2~3 张高具体度、绝不串台、自带下一层精准追问的子卡片 JSON。`;

  const nextDepth = params.parentNode.depth + 1;
  const nonce = crypto
    .createHash('sha1')
    .update(
      `${params.parentNode.id}:${params.intent}:${plannedQueries.join('|')}:${params.parentNode.expandedCount}`
    )
    .digest('hex')
    .slice(0, 6);

  const buildFallbackChildren = (): {
    nodes: FlowNodeRecord[];
    edges: FlowEdgeRecord[];
  } => {
    const picked = candidatePool.slice(0, 2);
    const nodes: FlowNodeRecord[] = [];
    const edges: FlowEdgeRecord[] = [];

    if (picked.length === 0) {
      const childId = `${params.parentNode.id}_sub_${nonce}_1`;
      const gapTitle = `核对提示：暂未检索到「${scope.scopeSubject.slice(0, 12)}」更多新出处`;
      const gapSummary = `已围绕「${plannedQueries.join(' / ')}」执行知乎与全网检索，但未命中高相关一手新资料（已过滤无关噪音），建议改用更精准的官方名称或直接核对原站公告。`;
      nodes.push({
        id: childId,
        kind: 'web_fact',
        depth: nextDepth,
        title: gapTitle,
        summary: gapSummary,
        keyTakeaway: '宁缺毋滥，绝不混入无关引文',
        matchingConditionIds: params.parentNode.matchingConditionIds,
        mismatchConditionIds: params.parentNode.mismatchConditionIds,
        citations: [],
        suggestedDrillPrompts: sanitizeDrillPrompts({
          cardTitle: scope.scopeSubject,
          cardSummary: gapSummary,
          cardKind: 'web_fact',
          scopeAnchors: scope.scopeAnchors,
          excludedAnchors: scope.excludedAnchors,
        }),
        expandedCount: 0,
        isStandaloneCard: scope.isolated || params.parentNode.isStandaloneCard,
      });
      edges.push({
        id: `edge-${params.parentNode.id}-${childId}`,
        source: params.parentNode.id,
        target: childId,
        label: '检索覆盖提示',
        edgeKind: 'web_verify',
        matchingConditionIds: params.parentNode.matchingConditionIds,
        mismatchConditionIds: params.parentNode.mismatchConditionIds,
      });
      return { nodes, edges };
    }

    picked.forEach((src, idx) => {
      const childId = `${params.parentNode.id}_sub_${nonce}_${idx + 1}`;
      const ymd = formatIsoDateYmd(src.publishedAt);
      const childKind: FlowNodeKind =
        src.kind === 'web_source'
          ? 'web_fact'
          : params.intent === 'prevent_reef'
          ? 'bypass'
          : 'path';
      const citations = verifyOrAnchorCitations(
        [{ sourceId: src.sourceId, quote: '' }],
        candidatePool,
        idx,
        { topicHint: `${src.title} ${scope.scopeSubject}`, allowFallback: false }
      );
      const childTitle = src.title.slice(0, 24);
      const childSummary = src.text.slice(0, 130);
      nodes.push({
        id: childId,
        kind: childKind,
        depth: nextDepth,
        title: childTitle,
        summary: childSummary,
        keyTakeaway: ymd ? `发布于 ${ymd} · 点击核对原帖` : `来自 ${src.kindLabel} · 点击核对原帖`,
        matchingConditionIds: params.parentNode.matchingConditionIds,
        mismatchConditionIds: params.parentNode.mismatchConditionIds,
        citations,
        suggestedDrillPrompts: sanitizeDrillPrompts({
          cardTitle: childTitle,
          cardSummary: childSummary,
          cardKind: childKind,
          scopeAnchors: scope.scopeAnchors,
          excludedAnchors: scope.excludedAnchors,
        }),
        expandedCount: 0,
        isStandaloneCard: scope.isolated || params.parentNode.isStandaloneCard,
      });
      edges.push({
        id: `edge-${params.parentNode.id}-${childId}`,
        source: params.parentNode.id,
        target: childId,
        label: ymd
          ? `实证 · ${ymd}`
          : params.intent === 'prevent_reef'
          ? '防坑止损延伸'
          : '细节深挖',
        edgeKind: edgeKindForDrill(childKind),
        matchingConditionIds: params.parentNode.matchingConditionIds,
        mismatchConditionIds: params.parentNode.mismatchConditionIds,
      });
    });

    return { nodes, edges };
  };

  // When retrieval found zero entity-matched sources even after broadened retry,
  // return an honest coverage-boundary card directly instead of risking ungrounded LLM numbers.
  if (candidatePool.length === 0) {
    const honestFallback = buildFallbackChildren();
    return {
      parentNodeId: params.parentNode.id,
      intent: params.intent,
      searchQuery,
      newNodes: honestFallback.nodes,
      newEdges: honestFallback.edges,
      newSources,
      dataOrigin,
      verifiedQuoteCount: 0,
    };
  }

  const cacheKey = crypto
    .createHash('sha1')
    .update(
      `expand_v3:${timeCoverage.today}:${params.parentNode.id}:${params.intent}:${
        scope.isolated ? 'iso' : 'root'
      }:${plannedQueries.join('|')}:${effectiveAngle}:${candidatePool
        .map((c) => c.sourceId)
        .join(',')}`
    )
    .digest('hex');

  const llmRes = await callDeepSeekJson<{
    nodes: FlowNodeRecord[];
    edges: FlowEdgeRecord[];
  }>({
    systemPrompt,
    userPrompt,
    temperature: 0.3,
    maxTokens: 2400,
    timeoutMs: 36000,
    cacheNamespace: 'decision_expand_v3',
    cacheKey,
    cacheTtlSeconds: 21600,
    bypassCache: params.bypassCache,
    validate: (raw) => {
      if (!raw || typeof raw !== 'object') return null;
      const obj = raw as RawExpandLlm;
      if (!Array.isArray(obj.children) || obj.children.length === 0) return null;

      const nodes: FlowNodeRecord[] = [];
      const edges: FlowEdgeRecord[] = [];

      obj.children.slice(0, 3).forEach((child, idx) => {
        const childId = `${params.parentNode.id}_sub_${nonce}_${idx + 1}`;
        const childKind = normalizeChildKind(child.kind, params.intent);
        const childTitle = String(child.title || `深挖延伸 ${idx + 1}`).trim().slice(0, 28);
        const childSummary =
          String(child.summary || '').trim().slice(0, 185) || '点击查看关联出处。';
        const explicitEmpty = Array.isArray(child.citations) && child.citations.length === 0;
        const citations = verifyOrAnchorCitations(child.citations, candidatePool, idx, {
          topicHint: `${childTitle} ${scope.scopeSubject}`,
          allowFallback: !explicitEmpty && candidatePool.length > 0,
        });

        const childSig = extractEntitySignals(`${childTitle} ${childSummary}`);
        const childAnchors =
          scope.scopeAnchors.length > 0
            ? scope.scopeAnchors
            : childSig.anchorEntities.slice(0, 3);

        const drillPrompts = sanitizeDrillPrompts({
          rawPrompts: child.drillPrompts,
          cardTitle: childTitle,
          cardSummary: childSummary,
          cardKind: childKind,
          scopeAnchors: childAnchors,
          excludedAnchors: scope.excludedAnchors,
        });

        nodes.push({
          id: childId,
          kind: childKind,
          depth: nextDepth,
          title: childTitle,
          summary: childSummary,
          keyTakeaway: String(child.keyTakeaway || '点击展开原文证据').trim().slice(0, 34),
          matchingConditionIds: params.parentNode.matchingConditionIds,
          mismatchConditionIds: params.parentNode.mismatchConditionIds,
          citations,
          suggestedDrillPrompts: drillPrompts,
          expandedCount: 0,
          isStandaloneCard: scope.isolated || params.parentNode.isStandaloneCard,
        });

        edges.push({
          id: `edge-${params.parentNode.id}-${childId}`,
          source: params.parentNode.id,
          target: childId,
          label: String(child.edgeLabel || '细节拆解').trim().slice(0, 16),
          edgeKind: edgeKindForDrill(childKind),
          matchingConditionIds: params.parentNode.matchingConditionIds,
          mismatchConditionIds: params.parentNode.mismatchConditionIds,
        });
      });

      return { nodes, edges };
    },
    fallback: buildFallbackChildren,
  });

  const verifiedQuoteCount = llmRes.data.nodes.reduce(
    (sum, n) => sum + n.citations.length,
    0
  );

  return {
    parentNodeId: params.parentNode.id,
    intent: params.intent,
    searchQuery,
    newNodes: llmRes.data.nodes,
    newEdges: llmRes.data.edges,
    newSources,
    dataOrigin: llmRes.source === 'live' || dataOrigin === 'live' ? 'live' : dataOrigin,
    verifiedQuoteCount,
  };
}

/**
 * Create a single standalone retrieval card anywhere on the canvas (double-click quick search).
 * Completely isolated from the root graph's topic; returns verbatim-verified Zhihu + web citations
 * and 2~3 concrete follow-up drill prompts with `drillAngle`.
 */
export async function createStandaloneTopicCard(params: {
  topic: string;
  bypassCache?: boolean;
}): Promise<QuickCardResponse> {
  const cleanTopic = buildCleanEntityQuery(params.topic, 60);
  const searchQuery = cleanTopic || params.topic.trim().slice(0, 48);

  let zhihuSources: EvidenceSourceItem[] = [];
  let webSources: EvidenceSourceItem[] = [];
  let dataOrigin: DataOrigin = 'cache';

  if (isZhihuConfigured() && searchQuery) {
    const [zRes, wRes] = await Promise.all([
      searchZhihuSources(searchQuery, 5, params.bypassCache).catch(() => ({
        items: [] as EvidenceSourceItem[],
        source: 'degraded' as DataOrigin,
      })),
      fetchGlobalWebSearch(searchQuery, {
        count: 6,
        preferRealtime: true,
        bypassCache: params.bypassCache,
      }).catch(() => ({
        items: [],
        searchDbUsed: 'fallback' as const,
        source: 'degraded' as DataOrigin,
      })),
    ]);
    zhihuSources = zRes.items;
    webSources = normalizeGlobalWebSources({
      items: wRes.items,
      origin: wRes.source,
      fetchedAt: new Date().toISOString(),
    });
    dataOrigin =
      zRes.source === 'live' || wRes.source === 'live'
        ? 'live'
        : zRes.source === 'cache' || wRes.source === 'cache'
        ? 'cache'
        : 'degraded';
  }

  const combined = dedupeSources([...zhihuSources, ...webSources]);
  const filtered = rankAndFilterSourcesByEntityRelevance({
    query: searchQuery,
    sources: combined,
    strictAnchorDrop: true,
  });
  const sources = filtered.kept;
  const scopeAnchors = filtered.signals.anchorEntities.slice(0, 3);
  const timeCoverage = computeSourceTimeCoverage(sources);

  const nonce = crypto
    .createHash('sha1')
    .update(`quick:${searchQuery}:${Date.now()}`)
    .digest('hex')
    .slice(0, 8);
  const nodeId = `quick_${nonce}`;

  const focusTerms = collectFocusTerms(searchQuery);
  const catalog = buildSourceCatalog(sources, focusTerms, {
    limit: 8,
    maxChars: 1200,
  });

  const systemPrompt = `你是「看山流图」的独立主题检索卡片生成器。
用户在无限画布空白处双击，输入了一个新主题，希望原地生成 1 张高密度、带具体数据/规则的独立证据卡片，并给出 2~3 条极度具体的后续下钻追问。

【铁律】
1. 严禁套话，\`summary\`（55~135 字）直接提炼该主题最核心的事实、数字、选项或关键风险。
2. 当前系统日期为 **${timeCoverage.today}**；若来源只覆盖历史日期或检索结果为空，必须诚实说明时效/覆盖边界，严禁编造或混入无关主题！
3. 引用 1~2 条下方来源目录中的 \`sourceId\`，\`quote\` 必须逐字摘录！若目录为空则 \`citations: []\`。
4. \`drillPrompts\` 必须输出 2~3 条极度具体的下钻追问（含具体对象、对比项或指标，严禁万能模板废话），每条包含 \`intent\`、\`label\`、\`queryHint\`、\`drillAngle\`。

请严格只输出以下 JSON 对象：
{
  "kind": "web_fact|path|reef|bypass",
  "title": "8~24字精准卡片标题",
  "summary": "55~135字高密度实证结论（有日期注明年月）",
  "keyTakeaway": "10~26字底部一句话锚点",
  "citations": [
    { "sourceId": "必须与来源目录一致", "quote": "逐字摘录原句" }
  ],
  "drillPrompts": [
    {
      "intent": "realtime_web|prevent_reef|counter_case",
      "label": "10~28字具体下钻追问",
      "queryHint": "含本主题实体的3~6个干净检索词",
      "drillAngle": "12~36字明确要核实的事实/指标/对比维度"
    }
  ]
}`;

  const userPrompt = `【用户在画布上新建的检索主题】：${searchQuery}
【时效与覆盖检查】：${timeCoverage.coverageSummary}

【实时召回且已做实体过滤的来源目录（共 ${sources.length} 条）】：
${catalog || '（暂未检索到直接包含该核心实体的公开资料，请诚实注明检索覆盖空白，citations 置空。）'}

请输出 1 张独立证据卡片 JSON。`;

  const buildFallbackCard = (): FlowNodeRecord => {
    const topSrc = sources[0];
    const ymd = formatIsoDateYmd(topSrc?.publishedAt);
    const title = searchQuery.slice(0, 24);
    const summary = topSrc
      ? `${ymd ? `据 ${ymd} 公开资料：` : ''}${topSrc.text.slice(0, 120)}`
      : `围绕「${searchQuery}」暂未检索到高相关公开资料，可双击或点击深挖换关键词补充核对。`;
    return {
      id: nodeId,
      kind: 'web_fact',
      depth: 1,
      title,
      summary,
      keyTakeaway: topSrc
        ? ymd
          ? `公开资料最新至 ${ymd}`
          : `来自 ${topSrc.kindLabel}`
        : '独立主题卡 · 待补充核对',
      matchingConditionIds: [],
      mismatchConditionIds: [],
      citations: topSrc
        ? verifyOrAnchorCitations([{ sourceId: topSrc.sourceId, quote: '' }], sources, 0, {
            topicHint: searchQuery,
            allowFallback: false,
          })
        : [],
      suggestedDrillPrompts: sanitizeDrillPrompts({
        cardTitle: title,
        cardSummary: summary,
        cardKind: 'web_fact',
        scopeAnchors,
      }),
      expandedCount: 0,
      isStandaloneCard: true,
    };
  };

  if (sources.length === 0) {
    const honestCard = buildFallbackCard();
    return {
      node: honestCard,
      searchQuery,
      newSources: [],
      dataOrigin,
      verifiedQuoteCount: 0,
    };
  }

  const cacheKey = crypto
    .createHash('sha1')
    .update(
      `quick_card_v2:${timeCoverage.today}:${searchQuery}:${sources
        .map((s) => s.sourceId)
        .join(',')}`
    )
    .digest('hex');

  const llmRes = await callDeepSeekJson<FlowNodeRecord>({
    systemPrompt,
    userPrompt,
    temperature: 0.25,
    maxTokens: 1200,
    timeoutMs: 28000,
    cacheNamespace: 'decision_quick_card_v2',
    cacheKey,
    cacheTtlSeconds: 21600,
    bypassCache: params.bypassCache,
    validate: (raw) => {
      if (!raw || typeof raw !== 'object') return null;
      const obj = raw as RawQuickCardLlm;
      if (!obj.title || !obj.summary) return null;

      const kind = normalizeChildKind(obj.kind, 'realtime_web');
      const title = String(obj.title).trim().slice(0, 28);
      const summary = String(obj.summary).trim().slice(0, 180);
      const explicitEmpty = Array.isArray(obj.citations) && obj.citations.length === 0;
      const citations = verifyOrAnchorCitations(obj.citations, sources, 0, {
        topicHint: `${title} ${searchQuery}`,
        allowFallback: !explicitEmpty && sources.length > 0,
      });

      const drillPrompts = sanitizeDrillPrompts({
        rawPrompts: obj.drillPrompts,
        cardTitle: title,
        cardSummary: summary,
        cardKind: kind,
        scopeAnchors,
      });

      return {
        id: nodeId,
        kind,
        depth: 1,
        title,
        summary,
        keyTakeaway: String(obj.keyTakeaway || '点开查看逐字原文出处').trim().slice(0, 34),
        matchingConditionIds: [],
        mismatchConditionIds: [],
        citations,
        suggestedDrillPrompts: drillPrompts,
        expandedCount: 0,
        isStandaloneCard: true,
      };
    },
    fallback: buildFallbackCard,
  });

  // Always assign a fresh unique ID even on cache hit so double-creating the same topic never collides
  const node: FlowNodeRecord = {
    ...llmRes.data,
    id: nodeId,
    isStandaloneCard: true,
  };

  return {
    node,
    searchQuery,
    newSources: sources,
    dataOrigin: llmRes.source === 'live' || dataOrigin === 'live' ? 'live' : dataOrigin,
    verifiedQuoteCount: node.citations.length,
  };
}
