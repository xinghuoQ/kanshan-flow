import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  BlindSpotReport,
  CacheStats,
  DemandBountyItem,
  KnowledgeSnippet,
  PresetsIndexFile,
  RateLimitStatus,
} from '@/types/domain';

const PRESETS_FILE = path.join(process.cwd(), 'data', 'presets', 'index.json');

interface CacheEnvelope<T> {
  key: string;
  createdAt: number;
  ttlSeconds: number;
  data: T;
}

interface RateBucket {
  timestamps: number[];
  blockedCount: number;
}

// Persist rate limiter, resolved cache path, and in-memory fallback across hot reloads / serverless invocations.
const globalForCache = globalThis as typeof globalThis & {
  __kanshanRateBuckets?: Map<string, RateBucket>;
  __kanshanCacheMetrics?: { hits: number; misses: number };
  __kanshanCacheRoot?: string | null;
  __kanshanMemoryApiCache?: Map<string, CacheEnvelope<unknown>>;
  __kanshanMemoryDemandBoard?: DemandBountyItem[];
  __kanshanMemoryVault?: KnowledgeSnippet[];
};

const rateBuckets =
  globalForCache.__kanshanRateBuckets ?? new Map<string, RateBucket>();
globalForCache.__kanshanRateBuckets = rateBuckets;

const cacheMetrics = globalForCache.__kanshanCacheMetrics ?? {
  hits: 0,
  misses: 0,
};
globalForCache.__kanshanCacheMetrics = cacheMetrics;

const memoryApiCache =
  globalForCache.__kanshanMemoryApiCache ?? new Map<string, CacheEnvelope<unknown>>();
globalForCache.__kanshanMemoryApiCache = memoryApiCache;

function tryInitWritableDir(dirPath: string): boolean {
  try {
    if (!fs.existsSync(dirPath)) {
      fs.mkdirSync(dirPath, { recursive: true });
    }
    const probe = path.join(dirPath, `.write-probe-${process.pid}`);
    fs.writeFileSync(probe, 'ok', 'utf-8');
    fs.unlinkSync(probe);
    return true;
  } catch {
    return false;
  }
}

/**
 * Resolve writable cache directory: prefers ./.cache, falls back to os.tmpdir()
 * on read-only serverless/container filesystems, or null for pure in-memory mode.
 */
function resolveCacheRoot(): string | null {
  if (globalForCache.__kanshanCacheRoot !== undefined) {
    return globalForCache.__kanshanCacheRoot;
  }

  const localRoot = path.join(process.cwd(), '.cache');
  if (tryInitWritableDir(localRoot)) {
    globalForCache.__kanshanCacheRoot = localRoot;
    return localRoot;
  }

  const tmpRoot = path.join(os.tmpdir(), 'kanshan-breaker-cache');
  if (tryInitWritableDir(tmpRoot)) {
    globalForCache.__kanshanCacheRoot = tmpRoot;
    return tmpRoot;
  }

  globalForCache.__kanshanCacheRoot = null;
  return null;
}

function getApiCacheDir(): string | null {
  const root = resolveCacheRoot();
  if (!root) return null;
  const dir = path.join(root, 'api');
  try {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    return dir;
  } catch {
    return null;
  }
}

function buildCacheFileName(namespace: string, key: string): string {
  const safePrefix = namespace.replace(/[^a-zA-Z0-9_-]/g, '_');
  const hash = crypto.createHash('sha256').update(key).digest('hex').slice(0, 20);
  return `${safePrefix}__${hash}.json`;
}

export const ASSESSMENT_CACHE_NAMESPACE = 'evidence_assessment_v2';
export const LOOKUP_CACHE_NAMESPACE = 'evidence_web_lookup_v2';

/**
 * Build a Route A assessment cache key that strictly separates:
 * - questionId
 * - source content version (evidenceVersion)
 * - reader context fingerprint
 * - rule/schema version
 * - optional session scope for personal context isolation
 */
