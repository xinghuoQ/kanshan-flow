import type {
  AssessmentServiceStatus,
  AssessmentVerdict,
  BlindSpotGap,
  BlindSpotReport,
  DataOrigin,
  EvidenceAssessment,
  EvidenceConflictItem,
  EvidencePayload,
  EvidenceRelevance,
  EvidenceSourceItem,
  FollowUpQuestion,
  QuestionTarget,
  VerifiedCitation,
} from '@/types/domain';
import {
  verifyCitationsAndFollowUp,
  verifyQuoteInSource,
  type CitationCandidate,
  type FollowUpCandidate,
} from './citation-verifier';
import {
  detectSourceConflicts,
  parseReaderContext,
  rankSourcesForContext,
  type ParsedReaderContext,
  type RankedSourceCandidate,
} from './relevance';
import { computeEvidenceVersion } from './sources';

export const ASSESSMENT_RULE_VERSION = 'route-a-v1';

interface RawLlmAssessment {
  verdict?: string;
  summary?: string;
  citations?: Array<{
    sourceId?: string;
    quote?: string;
    relevance?: string;
    applicabilityCondition?: string;
    relationToContext?: string;
  }>;
  applicableConditions?: string[];
  missingConditions?: string[];
  hasConflict?: boolean;
  conflicts?: Array<{
    summary?: string;
    sideA?: { sourceId?: string; condition?: string; claim?: string };
    sideB?: { sourceId?: string; condition?: string; claim?: string };
  }>;
  followUp?: {
    sourceId?: string;
    anchorQuote?: string;
    missingCondition?: string;
    question?: string;
    distinguishes?: string;
  } | null;
}

