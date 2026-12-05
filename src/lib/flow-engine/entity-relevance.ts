import type { EvidenceSourceItem } from '@/types/domain';
import type { FlowExpandIntent, FlowNodeRecord, FlowQueryMode } from './types';

const GENERIC_ASCII_TOKENS = new Set([
  'ai', 'it', 'ui', 'ux', 'qa', 'pm', 'hr', 'ok', 'vs', 'os', 'app', 'web', 'api', 'sdk',
  'llm', 'gpt', 'pro', 'max', 'plus', 'mini', 'ultra', 'demo', 'code', 'dev', 'ops',
  'http', 'https', 'www', 'com', 'cn', 'org', 'net', 'io', 'md', 'pdf', 'json',
  'v1', 'v2', 'v3', 's1', 's2', 's3', 'offer', 'ppt', 'excel', 'word', 'vip', 'top',
  'new', 'best', 'free', 'beta', 'test', 'faq', 'diy', 'bug',
  '2023', '2024', '2025', '2026', '2027',
]);

/** Well-known Chinese brand / product / org names that carry no institutional suffix. */
const ZH_KNOWN_ENTITIES = [
  '知乎', '刘看山', 'B站', '阿里巴巴', '阿里云', '阿里', '腾讯', '字节跳动', '字节', '华为', '小米', '百度', '美团',
  '京东', '拼多多', '网易', '快手', '抖音', '微信', '淘宝', '天猫', '支付宝', '闲鱼',
  '小红书', '哔哩哔哩', '飞书', '钉钉', '豆包', '文心一言', '通义千问', '通义', '智谱',
  '讯飞', '比亚迪', '蔚来', '小鹏', '理想汽车', '大疆', '荣耀', '联想', '中兴', '宁德时代',
  '茅台', '滴滴', '携程', '得物', '米哈游', '鸿蒙', '昇腾', '澎湃', '微博', '剪映', '即梦',
  '可灵', '混元', '盘古', '挑战杯', '互联网加', '蓝桥杯', '黑神话', '深度求索', '月之暗面',
  '宇树', '问界', '极氪', '胖东来', '山姆', '盒马', '瑞幸', '霸王茶姬', '蜜雪冰城',
];

/** Trailing publisher/platform suffixes appended by web search engines (" - 知乎", "_网易订阅"). */
const SITE_TITLE_SUFFIX_REGEX =
  /(?:\s*[-_|—–·]\s*(?:知乎(?:专栏|日报|圆桌|想法)?|网易订阅|网易新闻|搜狐(?:新闻)?|澎湃新闻|36氪|少数派|CSDN博客|CSDN|掘金|博客园|微信公众号|什么值得买|腾讯网|百度百家号|头条号|今日头条|新浪科技|界面新闻|虎嗅|钛媒体|人人都是产品经理|GitHub))+\s*$/i;

/** Generic Zhihu platform footer phrases that must NOT be mistaken for topical mentions of "知乎". */
const ZHIHU_BOILERPLATE_REGEX =
  /(?:知乎专栏|知乎盐选|知乎日报|知乎热榜|知乎账号|知乎官方App|知乎app|关注知乎|打开知乎|下载知乎|来知乎|上知乎|知乎搜索|知乎圆桌|知乎想法)/gi;

/** Event/competition nouns where an independent title naming a different organizer is foreign noise. */
const EVENT_CATEGORY_TERMS = [
  '黑客松', '黑客马拉松', 'hackathon', '创造力大赛', '创新大赛', '挑战赛', '锦标赛', '编程大赛',
];

const DECISION_INTENT_REGEX =
  /(?:怎么选|如何选|选哪个|选哪家|选择|还是|值不值得|值得吗|要不要|该不该|好不好|能不能|避坑|转行|攻略|路线|规划|怎么准备|准备|怎么打|怎么报|怎么找|如何应对|求建议|求推荐|对比|比较|取舍|买房|买车|offer|校招|社招|考研|考公|留学|创业|选题|选型|\bvs\b|versus|\bpk\b)/i;

const RESEARCH_INTENT_REGEX =
  /(?:如何看待|怎么看待|怎样看待|如何评价|怎么评价|怎么看|为何|为什么会|意味着什么|背后原因|真实情况|真相|是什么|都是什么|有哪些|名单|获奖|冠军|亚军|季军|几号|什么时候|哪里|谁赢|谁拿|多少|排名|榜单|官网|规则是什么|介绍|历史|原理|定义|盘点|发生了什么|比赛情况|赛况|进展|现状|复盘)/i;

/** Strip trailing search-engine publisher branding (" - 知乎", "_网易订阅") before matching title entities. */
export function stripSiteTitleSuffix(title: string): string {
  return (title ?? '').replace(SITE_TITLE_SUFFIX_REGEX, '').trim();
}

/** Classify whether a user topic is a complex decision/planning workbench task or a pure factual lookup. */
export function inferFlowQueryMode(topic: string, userCondition?: string): FlowQueryMode {
  if ((userCondition ?? '').trim().length >= 4) {
    return 'decision';
  }
  const clean = (topic ?? '').trim();
  if (!clean) return 'decision';
  if (DECISION_INTENT_REGEX.test(clean)) return 'decision';
  if (RESEARCH_INTENT_REGEX.test(clean)) return 'research';
  return 'decision';
}

/** Institutional / event suffixes: "<专名> + 后缀" is very likely a proper noun. Longest first. */
const ZH_ENTITY_SUFFIXES = [
  '创造力大赛', '创新大赛', '黑客松', '挑战赛', '锦标赛', '研究院', '研究所', '实验室',
  '基金会', '交易所', '博览会', '大赛', '联赛', '杯赛', '大学', '学院', '中学', '医院',
  '银行', '证券', '集团', '公司', '协会', '峰会',
];