export function buildAssessmentCacheKey(params: {
  questionId: string;
  evidenceVersion: string;
  contextFingerprint: string;
  ruleVersion: string;
  sessionScopeId?: string;
}): { cacheKey: string; ttlSeconds: number } {
  const hasPersonalContext = params.contextFingerprint !== 'ctx_none';
  const sessionSegment =
    hasPersonalContext && params.sessionScopeId
      ? `sess:${params.sessionScopeId.slice(0, 24)}`
      : hasPersonalContext
      ? 'sess:anon'
      : 'public';

  const cacheKey = [
    params.ruleVersion,
    params.questionId,
    params.evidenceVersion,
    params.contextFingerprint,
    sessionSegment,
  ].join('|');

  // Shorter TTL when personal context is attached; longer TTL for public context-free view
  return {
    cacheKey,
    ttlSeconds: hasPersonalContext ? 1800 : 21600,
  };
}

export function buildLookupCacheKey(params: {
  questionId: string;
  followUpId: string;
  contextFingerprint: string;
  searchQuery: string;
  ruleVersion: string;
  sessionScopeId?: string;
}): { cacheKey: string; ttlSeconds: number } {
  const hasPersonalContext = params.contextFingerprint !== 'ctx_none';
  const sessionSegment =
    hasPersonalContext && params.sessionScopeId
      ? `sess:${params.sessionScopeId.slice(0, 24)}`
      : 'public';

  const cacheKey = [
    params.ruleVersion,
    params.questionId,
    params.followUpId,
    params.contextFingerprint,
    params.searchQuery.trim().toLowerCase(),
    sessionSegment,
  ].join('|');

  return {
    cacheKey,
    ttlSeconds: hasPersonalContext ? 1800 : 21600,
  };
}

export function readApiCache<T>(
  namespace: string,
  key: string,
  bypass = false
): T | null {
  if (bypass) {
    cacheMetrics.misses += 1;
    return null;
  }

  const fileName = buildCacheFileName(namespace, key);

  // 1. Check in-memory mirror first
  const memEntry = memoryApiCache.get(fileName) as CacheEnvelope<T> | undefined;
  if (memEntry) {
    const ageSeconds = (Date.now() - memEntry.createdAt) / 1000;
    if (memEntry.ttlSeconds <= 0 || ageSeconds <= memEntry.ttlSeconds) {
      cacheMetrics.hits += 1;
      return memEntry.data;
    }
    memoryApiCache.delete(fileName);
  }

  // 2. Check disk cache (if writable or pre-existing ./.cache/api)
  const candidateDirs = [
    getApiCacheDir(),
    path.join(process.cwd(), '.cache', 'api'),
  ].filter((d): d is string => Boolean(d));

  for (const dir of candidateDirs) {
    const filePath = path.join(dir, fileName);
    if (!fs.existsSync(filePath)) continue;
    try {
      const raw = fs.readFileSync(filePath, 'utf-8');
      const parsed = JSON.parse(raw) as CacheEnvelope<T>;
      const ageSeconds = (Date.now() - parsed.createdAt) / 1000;
      if (parsed.ttlSeconds > 0 && ageSeconds > parsed.ttlSeconds) {
        continue;
      }
      memoryApiCache.set(fileName, parsed);
      cacheMetrics.hits += 1;
      return parsed.data;
    } catch {
      // Ignore malformed cache entry
    }
  }

  cacheMetrics.misses += 1;
  return null;
}

/**
 * Read cached entry even if TTL expired, strictly as a fallback when live upstream API fails or throttles.
 */
export function readStaleApiCache<T>(namespace: string, key: string): T | null {
  const fileName = buildCacheFileName(namespace, key);

  const memEntry = memoryApiCache.get(fileName) as CacheEnvelope<T> | undefined;
  if (memEntry) {
    return memEntry.data;
  }

  const candidateDirs = [
    getApiCacheDir(),
    path.join(process.cwd(), '.cache', 'api'),
  ].filter((d): d is string => Boolean(d));

  for (const dir of candidateDirs) {
    const filePath = path.join(dir, fileName);
    if (!fs.existsSync(filePath)) continue;
    try {
      const raw = fs.readFileSync(filePath, 'utf-8');
      const parsed = JSON.parse(raw) as CacheEnvelope<T>;
      return parsed.data;
    } catch {
      // Ignore malformed cache entry
    }
  }

  return null;
}