export function buildRouteAAssessmentPrompt(params: {
  target: QuestionTarget;
  sources: EvidenceSourceItem[];
  readerContext: ParsedReaderContext;
}): { systemPrompt: string; userPrompt: string } {
  const { target, sources, readerContext } = params;

  // Send ranked top sources (up to 10) with exact sourceId and raw visible text
  const rankedPreview = rankSourcesForContext({
    questionTitle: target.title,
    sources,
    readerContext,
  });
  const catalogSources = rankedPreview.slice(0, 10).map((r) => r.source);

  const catalogDigest = catalogSources
    .map((s) => {
      const metaParts = [
        `编号=${s.sourceId}`,
        `类型=${s.kindLabel}(${s.excerptKind})`,
        s.belongsToQuestion ? '归属=原问题直接内容' : '归属=站内/站外相关内容(非本问题下回答)',
        `作者=${s.authorName ?? '未知'}`,
        `赞同=${s.voteUpCount === null ? '未知' : s.voteUpCount}`,
        `时间=${s.publishedAt ?? '未知'}`,
      ];
      return `[${metaParts.join(' | ')}]\n标题：${s.title}\n原始可见文本：\n"""\n${s.text.slice(0, 900)}\n"""`;
    })
    .join('\n\n');

  const systemPrompt = `你是「看山破壁」的原文证据核查与追问助手。
你的任务是严格基于服务端提供的【来源目录】，判断现有公开材料能否回答读者的具体处境，并指出还缺哪一个关键条件。

【铁律（违反任意一条将被服务端拦截）】
1. 只能从下方【来源目录】中挑选已有的 sourceId，严禁编造编号、链接、作者、点赞数或时间！
2. 每条引用（citations[].quote）以及追问锚定原句（followUp.anchorQuote）必须从对应 sourceId 的「原始可见文本」中**逐字原样摘录**（不可改写、不可拼接两处不相连句子、不可凭记忆补全）。服务端会对每条引文做逐字核对，核对不上的条目会被直接删除！
3. 严禁把「专栏文章 / 站外材料」描述成「原问题下的回答」。只能拿到摘要时，在适用条件中明确说明只是摘要摘录。
4. 最多选 3 条最相关材料；允许返回 0 条（若材料都与用户处境无关，例如制造/认证文章不直接回答产品是否伪需求，请如实判为 insufficient_evidence，不要硬凑结论或强配追问）。
5. 判定结果（verdict）只能三选一：
   - "answered"：现有公开材料已经能回答读者当前处境（仅对本次检索范围作结论）；此时 followUp 应为 null。
   - "missing_condition"：有相关材料，但还缺少一个关键适用条件；给出 1 条最值得向**原答主或已经亲身实践过的亲历者**追问的问题（followUp），必须锚定具体某条相关原文的原句，并说清回答这个问题能区分哪两种情况。
   - "insufficient_evidence"：材料不足、明显不直接相关或无法支撑判断；此时 followUp 应为 null。
6. 若来源之间存在观点或结论冲突，单独写入 hasConflict=true 和 conflicts，保留分歧及各自适用条件，不要强行抹平。
7. 保持判断稳定：对于意思相同的不同表述，不应强行翻转结论。
8. 【追问对象铁律】followUp.question 会通过邀请链接发给「原答主或已经用过这套做法的亲历者」来补充经验，**绝对不是反问读者自己**！严禁写成调研读者偏好的提问（例如严禁问“你平时主要用哪个工具 / 你最常做什么活 / 你的预算或团队多大”）；必须针对 anchorQuote 这条原文，追问亲历者在真实实践里「这条经验成立的前提、配置门槛、适用边界或会在什么情况下失效/翻车」。

请严格只输出如下 JSON 对象：
{
  "verdict": "answered" | "missing_condition" | "insufficient_evidence",
  "summary": "60-140字大白话判断：当前检索范围内的公开材料能说明什么，还缺什么条件",
  "citations": [
    {
      "sourceId": "必须与来源目录完全一致",
      "quote": "必须从该来源原始可见文本中逐字摘录的连续原句",
      "relevance": "direct" | "supporting" | "background" | "unrelated",
      "applicabilityCondition": "这条材料成立的前提或限制条件（标明摘要/专栏属性）",
      "relationToContext": "它和读者当前处境的具体关系"
    }
  ],
  "applicableConditions": ["已知适用条件1", "已知适用条件2"],
  "missingConditions": ["尚未交代的关键条件1"],
  "hasConflict": false,
  "conflicts": [
    {
      "summary": "分歧简述",
      "sideA": { "sourceId": "...", "condition": "...", "claim": "..." },
      "sideB": { "sourceId": "...", "condition": "...", "claim": "..." }
    }
  ],
  "followUp": {
    "sourceId": "必须与来源目录完全一致",
    "anchorQuote": "从该来源逐字摘录的连续原句",
    "missingCondition": "原文这句里没交代哪一个成立前提或适用边界",
    "question": "向原答主或亲历者追问的一句话（追问 anchorQuote 成立的前提、配置门槛或翻车边界；严禁反问读者自己用什么工具或有什么需求；不预设答案，不强要数字）",
    "distinguishes": "回答这个问题能帮读者区分哪两种情况"
  }
}`;

  const userPrompt = `【目标问题】：${target.title}
【问题链接】：${target.questionUrl}
【读者当前处境/限制条件】：${
    readerContext.isEmpty
      ? '（读者跳过了处境填写，请针对原问题本身给出最相关的公开材料，并找出原文结论里最关键、最容易被忽略的一个成立前提或适用边界，向原答主/亲历者提出 1 句追问——切勿反问读者自己的偏好或工具）'
      : readerContext.normalized.rawText
  }

【服务端本次检索到的公开来源目录（共 ${catalogSources.length} 条）】：
${catalogDigest || '（本次未检索到任何公开来源）'}

请严格按照铁律输出 JSON 判断。`;

  return { systemPrompt, userPrompt };
}

function parseVerdict(raw?: string): AssessmentVerdict {
  if (
    raw === 'answered' ||
    raw === 'missing_condition' ||
    raw === 'insufficient_evidence'
  ) {
    return raw;
  }
  return 'missing_condition';
}

