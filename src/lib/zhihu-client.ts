import crypto from 'node:crypto';
import {
  getDemandBoard,
  loadPresetsIndex,
  readApiCache,
  readStaleApiCache,
  writeApiCache,
} from '@/lib/cache';
import {
  canonicalizeUrl,
  normalizeEvidenceSources,
  normalizeParagraphFingerprint,
  normalizeReaderContext,
} from '@/lib/evidence-engine';
import type {
  AssessmentServiceStatus,
  DataOrigin,
  EvidencePayload,
  EvidenceSourceItem,
  GlobalWebEvidenceItem,
  KnowledgeBaseSummary,
  KnowledgeSnippet,
  PresetDataset,
  QuestionTarget,
  QuotaItem,
  RadarScanResult,
  ReaderContext,
  RecommendedQuestion,
  ZhidaBaseline,
  ZhihuAnswerSummary,
  ZhihuHotItem,
  ZhihuSearchGem,
} from '@/types/domain';

const ZHIHU_BASE_URL = 'https://developer.zhihu.com';

interface ZhihuEnvelope<T> {
  Code: number;
  Message: string;
  Data?: T;
}

interface RawQuestionRecItem {
  Title: string;
  Url: string;
}

interface RawAnswerItem {
  ContentType: string;
  ContentToken: string;
  Url: string;
  Summary: string;
}

interface RawSearchItem {
  Title: string;
  ContentType: string;
  ContentID: string;
  ContentText: string;
  Url: string;
  CommentCount: number;
  VoteUpCount: number;
  AuthorName: string;
  AuthorAvatar: string;
  AuthorBadgeText?: string;
  EditTime: number;
  AuthorityLevel?: string;
  RankingScore?: number;
}

interface RawZhidaResponse {
  id?: string;
  created?: number;
  model?: string;
  choices?: Array<{
    message?: {
      content?: string;
    };
  }>;
}

function getAccessSecret(): string {
  return process.env.ZHIHU_ACCESS_SECRET?.trim() ?? '';
}

export function isZhihuConfigured(): boolean {
  return getAccessSecret().length > 0;
}

export function isDeepSeekConfigured(): boolean {
  return (process.env.DEEPSEEK_API_KEY?.trim() ?? '').length > 0;
}

export function isOAuthConfigured(): boolean {
  return (
    (process.env.ZHIHU_OAUTH_APP_ID?.trim() ?? '').length > 0 &&
    (process.env.ZHIHU_OAUTH_APP_KEY?.trim() ?? '').length > 0
  );
}

function buildAuthHeaders(oauthToken?: string): Record<string, string> {
  const secret = getAccessSecret();
  if (!secret) {
    throw new Error('ZHIHU_ACCESS_SECRET is not configured');
  }
  const headers: Record<string, string> = {
    Authorization: `Bearer ${secret}`,
    'X-Request-Timestamp': Math.floor(Date.now() / 1000).toString(),
    'Content-Type': 'application/json',
  };
  if (oauthToken) {
    headers['X-OAuth-Token'] = oauthToken;
  }
  return headers;
}

async function zhihuGet<T>(
  apiPath: string,
  params?: Record<string, string | number | undefined>,
  oauthToken?: string
): Promise<T> {
  const url = new URL(`${ZHIHU_BASE_URL}${apiPath}`);
  if (params) {
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== '') {
        url.searchParams.set(key, String(value));
      }
    }
  }

  let lastError: Error | null = null;
  // Retry transient network/timeout/5xx hiccups and brief HTTP 429 QPS bursts (never retry 400/401/403/404)
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const res = await fetch(url.toString(), {
        method: 'GET',
        headers: buildAuthHeaders(oauthToken),
        cache: 'no-store',
        signal: AbortSignal.timeout(18000),
      });

      if (!res.ok) {
        const err = new Error(`Zhihu HTTP ${res.status} on ${apiPath}`);
        if (res.status === 429 && attempt < 2) {
          lastError = err;
          await new Promise((r) => setTimeout(r, 950 * (attempt + 1)));
          continue;
        }
        if (res.status >= 500 && attempt === 0) {
          lastError = err;
          await new Promise((r) => setTimeout(r, 600));
          continue;
        }
        throw err;
      }

      const json = (await res.json()) as ZhihuEnvelope<T>;
      if (typeof json.Code === 'number' && json.Code !== 0) {
        const isQpsCode =
          /rate|limit|qps|too many|频繁|限流/i.test(json.Message ?? '') && attempt < 2;
        if (isQpsCode) {
          lastError = new Error(`Zhihu API rate-limit ${json.Code} on ${apiPath}: ${json.Message}`);
          await new Promise((r) => setTimeout(r, 950 * (attempt + 1)));
          continue;
        }
        throw new Error(`Zhihu API error ${json.Code} on ${apiPath}: ${json.Message}`);
      }
      if (!json.Data) {
        throw new Error(`Zhihu API missing Data on ${apiPath}`);
      }
      return json.Data;
    } catch (err) {
      const e = err instanceof Error ? err : new Error(String(err));
      const isNonRetryable =
        (e.message.startsWith('Zhihu HTTP 4') && !e.message.startsWith('Zhihu HTTP 429')) ||
        e.message.startsWith('Zhihu API error') ||
        e.message.includes('not configured');
      if (isNonRetryable || attempt >= 2) {
        throw e;
      }
      lastError = e;
      await new Promise((r) => setTimeout(r, 700));
    }
  }

  throw lastError ?? new Error(`Zhihu request failed on ${apiPath}`);
}

async function zhihuPostZhida(query: string): Promise<ZhidaBaseline> {
  const url = `${ZHIHU_BASE_URL}/v1/chat/completions`;
  const res = await fetch(url, {
    method: 'POST',
    headers: buildAuthHeaders(),
    body: JSON.stringify({
      model: 'zhida-fast-1p5',
      stream: false,
      messages: [{ role: 'user', content: query }],
    }),
    cache: 'no-store',
    signal: AbortSignal.timeout(25000),
  });

  if (!res.ok) {
    throw new Error(`Zhida HTTP ${res.status}`);
  }

  const json = (await res.json()) as RawZhidaResponse;
  const content = json.choices?.[0]?.message?.content?.trim() ?? '';
  if (!content) {
    throw new Error('Zhida returned empty content');
  }
  return {
    model: json.model ?? 'zhida-fast-1p5',
    content,
    created: json.created ?? Math.floor(Date.now() / 1000),
  };
}

export function extractQuestionId(urlOrId: string): string {
  const match = urlOrId.match(/question\/(\d+)/);
  if (match) return match[1];
  const digits = urlOrId.match(/^\d{6,}$/);
  return digits ? digits[0] : '';
}

export function normalizeQuestionUrl(url: string): string {
  const qid = extractQuestionId(url);
  if (qid) {
    return `https://www.zhihu.com/question/${qid}`;
  }
  return url.split('?')[0];
}