export function writeApiCache<T>(
  namespace: string,
  key: string,
  data: T,
  ttlSeconds = 86400
): void {
  const fileName = buildCacheFileName(namespace, key);
  const envelope: CacheEnvelope<T> = {
    key,
    createdAt: Date.now(),
    ttlSeconds,
    data,
  };
  memoryApiCache.set(fileName, envelope);

  const dir = getApiCacheDir();
  if (!dir) return;
  try {
    const filePath = path.join(dir, fileName);
    fs.writeFileSync(filePath, JSON.stringify(envelope, null, 2), 'utf-8');
  } catch {
    // Keep working via memoryApiCache even if disk write fails
  }
}

export function getCacheStats(): CacheStats {
  const dir = getApiCacheDir();
  let diskCount = 0;
  if (dir) {
    try {
      diskCount = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).length;
    } catch {
      diskCount = 0;
    }
  }
  return {
    totalEntries: Math.max(diskCount, memoryApiCache.size),
    hitCount: cacheMetrics.hits,
    missCount: cacheMetrics.misses,
    cacheDir: dir ? (dir.includes('kanshan-breaker-cache') ? 'tmp/api' : '.cache/api') : 'memory',
  };
}

/**
 * Sliding-window rate limiter (Gate #1 against automated AI slop flooding).
 */
export function checkRateLimit(
  bucketKey: string,
  limit = 60,
  windowSeconds = 600
): RateLimitStatus {
  const now = Date.now();
  const windowMs = windowSeconds * 1000;
  const existing = rateBuckets.get(bucketKey) ?? {
    timestamps: [],
    blockedCount: 0,
  };

  const activeTimestamps = existing.timestamps.filter((ts) => now - ts < windowMs);
  if (activeTimestamps.length >= limit) {
    existing.timestamps = activeTimestamps;
    existing.blockedCount += 1;
    rateBuckets.set(bucketKey, existing);
    const oldest = activeTimestamps[0] ?? now;
    return {
      allowed: false,
      remaining: 0,
      limit,
      windowSeconds,
      resetAt: oldest + windowMs,
      blockedCount: existing.blockedCount,
    };
  }

  activeTimestamps.push(now);
  existing.timestamps = activeTimestamps;
  rateBuckets.set(bucketKey, existing);
  const oldest = activeTimestamps[0] ?? now;
  return {
    allowed: true,
    remaining: Math.max(0, limit - activeTimestamps.length),
    limit,
    windowSeconds,
    resetAt: oldest + windowMs,
    blockedCount: existing.blockedCount,
  };
}

export function inspectRateLimit(
  bucketKey: string,
  limit = 60,
  windowSeconds = 600
): RateLimitStatus {
  const now = Date.now();
  const windowMs = windowSeconds * 1000;
  const existing = rateBuckets.get(bucketKey);
  if (!existing) {
    return {
      allowed: true,
      remaining: limit,
      limit,
      windowSeconds,
      resetAt: now + windowMs,
      blockedCount: 0,
    };
  }

  const activeTimestamps = existing.timestamps.filter((ts) => now - ts < windowMs);
  const oldest = activeTimestamps[0] ?? now;
  return {
    allowed: activeTimestamps.length < limit,
    remaining: Math.max(0, limit - activeTimestamps.length),
    limit,
    windowSeconds,
    resetAt: oldest + windowMs,
    blockedCount: existing.blockedCount,
  };
}

export function loadPresetsIndex(): PresetsIndexFile {
  if (!fs.existsSync(PRESETS_FILE)) {
    return {
      version: '1.0.0',
      generatedAt: new Date().toISOString(),
      insiderProfiles: [],
      demandBoard: [],
      presets: [],
    };
  }
  const raw = fs.readFileSync(PRESETS_FILE, 'utf-8');
  return JSON.parse(raw) as PresetsIndexFile;
}

function getDemandPoolFile(): string | null {
  const root = resolveCacheRoot();
  return root ? path.join(root, 'demand-pool.json') : null;
}

function getVerifiedVaultFile(): string | null {
  const root = resolveCacheRoot();
  return root ? path.join(root, 'verified-knowledge.json') : null;
}