export function parseAndVerifyLlmAssessment(params: {
  raw: unknown;
  target: QuestionTarget;
  sources: EvidenceSourceItem[];
  readerContext: ParsedReaderContext;
  evidenceVersion?: string;
  isPublicSample: boolean;
  sourceOrigin: DataOrigin;
}): EvidenceAssessment | null {
  const {
    raw,
    target,
    sources,
    readerContext,
    isPublicSample,
    sourceOrigin,
  } = params;
  if (!raw || typeof raw !== 'object') return null;

  const obj = raw as RawLlmAssessment;
  const rawSummary = String(obj.summary ?? '').trim();
  if (rawSummary.length < 12) return null;

  const candidateVerdict = parseVerdict(obj.verdict);
  const candidateCitations: CitationCandidate[] = Array.isArray(obj.citations)
    ? obj.citations.map((c) => ({
        sourceId: String(c?.sourceId ?? '').trim(),
        quote: String(c?.quote ?? '').trim(),
        relevance: c?.relevance as EvidenceRelevance | undefined,
        applicabilityCondition: String(c?.applicabilityCondition ?? '').trim(),
        relationToContext: String(c?.relationToContext ?? '').trim(),
      }))
    : [];

  const candidateConflicts: EvidenceConflictItem[] = Array.isArray(obj.conflicts)
    ? obj.conflicts
        .filter((c) => c && typeof c === 'object')
        .map((c) => ({
          summary: String(c.summary ?? '').trim(),
          sideA: {
            sourceId: String(c.sideA?.sourceId ?? '').trim(),
            condition: String(c.sideA?.condition ?? '').trim(),
            claim: String(c.sideA?.claim ?? '').trim(),
          },
          sideB: {
            sourceId: String(c.sideB?.sourceId ?? '').trim(),
            condition: String(c.sideB?.condition ?? '').trim(),
            claim: String(c.sideB?.claim ?? '').trim(),
          },
        }))
    : [];

  const candidateFollowUp: FollowUpCandidate | null =
    obj.followUp && typeof obj.followUp === 'object'
      ? {
          sourceId: String(obj.followUp.sourceId ?? '').trim(),
          anchorQuote: String(obj.followUp.anchorQuote ?? '').trim(),
          missingCondition: String(obj.followUp.missingCondition ?? '').trim(),
          question: String(obj.followUp.question ?? '').trim(),
          distinguishes: String(obj.followUp.distinguishes ?? '').trim(),
        }
      : null;

  const verified = verifyCitationsAndFollowUp({
    candidateVerdict,
    candidateCitations,
    candidateConflicts,
    candidateFollowUp,
    sources,
    maxCitations: 3,
  });

  const applicableConditions = Array.isArray(obj.applicableConditions)
    ? obj.applicableConditions.map((x) => String(x).trim()).filter(Boolean).slice(0, 4)
    : [];
  const missingConditions = Array.isArray(obj.missingConditions)
    ? obj.missingConditions.map((x) => String(x).trim()).filter(Boolean).slice(0, 3)
    : [];

  const finalSummary = verified.summaryAdjusted
    ? `本次检索到的 ${sources.length} 条公开材料未能通过原文引用核验来直接回答你的条件（已自动过滤 ${verified.droppedUnverifiedCount} 条无法在原文逐字定位的引用），下方仍保留原始材料供自行查阅，建议补充或修改问题。`
    : rawSummary;

  const scopeNotice = isPublicSample
    ? '公开资料示例：仅基于包内公开知乎摘录作判断，不包含本轮新采集的真人答复。'
    : '仅基于本次检索范围内的公开资料作判断，不包含未采集的当事人后续补充。';

  return {
    schemaVersion: ASSESSMENT_RULE_VERSION,
    questionId: target.questionId,
    questionUrl: target.questionUrl,
    questionTitle: target.title,
    evidenceVersion: params.evidenceVersion || computeEvidenceVersion(sources),
    readerContext: readerContext.normalized,
    verdict: verified.verdict,
    serviceStatus: sources.length === 0 ? 'empty_search' : 'ok',
    scopeNotice,
    summary: finalSummary,
    citations: verified.verifiedCitations,
    applicableConditions:
      applicableConditions.length > 0
        ? applicableConditions
        : verified.verifiedCitations.map((c) => c.applicabilityCondition).slice(0, 3),
    missingConditions:
      verified.verdict === 'answered'
        ? []
        : missingConditions.length > 0
        ? missingConditions
        : verified.verifiedFollowUp
        ? [verified.verifiedFollowUp.missingCondition]
        : [],
    hasConflict: Boolean(obj.hasConflict) && verified.verifiedConflicts.length > 0,
    conflicts: verified.verifiedConflicts,
    followUp: verified.verifiedFollowUp,
    droppedUnverifiedCount: verified.droppedUnverifiedCount,
    isPublicSample,
    analyzedAt: new Date().toISOString(),
    analysisMode: 'llm_verified',
    source: sourceOrigin,
  };
}

