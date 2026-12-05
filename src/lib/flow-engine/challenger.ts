import crypto from 'node:crypto';
import { callDeepSeekJson } from '@/lib/deepseek-client';
import { isZhihuConfigured, searchZhihuSources } from '@/lib/zhihu-client';
import type { DataOrigin, EvidenceSourceItem } from '@/types/domain';
import { verifyOrAnchorCitations } from './generator';
import type {
  FlowEdgeRecord,
  FlowNodeRecord,
  FlowVerifiedCitation,
  ReefChallengeResponse,
} from './types';

interface RawChallengeLlm {
  verdict?: string;
  score?: number;
  headline?: string;
  reasoning?: string;
  guardrailSummary?: string;
  flawPoint?: string;
  remediationHint?: string;
  adoptablePlanText?: string;
  citation?: {
    sourceId?: string;
    quote?: string;
  };
  remediationCard?: {
    edgeLabel?: string;
    title?: string;
    summary?: string;
    keyTakeaway?: string;
    citations?: Array<{ sourceId?: string; quote?: string }>;
  };
}

const CONCRETE_MECHANISM_PATTERN =
  /(熔断|上限|阈值|限额|预算|硬约束|沙箱|只读|审批|人工确认|回滚|快照|加锁|互斥锁|排队|重试\s*\d+|最多\s*\d+|不超过|\d+\s*(次|元|美元|\$|%|天|周|个月|小时|人)|缓存|cache|固定\s*system|静态前缀|最小验证|止损|退出条件|隔离|降级|白名单|分阶段|小步试错|双轨|兼职|保留现金流|合同|违约金|备选)/i;

const PURE_NAIVE_PATTERN =
  /(我会注意|注意控制|小心一点|多注意|Prompt\s*里?(写|提醒|强调|规定)|提示词里?(写|提醒|强调|约束)|口头|人工看看|定期看|偶尔看|多看看文档|跑通\s*Demo|跑一遍\s*Demo|相信|应该不会|先试试看再说|直接上|加油|努力|好好学)/i;

function citationsToSyntheticSources(citations: FlowVerifiedCitation[]): EvidenceSourceItem[] {
  return citations.map((c) => ({
    sourceId: c.sourceId,
    kind: c.sourceKindLabel === '专栏文章' ? 'column_article' : 'answer_summary',
    excerptKind: c.sourceKindLabel === '专栏文章' ? 'article_excerpt' : 'summary_excerpt',
    kindLabel: c.sourceKindLabel,
    title: c.title,
    url: c.url,
    text: c.quote,
    fetchedAt: new Date().toISOString(),
    freshness: 'cached',
    isPublicSample: false,
    authorName: c.authorName,
    authorBadge: c.authorBadge ?? null,
    voteUpCount: c.voteUpCount,
    commentCount: null,
    publishedAt: c.publishedAt,
    host: 'zhihu.com',
    belongsToQuestion: true,
  }));
}

function buildEvidenceCatalogForChallenge(
  reefNode: FlowNodeRecord,
  existingSources: EvidenceSourceItem[],
  counterSources: EvidenceSourceItem[]
): EvidenceSourceItem[] {
  const ordered: EvidenceSourceItem[] = [];
  const seen = new Set<string>();

  const existingMap = new Map(existingSources.map((s) => [s.sourceId, s]));

  // 1. Prioritize full-text sources matching this reef's own citations
  for (const c of reefNode.citations) {
    const matched = existingMap.get(c.sourceId);
    if (matched && !seen.has(matched.sourceId)) {
      seen.add(matched.sourceId);
      ordered.push(matched);
    }
  }

  // 2. Fallback synthetic entries for any reef citation not in existingSources
  for (const syn of citationsToSyntheticSources(reefNode.citations)) {
    if (!seen.has(syn.sourceId)) {
      seen.add(syn.sourceId);
      ordered.push(syn);
    }
  }

  // 3. Append fresh Zhihu counter-example search results
  for (const s of counterSources) {
    if (!seen.has(s.sourceId)) {
      seen.add(s.sourceId);
      ordered.push(s);
    }
  }

  // 4. Fill with a few remaining graph sources for extra grounding
  for (const s of existingSources) {
    if (ordered.length >= 8) break;
    if (!seen.has(s.sourceId)) {
      seen.add(s.sourceId);
      ordered.push(s);
    }
  }

  return ordered.slice(0, 8);
}

/**
 * Deterministic anti-sycophancy heuristic used both as a server-side guardrail
 * against ultra-naive fluff and as a clean offline fallback when LLM is unavailable.
 */