export function getDemandBoard(): DemandBountyItem[] {
  if (globalForCache.__kanshanMemoryDemandBoard && globalForCache.__kanshanMemoryDemandBoard.length > 0) {
    return globalForCache.__kanshanMemoryDemandBoard;
  }

  const demandPoolFile = getDemandPoolFile();
  if (demandPoolFile && fs.existsSync(demandPoolFile)) {
    try {
      const raw = fs.readFileSync(demandPoolFile, 'utf-8');
      const items = JSON.parse(raw) as DemandBountyItem[];
      if (Array.isArray(items) && items.length > 0) {
        globalForCache.__kanshanMemoryDemandBoard = items;
        return items;
      }
    } catch {
      // Fall through to re-seed from presets
    }
  }

  const presets = loadPresetsIndex();
  const seeded = presets.demandBoard ?? [];
  globalForCache.__kanshanMemoryDemandBoard = seeded;
  if (demandPoolFile) {
    try {
      fs.writeFileSync(demandPoolFile, JSON.stringify(seeded, null, 2), 'utf-8');
    } catch {
      // Ignore write failure on read-only FS
    }
  }
  return seeded;
}

export function saveDemandBoard(items: DemandBountyItem[]): void {
  globalForCache.__kanshanMemoryDemandBoard = items;
  const demandPoolFile = getDemandPoolFile();
  if (!demandPoolFile) return;
  try {
    fs.writeFileSync(demandPoolFile, JSON.stringify(items, null, 2), 'utf-8');
  } catch {
    // Keep working via in-memory board
  }
}

export function incrementDemandAsk(targetIdOrQuestionId: string): {
  board: DemandBountyItem[];
  updatedItem: DemandBountyItem | null;
  triggeredBounty: boolean;
} {
  const board = getDemandBoard();
  let updatedItem: DemandBountyItem | null = null;
  let triggeredBounty = false;

  const nextBoard = board.map((item) => {
    if (item.id !== targetIdOrQuestionId && item.questionId !== targetIdOrQuestionId) {
      return item;
    }
    const nextAskCount = item.askCount + 1;
    const crossedThreshold = item.status === 'OPEN' && nextAskCount >= item.threshold;
    if (crossedThreshold) {
      triggeredBounty = true;
    }
    updatedItem = {
      ...item,
      askCount: nextAskCount,
      status: crossedThreshold ? 'BOUNTY_ACTIVE' : item.status,
      lastAskedAt: new Date().toISOString(),
    };
    return updatedItem;
  });

  saveDemandBoard(nextBoard);
  return { board: nextBoard, updatedItem, triggeredBounty };
}

export function markDemandSolved(
  questionId: string,
  solverLabel = '一线认证内行'
): DemandBountyItem[] {
  const board = getDemandBoard();
  const nextBoard = board.map((item) => {
    if (item.questionId !== questionId && item.id !== questionId) {
      return item;
    }
    return {
      ...item,
      status: 'SOLVED' as const,
      solvedBy: solverLabel,
      lastAskedAt: new Date().toISOString(),
    };
  });
  saveDemandBoard(nextBoard);
  return nextBoard;
}

export function resetDemandBoardToPresets(): DemandBountyItem[] {
  const presets = loadPresetsIndex();
  const seeded = presets.demandBoard ?? [];
  saveDemandBoard(seeded);
  globalForCache.__kanshanMemoryVault = DEFAULT_INSIDER_NOTES;
  const vaultFile = getVerifiedVaultFile();
  if (vaultFile) {
    try {
      fs.writeFileSync(
        vaultFile,
        JSON.stringify(DEFAULT_INSIDER_NOTES, null, 2),
        'utf-8'
      );
    } catch {
      // Keep working via in-memory vault
    }
  }
  return seeded;
}

export function syncBountyReportToBoard(report: BlindSpotReport): DemandBountyItem[] {
  const board = getDemandBoard();
  let matched = false;
  const nextBoard = board.map((item) => {
    if (item.questionId !== report.questionId) {
      return item;
    }
    matched = true;
    const gaps = report.blindSpots.map((b) => b.title).slice(0, 3);
    return {
      ...item,
      unsolvedGaps: gaps.length > 0 ? gaps : item.unsolvedGaps,
      bountySummary:
        item.status === 'OPEN'
          ? item.bountySummary
          : report.bountyBulletin || item.bountySummary,
    };
  });
  if (matched) {
    saveDemandBoard(nextBoard);
  }
  return nextBoard;
}