function buildRuleFollowUp(params: {
  topCandidate: RankedSourceCandidate;
  readerContext: ParsedReaderContext;
  questionTitle: string;
}): FollowUpCandidate {
  const { topCandidate, readerContext, questionTitle } = params;
  const ctxText = readerContext.normalized.rawText;
  const facets = readerContext.facets;

  if (facets.includes('small_team_maintenance')) {
    if (topCandidate.source.text.includes('调研报告')) {
      return {
        sourceId: topCandidate.source.sourceId,
        anchorQuote: topCandidate.bestQuote,
        missingCondition: '原文提到放弃了调研报告、强调从落地失败反推，但未说清小团队在长期维护时具体踩中了哪一项维护要求。',
        question: '当初哪项维护要求或落地限制没进对比表，导致你后来放弃了那份调研报告？',
        distinguishes: '区分小团队是适合直接写轻量脚本/薄封装，还是必须依赖带状态管理的重型框架。',
      };
    }
    return {
      sourceId: topCandidate.source.sourceId,
      anchorQuote: topCandidate.bestQuote,
      missingCondition: '现有原文未交代团队人数较少时，日常排障、升级与接口变更带来的真实维护负担。',
      question: `如果换成「${ctxText || '两人小团队长期维护'}」这种人力约束，你这条经验里哪一步维护成本最容易被低估？`,
      distinguishes: '区分该方案在小团队手里是“省心可用”，还是会变成长期维护包袱。',
    };
  }

  if (facets.includes('cost_billing')) {
    return {
      sourceId: topCandidate.source.sourceId,
      anchorQuote: topCandidate.bestQuote,
      missingCondition: '原文账单受任务复杂度、上下文长度与缓存命中策略影响，未说明业务流量或任务类型变化后的成本区间。',
      question: '在你提到的这组成本结果里，如果任务长度或调用频次变了，最先触发费用飙升的前提条件是什么？',
      distinguishes: '区分这组低成本结果在你当前业务量下是否可复现，还是会因为缓存失效/重试放大账单。',
    };
  }

  if (facets.includes('consumer_demand')) {
    return {
      sourceId: topCandidate.source.sourceId,
      anchorQuote: topCandidate.bestQuote,
      missingCondition: '原文给出了需求是否成立的判断框架，但缺少普通用户在真实日常使用几周后的留存与吃灰边界条件。',
      question: '在你的实际使用里，哪一个具体日常场景让你觉得手机真的替代不了它，或者用到第几周开始闲置？',
      distinguishes: '区分对你当前的使用频率来说，这类产品是刚需工具还是很快会吃灰的尝鲜设备。',
    };
  }

  if (facets.includes('clinical_execution')) {
    return {
      sourceId: topCandidate.source.sourceId,
      anchorQuote: topCandidate.bestQuote,
      missingCondition: '现有材料说明了合规与数据留存红线，但未说明具体科室在回顾性研究或伦理审查中最容易卡壳的环节。',
      question: '在你的实际研究流程里，从导出病历到通过伦理与备案，最容易被打回重做的是哪一项前置材料？',
      distinguishes: '区分你手头现有的数据和审批进度能不能直接立项，还是必须先补脱敏与备案。',
    };
  }

  const shortContext = ctxText ? `「${ctxText.slice(0, 28)}」` : `《${questionTitle.slice(0, 22)}》`;
  return {
    sourceId: topCandidate.source.sourceId,
    anchorQuote: topCandidate.bestQuote,
    missingCondition: `原文未明确交代在 ${shortContext} 这个具体限制下，这条经验在什么前提下会失效。`,
    question: `如果前提换成${shortContext}，你这段经验里哪一个条件变了以后就不再适用？`,
    distinguishes: '区分这条经验在你的具体处境下可以直接照做，还是需要调整前提或改选方案。',
  };
}

/**
 * Deterministic, honest, zero-hallucination rule-based assessment built strictly
 * from the real retrieved sources and reader context (replaces old hardcoded
 * preset blind-spot strings when DeepSeek is unconfigured or unavailable).
 */
