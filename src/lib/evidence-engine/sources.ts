import crypto from 'node:crypto';
import type {
  DataOrigin,
  EvidenceExcerptKind,
  EvidencePayload,
  EvidenceSourceItem,
  EvidenceSourceKind,
  GlobalWebEvidenceItem,
  QuestionTarget,
  SourceFreshness,
  ZhidaBaseline,
  ZhihuAnswerSummary,
  ZhihuSearchGem,
} from '@/types/domain';

const TRACKING_QUERY_PARAMS = new Set([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'spm',
  'from',
  'share_code',
  'write',
]);

const SYSTEM_PLACEHOLDER_PATTERNS = [
  '当前未配置实时知乎凭证',
  '知乎直答接口暂时限流',
  '已切换为本地兜底基线',
];

export const SOURCE_KIND_LABELS: Record<EvidenceSourceKind, string> = {
  answer_summary: '回答摘要',
  column_article: '专栏文章',
  zhida_overview: '直答概述',
  web_source: '站外材料',
  knowledge_rag: '知识库 RAG',
};

export const EXCERPT_KIND_LABELS: Record<EvidenceExcerptKind, string> = {
  summary_excerpt: '摘要摘录',
  article_excerpt: '文章摘录',
  overview: '直答概述',
  web_snippet: '站外摘录',
  kb_rag_chunk: '知识库切片',
};

function shortHash(value: string, length = 10): string {
  return crypto.createHash('sha256').update(value).digest('hex').slice(0, length);
}

export function canonicalizeUrl(rawUrl: string): string {
  const trimmed = (rawUrl ?? '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    for (const key of Array.from(parsed.searchParams.keys())) {
      if (TRACKING_QUERY_PARAMS.has(key.toLowerCase()) || key.toLowerCase().startsWith('utm_')) {
        parsed.searchParams.delete(key);
      }
    }
    parsed.hash = '';
    const pathname = parsed.pathname.replace(/\/+$/, '') || '/';
    parsed.pathname = pathname;
    return parsed.toString();
  } catch {
    return '';
  }
}

export function extractHost(rawUrl: string): string {
  try {
    const parsed = new URL((rawUrl ?? '').trim());
    return parsed.hostname.replace(/^www\./i, '');
  } catch {
    return '';
  }
}

export function isZhihuHost(host: string): boolean {
  const lower = host.toLowerCase();
  return lower === 'zhihu.com' || lower.endsWith('.zhihu.com');
}

export function normalizeParagraphFingerprint(text: string): string {
  return (text ?? '')
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, '')
    .slice(0, 140);
}