const DEFAULT_INSIDER_NOTES: KnowledgeSnippet[] = [
  {
    id: 'kb-agent-cache-billing',
    title: '生产级 Agent Prompt Cache 压测与 Token 账单笔记',
    summary:
      '51 次连续工具调用实测：保持静态 System Prompt + Tools Schema 前缀不变时，Anthropic/DeepSeek 缓存命中率可达 90.6%，单次复杂任务成本从 $30.4 降至 $4.8；一旦在 System Prompt 注入动态时间戳或乱序拼接 MCP 工具定义，缓存命中率瞬间跌至 12% 以下。',
    metricsTag: '命中率 90.6% · 成本 $30→$4.8',
    source: 'insider_note',
    updatedAt: '2026-11-17T20:00:00+08:00',
  },
  {
    id: 'kb-agent-retry-circuit',
    title: '凌晨 3.1 万次死循环重试事故复盘与熔断配置',
    summary:
      '真实生产故障：子 Agent 调用文件编辑工具遇到并发写锁报错后，因未设置基于相同 Error Hash 的指数退避与最大重试硬上限，6 小时内触发 31,400 次重试，直接烧穿 $4,700 账单。修复红线：单工具连续 3 次同类报错强制熔断并挂起人工审批。',
    metricsTag: '3.1万次重试 · $4700止损线',
    source: 'insider_note',
    updatedAt: '2026-11-17T20:10:00+08:00',
  },
  {
    id: 'kb-hardware-evt-yield',
    title: '湾区消费电子出海 EVT/DVT/PVT 良率与改模台账',
    summary:
      '深圳供应链实操底线：EVT 阶段结构件直通率通常仅 62%~70%，每次 T1/T2 改模周期至少 14 天、单套硬模修改费 3.5万~8万 RMB；FCC ID + CE RED 含辐射摸底整改必须预留 6~8 周缓冲，海外众筹首批备件率不得低于 8.5%。',
    metricsTag: '良率 62%→94% · 备件率 8.5%',
    source: 'insider_note',
    updatedAt: '2026-11-17T20:20:00+08:00',
  },
  {
    id: 'kb-clinical-missing-data',
    title: '三甲多中心回顾性队列：缺失值多重插补与审稿回复规范',
    summary:
      '当核心协变量缺失率在 5%~20% 时，直接整行删除（Complete Case Analysis）会被 JCE/BMJ 审稿人直接拒稿；标准做法是采用 MICE（m=20）进行多重插补，同时必须附带完整病例集与插补集的 SMD（标准化均数差 < 0.1）敏感性对比表。',
    metricsTag: '缺失率 5-20% · MICE m=20 · SMD<0.1',
    source: 'insider_note',
    updatedAt: '2026-11-17T20:30:00+08:00',
  },
];

export function getVerifiedKnowledgeVault(): KnowledgeSnippet[] {
  if (globalForCache.__kanshanMemoryVault && globalForCache.__kanshanMemoryVault.length > 0) {
    return globalForCache.__kanshanMemoryVault;
  }

  const vaultFile = getVerifiedVaultFile();
  if (vaultFile && fs.existsSync(vaultFile)) {
    try {
      const raw = fs.readFileSync(vaultFile, 'utf-8');
      const parsed = JSON.parse(raw) as KnowledgeSnippet[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        globalForCache.__kanshanMemoryVault = parsed;
        return parsed;
      }
    } catch {
      // Fall through to seed default insider notes
    }
  }

  globalForCache.__kanshanMemoryVault = DEFAULT_INSIDER_NOTES;
  if (vaultFile) {
    try {
      fs.writeFileSync(
        vaultFile,
        JSON.stringify(DEFAULT_INSIDER_NOTES, null, 2),
        'utf-8'
      );
    } catch {
      // Ignore write failure on read-only FS
    }
  }
  return DEFAULT_INSIDER_NOTES;
}

export function appendVerifiedKnowledgeSnippet(snippet: KnowledgeSnippet): KnowledgeSnippet[] {
  const current = getVerifiedKnowledgeVault();
  const filtered = current.filter((item) => item.id !== snippet.id);
  const next = [snippet, ...filtered];
  globalForCache.__kanshanMemoryVault = next;
  const vaultFile = getVerifiedVaultFile();
  if (vaultFile) {
    try {
      fs.writeFileSync(vaultFile, JSON.stringify(next, null, 2), 'utf-8');
    } catch {
      // Keep working via in-memory vault
    }
  }
  return next;
}