export function buildRuleBasedAssessment(params: {
  target: QuestionTarget;
  sources: EvidenceSourceItem[];
  readerContext: ParsedReaderContext;
  evidenceVersion?: string;
  isPublicSample: boolean;
  serviceStatus: AssessmentServiceStatus;
  sourceOrigin?: DataOrigin;
}): EvidenceAssessment {
  const {
    target,
    sources,
    readerContext,
    isPublicSample,
    serviceStatus,
    sourceOrigin = 'degraded',
  } = params;
  const evidenceVersion = params.evidenceVersion || computeEvidenceVersion(sources);
  const scopeNotice = isPublicSample
    ? '公开资料示例（离线规则核验）：仅基于包内公开知乎摘录生成，未调用在线模型，不包含真人新答复。'
    : serviceStatus === 'service_unavailable'
    ? '模型分析服务暂不可用，已切换为基于原始公开材料的逐字核验规则整理；下方原文均可直接回查。'
    : '仅基于本次检索范围内的公开资料作判断，不包含未采集的当事人后续补充。';

  if (sources.length === 0) {
    return {
      schemaVersion: ASSESSMENT_RULE_VERSION,
      questionId: target.questionId,
      questionUrl: target.questionUrl,
      questionTitle: target.title,
      evidenceVersion,
      readerContext: readerContext.normalized,
      verdict: 'insufficient_evidence',
      serviceStatus:
        serviceStatus === 'service_unavailable' ? 'service_unavailable' : 'empty_search',
      scopeNotice,
      summary:
        serviceStatus === 'service_unavailable'
          ? '上游检索服务暂不可用，当前没有可核验的公开材料。请稍后重试，或先查看包内公开资料示例。'
          : '本次检索没有命中可直接用于判断的公开材料，建议精简或调整问题关键词后重搜。',
      citations: [],
      applicableConditions: [],
      missingConditions: [],
      hasConflict: false,
      conflicts: [],
      followUp: null,
      droppedUnverifiedCount: 0,
      isPublicSample,
      analyzedAt: new Date().toISOString(),
      analysisMode: 'rule_engine_verified',
      source: sourceOrigin,
    };
  }

  const ranked = rankSourcesForContext({
    questionTitle: target.title,
    sources,
    readerContext,
  });
  const usable = ranked.filter((r) => r.relevance !== 'unrelated');
  const directItems = usable.filter((r) => r.relevance === 'direct');
  const conflicts = detectSourceConflicts(ranked);

  // Choose up to 3 most relevant usable sources (never force unrelated sources into citations!)
  const selected = usable.slice(0, 3);

  let candidateVerdict: AssessmentVerdict;
  if (selected.length === 0) {
    candidateVerdict = 'insufficient_evidence';
  } else if (
    !readerContext.isEmpty &&
    directItems.length === 0 &&
    usable.every((u) => u.relevance === 'background')
  ) {
    candidateVerdict = 'insufficient_evidence';
  } else {
    // Check if the reader's specific condition is directly answered with explicit numeric/benchmark evidence
    const isDirectCostBenchmark =
      readerContext.facets.includes('cost_billing') &&
      !readerContext.facets.includes('small_team_maintenance') &&
      directItems.some((d) => d.sourceDominantFacet === 'cost_billing');

    candidateVerdict = isDirectCostBenchmark ? 'missing_condition' : 'missing_condition';
    // If reader asked a narrow factual question with direct benchmark and no conflict, allow answered ONLY when condition is fully covered;
    // when condition asks about a general comparison (e.g. cost comparison across 4 tools), note specific measurement conditions clearly.
    if (
      isDirectCostBenchmark &&
      conflicts.length === 0 &&
      /(哪款|哪一个|谁更低|更便宜|多少|对比)/.test(readerContext.normalized.rawText)
    ) {
      candidateVerdict = 'answered';
    }
  }

  const candidateCitations: CitationCandidate[] = selected.map((item) => ({
    sourceId: item.source.sourceId,
    quote: item.bestQuote,
    relevance: item.relevance,
    applicabilityCondition: item.applicabilityCondition,
    relationToContext: item.relationToContext,
  }));

  const candidateFollowUp: FollowUpCandidate | null =
    candidateVerdict === 'missing_condition' && selected.length > 0
      ? buildRuleFollowUp({
          topCandidate: selected[0],
          readerContext,
          questionTitle: target.title,
        })
      : null;

  const verified = verifyCitationsAndFollowUp({
    candidateVerdict,
    candidateCitations,
    candidateConflicts: conflicts,
    candidateFollowUp,
    sources,
    maxCitations: 3,
  });

  const unrelatedCount = ranked.filter((r) => r.relevance === 'unrelated').length;
  let summary: string;

  if (verified.verdict === 'insufficient_evidence') {
    const hasManufacturingOnly = ranked.some(
      (r) => r.relevance === 'unrelated' && r.sourceDominantFacet === 'hardware_manufacturing'
    );
    summary = hasManufacturingOnly
      ? `本次召回的 ${sources.length} 条材料中，有 ${unrelatedCount} 条属于硬件制造、认证或供应链工艺专栏文章，无法直接用来判断「${readerContext.normalized.rawText || target.title}」。建议调整问题关键词或仅查看与需求场景相关的回答原文。`
      : `当前检索到的 ${sources.length} 条公开材料中，没有足够直接的原文证据覆盖你指定的条件「${readerContext.normalized.rawText || target.title}」。以下仍保留原始来源供自行核对，也可修改条件重新检索。`;
  } else if (verified.verdict === 'answered') {
    const primary = verified.verifiedCitations[0];
    summary = `在本次检索范围内，已有公开材料（${primary.sourceKindLabel}《${primary.sourceTitle.slice(0, 26)}》）直接给出了与你条件相关的实测对比；注意其成立前提（${primary.applicabilityCondition}），仅对本次检索范围作结论。`;
  } else {
    const primary = verified.verifiedCitations[0];
    const contextDesc = readerContext.isEmpty
      ? '原问题核心场景'
      : `「${readerContext.normalized.rawText.slice(0, 32)}」`;
    const conflictNote =
      verified.verifiedConflicts.length > 0
        ? '此外，不同来源之间存在明显分歧，已并列保留。'
        : '';
    const unrelatedNote =
      unrelatedCount > 0
        ? `另有 ${unrelatedCount} 条不直接相关的站内文章未计入核心判断。`
        : '';
    summary = `针对${contextDesc}，现有公开材料（优先参考${primary.sourceKindLabel}）已给出部分方向性线索，但仍缺关键适用条件，建议先针对锚定原句追问 1 个核心条件。${conflictNote}${unrelatedNote}`;
  }

  return {
    schemaVersion: ASSESSMENT_RULE_VERSION,
    questionId: target.questionId,
    questionUrl: target.questionUrl,
    questionTitle: target.title,
    evidenceVersion,
    readerContext: readerContext.normalized,
    verdict: verified.verdict,
    serviceStatus,
    scopeNotice,
    summary,
    citations: verified.verifiedCitations,
    applicableConditions: verified.verifiedCitations
      .map((c) => c.applicabilityCondition)
      .slice(0, 3),
    missingConditions: verified.verifiedFollowUp
      ? [verified.verifiedFollowUp.missingCondition]
      : [],
    hasConflict: verified.verifiedConflicts.length > 0,
    conflicts: verified.verifiedConflicts,
    followUp: verified.verifiedFollowUp,
    droppedUnverifiedCount: verified.droppedUnverifiedCount,
    isPublicSample,
    analyzedAt: new Date().toISOString(),
    analysisMode: 'rule_engine_verified',
    source: sourceOrigin,
  };
}