export function formatUnixTimestamp(ts?: number | null): string | null {
  if (typeof ts !== 'number' || !Number.isFinite(ts) || ts <= 946684800) {
    return null;
  }
  const ms = ts > 1e12 ? ts : ts * 1000;
  const date = new Date(ms);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function mapOriginToFreshness(origin: DataOrigin): SourceFreshness {
  if (origin === 'live') return 'live';
  if (origin === 'cache') return 'cached';
  return 'archived_sample';
}

export function isSystemPlaceholderText(text: string): boolean {
  const trimmed = (text ?? '').trim();
  if (!trimmed) return true;
  return SYSTEM_PLACEHOLDER_PATTERNS.some((marker) => trimmed.includes(marker));
}

export function computeStableSourceId(
  kind: EvidenceSourceKind,
  identity: {
    tokenOrId?: string;
    canonicalUrl?: string;
    questionId?: string;
    fallbackSeed: string;
  }
): string {
  if (kind === 'answer_summary') {
    const cleanToken = (identity.tokenOrId ?? '').replace(/[^a-zA-Z0-9_-]/g, '');
    if (cleanToken) return `ans_${cleanToken}`;
    const ansMatch = (identity.canonicalUrl ?? '').match(/\/answer\/(\d+)/);
    if (ansMatch) return `ans_${ansMatch[1]}`;
    return `ans_${shortHash(identity.canonicalUrl || identity.fallbackSeed)}`;
  }

  if (kind === 'column_article') {
    const pMatch = (identity.canonicalUrl ?? '').match(/\/p\/(\d+)/);
    if (pMatch) return `col_p_${pMatch[1]}`;
    const ansMatch = (identity.canonicalUrl ?? '').match(/\/answer\/(\d+)/);
    if (ansMatch) return `col_ans_${ansMatch[1]}`;
    return `col_${shortHash(identity.canonicalUrl || identity.fallbackSeed)}`;
  }

  if (kind === 'zhida_overview') {
    const cleanQid = (identity.questionId ?? '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24);
    if (cleanQid) return `zhida_${cleanQid}`;
    return `zhida_${shortHash(identity.fallbackSeed)}`;
  }

  if (kind === 'knowledge_rag') {
    const cleanToken = (identity.tokenOrId ?? '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 16);
    if (cleanToken) return `kb_${cleanToken}`;
    return `kb_${shortHash(identity.canonicalUrl || identity.fallbackSeed)}`;
  }

  return `web_${shortHash(identity.canonicalUrl || identity.fallbackSeed)}`;
}

function doesUrlBelongToQuestion(url: string, questionId: string): boolean {
  if (!url || !questionId || questionId.startsWith('topic:')) return false;
  return url.includes(`/question/${questionId}`);
}

/**
 * Normalize raw Zhihu API / preset payload into a unified, deduplicated,
 * stably-identified EvidenceSourceItem list without conflating source types
 * or fabricating unknown metadata (author/votes/time stay null when absent).
 */
export function normalizeEvidenceSources(params: {
  target: QuestionTarget;
  answers: ZhihuAnswerSummary[];
  gems: ZhihuSearchGem[];
  zhida?: ZhidaBaseline | null;
  fetchedAt: string;
  dataSource: {
    answers: DataOrigin;
    gems: DataOrigin;
    zhida: DataOrigin;
  };
}): {
  sources: EvidenceSourceItem[];
  evidenceVersion: string;
  isPublicSample: boolean;
} {
  const { target, answers, gems, zhida, fetchedAt, dataSource } = params;
  const seenUrls = new Set<string>();
  const seenFingerprints = new Set<string>();
  const sources: EvidenceSourceItem[] = [];

  const registerIfUnique = (item: EvidenceSourceItem): void => {
    const cleanText = item.text.trim();
    if (!cleanText || isSystemPlaceholderText(cleanText)) return;

    const canonical = canonicalizeUrl(item.url);
    const fingerprint = normalizeParagraphFingerprint(cleanText);

    if (canonical && item.kind !== 'zhida_overview' && seenUrls.has(canonical)) {
      return;
    }
    if (fingerprint.length >= 24 && seenFingerprints.has(fingerprint)) {
      return;
    }

    if (canonical && item.kind !== 'zhida_overview') {
      seenUrls.add(canonical);
    }
    if (fingerprint.length >= 24) {
      seenFingerprints.add(fingerprint);
    }

    sources.push({
      ...item,
      url: canonical || item.url,
      text: cleanText,
    });
  };

  // 1. Question-scoped answer summaries (only real answers, never forged from column articles)
  const answersFreshness = mapOriginToFreshness(dataSource.answers);
  const answersIsSample = dataSource.answers === 'preset';
  for (const ans of answers) {
    const text = (ans.summary ?? '').trim();
    if (!text) continue;
    const canonical = canonicalizeUrl(ans.url);
    const sourceId = computeStableSourceId('answer_summary', {
      tokenOrId: ans.contentToken,
      canonicalUrl: canonical,
      fallbackSeed: `${target.questionId}:${text.slice(0, 80)}`,
    });
    const host = extractHost(canonical || ans.url) || 'zhihu.com';

    registerIfUnique({
      sourceId,
      kind: 'answer_summary',
      excerptKind: 'summary_excerpt',
      kindLabel: SOURCE_KIND_LABELS.answer_summary,
      title: target.title,
      url: canonical || ans.url,
      text,
      fetchedAt,
      freshness: answersFreshness,
      isPublicSample: answersIsSample,
      authorName: null,
      authorBadge: null,
      voteUpCount: null,
      commentCount: null,
      publishedAt: null,
      host,
      belongsToQuestion:
        doesUrlBelongToQuestion(canonical || ans.url, target.questionId) ||
        ans.contentType === 'answer',
    });
  }

  // 2. Site search items (column articles or related site discussions — explicitly kept separate from question answers)
  const gemsFreshness = mapOriginToFreshness(dataSource.gems);
  const gemsIsSample = dataSource.gems === 'preset';
  for (const gem of gems) {
    const text = (gem.contentText ?? '').trim();
    if (!text) continue;
    const canonical = canonicalizeUrl(gem.url);
    const host = extractHost(canonical || gem.url) || 'zhihu.com';
    const belongsToQuestion = doesUrlBelongToQuestion(canonical || gem.url, target.questionId);
    const isArticle =
      gem.contentType.toLowerCase() === 'article' ||
      (canonical || gem.url).includes('zhuanlan.zhihu.com') ||
      !belongsToQuestion;
    const kind: EvidenceSourceKind = isArticle ? 'column_article' : 'answer_summary';
    const excerptKind: EvidenceExcerptKind = isArticle ? 'article_excerpt' : 'summary_excerpt';

    const sourceId = computeStableSourceId(kind, {
      tokenOrId: gem.contentId,
      canonicalUrl: canonical,
      fallbackSeed: `${gem.title}:${text.slice(0, 80)}`,
    });

    const cleanAuthor = (gem.authorName ?? '').trim();
    const authorName =
      cleanAuthor && cleanAuthor !== '知乎用户' ? cleanAuthor : null;
    const authorBadge = (gem.authorBadgeText ?? '').trim() || null;
    const voteUpCount =
      typeof gem.voteUpCount === 'number' && Number.isFinite(gem.voteUpCount)
        ? gem.voteUpCount
        : null;
    const commentCount =
      typeof gem.commentCount === 'number' && Number.isFinite(gem.commentCount)
        ? gem.commentCount
        : null;

    registerIfUnique({
      sourceId,
      kind,
      excerptKind,
      kindLabel: SOURCE_KIND_LABELS[kind],
      title: (gem.title ?? '').trim() || target.title,
      url: canonical || gem.url,
      text,
      fetchedAt,
      freshness: gemsFreshness,
      isPublicSample: gemsIsSample,
      authorName,
      authorBadge,
      voteUpCount,
      commentCount,
      publishedAt: formatUnixTimestamp(gem.editTime),
      host,
      belongsToQuestion,
    });
  }

  // 3. Zhida overview (only when real content is present, never system placeholder notices)
  if (zhida && zhida.content && !isSystemPlaceholderText(zhida.content)) {
    const zhidaFreshness = mapOriginToFreshness(dataSource.zhida);
    const sourceId = computeStableSourceId('zhida_overview', {
      questionId: target.questionId,
      fallbackSeed: `${target.title}:${zhida.content.slice(0, 80)}`,
    });
    registerIfUnique({
      sourceId,
      kind: 'zhida_overview',
      excerptKind: 'overview',
      kindLabel: SOURCE_KIND_LABELS.zhida_overview,
      title: `知乎直答关于「${target.title}」的概述`,
      url: canonicalizeUrl(target.questionUrl) || target.questionUrl,
      text: zhida.content.trim(),
      fetchedAt,
      freshness: zhidaFreshness,
      isPublicSample: dataSource.zhida === 'preset',
      authorName: '知乎直答',
      authorBadge: zhida.model || null,
      voteUpCount: null,
      commentCount: null,
      publishedAt: formatUnixTimestamp(zhida.created),
      host: 'zhihu.com',
      belongsToQuestion: true,
    });
  }

  const evidenceVersion = computeEvidenceVersion(sources);
  const isPublicSample =
    sources.length > 0 && sources.every((item) => item.isPublicSample);

  return {
    sources,
    evidenceVersion,
    isPublicSample,
  };
}

export function ensureEvidenceSources(evidence: EvidencePayload): {
  sources: EvidenceSourceItem[];
  evidenceVersion: string;
  isPublicSample: boolean;
} {
  if (Array.isArray(evidence.sources) && evidence.sources.length > 0 && evidence.evidenceVersion) {
    return {
      sources: evidence.sources,
      evidenceVersion: evidence.evidenceVersion,
      isPublicSample:
        typeof evidence.isPublicSample === 'boolean'
          ? evidence.isPublicSample
          : evidence.sources.every((s) => s.isPublicSample),
    };
  }

  return normalizeEvidenceSources({
    target: evidence.target,
    answers: evidence.answers ?? [],
    gems: evidence.gems ?? [],
    zhida: evidence.zhida,
    fetchedAt: evidence.fetchedAt || new Date().toISOString(),
    dataSource: evidence.dataSource ?? {
      answers: 'degraded',
      gems: 'degraded',
      zhida: 'degraded',
    },
  });
}

export function normalizeGlobalWebSources(params: {
  items: GlobalWebEvidenceItem[];
  origin: DataOrigin;
  fetchedAt: string;
}): EvidenceSourceItem[] {
  const { items, origin, fetchedAt } = params;
  const seenUrls = new Set<string>();
  const seenFingerprints = new Set<string>();
  const freshness = mapOriginToFreshness(origin);
  const normalized: EvidenceSourceItem[] = [];

  for (const item of items) {
    const canonical = canonicalizeUrl(item.url);
    const snippet = (item.snippet ?? '').trim();
    const title = (item.title ?? '').trim();
    const text = snippet || title;
    if (!canonical || !text) continue;

    const fingerprint = normalizeParagraphFingerprint(text);
    if (seenUrls.has(canonical)) continue;
    if (fingerprint.length >= 24 && seenFingerprints.has(fingerprint)) continue;

    seenUrls.add(canonical);
    if (fingerprint.length >= 24) {
      seenFingerprints.add(fingerprint);
    }

    const host = item.host || extractHost(canonical);
    const isExternal = item.isExternal ?? !isZhihuHost(host);
    const kind: EvidenceSourceKind = isExternal ? 'web_source' : 'column_article';
    const excerptKind: EvidenceExcerptKind = isExternal
      ? 'web_snippet'
      : 'article_excerpt';

    const sourceId = computeStableSourceId(kind, {
      canonicalUrl: canonical,
      fallbackSeed: `${title}:${text.slice(0, 80)}`,
    });

    normalized.push({
      sourceId,
      kind,
      excerptKind,
      kindLabel: SOURCE_KIND_LABELS[kind],
      title: title || host || '公开网页资料',
      url: canonical,
      text,
      fetchedAt,
      freshness,
      isPublicSample: false,
      authorName: (item.authorName ?? '').trim() || null,
      authorBadge: null,
      voteUpCount: null,
      commentCount: null,
      publishedAt: formatUnixTimestamp(item.editTime),
      host,
      belongsToQuestion: false,
    });
  }

  return normalized;
}

export function computeEvidenceVersion(sources: EvidenceSourceItem[]): string {
  if (sources.length === 0) return 'ev_empty';
  const digestInput = [...sources]
    .map((s) => `${s.sourceId}:${shortHash(s.text, 12)}`)
    .sort()
    .join('|');
  return `ev_${shortHash(digestInput, 16)}`;
}