export function evaluatePlanHeuristically(userPlan: string): {
  looksConcrete: boolean;
  looksNaiveFluff: boolean;
} {
  const clean = userPlan.trim();
  const hasConcrete = CONCRETE_MECHANISM_PATTERN.test(clean);
  const hasNaive = PURE_NAIVE_PATTERN.test(clean);
  const isTooShort = clean.length < 18;

  if (!hasConcrete && (isTooShort || hasNaive)) {
    return { looksConcrete: false, looksNaiveFluff: true };
  }
  if (hasConcrete && clean.length >= 22) {
    return { looksConcrete: true, looksNaiveFluff: false };
  }
  return { looksConcrete: false, looksNaiveFluff: hasNaive || isTooShort };
}

function buildRemediationPair(params: {
  reefNode: FlowNodeRecord;
  nonce: string;
  edgeLabel: string;
  title: string;
  summary: string;
  keyTakeaway: string;
  citations: FlowVerifiedCitation[];
  graphTitle: string;
}): { node: FlowNodeRecord; edge: FlowEdgeRecord } {
  const childId = `${params.reefNode.id}_guard_${params.nonce}`;
  const node: FlowNodeRecord = {
    id: childId,
    kind: 'bypass',
    depth: params.reefNode.depth + 1,
    title: params.title.slice(0, 26),
    summary: params.summary.slice(0, 120),
    keyTakeaway: params.keyTakeaway.slice(0, 34),
    matchingConditionIds: params.reefNode.matchingConditionIds,
    mismatchConditionIds: params.reefNode.mismatchConditionIds,
    citations: params.citations,
    suggestedDrillPrompts: [
      {
        intent: 'prevent_reef',
        label: '继续深挖此护栏落地细节',
        queryHint: `${params.graphTitle.slice(0, 14)} ${params.title.slice(0, 12)} 实操`,
      },
    ],
    expandedCount: 0,
    isRemediationCard: true,
    remediationForNodeId: params.reefNode.id,
  };

  const edge: FlowEdgeRecord = {
    id: `edge-${params.reefNode.id}-${childId}`,
    source: params.reefNode.id,
    target: childId,
    label: params.edgeLabel.slice(0, 16),
    edgeKind: 'bypass_route',
    matchingConditionIds: params.reefNode.matchingConditionIds,
    mismatchConditionIds: params.reefNode.mismatchConditionIds,
  };

  return { node, edge };
}

function buildDeterministicFallback(params: {
  graphTitle: string;
  reefNode: FlowNodeRecord;
  userPlan: string;
  catalog: EvidenceSourceItem[];
  newSources: EvidenceSourceItem[];
  nonce: string;
  dataOrigin: DataOrigin;
}): ReefChallengeResponse {
  const { looksConcrete } = evaluatePlanHeuristically(params.userPlan);
  const anchoredCitation =
    params.reefNode.citations[0] ??
    verifyOrAnchorCitations([], params.catalog, 0)[0] ??
    null;

  const now = new Date().toISOString();

  if (looksConcrete) {
    const guardrail =
      params.userPlan.trim().length > 56
        ? `${params.userPlan.trim().slice(0, 54)}…`
        : params.userPlan.trim();
    return {
      nodeId: params.reefNode.id,
      verdict: 'resolved',
      score: 86,
      headline: '扛住了！方案具备可执行的硬性边界与止损机制',
      reasoning:
        '你的方案没有停留在口头提醒或理想化假设，而是针对该暗礁的关键触发点给出了硬约束/可验证的防线，能直接挡住知乎过来人提到的翻车路径。',
      guardrailSummary: guardrail,
      anchoredCitation,
      remediationNode: null,
      remediationEdge: null,
      newSources: params.newSources,
      dataOrigin: params.dataOrigin,
      challengedAt: now,
    };
  }

  const adoptablePlanText = `针对「${params.reefNode.title}」增设硬护栏：不依赖口头约定或 Prompt 自觉，在执行层设定量化上限/硬熔断阈值与权限隔离审批，并先用 2 周低成本小范围验证再放量（${params.reefNode.keyTakeaway}）。`;

  const citations = anchoredCitation
    ? [anchoredCitation]
    : verifyOrAnchorCitations([], params.catalog, 0);

  const pair = buildRemediationPair({
    reefNode: params.reefNode,
    nonce: params.nonce,
    edgeLabel: '补救护栏：补齐硬防线',
    title: `补救护栏：把「${params.reefNode.keyTakeaway.slice(0, 12)}」做成硬限制`,
    summary: `知乎真实踩坑表明，靠人工盯盘或软性提醒在极端情况下必然失效。必须把「${params.reefNode.keyTakeaway}」落成不可绕过的硬上限、隔离锁或明确止损线。`,
    keyTakeaway: '把软约束升级为系统/资金/流程级硬护栏',
    citations,
    graphTitle: params.graphTitle,
  });

  return {
    nodeId: params.reefNode.id,
    verdict: 'vulnerable',
    score: 34,
    headline: '扛不住：这套方案在知乎真实翻车场景里仍会被击穿',
    reasoning:
      '你当前的策略仍偏重口头表态、软提示或事后人工查看，缺少能在失控瞬间自动挡住事故的硬边界、量化阈值或隔离机制。一旦遇到高频异常或压力场景，仍会重演过来人的翻车事故。',
    guardrailSummary: '缺少不可绕过的硬上限、熔断/隔离或量化止损边界',
    flawPoint: '依赖自觉与事后人工检查，未在触发源头建立硬隔离与自动熔断',
    remediationHint: `补齐硬护栏：${params.reefNode.keyTakeaway}`,
    adoptablePlanText,
    anchoredCitation,
    remediationNode: pair.node,
    remediationEdge: pair.edge,
    newSources: params.newSources,
    dataOrigin: params.dataOrigin,
    challengedAt: now,
  };
}