const ZH_ENTITY_SUFFIX_REGEX = new RegExp(
  `([\\u4e00-\\u9fff]{2,8}?)(${ZH_ENTITY_SUFFIXES.join('|')})`,
  'g'
);

/** Clause / preposition splitters so verbs never glue onto proper nouns without breaking names like 上海/协和. */
const ZH_CLAUSE_SPLIT_REGEX =
  /(?:我想|我要|想要|准备|打算|考研|考公|考到|考进|考上|报考|还是|或者|以及|对比|比较|参加|加入|入职|申请|关于|毕业于|怎么选|怎么|如何|选哪个|选择|(?<=大学|学院|中学|医院|银行|证券|集团|公司|大赛|黑客松|挑战赛|研究院|实验室)和|[去到在读考选进投跟与或及把给让的了吗呢])/g;

/** Leading verbs / conjunctions that may still sit at the start of a segment. */
const ZH_LEADING_NOISE =
  /^(?:计算机|软件|金融|医学|临床|本科|硕士|专硕|学硕|博士|校招|社招|秋招|春招|后端|前端|算法|产品|运营|实习|工作|就业|面试)+/;

/** Prefixes that make "<prefix><suffix>" a category, not a proper noun ("互联网公司", "哪个大学"). */
const ZH_GENERIC_ENTITY_PREFIXES = new Set([
  '这个', '那个', '哪个', '什么', '一个', '这家', '那家', '哪家', '好的', '国内', '国外',
  '海外', '普通', '知名', '顶尖', '名牌', '一般', '本地', '外地', '头部', '大厂', '小厂',
  '民营', '国企', '外企', '央企', '科技', '互联网', '创业', '上市', '私立', '公立', '重点',
  '双一流', '各种', '所有', '其他', '同类', '目标', '理想', '自己', '大型', '小型', '中型',
]);

const CHINESE_FILLER_REGEX =
  /(如何看待|怎么看待|怎样看待|如何评价|怎么评价|怎么看|看待|有没有|请问一下|请问|有人|调研过|各大公司|怎么选择|如何选择|怎么选|怎么|如何|为什么|哪些|哪个|什么|吗|呢|的|了|到底|是不是|值不值得|值得吗|值得|好不好|区别|求推荐|推荐一下|推荐|怎样|一种|一个|几个|四个|三个|两个|这个|那个|可以|应该|需要|适合|能做的|能做|能用的|能用|很厉害的|很厉害|厉害的|厉害|特别|非常|比较|好用的|好用|实用的|实用|大家|觉得|真的|现在|目前|最新|避坑|指南|实测|问题|选哪个|选择|还是|或者|以及|关于)/g;

const CHINESE_STOP_TERMS = new Set([
  '怎么', '选择', '如何', '什么', '哪些', '哪个', '可以', '应该', '需要', '大家', '觉得',
  '问题', '建议', '方案', '经验', '方法', '技巧', '攻略', '指南', '避坑', '实测', '最新',
  '目前', '现在', '值得', '适合', '主要', '核心', '方面', '情况', '一个', '这个', '那个',
  '我们', '自己', '进行', '通过', '使用', '还是', '或者', '具体', '是否', '分别', '多少',
]);

export interface EntitySignals {
  /** All anchor entities (ASCII brand tokens, quoted names, known Chinese brands, suffix-derived names). */
  anchorEntities: string[];
  /** Subset of anchorEntities derived only by Chinese suffix heuristics (lower confidence). */
  heuristicAnchors: string[];
  broadAscii: string[];
  topicTerms: string[];
}

export interface ScoredSourceResult {
  source: EvidenceSourceItem;
  score: number;
  anchorHitsTitle: number;
  anchorHitsBody: number;
  topicHitsTitle: number;
  topicHitsBody: number;
  recencyBonus: number;
  isOffTopic: boolean;
}

export interface SourceTimeCoverage {
  today: string;
  latestDate: string | null;
  earliestDate: string | null;
  datedCount: number;
  totalCount: number;
  monthsSinceLatest: number | null;
  coverageSummary: string;
}