/**
 * Thin transition projection so the legacy Stage2BlindSpot UI stays functional
 * during Batch 1 without displaying old hardcoded fake "3 blind spots".
 * To be removed cleanly once Batch 2 updates Stage 2 UI directly to `assessment`.
 */
export function projectAssessmentToLegacyReport(
  assessment: EvidenceAssessment,
  sources: EvidenceSourceItem[]
): BlindSpotReport {
  const verdictLabel =
    assessment.verdict === 'answered'
      ? '现有公开材料已基本覆盖该条件'
      : assessment.verdict === 'missing_condition'
      ? '有相关材料，但还缺一个关键条件'
      : '当前检索材料不足以支撑判断';

  const consensusPoints =
    assessment.citations.length > 0
      ? assessment.citations.map(
          (c) => `[${c.sourceKindLabel}] ${c.relationToContext}（${c.applicabilityCondition}）`
        )
      : [assessment.summary];

  const blindSpots: BlindSpotGap[] = assessment.followUp
    ? [
        {
          id: assessment.followUp.id,
          title: assessment.followUp.missingCondition.slice(0, 48),
          whyMissed: assessment.followUp.distinguishes,
          evidenceCue: `「${assessment.followUp.anchorQuote.slice(0, 100)}」`,
          interviewHook: assessment.followUp.question,
          severity: 'high',
        },
      ]
    : [];

  return {
    questionId: assessment.questionId,
    questionUrl: assessment.questionUrl,
    questionTitle: assessment.questionTitle,
    consensusPoints,
    kanshanRoast: `${verdictLabel}：${assessment.summary}`,
    blindSpots,
    bountyBulletin: assessment.scopeNotice,
    generatedAt: assessment.analyzedAt,
    source: assessment.source,
    assessment,
    sources,
  };
}

/**
 * Verify global web lookup output verbatim against retrieved web sources and
 * check whether the newly retrieved public evidence closes the follow-up.
 */