/**
 * Anti-Sycophancy Reef Stress-Test Engine:
 * Strictly tests the user's coping strategy against real verbatim Zhihu failure cases.
 * Never flatters naive/vague plans; spawns a concrete remediation guardrail card on failure.
 */
export async function challengeReefNode(params: {
  graphTitle: string;
  reefNode: FlowNodeRecord;
  userPlan: string;
  activeConditions?: string[];
  existingNodeTitles?: string[];
  existingSources?: EvidenceSourceItem[];
  bypassCache?: boolean;
}): Promise<ReefChallengeResponse> {
  const cleanPlan = (params.userPlan ?? '').trim().slice(0, 1200);
  const activeConditions = (params.activeConditions ?? []).filter(Boolean).slice(0, 6);

  // Optional lightweight cached Zhihu search for counter-examples (5,000/day quota, strictly timeout-bounded)
  let counterSources: EvidenceSourceItem[] = [];
  let searchOrigin: DataOrigin = 'cache';
  if (isZhihuConfigured() && cleanPlan.length >= 8) {
    const query = `${params.graphTitle.slice(0, 12)} ${params.reefNode.title.slice(0, 14)} 避坑 失败`.trim();
    const res = await Promise.race([
      searchZhihuSources(query, 3, params.bypassCache),
      new Promise<{ items: EvidenceSourceItem[]; source: DataOrigin }>((resolve) =>
        setTimeout(() => resolve({ items: [], source: 'cache' }), 4200)
      ),
    ]).catch(() => ({ items: [] as EvidenceSourceItem[], source: 'degraded' as DataOrigin }));
    counterSources = res.items.slice(0, 3);
    searchOrigin = res.source;
  }

  const catalog = buildEvidenceCatalogForChallenge(
    params.reefNode,
    params.existingSources ?? [],
    counterSources
  );

  const catalogText = catalog
    .map(
      (s) =>
        `[编号=${s.sourceId} | 类型=${s.kindLabel} | 作者=${s.authorName ?? '未知'}${
          s.authorBadge ? `(${s.authorBadge})` : ''
        } | 赞同=${s.voteUpCount === null ? '未知' : s.voteUpCount}]\n标题：${
          s.title
        }\n原始文本：\n"""\n${s.text.slice(0, 750)}\n"""`
    )
    .join('\n\n');

  const nonce = crypto
    .createHash('sha1')
    .update(`${params.reefNode.id}:${cleanPlan}`)
    .digest('hex')
    .slice(0, 6);

  const heuristic = evaluatePlanHeuristically(cleanPlan);

  const systemPrompt = `你是「看山流图」的反谄媚暗礁排雷裁决官（Anti-Sycophancy Reef Challenger）。
用户正在面对决策画布上的一张红色【高频暗礁卡】，并提交了TA自己的应对方案。你的职责是严格对照【真实知乎翻车原话】做冷酷、客观、不拍马屁的压力测试裁决。

【反谄媚裁决铁律（必须严格执行）】
1. **绝不哄人、绝不给空话放水**：
   - 如果用户方案只是表态/空话（如“我会注意”“控制好成本”“多测试”“好好调研”），或只用**软约束替代硬边界**（如只靠 System Prompt 嘱咐模型别删库/别重试、靠人工定期看账单、靠口头约定），或完全漏掉了暗礁原话里的关键致死点——**必须坚决判定 \`"verdict": "vulnerable"\`**，并一针见血指出为什么照这个做法在知乎真实案例里依然会翻车！
2. **对真硬核方案果断放行**：
   - 如果用户方案针对该暗礁的核心致死点给出了**具体、可落地、不可轻易绕过的硬机制/硬边界/量化阈值/隔离锁/人工审批/止损退出条件**（哪怕只有 1~2 句，只要精准直击要害，例如设单任务美元/Token 硬上限+连续报错熔断+固定 System Prompt 保缓存，或基础设施层只读权限+危险操作人工审批+沙箱文件锁）——**应当判定 \`"verdict": "resolved"\`**，并把用户的核心护栏浓缩成一句 18~42 字可直接印在绿卡上的 \`guardrailSummary\`！
3. **证据逐字锚定**：
   - \`citation.sourceId\` 必须严格来自下方【真实知乎来源目录】，\`citation.quote\` 必须从对应「原始文本」里**逐字原样摘录**（20~120 字），绝不编造！
4. **判 \`vulnerable\` 时必须输出 \`remediationCard\` 和 \`adoptablePlanText\`**：
   - \`remediationCard\` 是自动从红卡向右长出的【补救护栏子卡】，展示知乎过来人真正能堵住漏洞的硬做法；
   - \`adoptablePlanText\`（45~95字）是把补救护栏写成具体可执行的升级方案，让用户一键点击「采纳护栏再闯一次」后就能真正通过检验！

请严格只输出以下 JSON 对象：
{
  "verdict": "resolved|vulnerable",
  "score": 0到100的整数(vulnerable给15~55，resolved给78~96),
  "headline": "12~26字锋利裁决标题",
  "reasoning": "55~115字结合知乎真实案例的具体裁决剖析，拒绝套话",
  "guardrailSummary": "resolved时输出18~42字精炼个人破局护栏；vulnerable时输出15~32字缺失的核心防线",
  "flawPoint": "仅vulnerable时填写：15~36字最致命硬伤",
  "remediationHint": "仅vulnerable时填写：15~34字一句补救提示",
  "adoptablePlanText": "仅vulnerable时填写：45~95字补齐硬边界后的可执行升级方案（带具体阈值/机制）",
  "citation": {
    "sourceId": "必须来自来源目录",
    "quote": "从原始文本逐字摘录的连续原句"
  },
  "remediationCard": {
    "edgeLabel": "4~12字箭头标签，如「补救护栏：硬熔断」",
    "title": "8~18字补救护栏卡标题",
    "summary": "45~85字过来人实操补救方案",
    "keyTakeaway": "10~24字底部硬红线",
    "citations": [
      { "sourceId": "必须来自来源目录", "quote": "逐字原句" }
    ]
  }
}`;

  const userPrompt = `【决策主题】：${params.graphTitle}
【用户当前激活的个人约束】：${activeConditions.length > 0 ? activeConditions.join(' / ') : '未单独限定'}
【待闯关的红色暗礁卡】：${params.reefNode.title}
【暗礁核心描述】：${params.reefNode.summary}
【暗礁红线提示】：${params.reefNode.keyTakeaway}
【画布已有节点标题（补救卡请勿重复）】：${(params.existingNodeTitles ?? []).slice(0, 10).join(' / ') || '无'}

【用户提交的应对方案】：
"""
${cleanPlan}
"""

【真实知乎来源目录（共 ${catalog.length} 条）】：
${catalogText}

请以反谄媚、重实证的标准作出严格裁决 JSON。`;

  const cacheKey = crypto
    .createHash('sha1')
    .update(
      `challenge_v1:${params.reefNode.id}:${cleanPlan}:${activeConditions.join(',')}:${catalog
        .map((c) => c.sourceId)
        .join(',')}`
    )
    .digest('hex');

  const llmRes = await callDeepSeekJson<ReefChallengeResponse>({
    systemPrompt,
    userPrompt,
    temperature: 0.2,
    maxTokens: 1400,
    timeoutMs: 32000,
    cacheNamespace: 'decision_challenge_v1',
    cacheKey,
    cacheTtlSeconds: 7200,
    bypassCache: params.bypassCache,
    validate: (raw) => {
      if (!raw || typeof raw !== 'object') return null;
      const obj = raw as RawChallengeLlm;
      if (obj.verdict !== 'resolved' && obj.verdict !== 'vulnerable') return null;
      if (!obj.headline || !obj.reasoning) return null;

      // Server-side anti-sycophancy safety net: refuse false passes on ultra-short pure fluff
      const forcedVulnerable =
        obj.verdict === 'resolved' &&
        heuristic.looksNaiveFluff &&
        !heuristic.looksConcrete &&
        cleanPlan.length < 28;

      const finalVerdict: 'resolved' | 'vulnerable' = forcedVulnerable
        ? 'vulnerable'
        : obj.verdict;

      const rawScore = Number(obj.score);
      const score = Number.isFinite(rawScore)
        ? Math.max(
            5,
            Math.min(
              99,
              Math.round(
                finalVerdict === 'resolved'
                  ? Math.max(76, rawScore)
                  : Math.min(58, rawScore)
              )
            )
          )
        : finalVerdict === 'resolved'
        ? 86
        : 36;

      const verifiedCitations = verifyOrAnchorCitations(
        obj.citation ? [obj.citation] : [],
        catalog,
        0
      );
      const anchoredCitation =
        verifiedCitations[0] ?? params.reefNode.citations[0] ?? null;

      let remediationNode: FlowNodeRecord | null = null;
      let remediationEdge: FlowEdgeRecord | null = null;

      if (finalVerdict === 'vulnerable') {
        const rem = obj.remediationCard;
        const remCitations = verifyOrAnchorCitations(
          rem?.citations ?? (obj.citation ? [obj.citation] : []),
          catalog,
          0
        );
        const pair = buildRemediationPair({
          reefNode: params.reefNode,
          nonce,
          edgeLabel: String(rem?.edgeLabel || '补救护栏：补齐硬防线').trim(),
          title: String(
            rem?.title || `补救护栏：${params.reefNode.keyTakeaway.slice(0, 14)}`
          ).trim(),
          summary: String(
            rem?.summary ||
              `对照知乎真实翻车案，不能依赖软提示或事后检查，必须把「${params.reefNode.keyTakeaway}」做成系统或流程层硬约束。`
          ).trim(),
          keyTakeaway: String(
            rem?.keyTakeaway || params.reefNode.keyTakeaway || '把软约束升级为硬隔离'
          ).trim(),
          citations: remCitations.length > 0 ? remCitations : anchoredCitation ? [anchoredCitation] : [],
          graphTitle: params.graphTitle,
        });
        remediationNode = pair.node;
        remediationEdge = pair.edge;
      }

      const fallbackAdoptable = `围绕「${params.reefNode.title}」增设不可绕过的硬护栏：${
        obj.remediationCard?.summary || params.reefNode.keyTakeaway
      }，并设定明确触发阈值、人工审批或止损线。`;

      return {
        nodeId: params.reefNode.id,
        verdict: finalVerdict,
        score,
        headline: String(
          forcedVulnerable
            ? '扛不住：方案过于宽泛，缺少可落地硬防线'
            : obj.headline
        )
          .trim()
          .slice(0, 38),
        reasoning: String(obj.reasoning).trim().slice(0, 220),
        guardrailSummary: String(
          obj.guardrailSummary ||
            (finalVerdict === 'resolved'
              ? cleanPlan.slice(0, 48)
              : params.reefNode.keyTakeaway)
        )
          .trim()
          .slice(0, 80),
        flawPoint:
          finalVerdict === 'vulnerable'
            ? String(
                obj.flawPoint || '缺少不可绕过的硬上限、权限隔离或自动熔断防线'
              )
                .trim()
                .slice(0, 64)
            : undefined,
        remediationHint:
          finalVerdict === 'vulnerable'
            ? String(
                obj.remediationHint ||
                  `采纳右侧护栏：${remediationNode?.title ?? params.reefNode.keyTakeaway}`
              )
                .trim()
                .slice(0, 64)
            : undefined,
        adoptablePlanText:
          finalVerdict === 'vulnerable'
            ? String(obj.adoptablePlanText || fallbackAdoptable)
                .trim()
                .slice(0, 180)
            : undefined,
        anchoredCitation,
        remediationNode,
        remediationEdge,
        newSources: counterSources,
        dataOrigin: 'live',
        challengedAt: new Date().toISOString(),
      };
    },
    fallback: () =>
      buildDeterministicFallback({
        graphTitle: params.graphTitle,
        reefNode: params.reefNode,
        userPlan: cleanPlan,
        catalog,
        newSources: counterSources,
        nonce,
        dataOrigin: searchOrigin === 'live' ? 'live' : 'degraded',
      }),
  });

  const finalOrigin: DataOrigin =
    llmRes.source === 'live' || searchOrigin === 'live'
      ? 'live'
      : llmRes.source === 'cache'
      ? 'cache'
      : 'degraded';

  return {
    ...llmRes.data,
    dataOrigin: finalOrigin,
  };
}