export function stripHtmlSnippet(raw: string): string {
  return (raw ?? '')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseSafeExternalUrl(rawUrl: string): {
  safeUrl: string;
  host: string;
  isExternal: boolean;
} {
  try {
    const parsed = new URL((rawUrl ?? '').trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { safeUrl: '', host: '', isExternal: false };
    }
    const host = parsed.hostname.replace(/^www\./i, '');
    const lowerHost = host.toLowerCase();
    const isZhihuHost =
      lowerHost === 'zhihu.com' || lowerHost.endsWith('.zhihu.com');
    return {
      safeUrl: parsed.toString(),
      host,
      isExternal: !isZhihuHost,
    };
  } catch {
    return { safeUrl: '', host: '', isExternal: false };
  }
}

export class NoZhihuResultsError extends Error {
  query: string;
  suggestions: string[];

  constructor(query: string) {
    super(
      `检索成功，但在知乎站内暂未找到与「${query}」相关的公开讨论，请换用更具体的核心词（2~4 个词）或直接粘贴知乎问题链接。`
    );
    this.name = 'NoZhihuResultsError';
    this.query = query;
    this.suggestions = [
      '删去修饰语，保留 2~4 个核心名词（如「深圳租房」「机械键盘轴体」）',
      '直接从知乎复制一条具体问题的 URL 粘贴到输入框',
    ];
  }
}

export class ZhihuServiceUnavailableError extends Error {
  query: string;
  reason: 'unconfigured' | 'upstream_error';
  suggestions: string[];

  constructor(query: string, reason: 'unconfigured' | 'upstream_error') {
    super(
      reason === 'unconfigured'
        ? `当前环境未配置在线知乎检索凭证，暂时无法实时检索「${query}」。你可以先体验包内 3 套公开资料示例，或在 .env.local 配置 ZHIHU_ACCESS_SECRET 后重试。`
        : `知乎在线检索服务暂时不可用或限流，暂时无法实时拉取「${query}」。请稍后重试，或先查看已缓存/公开资料示例。`
    );
    this.name = 'ZhihuServiceUnavailableError';
    this.query = query;
    this.reason = reason;
    this.suggestions =
      reason === 'unconfigured'
        ? [
            '点击首页内置的公开资料示例（AI Agent 框架 / AI 硬件 / 临床科研）完整体验查证与换条件对比',
            '如需搜索任意在线新题，请在 .env.local 中配置 ZHIHU_ACCESS_SECRET',
          ]
        : ['稍后重试，或先查看包内公开资料示例'];
  }
}

function findMatchingPreset(input: string): PresetDataset | undefined {
  const presets = loadPresetsIndex().presets;
  const trimmed = input.trim();
  if (!trimmed) return undefined;

  const qid = extractQuestionId(trimmed);
  if (qid) {
    const byId = presets.find((p) => p.target.questionId === qid || p.id === qid);
    if (byId) return byId;
  }

  const lower = trimmed.toLowerCase();
  const byExactIdOrTag = presets.find(
    (p) =>
      p.id.toLowerCase() === lower || p.topicTag.toLowerCase() === lower
  );
  if (byExactIdOrTag) return byExactIdOrTag;

  if (lower.length < 12) {
    return undefined;
  }

  return presets.find((p) => p.target.title.toLowerCase().includes(lower));
}

/**
 * Fetch live quota from Zhihu Open Platform (does not consume quota).
 */
export async function fetchQuota(bypassCache = false): Promise<{
  quotas: QuotaItem[];
  source: DataOrigin;
}> {
  const cacheKey = 'quota:all';
  const cached = readApiCache<QuotaItem[]>('quota', cacheKey, bypassCache);
  if (cached) {
    return { quotas: cached, source: 'cache' };
  }

  if (!isZhihuConfigured()) {
    return { quotas: buildFallbackQuota(), source: 'degraded' };
  }

  try {
    const items = await zhihuGet<QuotaItem[]>('/api/v1/quota');
    writeApiCache('quota', cacheKey, items, 60);
    return { quotas: items, source: 'live' };
  } catch {
    const stale = readApiCache<QuotaItem[]>('quota', cacheKey, false);
    if (stale) {
      return { quotas: stale, source: 'cache' };
    }
    return { quotas: buildFallbackQuota(), source: 'degraded' };
  }
}

function buildFallbackQuota(): QuotaItem[] {
  return [
    { APIID: 'question_discovery', APIName: '问题发现', TotalQuota: 100, TotalUsed: 0, RemainingQuota: 100 },
    { APIID: 'zhida_openai', APIName: '直答', TotalQuota: 100, TotalUsed: 0, RemainingQuota: 100 },
    { APIID: 'hot_list', APIName: '知乎热榜', TotalQuota: 100, TotalUsed: 0, RemainingQuota: 100 },
    { APIID: 'zhihu_search', APIName: '知乎搜索', TotalQuota: 5000, TotalUsed: 0, RemainingQuota: 5000 },
    { APIID: 'global_search', APIName: '全网搜索', TotalQuota: 5000, TotalUsed: 0, RemainingQuota: 5000 },
    { APIID: 'knowledge', APIName: '知识库', TotalQuota: 500, TotalUsed: 0, RemainingQuota: 500 },
    { APIID: 'user_data', APIName: '知乎用户数据', TotalQuota: 10000, TotalUsed: 0, RemainingQuota: 10000 },
  ];
}

async function cachedQuestionRecommend(
  query?: string,
  count = 5
): Promise<{ items: RawQuestionRecItem[]; source: DataOrigin }> {
  const cacheKey = `qrec:${query ? query.trim() : '__persona__'}:${count}`;
  const cached = readApiCache<RawQuestionRecItem[]>('question_recommend', cacheKey);
  if (cached) {
    return { items: cached, source: 'cache' };
  }
  if (!isZhihuConfigured()) {
    return { items: [], source: 'degraded' };
  }
  try {
    const data = await zhihuGet<{ Items?: RawQuestionRecItem[] }>(
      '/api/v1/user/question_recommendations',
      {
        Query: query?.trim() || undefined,
        Count: count,
      }
    );
    const items = data.Items ?? [];
    writeApiCache('question_recommend', cacheKey, items, 86400);
    return { items, source: 'live' };
  } catch {
    return { items: [], source: 'degraded' };
  }
}

async function cachedZhihuSearch(
  query: string,
  count = 10
): Promise<{ items: RawSearchItem[]; source: DataOrigin }> {
  const clean = query.trim();
  const cacheKey = `zsearch:${clean}:${count}`;
  const cached = readApiCache<RawSearchItem[]>('zhihu_search', cacheKey);
  if (cached) {
    return { items: cached, source: 'cache' };
  }
  if (!isZhihuConfigured()) {
    return { items: [], source: 'degraded' };
  }
  try {
    const data = await zhihuGet<{ Items?: RawSearchItem[] }>(
      '/api/v1/content/zhihu_search',
      { Query: clean, Count: Math.min(10, Math.max(1, count)) }
    );
    const items = data.Items ?? [];
    writeApiCache('zhihu_search', cacheKey, items, 86400);
    return { items, source: 'live' };
  } catch {
    return { items: [], source: 'degraded' };
  }
}

interface RawHotListItem {
  Title?: string;
  Url?: string;
  ThumbnailUrl?: string;
  Summary?: string;
}

/**
 * Fetch live Zhihu Hot List (100 calls/day quota -> strictly cached for 3600s with stale fallback).
 */
export async function fetchZhihuHotList(
  limit = 12,
  bypassCache = false
): Promise<{ items: ZhihuHotItem[]; source: DataOrigin }> {
  const clamped = Math.min(30, Math.max(1, Math.round(limit)));
  const cacheKey = `hot_list:top${clamped}`;
  const cached = readApiCache<ZhihuHotItem[]>('hot_list', cacheKey, bypassCache);
  if (cached) {
    return { items: cached, source: 'cache' };
  }

  if (!isZhihuConfigured()) {
    const stale = readStaleApiCache<ZhihuHotItem[]>('hot_list', cacheKey);
    if (stale && stale.length > 0) {
      return { items: stale, source: 'cache' };
    }
    return { items: [], source: 'degraded' };
  }

  try {
    const data = await zhihuGet<{ Total?: number; Items?: RawHotListItem[] }>(
      '/api/v1/content/hot_list',
      { Limit: clamped }
    );
    const mapped: ZhihuHotItem[] = [];
    for (const raw of data.Items ?? []) {
      const title = stripHtmlSnippet(raw.Title ?? '');
      const { safeUrl } = parseSafeExternalUrl(raw.Url ?? '');
      if (!title || !safeUrl) continue;
      const safeThumb = raw.ThumbnailUrl
        ? parseSafeExternalUrl(raw.ThumbnailUrl).safeUrl
        : '';
      mapped.push({
        rank: mapped.length + 1,
        title,
        url: safeUrl,
        questionId: extractQuestionId(safeUrl),
        contentType: safeUrl.includes('/question/') ? 'question' : 'article',
        summary: stripHtmlSnippet(raw.Summary ?? ''),
        ...(safeThumb ? { thumbnailUrl: safeThumb } : {}),
      });
    }

    writeApiCache('hot_list', cacheKey, mapped, 3600);
    return { items: mapped, source: 'live' };
  } catch {
    const stale = readStaleApiCache<ZhihuHotItem[]>('hot_list', cacheKey);
    if (stale && stale.length > 0) {
      return { items: stale, source: 'cache' };
    }
    return { items: [], source: 'degraded' };
  }
}

interface CachedGlobalSearchPayload {
  items: GlobalWebEvidenceItem[];
  searchDbUsed: 'realtime' | 'all';
}

/**
 * Search the live web via Zhihu Global Search API (5,000 calls/day quota, cached 6h).
 * Note: Filter host=="zhihu.com" is not supported by the API and must not be sent.
 */
export async function fetchGlobalWebSearch(
  query: string,
  options?: { count?: number; preferRealtime?: boolean; bypassCache?: boolean }
): Promise<{
  items: GlobalWebEvidenceItem[];
  searchDbUsed: 'realtime' | 'all' | 'fallback';
  source: DataOrigin;
}> {
  const clean = query.trim().slice(0, 80).trim();
  if (!clean) {
    return { items: [], searchDbUsed: 'fallback', source: 'degraded' };
  }

  const count = Math.min(20, Math.max(1, Math.round(options?.count ?? 8)));
  const preferRealtime = options?.preferRealtime ?? true;
  const bypass = Boolean(options?.bypassCache);
  const cacheKey = `gsearch_v3:${preferRealtime ? 'rt' : 'all'}:${clean}:${count}`;

  const cached = readApiCache<CachedGlobalSearchPayload>(
    'global_search',
    cacheKey,
    bypass
  );
  if (cached) {
    return {
      items: cached.items,
      searchDbUsed: cached.searchDbUsed,
      source: 'cache',
    };
  }

  if (!isZhihuConfigured()) {
    const stale = readStaleApiCache<CachedGlobalSearchPayload>(
      'global_search',
      cacheKey
    );
    if (stale) {
      return {
        items: stale.items,
        searchDbUsed: stale.searchDbUsed,
        source: 'cache',
      };
    }
    return { items: [], searchDbUsed: 'fallback', source: 'degraded' };
  }

  try {
    const initialDb: 'realtime' | 'all' = preferRealtime ? 'realtime' : 'all';
    const primaryRes = await zhihuGet<{ Items?: RawSearchItem[] }>(
      '/api/v1/content/global_search',
      {
        Query: clean,
        Count: count,
        SearchDB: initialDb,
      }
    );

    let combinedRaw = [...(primaryRes.Items ?? [])];
    let searchDbUsed: 'realtime' | 'all' = initialDb;

    if (preferRealtime && combinedRaw.length < 3) {
      const secondaryRes = await zhihuGet<{ Items?: RawSearchItem[] }>(
        '/api/v1/content/global_search',
        {
          Query: clean,
          Count: count,
          SearchDB: 'all',
        }
      ).catch(() => ({ Items: [] as RawSearchItem[] }));
      if ((secondaryRes.Items ?? []).length > 0) {
        combinedRaw = [...combinedRaw, ...(secondaryRes.Items ?? [])];
        searchDbUsed = 'all';
      }
    }

    const deduped = new Map<string, GlobalWebEvidenceItem>();
    for (const raw of combinedRaw) {
      const { safeUrl, host, isExternal } = parseSafeExternalUrl(raw.Url ?? '');
      if (!safeUrl) continue;
      const dedupKey = raw.ContentID || safeUrl.split('?')[0];
      if (deduped.has(dedupKey)) continue;

      const title = stripHtmlSnippet(raw.Title ?? '') || host || '全网结果';
      const snippet = stripHtmlSnippet(raw.ContentText ?? '').slice(0, 800);
      deduped.set(dedupKey, {
        title,
        url: safeUrl,
        host,
        snippet,
        authorName: stripHtmlSnippet(raw.AuthorName ?? '') || undefined,
        editTime: typeof raw.EditTime === 'number' && raw.EditTime > 0 ? raw.EditTime : undefined,
        authorityLevel: raw.AuthorityLevel || undefined,
        isExternal,
      });
    }

    // Preserve native API relevance ranking across both external web pages and realtime Zhihu posts
    const sorted = Array.from(deduped.values());

    writeApiCache(
      'global_search',
      cacheKey,
      { items: sorted, searchDbUsed },
      21600
    );
    return { items: sorted, searchDbUsed, source: 'live' };
  } catch {
    const stale = readStaleApiCache<CachedGlobalSearchPayload>(
      'global_search',
      cacheKey
    );
    if (stale) {
      return {
        items: stale.items,
        searchDbUsed: stale.searchDbUsed,
        source: 'cache',
      };
    }
    return { items: [], searchDbUsed: 'fallback', source: 'degraded' };
  }
}

const BROAD_ASCII_TOKENS = new Set([
  'ai',
  'it',
  'ui',
  'ux',
  'qa',
  'pm',
  'hr',
  'ok',
  'vs',
  'app',
  'web',
  '2024',
  '2025',
  '2026',
  '2027',
]);

function normalizeAsciiToken(token: string): string {
  const lower = token.toLowerCase();
  if (lower.length > 3 && lower.endsWith('s') && !lower.endsWith('ss')) {
    return lower.slice(0, -1);
  }
  return lower;
}

function extractCoreChineseBigrams(text: string): string[] {
  const cleaned = text
    .toLowerCase()
    .replace(/[？?！!。，,：:「」【】()（）《》"'`·\-_/\\.;:!?a-z0-9]/gi, ' ')
    .replace(
      /(有没有|请问一下|请问|有人|调研过|各大公司|怎么选|怎么|如何|为什么|哪些|什么|吗|呢|的|到底|是不是|一种|求推荐|推荐一下|推荐|怎样|值得吗|值得|好不好|区别|求|能做的|能做|能用|很厉害的|很厉害|厉害的|厉害|特别|非常|比较|好用的|好用|实用的|实用|现成的|现成|大家|觉得|真的|现在|已经|很多|竟然|还要|一个|这个|那个|可以|避坑|指南)/g,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();

  const runs = cleaned.match(/[\u4e00-\u9fa5]{2,}/g) ?? [];
  const bigrams = new Set<string>();
  for (const run of runs) {
    if (run.length <= 4) bigrams.add(run);
    for (let i = 0; i <= run.length - 2; i += 1) {
      bigrams.add(run.slice(i, i + 2));
    }
  }
  return Array.from(bigrams);
}

/**
 * Strict topic-alignment guard: prevents loose Zhihu recommendation/search hits
 * (e.g. "AI写作下岗" when user asked "有没有AI能做的很厉害的Skill") from hijacking
 * the user's question into an unrelated Zhihu question thread.
 */
export function doesCandidateTitleMatchQuery(
  query: string,
  candidateTitle: string
): boolean {
  const qLower = (query ?? '').trim().toLowerCase();
  const tLower = (candidateTitle ?? '').trim().toLowerCase();
  if (!qLower || !tLower) return false;
  if (tLower.includes(qLower) || qLower.includes(tLower)) return true;

  const qAscii = (qLower.match(/[a-z0-9]{2,}/g) ?? []).map(normalizeAsciiToken);
  const tAsciiSet = new Set(
    (tLower.match(/[a-z0-9]{2,}/g) ?? []).map(normalizeAsciiToken)
  );
  const specificAscii = Array.from(
    new Set(qAscii.filter((t) => !BROAD_ASCII_TOKENS.has(t)))
  );

  // Rule 1: If the user typed specific English/tech terms (e.g. "skill", "mcp", "raid5"),
  // the candidate question title MUST contain at least one standalone matching token
  // (prevents "skill" from falsely matching unrelated compound names like "Prompt2Skill").
  if (specificAscii.length > 0) {
    const matchedSpecific = specificAscii.filter((tok) => tAsciiSet.has(tok));
    if (matchedSpecific.length === 0) {
      return false;
    }
  }

  const qBigrams = extractCoreChineseBigrams(query);
  if (qBigrams.length === 0) {
    return specificAscii.length > 0;
  }

  const matchedBigrams = qBigrams.filter((bg) => tLower.includes(bg));
  if (specificAscii.length > 0) {
    // Specific English token already matched; accept if either Chinese topic overlaps or query was mostly English
    return matchedBigrams.length >= 1 || qBigrams.length <= 2;
  }

  const requiredHits = qBigrams.length <= 2 ? qBigrams.length : Math.max(2, Math.ceil(qBigrams.length * 0.4));
  return matchedBigrams.length >= requiredHits;
}

function scoreCandidateTitleOverlap(query: string, candidateTitle: string): number {
  if (!doesCandidateTitleMatchQuery(query, candidateTitle)) return -1;
  const qLower = query.toLowerCase();
  const tLower = candidateTitle.toLowerCase();
  let score = 0;
  const qAscii = (qLower.match(/[a-z0-9]{2,}/g) ?? []).map(normalizeAsciiToken);
  for (const tok of new Set(qAscii)) {
    if (tLower.includes(tok)) {
      score += BROAD_ASCII_TOKENS.has(tok) ? 2 : 8;
    }
  }
  for (const bg of extractCoreChineseBigrams(query)) {
    if (tLower.includes(bg)) score += 3;
  }
  return score;
}

/**
 * Normalize a Zhihu URL (stripping /answer/xxx) or resolve a keyword into a standard QuestionTarget.
 * For free-text topics, prefers zhihu_search (5,000/day) with strict topic-match verification
 * before ever binding to a /question/ thread; if no question strictly matches, stays in
 * topic_aggregate mode preserving the user's exact original question.
 */
export async function resolveQuestionTarget(
  rawInput: string,
  hintTitle?: string
): Promise<QuestionTarget> {
  const input = rawInput.trim();
  const preset = findMatchingPreset(input);
  if (preset) {
    return {
      ...preset.target,
      originalInput: input,
      resolvedVia: 'preset',
      presetId: preset.id,
    };
  }

  const qid = extractQuestionId(input);
  if (qid) {
    const cleanUrl = `https://www.zhihu.com/question/${qid}`;
    let title = hintTitle?.trim() ?? '';

    if (!title) {
      // 1. Check cached Zhihu Hot List first (zero extra API quota) for exact questionId match
      for (const hotKey of ['hot_list:top12', 'hot_list:top20', 'hot_list:top30']) {
        const cachedHot =
          readApiCache<ZhihuHotItem[]>('hot_list', hotKey) ??
          readStaleApiCache<ZhihuHotItem[]>('hot_list', hotKey);
        const hotHit = cachedHot?.find(
          (h) => h.questionId === qid || h.url.includes(`/question/${qid}`)
        );
        if (hotHit?.title) {
          title = hotHit.title.trim();
          break;
        }
      }
    }

    if (!title) {
      // 2. STRICT match only: NEVER bind an unrelated search result (like an 18-digit ID-card question)
      // when zhihu_search hasn't indexed a brand-new Hot List question ID yet!
      const searchRes = await cachedZhihuSearch(qid, 5);
      const matched = searchRes.items.find(
        (item) =>
          extractQuestionId(item.Url) === qid ||
          item.Url.includes(`/question/${qid}`)
      );
      if (matched?.Title) {
        title = matched.Title.replace(/\s*-\s*知乎$/, '').trim();
      }
    }

    if (!title && isZhihuConfigured()) {
      // 3. Fallback to global_search by exact question URL, again requiring strict URL/qid match
      const globalRes = await fetchGlobalWebSearch(cleanUrl, {
        count: 3,
        preferRealtime: true,
      }).catch(() => ({
        items: [] as GlobalWebEvidenceItem[],
        searchDbUsed: 'fallback' as const,
        source: 'degraded' as const,
      }));
      const matchedGlobal = globalRes.items.find(
        (item) =>
          extractQuestionId(item.url) === qid ||
          item.url.includes(`/question/${qid}`)
      );
      if (matchedGlobal?.title) {
        title = matchedGlobal.title.replace(/\s*-\s*知乎$/, '').trim();
      }
    }

    return {
      questionId: qid,
      questionUrl: cleanUrl,
      title: title || `知乎问题 #${qid}`,
      originalInput: input,
      resolvedVia: 'url',
    };
  }

  // Non-question URL (e.g. zhuanlan article from Zhihu Hot List) or keyword mode
  const isNonQuestionUrl = /^https?:\/\//i.test(input);
  const lookupQuery =
    isNonQuestionUrl && hintTitle?.trim() ? hintTitle.trim() : input;
  const cleanSearchQuery = extractCoreSearchQuery(lookupQuery);

  // 1. Search Zhihu directly via zhihu_search (5,000/day, actual full-text search)
  const primarySearch = await cachedZhihuSearch(cleanSearchQuery, 10);
  let searchItems = [...primarySearch.items];
  let searchSource = primarySearch.source;

  if (searchItems.length < 3 && cleanSearchQuery !== lookupQuery) {
    const rawSearch = await cachedZhihuSearch(lookupQuery, 8);
    if (rawSearch.items.length > 0) {
      searchItems = [...searchItems, ...rawSearch.items];
    }
    if (rawSearch.source !== 'degraded') {
      searchSource = rawSearch.source;
    }
  }

  // Only bind to a /question/ URL if its title strictly matches the user's topic!
  const matchingSearchQuestions = searchItems
    .filter((i) => i.Url.includes('/question/'))
    .map((item) => {
      const cleanTitle = item.Title.replace(/\s*-\s*知乎$/, '').trim();
      return {
        item,
        cleanTitle,
        overlapScore: scoreCandidateTitleOverlap(lookupQuery, cleanTitle),
      };
    })
    .filter((x) => x.overlapScore >= 0)
    .sort((a, b) => b.overlapScore - a.overlapScore);

  if (matchingSearchQuestions.length > 0) {
    const best = matchingSearchQuestions[0];
    const sqid = extractQuestionId(best.item.Url);
    if (sqid) {
      return {
        questionId: sqid,
        questionUrl: normalizeQuestionUrl(best.item.Url),
        title: best.cleanTitle || hintTitle?.trim() || lookupQuery,
        originalInput: input,
        resolvedVia: 'search',
      };
    }
  }

  // 2. Check question_recommendations ONLY with strict topic-alignment verification (NEVER hijack off-topic!)
  let recSource: DataOrigin = 'degraded';
  if (searchItems.length === 0) {
    const rec = await cachedQuestionRecommend(cleanSearchQuery, 5);
    recSource = rec.source;
    const bestRec = rec.items
      .map((item) => ({
        item,
        overlapScore: scoreCandidateTitleOverlap(lookupQuery, item.Title),
      }))
      .filter((x) => x.overlapScore >= 0)
      .sort((a, b) => b.overlapScore - a.overlapScore)[0];

    if (bestRec) {
      const recQid = extractQuestionId(bestRec.item.Url);
      if (recQid) {
        return {
          questionId: recQid,
          questionUrl: normalizeQuestionUrl(bestRec.item.Url),
          title: bestRec.item.Title,
          originalInput: input,
          resolvedVia: 'recommend',
        };
      }
    }
  }

  // 3. Topic aggregate mode: preserve the user's EXACT original question instead of hijacking to an unrelated thread!
  let hasRealtimeGlobalHits = false;
  if (searchItems.length === 0 && isZhihuConfigured()) {
    const rtCheck = await fetchGlobalWebSearch(lookupQuery, {
      count: 4,
      preferRealtime: true,
    }).catch(() => ({ items: [], searchDbUsed: 'fallback' as const, source: 'degraded' as const }));
    hasRealtimeGlobalHits = rtCheck.items.length > 0;
  }

  if (
    searchItems.length > 0 ||
    hasRealtimeGlobalHits ||
    (isNonQuestionUrl && Boolean(hintTitle?.trim()))
  ) {
    const topicSeed = isNonQuestionUrl ? `${input}|${lookupQuery}` : lookupQuery;
    const topicHash = crypto
      .createHash('sha256')
      .update(topicSeed)
      .digest('hex')
      .slice(0, 10);
    return {
      questionId: `topic:${topicHash}`,
      questionUrl: isNonQuestionUrl
        ? input
        : `https://www.zhihu.com/search?type=content&q=${encodeURIComponent(cleanSearchQuery)}`,
      title: hintTitle?.trim() || lookupQuery,
      originalInput: input,
      resolvedVia: 'topic_aggregate',
    };
  }

  // Distinguish "upstream service unconfigured/unavailable" from "live search succeeded with 0 matches"
  if (recSource === 'degraded' && searchSource === 'degraded') {
    throw new ZhihuServiceUnavailableError(
      lookupQuery,
      isZhihuConfigured() ? 'upstream_error' : 'unconfigured'
    );
  }

  // Never silently swap to an unrelated preset when Zhihu returns 0 items
  throw new NoZhihuResultsError(lookupQuery);
}

/**
 * Stage 1 Radar scan: persona / topic / preset / demand board + live hot list.
 */
export async function scanInsiderRadar(params: {
  mode: 'persona' | 'topic' | 'preset' | 'board';
  query?: string;
  presetId?: string;
  oauthToken?: string;
}): Promise<RadarScanResult> {
  const presetsIndex = loadPresetsIndex();
  const demandBoard = getDemandBoard();
  const hotPromise = fetchZhihuHotList(12);

  if (params.mode === 'board') {
    const hotRes = await hotPromise;
    return {
      mode: 'board',
      userSummary: {
        followeeCount: 1,
        favoriteCount: 0,
        contentCount: 1,
        inferredDomains: ['AI Agent 工程', '跨境硬件出海', '临床科研实操'],
        authMode: params.oauthToken ? 'oauth' : 'access_secret',
      },
      recommendedQuestions: presetsIndex.presets.map((p) => ({
        title: p.target.title,
        url: p.target.questionUrl,
        questionId: p.target.questionId,
        source: 'preset',
        reason: `预设真题 · ${p.topicTag}`,
      })),
      demandBoard,
      hotList: hotRes.items,
      hotListSource: hotRes.source,
      insiderProfiles: presetsIndex.insiderProfiles,
      source: 'preset',
    };
  }

  if (params.mode === 'preset' && params.presetId) {
    const hotRes = await hotPromise;
    const profile = presetsIndex.insiderProfiles.find((p) => p.id === params.presetId);
    const matchingPresets = presetsIndex.presets.filter(
      (p) => !profile || p.target.questionId === profile.presetQuestionId || p.id === params.presetId
    );
    const recList = (matchingPresets.length > 0 ? matchingPresets : presetsIndex.presets).map((p) => ({
      title: p.target.title,
      url: p.target.questionUrl,
      questionId: p.target.questionId,
      source: 'preset' as const,
      reason: profile ? `匹配行家「${profile.name}」的隐性盲区` : `预设真题 · ${p.topicTag}`,
    }));

    return {
      mode: 'preset',
      userSummary: {
        followeeCount: 12,
        favoriteCount: 8,
        contentCount: 5,
        inferredDomains: profile?.tags ?? ['AI Agent', '工程实战'],
        authMode: 'preset_demo',
      },
      recommendedQuestions: recList,
      demandBoard,
      hotList: hotRes.items,
      hotListSource: hotRes.source,
      insiderProfiles: presetsIndex.insiderProfiles,
      source: 'preset',
    };
  }

  if (params.mode === 'topic' && params.query?.trim()) {
    const [rec, hotRes] = await Promise.all([
      cachedQuestionRecommend(params.query.trim(), 5),
      hotPromise,
    ]);
    const recommendedQuestions: RecommendedQuestion[] = rec.items.map((item) => ({
      title: item.Title,
      url: normalizeQuestionUrl(item.Url),
      questionId: extractQuestionId(item.Url) || item.Url,
      source: 'topic',
      reason: `知乎站内「${params.query?.trim()}」高频母问题`,
    }));

    return {
      mode: 'topic',
      userSummary: {
        followeeCount: 0,
        favoriteCount: 0,
        contentCount: 0,
        inferredDomains: [params.query.trim()],
        authMode: params.oauthToken ? 'oauth' : 'access_secret',
      },
      recommendedQuestions,
      demandBoard,
      hotList: hotRes.items,
      hotListSource: hotRes.source,
      insiderProfiles: presetsIndex.insiderProfiles,
      source: rec.source,
    };
  }

  // Persona scan: ONLY query personal /api/v1/user/* endpoints when caller presents a verified OAuth token.
  // Anonymous callers MUST NEVER read the project owner's private followees, collections, or contents!
  let userStats: {
    followeeCount: number;
    favoriteCount: number;
    contentCount: number;
    domains: string[];
  } | null = null;
  let userSource: DataOrigin = 'degraded';

  if (params.oauthToken) {
    const oauthHash = crypto
      .createHash('sha256')
      .update(params.oauthToken)
      .digest('hex')
      .slice(0, 12);
    const cacheKey = `persona:oauth:${oauthHash}`;
    const cachedUser = readApiCache<{
      followeeCount: number;
      favoriteCount: number;
      contentCount: number;
      domains: string[];
    }>('user_persona', cacheKey);

    userStats = cachedUser;
    userSource = cachedUser ? 'cache' : 'degraded';

    if (!userStats) {
      const [followeesRes, favsRes, contentsRes] = await Promise.allSettled([
        zhihuGet<{ Items?: Array<{ Fullname: string; Headline?: string }> }>(
          '/api/v1/user/followees',
          { Limit: 10 },
          params.oauthToken
        ),
        zhihuGet<{ Items?: Array<{ Title?: string }> }>(
          '/api/v1/user/collections',
          { Limit: 10 },
          params.oauthToken
        ),
        zhihuGet<{ Items?: Array<{ Title?: string }> }>(
          '/api/v1/user/contents',
          { ContentType: 'all', Limit: 10 },
          params.oauthToken
        ),
      ]);

      const followees =
        followeesRes.status === 'fulfilled' ? followeesRes.value.Items ?? [] : [];
      const favs = favsRes.status === 'fulfilled' ? favsRes.value.Items ?? [] : [];
      const contents =
        contentsRes.status === 'fulfilled' ? contentsRes.value.Items ?? [] : [];

      const inferred = [
        ...followees.map((f) => f.Headline || f.Fullname).filter(Boolean),
        ...contents.map((c) => c.Title || '').filter(Boolean),
      ]
        .slice(0, 4)
        .map((s) => s.slice(0, 18));

      userStats = {
        followeeCount: followees.length,
        favoriteCount: favs.length,
        contentCount: contents.length,
        domains: inferred.length > 0 ? inferred : ['计算机与工程', '实战经验'],
      };
      writeApiCache('user_persona', cacheKey, userStats, 3600);
      userSource = 'live';
    }
  }

  const [personaRec, hotRes] = await Promise.all([
    cachedQuestionRecommend(undefined, 5),
    hotPromise,
  ]);
  const recommendedQuestions: RecommendedQuestion[] =
    personaRec.items.length > 0
      ? personaRec.items.map((item) => ({
          title: item.Title,
          url: normalizeQuestionUrl(item.Url),
          questionId: extractQuestionId(item.Url) || item.Url,
          source: 'persona',
          reason: '基于知乎隐性浏览与关注画像推荐',
        }))
      : presetsIndex.presets.map((p) => ({
          title: p.target.title,
          url: p.target.questionUrl,
          questionId: p.target.questionId,
          source: 'preset',
          reason: '预设真题兜底推荐',
        }));

  return {
    mode: 'persona',
    userSummary: {
      followeeCount: userStats?.followeeCount ?? 0,
      favoriteCount: userStats?.favoriteCount ?? 0,
      contentCount: userStats?.contentCount ?? 0,
      inferredDomains: userStats?.domains ?? ['技术与工程实践'],
      authMode: params.oauthToken ? 'oauth' : 'access_secret',
    },
    recommendedQuestions,
    demandBoard,
    hotList: hotRes.items,
    hotListSource: hotRes.source,
    insiderProfiles: presetsIndex.insiderProfiles,
    source: personaRec.source === 'live' || userSource === 'live' ? 'live' : personaRec.source,
  };
}

/**
 * Deduplicate site search items by canonical URL and paragraph fingerprint,
 * preserving API relevance order without low-vote, length, or numeric-density bias.
 * Vote count is kept strictly as factual metadata.
 */
function scoreAndTagGems(rawItems: RawSearchItem[]): ZhihuSearchGem[] {
  const seenUrls = new Set<string>();
  const seenFingerprints = new Set<string>();
  const uniqueItems: RawSearchItem[] = [];

  for (const item of rawItems) {
    const canonical = canonicalizeUrl(item.Url ?? '');
    const dedupUrlKey = canonical || item.ContentID || '';
    const textFingerprint = normalizeParagraphFingerprint(item.ContentText ?? '');

    if (dedupUrlKey && seenUrls.has(dedupUrlKey)) continue;
    if (textFingerprint.length >= 24 && seenFingerprints.has(textFingerprint)) {
      continue;
    }

    if (dedupUrlKey) seenUrls.add(dedupUrlKey);
    if (textFingerprint.length >= 24) seenFingerprints.add(textFingerprint);
    uniqueItems.push(item);
  }

  return uniqueItems
    .map((item, idx) => {
      const voteUp = item.VoteUpCount ?? 0;
      const textLen = (item.ContentText ?? '').length;
      const isLowVoteGem = voteUp <= 20 && textLen >= 180;
      return {
        order: idx,
        item: {
          title: item.Title.replace(/\s*-\s*知乎$/, '').trim(),
          contentType: item.ContentType,
          contentId: item.ContentID,
          contentText: item.ContentText,
          url: canonicalizeUrl(item.Url ?? '') || item.Url,
          voteUpCount: voteUp,
          commentCount: item.CommentCount ?? 0,
          authorName: item.AuthorName || '',
          authorAvatar: item.AuthorAvatar || '',
          authorBadgeText: item.AuthorBadgeText || '',
          editTime: item.EditTime ?? 0,
          authorityLevel: item.AuthorityLevel ?? '1',
          rankingScore: item.RankingScore ?? 0,
          isLowVoteGem,
        },
      };
    })
    .sort((a, b) => {
      if (a.item.rankingScore !== b.item.rankingScore) {
        return b.item.rankingScore - a.item.rankingScore;
      }
      return a.order - b.order;
    })
    .map((entry) => entry.item);
}

export function extractCoreSearchQuery(title: string): string {
  const cleaned = title
    .replace(/[？?！!。，,：:「」【】()（）《》"']/g, ' ')
    .replace(
      /(如何看待|怎么看待|怎样看待|如何评价|怎么评价|怎么看|看待|有没有|请问一下|请问|有人|调研过|各大公司|怎么选择|如何选择|选哪个|怎么选|怎么|如何|为什么|哪些|什么|吗|呢|的|到底|是不是|一种|求推荐|推荐一下|推荐|怎样|值得吗|好不好|区别|求|能做的|能做|能用的|能用|用的|用|给|适合|很厉害的|很厉害|厉害的|厉害|特别|非常|好用的|好用|实用的|实用|选择)/g,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.slice(0, 28).trim() || title.slice(0, 24).trim();
}

/**
 * Stage 2 Beat 1: parallel-fetch Zhida baseline + question_answers + zhihu_search articles.
 * Preserves each source's true identity (never promotes column articles into question answers),
 * assigns stable sourceIds, and strictly hits cache/presets first to protect daily quota.
 */
export async function fetchEvidenceForTarget(
  target: QuestionTarget,
  options?: {
    forceLive?: boolean;
    searchQuery?: string;
    readerContext?: string | Partial<ReaderContext>;
    /**
     * Soft budget for the slow Zhida call. When exceeded, evidence returns without Zhida,
     * while the in-flight request keeps running and still writes its cache for the next query.
     */
    zhidaSoftTimeoutMs?: number;
  }
): Promise<EvidencePayload> {
  const presets = loadPresetsIndex().presets;
  const preset = presets.find(
    (p) => p.id === target.presetId || p.target.questionId === target.questionId
  );
  const demandBoard = getDemandBoard();
  const bountyItem = demandBoard.find(
    (b) => b.questionId === target.questionId || b.id === target.presetId
  );
  const readerContext = normalizeReaderContext(options?.readerContext);

  // If preset exists and not forcing live refresh, serve real captured public sample with stable sourceIds
  if (preset && !options?.forceLive) {
    const resolvedTarget: QuestionTarget = {
      ...preset.target,
      originalInput: target.originalInput,
    };
    const normalized = normalizeEvidenceSources({
      target: resolvedTarget,
      answers: preset.evidence.answers,
      gems: preset.evidence.gems,
      zhida: preset.evidence.zhida,
      fetchedAt: preset.evidence.fetchedAt,
      dataSource: preset.evidence.dataSource,
    });
    return {
      ...preset.evidence,
      target: resolvedTarget,
      bountyItem,
      sources: normalized.sources,
      evidenceVersion: normalized.evidenceVersion,
      isPublicSample: normalized.isPublicSample,
      readerContext,
      serviceStatus: 'ok',
    };
  }

  const bypass = Boolean(options?.forceLive);
  const isPlaceholderTitle = /^知乎问题\s*#\d+$/.test((target.title ?? '').trim());
  const answersKey = `qans:${target.questionId}:${target.questionUrl}`;
  const coreQuery =
    options?.searchQuery?.trim() ||
    (isPlaceholderTitle
      ? ''
      : extractCoreSearchQuery(
          target.originalInput && !target.originalInput.includes('http')
            ? target.originalInput
            : target.title
        ));
  const gemsKey = `gems_v4:${coreQuery}`;
  const zhidaKey = `zhida:${target.title}`;

  const zhidaTask = (async (): Promise<{ data: ZhidaBaseline; origin: DataOrigin }> => {
    if (isPlaceholderTitle) {
      return {
        data: {
          model: 'zhida-fast-1p5',
          content: '',
          created: 0,
        },
        origin: 'degraded',
      };
    }
    const cached = readApiCache<ZhidaBaseline>('zhida', zhidaKey, bypass);
    if (cached) return { data: cached, origin: 'cache' };
    if (!isZhihuConfigured()) {
      return {
        data: preset?.evidence.zhida ?? {
          model: 'zhida-fast-1p5',
          content: '当前未配置实时知乎凭证，已切换为本地兜底基线。',
          created: 0,
        },
        origin: preset ? 'preset' : 'degraded',
      };
    }
    try {
      const res = await zhihuPostZhida(target.title);
      writeApiCache('zhida', zhidaKey, res, 86400);
      return { data: res, origin: 'live' };
    } catch {
      const stale = readStaleApiCache<ZhidaBaseline>('zhida', zhidaKey);
      if (stale) return { data: stale, origin: 'cache' };
      return {
        data: preset?.evidence.zhida ?? {
          model: 'zhida-fast-1p5',
          content: '知乎直答接口暂时限流，已保留问题回答与站内检索证据供分析。',
          created: 0,
        },
        origin: preset ? 'preset' : 'degraded',
      };
    }
  })();

  const zhidaBudget = options?.zhidaSoftTimeoutMs;
  const zhidaWithBudget: Promise<{ data: ZhidaBaseline; origin: DataOrigin }> =
    typeof zhidaBudget === 'number' && zhidaBudget > 0
      ? Promise.race([
          zhidaTask,
          new Promise<{ data: ZhidaBaseline; origin: DataOrigin }>((resolve) =>
            setTimeout(
              () =>
                resolve({
                  data: {
                    model: 'zhida-fast-1p5',
                    content: '知乎直答接口暂时限流，已保留问题回答与站内检索证据供分析。',
                    created: 0,
                  },
                  origin: 'degraded',
                }),
              zhidaBudget
            )
          ),
        ])
      : zhidaTask;

  const [answersRes, gemsRes, zhidaRes] = await Promise.all([
    (async (): Promise<{ data: ZhihuAnswerSummary[]; origin: DataOrigin }> => {
      const cached = readApiCache<ZhihuAnswerSummary[]>(
        'question_answers',
        answersKey,
        bypass
      );
      if (cached) return { data: cached, origin: 'cache' };
      if (!isZhihuConfigured() || !target.questionUrl.includes('/question/')) {
        return {
          data: preset?.evidence.answers ?? [],
          origin: preset ? 'preset' : 'degraded',
        };
      }
      try {
        const res = await zhihuGet<{ Items?: RawAnswerItem[] }>(
          '/api/v1/content/question_answers',
          { QuestionUrl: target.questionUrl, Offset: 0, Limit: 10 }
        );
        const mapped = (res.Items ?? []).map((item) => ({
          contentType: item.ContentType,
          contentToken: item.ContentToken,
          url: canonicalizeUrl(item.Url) || item.Url,
          summary: item.Summary,
        }));
        writeApiCache('question_answers', answersKey, mapped, 86400);
        return { data: mapped, origin: 'live' };
      } catch {
        const stale = readStaleApiCache<ZhihuAnswerSummary[]>(
          'question_answers',
          answersKey
        );
        if (stale) return { data: stale, origin: 'cache' };
        return {
          data: preset?.evidence.answers ?? [],
          origin: preset ? 'preset' : 'degraded',
        };
      }
    })(),

    (async (): Promise<{
      data: ZhihuSearchGem[];
      rawItems: RawSearchItem[];
      origin: DataOrigin;
    }> => {
      const cached = readApiCache<ZhihuSearchGem[]>(
        'zhihu_search_gems',
        gemsKey,
        bypass
      );
      if (cached) return { data: cached, rawItems: [], origin: 'cache' };
      if (!coreQuery || !isZhihuConfigured()) {
        return {
          data: preset?.evidence.gems ?? [],
          rawItems: [],
          origin: preset ? 'preset' : 'degraded',
        };
      }
      try {
        // Pass 1: clean core keywords (without filler words)
        const primaryRes = await zhihuGet<{ Items?: RawSearchItem[] }>(
          '/api/v1/content/zhihu_search',
          { Query: coreQuery, Count: 10 }
        );
        const primaryItems = primaryRes.Items ?? [];

        let combined = [...primaryItems];
        // Pass 2: supplement only when primary hits are sparse, using simplified core entity words
        if (!options?.searchQuery && primaryItems.length < 5) {
          const simplified = coreQuery
            .replace(/\d+个?/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
          const secondaryQuery =
            simplified.length >= 2 && simplified !== coreQuery
              ? simplified.slice(0, 24)
              : `${coreQuery.slice(0, 20)} 经验 OR 实测 OR 对比`.trim();
          const secondaryRes = await zhihuGet<{ Items?: RawSearchItem[] }>(
            '/api/v1/content/zhihu_search',
            { Query: secondaryQuery, Count: 10 }
          ).catch(() => ({ Items: [] as RawSearchItem[] }));
          combined = [...primaryItems, ...(secondaryRes.Items ?? [])];
        }

        const mapped = scoreAndTagGems(combined);
        writeApiCache('zhihu_search_gems', gemsKey, mapped, 86400);
        return { data: mapped, rawItems: combined, origin: 'live' };
      } catch {
        const stale = readStaleApiCache<ZhihuSearchGem[]>(
          'zhihu_search_gems',
          gemsKey
        );
        if (stale) return { data: stale, rawItems: [], origin: 'cache' };
        return {
          data: preset?.evidence.gems ?? [],
          rawItems: [],
          origin: preset ? 'preset' : 'degraded',
        };
      }
    })(),

    zhidaWithBudget,
  ]);

  // Preserve true provenance: NEVER copy site-search column articles into `answers`
  const fetchedAt = new Date().toISOString();
  const dataSource = {
    answers: answersRes.origin,
    gems: gemsRes.origin,
    zhida: zhidaRes.origin,
  };
  const normalized = normalizeEvidenceSources({
    target,
    answers: answersRes.data,
    gems: gemsRes.data,
    zhida: zhidaRes.data,
    fetchedAt,
    dataSource,
  });

  const allDegraded =
    answersRes.origin === 'degraded' &&
    gemsRes.origin === 'degraded' &&
    zhidaRes.origin === 'degraded';

  const serviceStatus: AssessmentServiceStatus =
    normalized.sources.length > 0
      ? 'ok'
      : allDegraded
      ? 'service_unavailable'
      : 'empty_search';

  return {
    target,
    answers: answersRes.data,
    gems: gemsRes.data,
    zhida: zhidaRes.data,
    fetchedAt,
    dataSource,
    bountyItem,
    sources: normalized.sources,
    evidenceVersion: normalized.evidenceVersion,
    isPublicSample: normalized.isPublicSample,
    readerContext,
    serviceStatus,
  };
}

interface RawKnowledgeBaseItem {
  KnowledgeBaseID: string;
  Name: string;
  Description?: string;
  IsDefault?: boolean;
  ContentCount?: number;
  Visibility?: string;
}

export async function fetchKnowledgeBases(
  options?: {
    oauthToken?: string;
    userId?: string;
    bypassCache?: boolean;
  }
): Promise<{ bases: KnowledgeBaseSummary[]; source: DataOrigin }> {
  // Strict privacy isolation: NEVER access personal knowledge bases using project-level ZHIHU_ACCESS_SECRET
  const oauthToken = options?.oauthToken?.trim();
  const userId = options?.userId?.trim();
  if (!oauthToken || !userId) {
    return { bases: [], source: 'degraded' };
  }

  const userHash = crypto
    .createHash('sha256')
    .update(userId)
    .digest('hex')
    .slice(0, 12);
  const cacheKey = `kb:bases:${userHash}`;
  const cached = readApiCache<KnowledgeBaseSummary[]>(
    'knowledge_bases',
    cacheKey,
    Boolean(options?.bypassCache)
  );
  if (cached) {
    return { bases: cached, source: 'cache' };
  }

  try {
    const data = await zhihuGet<{ Items?: RawKnowledgeBaseItem[] }>(
      '/api/v1/knowledge/bases',
      { Scope: 'all' },
      oauthToken
    );
    const bases: KnowledgeBaseSummary[] = (data.Items ?? []).map((item) => ({
      knowledgeBaseId: String(item.KnowledgeBaseID),
      name: item.Name || '默认知识库',
      description: item.Description || '知乎个人知识库',
      isDefault: Boolean(item.IsDefault),
      contentCount: item.ContentCount ?? 0,
      visibility: item.Visibility ?? 'private',
    }));
    writeApiCache('knowledge_bases', cacheKey, bases, 600);
    return { bases, source: 'live' };
  } catch {
    return { bases: [], source: 'degraded' };
  }
}

interface RawKnowledgeSearchItem {
  Content?: string[] | string;
  KnowledgeBaseID?: string;
  DocName?: string;
  Title?: string;
  RecallContentID?: string;
  OriginUrl?: string;
}

function extractKnowledgeChunkText(raw: RawKnowledgeSearchItem): string {
  const parts = Array.isArray(raw.Content)
    ? raw.Content
    : typeof raw.Content === 'string'
    ? [raw.Content]
    : [];
  return parts
    .map((p) => stripHtmlSnippet(typeof p === 'string' ? p : ''))
    .filter((p) => p.length > 0)
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export async function searchZhihuKnowledge(
  query: string,
  limit = 5,
  options?: {
    oauthToken?: string;
    userId?: string;
  }
): Promise<{ snippets: KnowledgeSnippet[]; source: DataOrigin }> {
  const clean = query.trim();
  const oauthToken = options?.oauthToken?.trim();
  const userId = options?.userId?.trim();
  // Strict privacy isolation: personal knowledge search requires caller's own OAuth token
  if (!clean || !oauthToken || !userId) {
    return { snippets: [], source: 'degraded' };
  }

  const userHash = crypto
    .createHash('sha256')
    .update(userId)
    .digest('hex')
    .slice(0, 12);
  const cacheKey = `kb:search:${userHash}:${clean}:${limit}`;
  const cached = readApiCache<KnowledgeSnippet[]>('knowledge_search', cacheKey);
  if (cached) {
    return { snippets: cached, source: 'cache' };
  }

  try {
    const res = await fetch(`${ZHIHU_BASE_URL}/api/v1/knowledge/search`, {
      method: 'POST',
      headers: buildAuthHeaders(oauthToken),
      body: JSON.stringify({
        Query: clean,
        RecallScopes: ['personal'],
        Limit: Math.min(10, Math.max(1, limit)),
      }),
      cache: 'no-store',
      signal: AbortSignal.timeout(10000),
    });

    if (!res.ok) {
      return { snippets: [], source: 'degraded' };
    }

    const json = (await res.json()) as ZhihuEnvelope<{
      Content?: string[];
      Items?: RawKnowledgeSearchItem[];
    }>;

    if (json.Code !== 0 || !json.Data) {
      return { snippets: [], source: 'degraded' };
    }

    const snippets: KnowledgeSnippet[] = [];
    const items = Array.isArray(json.Data.Items) ? json.Data.Items : [];
    for (const [idx, item] of items.entries()) {
      const text = extractKnowledgeChunkText(item);
      if (!text) continue;
      snippets.push({
        id: item.RecallContentID
          ? `zhihu-kb-${item.RecallContentID}`
          : `zhihu-kb-${idx + 1}`,
        title:
          stripHtmlSnippet(item.DocName ?? item.Title ?? '') ||
          `知乎个人知识库召回片段 #${idx + 1}`,
        summary: text.slice(0, 320),
        metricsTag: '知乎个人知识库',
        source: 'zhihu_kb' as const,
        updatedAt: new Date().toISOString(),
      });
    }

    if (snippets.length === 0) {
      const rawChunks = json.Data.Content ?? [];
      for (const [idx, chunk] of rawChunks.entries()) {
        if (typeof chunk !== 'string' || !chunk.trim()) continue;
        snippets.push({
          id: `zhihu-kb-${idx + 1}`,
          title: `知乎个人知识库召回片段 #${idx + 1}`,
          summary: chunk.trim().slice(0, 320),
          metricsTag: '知乎个人知识库',
          source: 'zhihu_kb' as const,
          updatedAt: new Date().toISOString(),
        });
      }
    }

    writeApiCache('knowledge_search', cacheKey, snippets, 1800);
    return { snippets, source: 'live' };
  } catch {
    return { snippets: [], source: 'degraded' };
  }
}

/**
 * Retrieve long-form RAG chunks from Zhihu Knowledge Base (`POST /api/v1/knowledge/search`, 500/day quota).
 * - Anonymous / all visitors ONLY recall `RecallScopes: ['public']` using `ZHIHU_ACCESS_SECRET`.
 * - Strict privacy isolation: `['personal', 'subscription']` is ONLY queried when the caller supplies
 *   their own OAuth session token + userId, cached per hashed userId and never leaked to public cache.
 */
export async function fetchKnowledgeRagSources(
  query: string,
  options?: {
    limit?: number;
    oauthToken?: string;
    userId?: string;
    bypassCache?: boolean;
  }
): Promise<{ sources: EvidenceSourceItem[]; source: DataOrigin }> {
  const clean = query.trim();
  if (!clean || !isZhihuConfigured()) {
    return { sources: [], source: 'degraded' };
  }

  const limit = Math.min(10, Math.max(1, Math.round(options?.limit ?? 6)));
  const oauthToken = options?.oauthToken?.trim();
  const userId = options?.userId?.trim();
  const hasPersonalAuth = Boolean(oauthToken);
  const bypassCache = Boolean(options?.bypassCache);

  const normalizeKbItems = (
    items: RawKnowledgeSearchItem[],
    isPersonal: boolean,
    freshness: 'live' | 'cached'
  ): EvidenceSourceItem[] => {
    const out: EvidenceSourceItem[] = [];
    const seenIds = new Set<string>();
    const fetchedAt = new Date().toISOString();

    for (const item of items) {
      const text = extractKnowledgeChunkText(item);
      if (text.length < 24) continue;

      const docName =
        stripHtmlSnippet(item.DocName ?? item.Title ?? '') || '知乎知识库文档';
      const { safeUrl, host } = parseSafeExternalUrl(item.OriginUrl ?? '');
      const canonical = safeUrl ? canonicalizeUrl(safeUrl) : '';
      const fallbackUrl = `https://www.zhihu.com/search?type=content&q=${encodeURIComponent(
        docName.slice(0, 40)
      )}`;
      const finalUrl = canonical || safeUrl || fallbackUrl;

      const idSeed =
        item.RecallContentID ||
        canonical ||
        `${isPersonal ? 'p' : 'pub'}:${docName}:${text.slice(0, 80)}`;
      const hashToken = crypto
        .createHash('sha256')
        .update(idSeed)
        .digest('hex')
        .slice(0, 10);
      const sourceId = isPersonal ? `kb_my_${hashToken}` : `kb_${hashToken}`;
      if (seenIds.has(sourceId)) continue;
      seenIds.add(sourceId);

      out.push({
        sourceId,
        kind: 'knowledge_rag',
        excerptKind: 'kb_rag_chunk',
        kindLabel: isPersonal ? '个人知识库 RAG' : '知识库 RAG',
        title: docName.slice(0, 120),
        url: finalUrl,
        text: text.slice(0, 1600),
        fetchedAt,
        freshness,
        isPublicSample: false,
        authorName: isPersonal ? '个人知识库 RAG' : '知乎知识库 RAG',
        authorBadge: isPersonal ? '已授权个人库' : '知乎公共知识库',
        voteUpCount: null,
        commentCount: null,
        publishedAt: null,
        host: host || 'zhihu.com',
        belongsToQuestion: false,
      });
    }

    return out;
  };

  const runRecall = async (
    scopes: string[],
    isPersonal: boolean,
    token?: string
  ): Promise<{ sources: EvidenceSourceItem[]; source: DataOrigin }> => {
    const scopeTag = isPersonal
      ? `personal:${crypto
          .createHash('sha256')
          .update(userId || token || '')
          .digest('hex')
          .slice(0, 12)}`
      : 'public';
    const cacheKey = `kb_rag_v1:${scopeTag}:${clean}:${limit}`;
    const cached = readApiCache<EvidenceSourceItem[]>(
      'knowledge_rag',
      cacheKey,
      bypassCache
    );
    if (cached) {
      return {
        sources: cached.map((item) => ({ ...item, freshness: 'cached' })),
        source: 'cache',
      };
    }

    try {
      const res = await fetch(`${ZHIHU_BASE_URL}/api/v1/knowledge/search`, {
        method: 'POST',
        headers: buildAuthHeaders(isPersonal ? token : undefined),
        body: JSON.stringify({
          Query: clean,
          RecallScopes: scopes,
          Limit: limit,
        }),
        cache: 'no-store',
        signal: AbortSignal.timeout(6500),
      });

      if (!res.ok) {
        return { sources: [], source: 'degraded' };
      }

      const json = (await res.json()) as ZhihuEnvelope<{
        Items?: RawKnowledgeSearchItem[];
        Content?: string[];
      }>;

      if (json.Code !== 0 || !json.Data) {
        return { sources: [], source: 'degraded' };
      }

      const rawItems: RawKnowledgeSearchItem[] = Array.isArray(json.Data.Items)
        ? json.Data.Items
        : Array.isArray(json.Data.Content)
        ? json.Data.Content.filter((c) => typeof c === 'string' && c.trim().length >= 24).map(
            (c, i) => ({
              DocName: `${clean.slice(0, 24)} · 知识库切片 #${i + 1}`,
              Content: [c],
            })
          )
        : [];

      const normalized = normalizeKbItems(rawItems, isPersonal, 'live');
      writeApiCache(
        'knowledge_rag',
        cacheKey,
        normalized,
        isPersonal ? 900 : 3600
      );
      return { sources: normalized, source: 'live' };
    } catch {
      return { sources: [], source: 'degraded' };
    }
  };

  const publicPromise = runRecall(['public'], false);
  const personalPromise = hasPersonalAuth
    ? runRecall(['personal', 'subscription'], true, oauthToken)
    : Promise.resolve({
        sources: [] as EvidenceSourceItem[],
        source: 'degraded' as DataOrigin,
      });

  const [publicRes, personalRes] = await Promise.all([
    publicPromise,
    personalPromise,
  ]);

  // Prefer user's own personal KB matches first, followed by public KB RAG
  const merged: EvidenceSourceItem[] = [];
  const seenIds = new Set<string>();
  const seenFingerprints = new Set<string>();
  for (const item of [...personalRes.sources, ...publicRes.sources]) {
    if (seenIds.has(item.sourceId)) continue;
    const fp = normalizeParagraphFingerprint(item.text);
    if (fp.length >= 24 && seenFingerprints.has(fp)) continue;
    seenIds.add(item.sourceId);
    if (fp.length >= 24) seenFingerprints.add(fp);
    merged.push(item);
  }

  const origin: DataOrigin =
    publicRes.source === 'live' || personalRes.source === 'live'
      ? 'live'
      : publicRes.source === 'cache' || personalRes.source === 'cache'
      ? 'cache'
      : 'degraded';

  return { sources: merged, source: origin };
}

export async function uploadMarkdownToZhihuKnowledge(params: {
  fileName: string;
  markdownContent: string;
  knowledgeBaseId?: string;
  oauthToken?: string;
}): Promise<{
  uploaded: boolean;
  knowledgeBaseId: string;
  recallContentId?: string;
  error?: string;
}> {
  const oauthToken = params.oauthToken?.trim();
  if (!oauthToken) {
    return {
      uploaded: false,
      knowledgeBaseId: '',
      error: '个人知识库上传需要用户本人知乎 OAuth 授权，已拦截匿名调用',
    };
  }

  try {
    const boundary = `----KanshanBoundary${Date.now().toString(16)}`;
    const crlf = '\r\n';
    const parts: string[] = [];

    if (params.knowledgeBaseId) {
      parts.push(
        `--${boundary}${crlf}` +
          `Content-Disposition: form-data; name="KnowledgeBaseID"${crlf}${crlf}` +
          `${params.knowledgeBaseId}${crlf}`
      );
    }

    const safeFileName = params.fileName.replace(/["\r\n]/g, '_');
    parts.push(
      `--${boundary}${crlf}` +
        `Content-Disposition: form-data; name="File"; filename="${safeFileName}"${crlf}` +
        `Content-Type: text/markdown; charset=utf-8${crlf}${crlf}` +
        `${params.markdownContent}${crlf}` +
        `--${boundary}--${crlf}`
    );

    const bodyBuffer = Buffer.from(parts.join(''), 'utf-8');

    const accessSecret = getAccessSecret();
    const uploadHeaders: Record<string, string> = {
      Authorization: `Bearer ${accessSecret || oauthToken}`,
      'X-Request-Timestamp': Math.floor(Date.now() / 1000).toString(),
      'Content-Type': `multipart/form-data; boundary=${boundary}`,
      'Content-Length': String(bodyBuffer.byteLength),
    };
    if (accessSecret) {
      uploadHeaders['X-OAuth-Token'] = oauthToken;
    }

    const res = await fetch(`${ZHIHU_BASE_URL}/api/v1/knowledge/files`, {
      method: 'POST',
      headers: uploadHeaders,
      body: bodyBuffer,
      cache: 'no-store',
      signal: AbortSignal.timeout(30000),
    });

    if (!res.ok) {
      return {
        uploaded: false,
        knowledgeBaseId: params.knowledgeBaseId || '',
        error: `HTTP ${res.status}`,
      };
    }

    const json = (await res.json()) as ZhihuEnvelope<{
      KnowledgeBaseID?: string;
      RecallContentID?: string;
      FileName?: string;
    }>;

    if (json.Code !== 0 || !json.Data) {
      return {
        uploaded: false,
        knowledgeBaseId: params.knowledgeBaseId || '',
        error: json.Message || `Code ${json.Code}`,
      };
    }

    return {
      uploaded: true,
      knowledgeBaseId: String(
        json.Data.KnowledgeBaseID || params.knowledgeBaseId || ''
      ),
      recallContentId: json.Data.RecallContentID
        ? String(json.Data.RecallContentID)
        : undefined,
    };
  } catch (err) {
    return {
      uploaded: false,
      knowledgeBaseId: params.knowledgeBaseId || '',
      error: err instanceof Error ? err.message : 'Unknown upload error',
    };
  }
}

/**
 * Standalone cached Zhihu Search returning normalized EvidenceSourceItem[]
 * for live canvas node drill-down (5,000/day quota, zero impact on 100/day quotas).
 */
export async function searchZhihuSources(
  query: string,
  count = 6,
  bypassCache = false
): Promise<{ items: EvidenceSourceItem[]; source: DataOrigin }> {
  const clean = query.trim();
  if (!clean) return { items: [], source: 'degraded' };
  const clamped = Math.min(10, Math.max(1, Math.round(count)));
  const cacheKey = `zsearch_norm_v2:${clean}:${clamped}`;
  const cached = readApiCache<EvidenceSourceItem[]>('zhihu_search', cacheKey, bypassCache);
  if (cached) {
    return { items: cached, source: 'cache' };
  }

  if (!isZhihuConfigured()) {
    return { items: [], source: 'degraded' };
  }

  try {
    const data = await zhihuGet<{ Items?: RawSearchItem[] }>(
      '/api/v1/content/zhihu_search',
      { Query: clean, Count: clamped }
    );
    const items: EvidenceSourceItem[] = [];
    const seen = new Set<string>();

    for (const raw of data.Items ?? []) {
      const { safeUrl, host } = parseSafeExternalUrl(raw.Url ?? '');
      if (!safeUrl) continue;
      const canonical = canonicalizeUrl(safeUrl);
      if (seen.has(canonical)) continue;
      seen.add(canonical);

      const isArticle =
        (raw.ContentType ?? '').toLowerCase() === 'article' ||
        safeUrl.includes('zhuanlan.zhihu.com');
      const tokenMatch =
        safeUrl.match(/answer\/(\d+)/) ?? safeUrl.match(/\/p\/(\d+)/);
      const idToken =
        tokenMatch?.[1] ??
        crypto.createHash('sha1').update(canonical).digest('hex').slice(0, 12);
      const sourceId = isArticle ? `col_p_${idToken}` : `ans_${idToken}`;
      const text = stripHtmlSnippet(raw.ContentText ?? '');
      if (text.length < 18) continue;

      items.push({
        sourceId,
        kind: isArticle ? 'column_article' : 'answer_summary',
        kindLabel: isArticle ? '专栏文章' : '回答摘要',
        excerptKind: isArticle ? 'article_excerpt' : 'summary_excerpt',
        title: stripHtmlSnippet(raw.Title ?? '') || clean,
        text: text.slice(0, 1500),
        url: safeUrl,
        fetchedAt: new Date().toISOString(),
        freshness: 'live',
        isPublicSample: false,
        authorName: stripHtmlSnippet(raw.AuthorName ?? '') || null,
        authorBadge: stripHtmlSnippet(raw.AuthorBadgeText ?? '') || null,
        voteUpCount:
          typeof raw.VoteUpCount === 'number' ? raw.VoteUpCount : null,
        commentCount:
          typeof raw.CommentCount === 'number' ? raw.CommentCount : null,
        publishedAt:
          typeof raw.EditTime === 'number' && raw.EditTime > 0
            ? new Date(raw.EditTime * 1000).toISOString()
            : null,
        belongsToQuestion: false,
        host: host || 'zhihu.com',
      });
    }

    writeApiCache('zhihu_search', cacheKey, items, 21600);
    return { items, source: 'live' };
  } catch {
    return { items: [], source: 'degraded' };
  }
}