export interface DrillEntityScope {
  isolated: boolean;
  scopeSubject: string;
  searchQuery: string;
  parentHasForeignEntity: boolean;
  /** Anchor entities every planned query should stay locked onto. */
  scopeAnchors: string[];
  /** Root-graph anchors that MUST NOT leak into isolated drill queries. */
  excludedAnchors: string[];
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeAsciiToken(raw: string): string {
  const lower = raw.toLowerCase();
  if (lower.length > 4 && lower.endsWith('s') && !lower.endsWith('ss')) {
    return lower.slice(0, -1);
  }
  return lower;
}

function dedupePreserveOrder(items: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const key = item.toLowerCase();
    if (!item || seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

/** Drop anchors fully contained inside a longer anchor ("字节" ⊂ "字节跳动"). */
function dropNestedAnchors(anchors: string[]): string[] {
  return anchors.filter(
    (a) => !anchors.some((b) => b !== a && b.length > a.length && b.includes(a))
  );
}

/**
 * Matches ASCII/alphanumeric tokens with ASCII word boundaries so "trae" matches
 * "trae黑客松" and "TRAE Hackathon" while rejecting "extraer" or "contract".
 * Non-ASCII anchors (Chinese proper nouns) fall back to substring matching.
 */
export function containsAsciiToken(haystackLower: string, tokenLower: string): boolean {
  if (!haystackLower || !tokenLower) return false;
  if (/[^a-z0-9]/.test(tokenLower)) {
    return haystackLower.includes(tokenLower);
  }
  const re = new RegExp(`(?<![a-z0-9])${escapeRegExp(tokenLower)}(?![a-z0-9])`, 'i');
  return re.test(haystackLower);
}

function stripChineseFiller(text: string): string {
  return text
    .replace(/[？?！!。，,：:「」【】()（）《》"'`·\-_/\\.;:!?a-zA-Z0-9]+/g, ' ')
    .replace(CHINESE_FILLER_REGEX, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Extract Chinese proper nouns (schools, companies, events, brands, quoted names)
 * so pure-Chinese questions get the same entity locking as English brand tokens.
 */
export function extractChineseProperNouns(text: string): {
  strong: string[];
  heuristic: string[];
} {
  const raw = (text ?? '').trim();
  if (!raw) return { strong: [], heuristic: [] };

  const strong: string[] = [];
  // Only 《...》 title brackets reliably denote proper nouns; “...” / 「...」 are often emphasis phrases.
  const quotedRegex = /《([^》\n]{2,18})》/g;
  for (const m of raw.matchAll(quotedRegex)) {
    const name = m[1].trim().toLowerCase();
    if (/[\u4e00-\u9fffa-z]/i.test(name) && name.length >= 2) {
      strong.push(name);
    }
  }
  for (const known of ZH_KNOWN_ENTITIES) {
    if (raw.includes(known)) strong.push(known);
  }

  const heuristic: string[] = [];
  const segmented = raw
    .replace(/[？?！!。，,：:「」【】()（）《》"'`·\-_/\\.;:!?a-zA-Z0-9]+/g, ' ')
    .replace(ZH_CLAUSE_SPLIT_REGEX, ' ');
  const runs = segmented.match(/[\u4e00-\u9fff]{3,}/g) ?? [];
  for (const run of runs) {
    for (const m of run.matchAll(ZH_ENTITY_SUFFIX_REGEX)) {
      const suffix = m[2];
      const stripped = m[0].replace(ZH_LEADING_NOISE, '');
      if (!stripped.endsWith(suffix)) continue;
      const prefix = stripped.slice(0, stripped.length - suffix.length);
      if (prefix.length < 2 || ZH_GENERIC_ENTITY_PREFIXES.has(prefix)) continue;
      heuristic.push(stripped);
    }
  }

  const strongClean = dropNestedAnchors(dedupePreserveOrder(strong));
  const heuristicClean = dedupePreserveOrder(heuristic).filter(
    (h) => !strongClean.some((s) => s.includes(h) || h.includes(s))
  );
  return { strong: strongClean, heuristic: dropNestedAnchors(heuristicClean) };
}

/**
 * Extract distinctive anchor entities (English brand tokens + Chinese proper nouns)
 * and Chinese topic terms from any user query or card text.
 */
export function extractEntitySignals(text: string): EntitySignals {
  const clean = (text ?? '').trim();
  if (!clean) {
    return { anchorEntities: [], heuristicAnchors: [], broadAscii: [], topicTerms: [] };
  }

  const lower = clean.toLowerCase();
  const asciiMatches = lower.match(/[a-z][a-z0-9_-]{1,24}/g) ?? [];
  const asciiAnchors: string[] = [];
  const broadSet = new Set<string>();
  for (const rawTok of asciiMatches) {
    const tok = normalizeAsciiToken(rawTok);
    if (tok.length < 2) continue;
    if (GENERIC_ASCII_TOKENS.has(tok)) {
      broadSet.add(tok);
    } else {
      asciiAnchors.push(tok);
    }
  }

  const zh = extractChineseProperNouns(clean);
  const anchorEntities = dedupePreserveOrder([
    ...asciiAnchors,
    ...zh.strong,
    ...zh.heuristic,
  ]).slice(0, 8);
  const heuristicAnchors = zh.heuristic.filter((h) => anchorEntities.includes(h));

  const topicSet = new Set<string>();
  const runs = stripChineseFiller(clean).match(/[\u4e00-\u9fff]{2,}/g) ?? [];
  for (const run of runs) {
    if (run.length <= 5 && !CHINESE_STOP_TERMS.has(run)) {
      topicSet.add(run);
    }
    if (run.length > 3) {
      for (let i = 0; i <= run.length - 2; i += 1) {
        const bi = run.slice(i, i + 2);
        if (!CHINESE_STOP_TERMS.has(bi)) topicSet.add(bi);
        if (i <= run.length - 3) {
          const tri = run.slice(i, i + 3);
          if (!CHINESE_STOP_TERMS.has(tri)) topicSet.add(tri);
        }
      }
    }
  }

  return {
    anchorEntities,
    heuristicAnchors,
    broadAscii: Array.from(broadSet).slice(0, 4),
    topicTerms: Array.from(topicSet).slice(0, 12),
  };
}

/** Strip conversational punctuation while keeping core entity + topic nouns intact. */
export function buildCleanEntityQuery(text: string, maxLen = 44): string {
  const trimmed = (text ?? '')
    .replace(/^https?:\/\/\S+/i, '')
    .replace(/[？?！!。，,：:「」【】()（）《》"'“”]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!trimmed) return '';
  return trimmed.slice(0, maxLen).trim();
}

/**
 * Concise anchor query: anchors + longest topic nouns not already covered by an anchor
 * (e.g. "trae黑客松的4个赛道怎么选择" -> "trae 黑客松 赛道").
 */
export function buildConciseAnchorQuery(text: string): string {
  const sig = extractEntitySignals(text);
  const anchors = sig.anchorEntities.slice(0, 2);
  const primaryTopics = sig.topicTerms
    .filter((t) => t.length >= 2 && !anchors.some((a) => a.includes(t) || t.includes(a)))
    .sort((a, b) => b.length - a.length)
    .slice(0, 2);
  return [...anchors, ...primaryTopics].join(' ').trim().slice(0, 36);
}

/**
 * True when the anchor (or, for suffixed Chinese names, its distinctive prefix such as
 * "华南理工" for "华南理工大学") already appears in the text.
 */
export function isAnchorLooselyPresent(textLower: string, anchor: string): boolean {
  const a = anchor.toLowerCase();
  if (containsAsciiToken(textLower, a)) return true;
  if (!/[\u4e00-\u9fff]/.test(a)) return false;
  const suffix = ZH_ENTITY_SUFFIXES.find((s) => a.endsWith(s));
  if (!suffix) return false;
  const prefix = a.slice(0, a.length - suffix.length);
  return prefix.length >= 2 && textLower.includes(prefix);
}

/** Make sure a query stays locked on at least one scope anchor (prepends the first one if missing). */
export function ensureAnchorInQuery(query: string, anchors: string[], maxLen = 44): string {
  const clean = buildCleanEntityQuery(query, maxLen);
  if (anchors.length === 0) return clean;
  const lower = clean.toLowerCase();
  if (anchors.some((a) => isAnchorLooselyPresent(lower, a))) {
    return clean;
  }
  return `${anchors[0]} ${clean}`.trim().slice(0, maxLen).trim();
}

/** Remove excluded (root-only) anchors from a query to guarantee isolated drills never cross-contaminate. */
export function stripExcludedAnchors(query: string, excluded: string[]): string {
  let out = query;
  for (const anchor of excluded) {
    if (!anchor) continue;
    const pattern = /[^a-z0-9]/i.test(anchor)
      ? new RegExp(escapeRegExp(anchor), 'gi')
      : new RegExp(`(?<![a-z0-9])${escapeRegExp(anchor)}(?![a-z0-9])`, 'gi');
    out = out.replace(pattern, ' ');
  }
  return out.replace(/\s+/g, ' ').trim();
}

/** Safely format an ISO timestamp into YYYY-MM-DD (returns null when absent or invalid). */
export function formatIsoDateYmd(iso: string | null | undefined): string | null {
  if (!iso || typeof iso !== 'string') return null;
  const trimmed = iso.trim();
  if (!trimmed) return null;
  const direct = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
  if (direct) {
    const year = Number(direct[1].slice(0, 4));
    if (year >= 2000 && year <= 2100) return direct[1];
  }
  const ts = Date.parse(trimmed);
  if (!Number.isFinite(ts)) return null;
  const d = new Date(ts);
  const year = d.getUTCFullYear();
  if (year < 2000 || year > 2100) return null;
  return d.toISOString().slice(0, 10);
}

function computeRecencyBonus(publishedAt: string | null, nowMs: number): number {
  const ymd = formatIsoDateYmd(publishedAt);
  if (!ymd) return 0;
  const ts = Date.parse(`${ymd}T00:00:00Z`);
  if (!Number.isFinite(ts)) return 0;
  const ageDays = (nowMs - ts) / (1000 * 60 * 60 * 24);
  if (ageDays < -30) return 0;
  if (ageDays <= 30) return 8;
  if (ageDays <= 90) return 5.5;
  if (ageDays <= 180) return 3;
  if (ageDays <= 365) return 1.5;
  return 0;
}

const STALE_YEAR_IN_TITLE_REGEX = /(?:^|[^\d])(201[5-9]|202[01])(?:[^\d]|$)/;
const STALE_YEAR_CONTEXT_REGEX =
  /(?:201[5-9]|202[01])\s*(?:年|届|秋招|春招|校招|社招|暑期|实习|榜单|排名|总结|回顾|攻略|避坑|薪资|内推)/i;
const RECENT_YEAR_REGEX = /(?:^|[^\d])(202[3-7])(?:[^\d]|$)/;
const REFERRAL_SPAM_REGEX =
  /(?:内推喽|内推码|投递简历|发简历到|简历发我|简历投递|发送简历至|扫码内推|校招内推|社招内推|内推通道|[a-z0-9._%+-]+@(?:qq|163|126|gmail|foxmail)\.com)/i;
const QUERY_ASKS_REFERRAL_REGEX = /(?:内推|简历|投递|邮箱|招聘邮箱)/;

/**
 * Guard against undated Knowledge Base RAG chunks (or undated search snippets) that are
 * either outdated (explicitly 2015-2021 without the user asking for that year) or recruitment referral spam.
 */
export function detectStaleOrSpamRagChunk(
  source: EvidenceSourceItem,
  rawQuery = ''
): { isStale: boolean; isReferralSpam: boolean; reason?: string } {
  const shouldInspect = source.kind === 'knowledge_rag' || !source.publishedAt;
  if (!shouldInspect) {
    return { isStale: false, isReferralSpam: false };
  }

  const query = (rawQuery ?? '').trim();
  const title = (source.title ?? '').trim();
  const bodyHead = (source.text ?? '').slice(0, 480);
  const combined = `${title} ${bodyHead}`;

  if (REFERRAL_SPAM_REGEX.test(combined) && !QUERY_ASKS_REFERRAL_REGEX.test(query)) {
    return {
      isStale: false,
      isReferralSpam: true,
      reason: '检测到内推广告或简历邮箱引流帖',
    };
  }

  const titleYearMatch = title.match(STALE_YEAR_IN_TITLE_REGEX);
  if (titleYearMatch) {
    const staleYear = titleYearMatch[1];
    if (!query.includes(staleYear)) {
      return {
        isStale: true,
        isReferralSpam: false,
        reason: `标题指向过时年份 ${staleYear}`,
      };
    }
  }

  const bodyYearMatch = bodyHead.match(STALE_YEAR_CONTEXT_REGEX);
  if (bodyYearMatch) {
    const yearDigits = bodyYearMatch[0].match(/201[5-9]|202[01]/)?.[0] ?? '';
    const hasRecentYear = RECENT_YEAR_REGEX.test(combined);
    if (yearDigits && !hasRecentYear && !query.includes(yearDigits)) {
      return {
        isStale: true,
        isReferralSpam: false,
        reason: `正文仅覆盖过时年份 ${yearDigits}`,
      };
    }
  }

  return { isStale: false, isReferralSpam: false };
}

export function scoreSourceForSignals(
  source: EvidenceSourceItem,
  signals: EntitySignals,
  nowMs = Date.now(),
  rawQuery = ''
): ScoredSourceResult {
  const titleLower = stripSiteTitleSuffix(source.title ?? '').toLowerCase();
  const bodyLower = (source.text ?? '').toLowerCase();
  const bodyForZhihuAnchor = bodyLower.replace(ZHIHU_BOILERPLATE_REGEX, ' ');
  // Answer summaries and Zhida overviews inherit the resolved question title synthetically,
  // so only match title for independent articles / web pages.
  const matchTitle = !source.belongsToQuestion;

  let anchorHitsTitle = 0;
  let anchorHitsBody = 0;
  for (const anchor of signals.anchorEntities) {
    if (matchTitle && containsAsciiToken(titleLower, anchor)) anchorHitsTitle += 1;
    const bodyHaystack = anchor === '知乎' ? bodyForZhihuAnchor : bodyLower;
    if (containsAsciiToken(bodyHaystack, anchor)) anchorHitsBody += 1;
  }

  let topicHitsTitle = 0;
  let topicHitsBody = 0;
  for (const term of signals.topicTerms) {
    if (matchTitle && titleLower.includes(term)) topicHitsTitle += 1;
    if (bodyLower.includes(term)) topicHitsBody += 1;
  }
  for (const broad of signals.broadAscii) {
    if (matchTitle && containsAsciiToken(titleLower, broad)) topicHitsTitle += 0.5;
    if (containsAsciiToken(bodyLower, broad)) topicHitsBody += 0.5;
  }

  const totalAnchorHits = anchorHitsTitle + anchorHitsBody;
  const totalTopicHits = topicHitsTitle + topicHitsBody;
  const recencyBonus = computeRecencyBonus(source.publishedAt, nowMs);

  // Foreign-event guard: if the query targets a specific organizer's event/hackathon
  // (e.g. "知乎黑客松", "TRAE黑客松"), drop independent articles whose cleaned title names
  // a DIFFERENT hackathon/competition without mentioning any of the query's anchor entities.
  const querySignalText = [
    ...signals.anchorEntities,
    ...signals.topicTerms,
    ...signals.broadAscii,
  ]
    .join(' ')
    .toLowerCase();
  const queryTargetsEvent = EVENT_CATEGORY_TERMS.some((term) =>
    querySignalText.includes(term)
  );
  const titleMentionsEvent =
    matchTitle &&
    EVENT_CATEGORY_TERMS.some((term) => titleLower.includes(term));
  const isForeignEventArticle =
    !source.belongsToQuestion &&
    signals.anchorEntities.length > 0 &&
    queryTargetsEvent &&
    titleMentionsEvent &&
    anchorHitsTitle === 0;

  const staleOrSpam = detectStaleOrSpamRagChunk(source, rawQuery);

  // Strict anti-noise rule: when the query names specific entities (English brands OR Chinese
  // proper nouns), any independent item mentioning NONE of them is off-topic noise.
  // Also drop stale 2015-2021 undated/RAG chunks and referral-spam ads.
  const isOffTopic =
    staleOrSpam.isStale ||
    staleOrSpam.isReferralSpam ||
    isForeignEventArticle ||
    (signals.anchorEntities.length > 0
      ? totalAnchorHits === 0 && !source.belongsToQuestion
      : signals.topicTerms.length > 0 && totalTopicHits === 0 && !source.belongsToQuestion);

  let score = 0;
  score += anchorHitsTitle * 32 + anchorHitsBody * 18;
  score += Math.min(18, topicHitsTitle * 5 + topicHitsBody * 2.5);
  score += recencyBonus;
  if (source.belongsToQuestion && source.kind === 'answer_summary') score += 6;
  if (!isOffTopic && source.kind === 'knowledge_rag' && totalAnchorHits + totalTopicHits >= 2) {
    score += source.kindLabel.includes('个人') ? 8 : 4;
  }
  if (isOffTopic) score -= 100;

  return {
    source,
    score,
    anchorHitsTitle,
    anchorHitsBody,
    topicHitsTitle,
    topicHitsBody,
    recencyBonus,
    isOffTopic,
  };
}

/** Filter out off-topic entity noise and rank remaining sources by entity relevance + recency. */
export function rankAndFilterSourcesByEntityRelevance(params: {
  query: string;
  sources: EvidenceSourceItem[];
  nowMs?: number;
  strictAnchorDrop?: boolean;
}): {
  kept: EvidenceSourceItem[];
  dropped: EvidenceSourceItem[];
  signals: EntitySignals;
} {
  const nowMs = params.nowMs ?? Date.now();
  const signals = extractEntitySignals(params.query);
  const scored = params.sources.map((src) =>
    scoreSourceForSignals(src, signals, nowMs, params.query)
  );

  const keptScored: ScoredSourceResult[] = [];
  const droppedScored: ScoredSourceResult[] = [];

  for (const entry of scored) {
    if (entry.isOffTopic) {
      droppedScored.push(entry);
    } else if (
      signals.anchorEntities.length > 0 &&
      entry.source.kind === 'zhida_overview' &&
      entry.anchorHitsBody === 0 &&
      entry.topicHitsBody < 1
    ) {
      droppedScored.push(entry);
    } else {
      keptScored.push(entry);
    }
  }

  if (
    keptScored.length === 0 &&
    signals.anchorEntities.length === 0 &&
    !params.strictAnchorDrop
  ) {
    return {
      kept: [...scored].sort((a, b) => b.score - a.score).map((s) => s.source),
      dropped: [],
      signals,
    };
  }

  // Safety net: if every anchor came from low-confidence suffix heuristics and wiped out
  // the entire pool, relax to strong topical overlap instead of returning nothing.
  const allAnchorsHeuristic =
    signals.anchorEntities.length > 0 &&
    signals.anchorEntities.every((a) => signals.heuristicAnchors.includes(a));
  if (keptScored.length === 0 && allAnchorsHeuristic) {
    const relaxed = droppedScored.filter(
      (e) => e.topicHitsTitle + e.topicHitsBody >= 2
    );
    if (relaxed.length > 0) {
      relaxed.sort((a, b) => b.score - a.score);
      const relaxedSet = new Set(relaxed);
      return {
        kept: relaxed.map((e) => e.source),
        dropped: droppedScored.filter((e) => !relaxedSet.has(e)).map((e) => e.source),
        signals,
      };
    }
  }

  keptScored.sort((a, b) => b.score - a.score);
  return {
    kept: keptScored.map((s) => s.source),
    dropped: droppedScored.map((s) => s.source),
    signals,
  };
}

/** Summarize real publication date coverage of retrieved sources relative to current date. */
export function computeSourceTimeCoverage(
  sources: EvidenceSourceItem[],
  nowMs = Date.now()
): SourceTimeCoverage {
  const today = new Date(nowMs).toISOString().slice(0, 10);
  const dates: string[] = [];
  for (const s of sources) {
    if (s.kind === 'zhida_overview') continue;
    const ymd = formatIsoDateYmd(s.publishedAt);
    if (ymd) dates.push(ymd);
  }
  dates.sort();
  const earliestDate = dates[0] ?? null;
  const latestDate = dates.length > 0 ? dates[dates.length - 1] : null;

  let monthsSinceLatest: number | null = null;
  if (latestDate) {
    const latestMs = Date.parse(`${latestDate}T00:00:00Z`);
    if (Number.isFinite(latestMs)) {
      monthsSinceLatest = Math.max(
        0,
        Math.round(((nowMs - latestMs) / (1000 * 60 * 60 * 24 * 30.4)) * 10) / 10
      );
    }
  }

  let coverageSummary: string;
  if (sources.length === 0) {
    coverageSummary = `今日为 ${today}；当前公开检索未命中含核心实体的有效资料，存在明显信息覆盖空白。`;
  } else if (!latestDate) {
    coverageSummary = `今日为 ${today}；当前 ${sources.length} 条相关资料均缺少明确发布时间，时效性需用户进一步核对官方最新页面。`;
  } else if (monthsSinceLatest !== null && monthsSinceLatest >= 2) {
    coverageSummary = `今日为 ${today}；当前公开检索到的 ${dates.length} 条带日期相关资料时间范围为 ${earliestDate} 至 ${latestDate}（最新仅覆盖至 ${latestDate.slice(
      0,
      7
    )}，距今约 ${Math.round(monthsSinceLatest)} 个月），最新赛制/规则/动态可能已更新，必须诚实标注时效覆盖边界！`;
  } else {
    coverageSummary = `今日为 ${today}；当前公开检索到的 ${dates.length} 条带日期相关资料时间范围为 ${earliestDate} 至 ${latestDate}（较新）。`;
  }

  return {
    today,
    latestDate,
    earliestDate,
    datedCount: dates.length,
    totalCount: sources.length,
    monthsSinceLatest,
    coverageSummary,
  };
}

/**
 * Determine whether a node drill-down belongs to an independent sub-entity
 * (e.g. a MoonBit card, a standalone canvas card, or a custom prompt naming a new product)
 * so we NEVER stitch the root graphTitle's old entity into the search query or LLM prompt.
 */
export function resolveDrillEntityScope(params: {
  graphTitle: string;
  parentNode: FlowNodeRecord;
  intent: FlowExpandIntent;
  queryHint?: string;
  customPrompt?: string;
}): DrillEntityScope {
  const rootSig = extractEntitySignals(params.graphTitle);
  const rootAnchors = rootSig.anchorEntities;
  const rootAnchorSet = new Set(rootAnchors);

  const parentTitleSig = extractEntitySignals(params.parentNode.title);
  const parentFullSig = extractEntitySignals(
    `${params.parentNode.title} ${params.parentNode.summary}`
  );
  const customText = (params.customPrompt ?? '').trim();
  const customSig = customText ? extractEntitySignals(customText) : null;
  const hintText = (params.queryHint ?? '').trim();

  // Strong anchors anywhere in the card count as foreign; heuristic (suffix-derived)
  // Chinese anchors only count when they appear in the card TITLE, to avoid false isolation.
  const parentStrongAnchors = parentFullSig.anchorEntities.filter(
    (a) => !parentFullSig.heuristicAnchors.includes(a)
  );
  const parentCandidateAnchors = dedupePreserveOrder([
    ...parentStrongAnchors,
    ...parentTitleSig.anchorEntities,
  ]);
  const foreignParentAnchors = parentCandidateAnchors.filter((a) => !rootAnchorSet.has(a));
  const parentSharesRootAnchor = parentFullSig.anchorEntities.some((a) =>
    rootAnchorSet.has(a)
  );
  const parentHasForeignEntity =
    foreignParentAnchors.length > 0 && !parentSharesRootAnchor;

  const foreignCustomAnchors = (customSig?.anchorEntities ?? []).filter(
    (a) => !rootAnchorSet.has(a)
  );
  const customHasForeignEntity = foreignCustomAnchors.length > 0;
  const isStandalone = Boolean(params.parentNode.isStandaloneCard || params.parentNode.isUserNote);
  const isolated = isStandalone || parentHasForeignEntity || customHasForeignEntity;

  const excludedAnchors = isolated
    ? rootAnchors.filter(
        (a) =>
          !foreignParentAnchors.includes(a) &&
          !foreignCustomAnchors.includes(a) &&
          !containsAsciiToken(params.parentNode.title.toLowerCase(), a) &&
          !containsAsciiToken(customText.toLowerCase(), a)
      )
    : [];

  const scopeAnchors = isolated
    ? dedupePreserveOrder([
        ...foreignCustomAnchors,
        ...foreignParentAnchors,
        ...parentFullSig.anchorEntities.filter((a) => !excludedAnchors.includes(a)),
      ]).slice(0, 3)
    : dedupePreserveOrder([...rootAnchors, ...parentTitleSig.anchorEntities]).slice(0, 3);

  const intentSuffix =
    params.intent === 'prevent_reef'
      ? '避坑 解决'
      : params.intent === 'counter_case'
      ? '反例 争议'
      : params.intent === 'realtime_web'
      ? '最新 规则 实测'
      : '';

  const base = { parentHasForeignEntity, scopeAnchors, excludedAnchors };

  // Case 1: Custom follow-up prompt
  if (params.intent === 'custom' && customText) {
    if (customHasForeignEntity) {
      return {
        ...base,
        isolated: true,
        scopeSubject: customText.slice(0, 48),
        searchQuery: buildCleanEntityQuery(customText, 48),
      };
    }
    if (isolated) {
      const parentPrefix = params.parentNode.title.slice(0, 18);
      const needsPrefix =
        foreignParentAnchors.length > 0 &&
        !foreignParentAnchors.some((a) => containsAsciiToken(customText.toLowerCase(), a));
      const q = needsPrefix ? `${parentPrefix} ${customText}` : customText;
      return {
        ...base,
        isolated: true,
        scopeSubject: q.slice(0, 48),
        searchQuery: buildCleanEntityQuery(stripExcludedAnchors(q, excludedAnchors), 48),
      };
    }
    const missingRootAnchor = rootAnchors.find(
      (a) => !containsAsciiToken(customText.toLowerCase(), a)
    );
    const q = missingRootAnchor
      ? `${missingRootAnchor} ${customText}`
      : `${params.parentNode.title.slice(0, 14)} ${customText}`;
    return {
      ...base,
      isolated: false,
      scopeSubject: q.slice(0, 48),
      searchQuery: buildCleanEntityQuery(q, 48),
    };
  }

  // Case 2: Isolated parent entity (e.g. MoonBit card under TRAE root, or standalone canvas note)
  if (isolated) {
    const cleanParentTitle = buildCleanEntityQuery(params.parentNode.title, 34);
    const hintHasRootContamination =
      hintText.length > 0 &&
      excludedAnchors.some((a) => containsAsciiToken(hintText.toLowerCase(), a));
    const cleanHint =
      hintText && !hintHasRootContamination
        ? buildCleanEntityQuery(hintText, 44)
        : '';
    const searchQuery =
      cleanHint.length >= 2
        ? ensureAnchorInQuery(cleanHint, scopeAnchors, 46)
        : `${cleanParentTitle} ${intentSuffix}`.trim().slice(0, 46);
    return {
      ...base,
      isolated: true,
      scopeSubject: cleanParentTitle || params.parentNode.title.slice(0, 32),
      searchQuery,
    };
  }

  // Case 3: Normal drill-down within the same root entity
  if (hintText) {
    return {
      ...base,
      isolated: false,
      scopeSubject: buildCleanEntityQuery(`${params.parentNode.title} ${hintText}`, 46),
      searchQuery: ensureAnchorInQuery(hintText, rootAnchors, 48),
    };
  }

  const cleanParent = buildCleanEntityQuery(params.parentNode.title, 26);
  const missingRootAnchor = rootAnchors.find(
    (a) => !containsAsciiToken(cleanParent.toLowerCase(), a)
  );
  const prefix = missingRootAnchor
    ? missingRootAnchor
    : params.parentNode.kind === 'root'
    ? ''
    : buildConciseAnchorQuery(params.graphTitle).slice(0, 16);
  const searchQuery = `${prefix} ${cleanParent} ${intentSuffix}`
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 48);

  return {
    ...base,
    isolated: false,
    scopeSubject: `${prefix} ${cleanParent}`.replace(/\s+/g, ' ').trim(),
    searchQuery,
  };
}

const TOPIC_PHRASE_SPLIT_REGEX =
  /(?:核查|核实|对比|比较|确认|查清|判断|分析|评估|统计|盘点|了解|查看|关注|是否|以及|同时|具体|真实|主要|不同|[与和及在对中下内上把给让])/g;

/** Pick the 2~3 most distinctive, non-overlapping Chinese topic phrases of a sentence. */
export function extractKeyTopicTerms(text: string, limit = 3, exclude: string[] = []): string[] {
  const sig = extractEntitySignals(text);
  const blocked = [...exclude, ...sig.anchorEntities].map((x) => x.toLowerCase());

  const phraseRuns = stripChineseFiller(text)
    .replace(TOPIC_PHRASE_SPLIT_REGEX, ' ')
    .match(/[\u4e00-\u9fff]{2,}/g) ?? [];

  const candidates: string[] = [];
  for (const run of phraseRuns) {
    if (run.length <= 6) {
      if (!CHINESE_STOP_TERMS.has(run)) candidates.push(run);
    } else {
      // Slice long unpunctuated Chinese runs into clean non-overlapping 4-char chunks
      for (let i = 0; i < run.length; i += 4) {
        const chunk = run.slice(i, i + 4);
        if (chunk.length >= 2 && !CHINESE_STOP_TERMS.has(chunk)) {
          candidates.push(chunk);
        }
      }
    }
  }

  const picked: string[] = [];
  for (const cand of dedupePreserveOrder(candidates)) {
    const lower = cand.toLowerCase();
    if (blocked.some((b) => b.includes(lower) || lower.includes(b))) continue;
    if (picked.some((p) => p.includes(cand) || cand.includes(p))) continue;
    picked.push(cand);
    if (picked.length >= limit) break;
  }

  return picked;
}

/**
 * Lightweight rule-based query planner: returns up to 2 high-precision search queries for a drill,
 * (1) the scoped primary query and (2) an anchor + drill-angle keyword query.
 * Isolated scopes never carry excluded root anchors.
 */
export function planDrillQueries(params: {
  scope: DrillEntityScope;
  drillLabel?: string;
  drillAngle?: string;
  extraQueries?: string[];
}): string[] {
  const { scope } = params;
  const candidates: string[] = [scope.searchQuery];

  const angleSource = `${params.drillAngle ?? ''} ${params.drillLabel ?? ''}`.trim();
  if (angleSource) {
    const angleTerms = extractKeyTopicTerms(angleSource, 3, scope.scopeAnchors);
    const angleAscii = (angleSource.toLowerCase().match(/[a-z][a-z0-9+.-]{2,}/g) ?? []).filter(
      (t) => !GENERIC_ASCII_TOKENS.has(t) && !scope.scopeAnchors.includes(t)
    );
    const secondary = [...scope.scopeAnchors.slice(0, 2), ...angleAscii.slice(0, 1), ...angleTerms]
      .join(' ')
      .trim();
    if (secondary) candidates.push(secondary);
  }
  for (const q of params.extraQueries ?? []) candidates.push(q);

  const cleaned = candidates
    .map((q) => (scope.isolated ? stripExcludedAnchors(q, scope.excludedAnchors) : q))
    .map((q) => ensureAnchorInQuery(q, scope.scopeAnchors, 46))
    .filter((q) => q.length >= 2);

  return dedupePreserveOrder(cleaned).slice(0, 2);
}

/** Collect focus terms (anchors + topic nouns) from several context strings for excerpt windowing. */
export function collectFocusTerms(...texts: Array<string | undefined>): string[] {
  const terms: string[] = [];
  for (const t of texts) {
    if (!t) continue;
    const sig = extractEntitySignals(t);
    terms.push(...sig.anchorEntities, ...sig.topicTerms.filter((x) => x.length >= 2));
  }
  return dedupePreserveOrder(terms).slice(0, 24);
}

/**
 * Return the most relevant CONTIGUOUS window (aligned to a sentence start) of a long source text,
 * so the LLM receives real parameters/numbers/rules instead of a generic intro.
 * Contiguity matters: verbatim quotes taken from the window always verify against source.text.
 */
export function buildFocusedExcerpt(text: string, focusTerms: string[], maxLen: number): string {
  const raw = (text ?? '').trim();
  if (raw.length <= maxLen) return raw;
  const lower = raw.toLowerCase();
  const terms = focusTerms.map((t) => t.toLowerCase()).filter((t) => t.length >= 2);
  if (terms.length === 0) return raw.slice(0, maxLen);

  const starts = [0];
  const boundary = /[。！？!?\n]/g;
  let m: RegExpExecArray | null;
  while ((m = boundary.exec(raw)) !== null) {
    const next = m.index + 1;
    if (next < raw.length - 40) starts.push(next);
  }

  let bestStart = 0;
  let bestScore = -1;
  for (const start of starts) {
    const windowLower = lower.slice(start, start + maxLen);
    let score = 0;
    for (const term of terms) {
      if (windowLower.includes(term)) score += term.length >= 4 ? 3 : 1;
    }
    if (/\d/.test(windowLower)) score += 0.5;
    if (score > bestScore) {
      bestScore = score;
      bestStart = start;
    }
  }
  return raw.slice(bestStart, bestStart + maxLen).trim();
}

/** Build a dated, entity-focused source catalog block for LLM prompts. */
export function buildSourceCatalog(
  sources: EvidenceSourceItem[],
  focusTerms: string[],
  options: { limit: number; maxChars: number }
): string {
  return sources
    .slice(0, options.limit)
    .map(
      (s) =>
        `[编号=${s.sourceId} | 类型=${s.kindLabel} | 站点=${s.host || 'zhihu.com'} | 作者=${
          s.authorName ?? '未知'
        } | 赞同=${s.voteUpCount === null ? '未知' : s.voteUpCount} | 发布时间=${
          formatIsoDateYmd(s.publishedAt) ?? '未知'
        }]\n标题：${s.title}\n原始文本：\n"""\n${buildFocusedExcerpt(
          s.text,
          focusTerms,
          options.maxChars
        )}\n"""`
    )
    .join('\n\n');
}

/**
 * Pick the highest-relevance source for a specific card topic so fallback citation
 * anchoring never attaches an unrelated project's source by blind modulo indexing.
 */
export function pickBestMatchingSourceForTopic(
  sources: EvidenceSourceItem[],
  topicHint: string,
  preferredIndex = 0
): EvidenceSourceItem | null {
  if (sources.length === 0) return null;
  if (!topicHint.trim()) {
    return sources[preferredIndex % sources.length] ?? sources[0];
  }

  const signals = extractEntitySignals(topicHint);
  const scored = sources.map((src, idx) => ({ ...scoreSourceForSignals(src, signals), idx }));
  const valid = scored.filter((s) => !s.isOffTopic);
  if (valid.length === 0) return null;

  valid.sort((a, b) => {
    if (Math.abs(b.score - a.score) > 2) return b.score - a.score;
    const distA = (a.idx - preferredIndex + sources.length) % sources.length;
    const distB = (b.idx - preferredIndex + sources.length) % sources.length;
    return distA - distB;
  });
  return valid[0]?.source ?? null;
}
