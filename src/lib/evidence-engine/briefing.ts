import type {
  BlindSpotWebLookupResult,
  EvidenceAssessment,
  EvidenceExcerptKind,
  EvidencePayload,
  EvidenceSourceItem,
} from '@/types/domain';

export const EXCERPT_KIND_LABELS: Record<EvidenceExcerptKind, string> = {
  summary_excerpt: '摘要摘录',
  article_excerpt: '文章摘录',
  overview: '直答概述',
  web_snippet: '站外摘录',
  kb_rag_chunk: '知识库切片',
};

const VERDICT_HEADINGS: Record<EvidenceAssessment['verdict'], string> = {
  answered: '现有公开材料已回答（仅限本次检索范围）',
  missing_condition: '有相关材料，但仍缺一个关键适用条件',
  insufficient_evidence: '当前材料不足或与指定条件不直接相关',
};

const RELEVANCE_LABELS: Record<string, string> = {
  direct: '直接依据',
  supporting: '旁证参考',
  background: '背景材料',
  unrelated: '不直接相关',
};

function formatMetaDate(iso?: string | null): string {
  if (!iso) return '未知';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toISOString().slice(0, 10);
}

/**
 * Browser-safe & server-safe Route A Markdown briefing builder.
 * Uses the exact `EvidenceAssessment` and verified `EvidenceSourceItem` list
 * shown on screen, with ZERO legacy "三大盲区 / 前排套话" wording.
 */