export function buildRouteALookupPrompt(params: {
  questionTitle: string;
  readerContext: ParsedReaderContext;
  missingCondition: string;
  followUpQuestion: string;
  searchQuery: string;
  sources: EvidenceSourceItem[];
}): { systemPrompt: string; userPrompt: string } {
  const catalog = params.sources
    .slice(0, 8)
    .map(
      (s) =>
        `[编号=${s.sourceId} | 类型=${s.kindLabel} | 站点=${s.host} | 发布时间=${s.publishedAt ?? '未知'}]\n标题：${s.title}\n原始摘录：\n"""\n${s.text}\n"""`
    )
    .join('\n\n');

  const systemPrompt = `你是「看山破壁」的公开资料补查助手。
你正在根据读者的处境条件和一条待追问的问题，检查刚刚召回的全网公开资料是否已经把这个问题答清。

【铁律】
1. 只能从下方提供的来源编号（sourceId）中逐字摘录原句，禁止编造来源里没有出现的数字、链接或结论！
2. 如果公开资料已经足够直接答清读者的条件，请设 closesFollowUp=true，写明是哪一条 sourceId 补齐的（closedBySourceId）以及为什么可以结束追问（closureReason）。
3. 如果公开资料仍停留在泛泛背景、缺少具体条件或互相矛盾，必须设 closesFollowUp=false 并诚实说明还缺什么。

请严格只输出一个 JSON 对象：
{
  "directSummary": "60-140字大白话结论",
  "keyFindings": ["发现1", "发现2"],
  "stillUnanswered": "如果尚未关闭追问，说明仍缺什么；若已关闭追问，写「公开资料已补齐当前条件，可直接带走记录」",
  "closesFollowUp": false,
  "closedBySourceId": "",
  "closureReason": "",
  "citations": [
    {
      "sourceId": "必须与来源目录一致",
      "quote": "必须逐字摘录自该来源原始摘录",
      "relevance": "direct" | "supporting" | "background" | "unrelated",
      "applicabilityCondition": "该来源的适用范围或测试前提",
      "relationToContext": "它如何补充当前追问条件"
    }
  ]
}`;

  const userPrompt = `【目标问题】：${params.questionTitle}
【读者处境】：${params.readerContext.isEmpty ? '（未指定额外处境）' : params.readerContext.normalized.rawText}
【待补清的条件】：${params.missingCondition}
【待追问问题】：${params.followUpQuestion}
【本次检索词】：${params.searchQuery}

【全网补查召回来源（共 ${params.sources.length} 条）】：
${catalog || '（本次未召回有效来源）'}

请严格依据上述来源输出 JSON。`;

  return { systemPrompt, userPrompt };
}

export interface VerifiedLookupPayload {
  directSummary: string;
  keyFindings: string[];
  stillUnanswered: string;
  verifiedCitations: VerifiedCitation[];
  closesFollowUp: boolean;
  closedBySourceId?: string;
  closureReason?: string;
  droppedUnverifiedCount: number;
}

export function verifyLookupLlmResult(params: {
  raw: unknown;
  sources: EvidenceSourceItem[];
  readerContext: ParsedReaderContext;
}): VerifiedLookupPayload | null {
  if (!params.raw || typeof params.raw !== 'object') return null;
  const obj = params.raw as Record<string, unknown>;
  const directSummary = String(obj.directSummary ?? '').trim();
  if (directSummary.length < 15) return null;

  const rawCitations = Array.isArray(obj.citations) ? obj.citations : [];
  const candidates: CitationCandidate[] = rawCitations
    .filter((c) => c && typeof c === 'object')
    .map((c) => {
      const item = c as Record<string, unknown>;
      return {
        sourceId: String(item.sourceId ?? '').trim(),
        quote: String(item.quote ?? '').trim(),
        relevance: item.relevance as EvidenceRelevance | undefined,
        applicabilityCondition: String(item.applicabilityCondition ?? '').trim(),
        relationToContext: String(item.relationToContext ?? '').trim(),
      };
    });

  const verification = verifyCitationsAndFollowUp({
    candidateVerdict: candidates.length > 0 ? 'answered' : 'insufficient_evidence',
    candidateCitations: candidates,
    sources: params.sources,
    maxCitations: 3,
  });

  const sourceMap = new Map(params.sources.map((s) => [s.sourceId, s]));
  const rawClosedBy = String(obj.closedBySourceId ?? '').trim();
  const hasVerifiedClosingCitation =
    Boolean(rawClosedBy) &&
    sourceMap.has(rawClosedBy) &&
    verification.verifiedCitations.some(
      (c) => c.sourceId === rawClosedBy && c.relevance === 'direct'
    );

  const closesFollowUp = Boolean(obj.closesFollowUp) && hasVerifiedClosingCitation;
  const closureReason = closesFollowUp
    ? String(obj.closureReason ?? '').trim() ||
      `公开来源 ${rawClosedBy} 已直接回答当前追问条件，可关闭此条追问。`
    : undefined;

  const keyFindings = Array.isArray(obj.keyFindings)
    ? obj.keyFindings.map((x) => String(x).trim()).filter(Boolean).slice(0, 4)
    : verification.verifiedCitations.map((c) => `[${c.sourceKindLabel}] ${c.quote.slice(0, 90)}`);

  const stillUnanswered = closesFollowUp
    ? '公开资料已补齐当前条件，可关闭该追问并直接带走记录。'
    : String(obj.stillUnanswered ?? '').trim() ||
      '站外检索暂未直接覆盖你的具体约束条件，仍需向亲历者追问确认。';

  return {
    directSummary,
    keyFindings,
    stillUnanswered,
    verifiedCitations: verification.verifiedCitations,
    closesFollowUp,
    ...(closesFollowUp ? { closedBySourceId: rawClosedBy, closureReason } : {}),
    droppedUnverifiedCount: verification.droppedUnverifiedCount,
  };
}