export function buildRouteABriefingMarkdown(params: {
  evidence: EvidencePayload;
  assessment: EvidenceAssessment | null;
  sources?: EvidenceSourceItem[];
  webLookup?: BlindSpotWebLookupResult | null;
}): string {
  const { evidence, assessment, webLookup } = params;
  const sources =
    params.sources && params.sources.length > 0
      ? params.sources
      : evidence.sources ?? [];
  const sourceMap = new Map(sources.map((s) => [s.sourceId, s]));

  const target = evidence.target;
  const generatedAt = assessment?.analyzedAt || new Date().toISOString();
  const contextText =
    assessment?.readerContext.rawText ||
    evidence.readerContext?.rawText ||
    '（未填写额外限制条件，按原问题查证）';

  const isPublicSample = Boolean(
    assessment?.isPublicSample ?? evidence.isPublicSample
  );
  const sampleNotice = isPublicSample
    ? '公开资料示例（仅含公开知乎摘录，未包含本轮真人新答复）'
    : '公开检索材料（未包含未采集的当事人后续补充）';

  const verdictLine = assessment
    ? VERDICT_HEADINGS[assessment.verdict]
    : '正在分析公开材料';

  const citationsSection =
    assessment && assessment.citations.length > 0
      ? assessment.citations
          .map((c, idx) => {
            const src = sourceMap.get(c.sourceId);
            const author = src?.authorName ?? '未知';
            const votes =
              src && src.voteUpCount !== null ? `${src.voteUpCount} 赞` : '赞数未知';
            const published = formatMetaDate(src?.publishedAt);
            const provenanceNote = src?.belongsToQuestion
              ? '原问题下内容'
              : '站内/站外相关内容（非本问题下回答）';
            return [
              `### 依据 ${idx + 1}：[${c.sourceKindLabel} · ${EXCERPT_KIND_LABELS[c.excerptKind]}] ${c.sourceTitle}`,
              `- **来源编号**：\`${c.sourceId}\`（${provenanceNote} · ${RELEVANCE_LABELS[c.relevance] || c.relevance}）`,
              `- **元数据**：作者 ${author} ｜ ${votes} ｜ 发布时间 ${published}`,
              `- **原文链接**：${c.sourceUrl}`,
              `- **原文逐字摘录**：`,
              `  > ${c.quote.replace(/\n+/g, ' ')}`,
              `- **系统解读 · 适用条件**：${c.applicabilityCondition}`,
              `- **系统解读 · 与当前处境的关系**：${c.relationToContext}`,
            ].join('\n');
          })
          .join('\n\n')
      : '- 当前检索范围内没有通过逐字核验且直接支撑该条件的引用条目（下方仍保留全部原始公开来源链接）。';

  const conflictSection =
    assessment && assessment.hasConflict && assessment.conflicts.length > 0
      ? `\n\n## 三、来源分歧记录（未强行合并）\n\n${assessment.conflicts
          .map(
            (cf, i) =>
              `${i + 1}. **${cf.summary}**\n   - 观点 A（\`${cf.sideA.sourceId}\`｜条件：${cf.sideA.condition}）：${cf.sideA.claim}\n   - 观点 B（\`${cf.sideB.sourceId}\`｜条件：${cf.sideB.condition}）：${cf.sideB.claim}`
          )
          .join('\n')}`
      : '';

  const followUpSection = assessment?.followUp
    ? [
        `## ${conflictSection ? '四' : '三'}、优先待追问的一个条件`,
        `- **锚定来源**：\`${assessment.followUp.sourceId}\``,
        `- **锚定原句**：`,
        `  > ${assessment.followUp.anchorQuote.replace(/\n+/g, ' ')}`,
        `- **原文尚未交代的条件**：${assessment.followUp.missingCondition}`,
        `- **建议向亲历者追问**：${assessment.followUp.question}`,
        `- **回答后能区分哪两种情况**：${assessment.followUp.distinguishes}`,
      ].join('\n')
    : [
        `## ${conflictSection ? '四' : '三'}、下一步建议`,
        assessment?.verdict === 'answered'
          ? '- 当前检索范围内的公开材料已覆盖该条件，可直接带走本记录，或更改一项条件重新核对。'
          : '- 当前公开材料未提供可直接锚定追问的相关依据，建议调整问题关键词或补充更具体的场景条件后重试。',
      ].join('\n');

  const lookupSection = webLookup
    ? [
        '',
        '### 站外公开资料补查记录',
        `- **检索词**：${webLookup.searchQuery}`,
        `- **检索时间**：${webLookup.fetchedAt}`,
        `- **补查结论**：${webLookup.directSummary}`,
        webLookup.closesFollowUp
          ? `- **追问状态**：已由公开来源 \`${webLookup.closedBySourceId || ''}\` 补齐关闭（${webLookup.closureReason || ''}）`
          : `- **仍待确认**：${webLookup.stillUnanswered}`,
        ...(webLookup.verifiedSources && webLookup.verifiedSources.length > 0
          ? [
              '- **补查来源**：',
              ...webLookup.verifiedSources
                .slice(0, 5)
                .map(
                  (s) =>
                    `  - \`${s.sourceId}\` [${s.host}] [${s.title}](${s.url})（发布时间：${formatMetaDate(s.publishedAt)}）`
                ),
            ]
          : []),
      ].join('\n')
    : '';

  const rawSourcesList =
    sources.length > 0
      ? sources
          .slice(0, 12)
          .map(
            (s) =>
              `- \`${s.sourceId}\` [${s.kindLabel} · ${EXCERPT_KIND_LABELS[s.excerptKind]}] ${s.title} — ${s.url}`
          )
          .join('\n')
      : '- 暂无原始来源记录。';

  return `# 原文查证记录：${target.title}

- **知乎原题**：${target.questionUrl}
- **读者处境 / 限制条件**：${contextText}
- **资料性质**：${sampleNotice}
- **材料采集时间**：${evidence.fetchedAt || '未知'}
- **本次核查时间**：${generatedAt}
- **来源版本**：\`${assessment?.evidenceVersion || evidence.evidenceVersion || 'unknown'}\`

---

## 一、眼前判断

- **判定结果**：${verdictLine}
- **当前说明**：${assessment?.summary || '正在等待公开材料核查完成。'}
- **核查范围声明**：${assessment?.scopeNotice || sampleNotice}

---

## 二、已核验的公开依据（原文与系统解读分离）

${citationsSection}${conflictSection}

---

${followUpSection}${lookupSection}

---

## 附录：本次纳入核查的公开来源清单（共 ${sources.length} 条）

${rawSourcesList}

---
*由「看山破壁｜原文追问与补注工作台」导出 · 仅呈现本次检索范围内可逐字回查的公开原文与辅助解读*
`;
}