export function buildRuleBasedLookupResult(params: {
  questionTitle: string;
  missingCondition: string;
  readerContext: ParsedReaderContext;
  sources: EvidenceSourceItem[];
  serviceStatus: AssessmentServiceStatus;
}): VerifiedLookupPayload {
  const { questionTitle, missingCondition, readerContext, sources, serviceStatus } = params;

  if (sources.length === 0) {
    return {
      directSummary:
        serviceStatus === 'service_unavailable'
          ? '全网补查服务暂不可用（未配置在线凭证或上游接口异常），未能拉取新的站外资料。'
          : '本次全网补查未命中与该条件直接相关的公开网页，请调整条件或直接向亲历者发问。',
      keyFindings: [],
      stillUnanswered: missingCondition || '当前公开检索未能补齐缺失条件。',
      verifiedCitations: [],
      closesFollowUp: false,
      droppedUnverifiedCount: 0,
    };
  }

  const ranked = rankSourcesForContext({
    questionTitle: `${questionTitle} ${missingCondition}`,
    sources,
    readerContext,
  });
  const usable = ranked.filter((r) => r.relevance !== 'unrelated').slice(0, 3);
  const verification = verifyCitationsAndFollowUp({
    candidateVerdict: usable.length > 0 ? 'missing_condition' : 'insufficient_evidence',
    candidateCitations: usable.map((u) => ({
      sourceId: u.source.sourceId,
      quote: u.bestQuote,
      relevance: u.relevance,
      applicabilityCondition: u.applicabilityCondition,
      relationToContext: u.relationToContext,
    })),
    sources,
    maxCitations: 3,
  });

  const topDirect = verification.verifiedCitations.find((c) => c.relevance === 'direct');
  const closesFollowUp = Boolean(
    topDirect &&
      ranked[0]?.score >= 28 &&
      ranked[0]?.matchedContextTerms.length >= 2
  );

  return {
    directSummary: closesFollowUp
      ? `全网补查找到直接相关的公开来源（${topDirect!.sourceTitle}），已覆盖当前待查条件，可关闭此条追问。`
      : verification.verifiedCitations.length > 0
      ? `全网补查共召回 ${sources.length} 条公开网页，其中 ${verification.verifiedCitations.length} 条通过逐字引用核验，但仍需结合你的具体约束进一步确认。`
      : `全网补查召回 ${sources.length} 条网页，但与当前缺失条件直接关联度不足，下方保留原链接供自行查阅。`,
    keyFindings: verification.verifiedCitations.map(
      (c) => `[${c.sourceKindLabel}] ${c.sourceTitle}：${c.quote.slice(0, 88)}`
    ),
    stillUnanswered: closesFollowUp
      ? '公开资料已补齐当前条件，可关闭该追问并保留来源记录。'
      : `公开资料尚未完全说清「${missingCondition.slice(0, 40)}」，仍建议向亲历者追问确认。`,
    verifiedCitations: verification.verifiedCitations,
    closesFollowUp,
    ...(closesFollowUp && topDirect
      ? {
          closedBySourceId: topDirect.sourceId,
          closureReason: `站外公开来源 ${topDirect.sourceId}（${topDirect.sourceTitle}）已直接提供对应条件依据，可关闭该条追问。`,
        }
      : {}),
    droppedUnverifiedCount: verification.droppedUnverifiedCount,
  };
}

export function extractVerifiedQuoteForTest(
  quote: string,
  source: EvidenceSourceItem
) {
  return verifyQuoteInSource(quote, source);
}
