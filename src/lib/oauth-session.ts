import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { NextRequest } from 'next/server';
import type { ZhihuOAuthUser } from '@/types/domain';

export const OAUTH_SESSION_COOKIE = 'zhihu_session_id';
export const OAUTH_STATE_COOKIE = 'zhihu_oauth_state';
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;

export interface OAuthServerSession {
  sessionId: string;
  accessToken: string;
  expiresAt: number;
  createdAt: number;
  user: ZhihuOAuthUser;
}

const globalForOAuth = globalThis as typeof globalThis & {
  __kanshanOAuthSessions?: Map<string, OAuthServerSession>;
  __kanshanOAuthHmacSecret?: string;
  __kanshanOAuthSessionDir?: string | null;
};

const sessionMap =
  globalForOAuth.__kanshanOAuthSessions ?? new Map<string, OAuthServerSession>();
globalForOAuth.__kanshanOAuthSessions = sessionMap;

function getHmacSecret(): string {
  const configured =
    process.env.ZHIHU_OAUTH_APP_KEY?.trim() ||
    process.env.ZHIHU_ACCESS_SECRET?.trim();
  if (configured) return configured;
  if (!globalForOAuth.__kanshanOAuthHmacSecret) {
    globalForOAuth.__kanshanOAuthHmacSecret = crypto
      .randomBytes(32)
      .toString('hex');
  }
  return globalForOAuth.__kanshanOAuthHmacSecret;
}

function resolveSessionDir(): string | null {
  if (globalForOAuth.__kanshanOAuthSessionDir !== undefined) {
    return globalForOAuth.__kanshanOAuthSessionDir;
  }
  const candidates = [
    path.join(process.cwd(), '.cache'),
    path.join(os.tmpdir(), 'kanshan-breaker-cache'),
  ];
  for (const dir of candidates) {
    try {
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const probe = path.join(dir, `.oauth-probe-${process.pid}`);
      fs.writeFileSync(probe, 'ok', 'utf-8');
      fs.unlinkSync(probe);
      globalForOAuth.__kanshanOAuthSessionDir = dir;
      return dir;
    } catch {
      // Try next directory
    }
  }
  globalForOAuth.__kanshanOAuthSessionDir = null;
  return null;
}

function persistSessionMap(): void {
  const dir = resolveSessionDir();
  if (!dir) return;
  try {
    const filePath = path.join(dir, 'oauth-sessions.json');
    const now = Date.now();
    const active = Array.from(sessionMap.values()).filter(
      (s) => s.expiresAt > now
    );
    fs.writeFileSync(filePath, JSON.stringify(active), 'utf-8');
  } catch {
    // Non-fatal on read-only FS
  }
}

function hydrateSessionMapIfNeeded(): void {
  if (sessionMap.size > 0) return;
  const dir = resolveSessionDir();
  if (!dir) return;
  const filePath = path.join(dir, 'oauth-sessions.json');
  if (!fs.existsSync(filePath)) return;
  try {
    const raw = fs.readFileSync(filePath, 'utf-8');
    const list = JSON.parse(raw) as OAuthServerSession[];
    const now = Date.now();
    for (const item of list) {
      if (item?.sessionId && item.expiresAt > now) {
        sessionMap.set(item.sessionId, item);
      }
    }
  } catch {
    // Ignore malformed file
  }
}

function safeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf-8');
  const bufB = Buffer.from(b, 'utf-8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function createSignedOAuthState(): string {
  const nonce = crypto.randomBytes(16).toString('hex');
  const ts = Date.now().toString(36);
  const payload = `${nonce}.${ts}`;
  const sig = crypto
    .createHmac('sha256', getHmacSecret())
    .update(payload)
    .digest('hex')
    .slice(0, 24);
  return `${payload}.${sig}`;
}

export function verifySignedOAuthState(token: string | undefined): boolean {
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  const [nonce, tsRaw, sig] = parts;
  if (!nonce || !tsRaw || !sig) return false;

  const ts = Number.parseInt(tsRaw, 36);
  if (!Number.isFinite(ts) || Date.now() - ts > OAUTH_STATE_TTL_MS) {
    return false;
  }

  const expectedSig = crypto
    .createHmac('sha256', getHmacSecret())
    .update(`${nonce}.${tsRaw}`)
    .digest('hex')
    .slice(0, 24);
  return safeEqualStrings(sig, expectedSig);
}

export function resolveOAuthRedirectUri(origin: string): string {
  const configured = process.env.ZHIHU_OAUTH_REDIRECT_URI?.trim();
  if (configured) return configured;
  return `${origin.replace(/\/$/, '')}/api/auth/zhihu/callback`;
}

export function buildZhihuAuthorizeRequest(origin: string): {
  authorizeUrl: string;
  redirectUri: string;
  state: string;
} {
  const appId = process.env.ZHIHU_OAUTH_APP_ID?.trim() ?? '';
  const redirectUri = resolveOAuthRedirectUri(origin);
  const state = createSignedOAuthState();
  const url = new URL('https://openapi.zhihu.com/authorize');
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('app_id', appId);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('state', state);
  return {
    authorizeUrl: url.toString(),
    redirectUri,
    state,
  };
}

/**
 * Safely wraps unquoted large integer values of a JSON key (e.g. "uid": 969570047710216200)
 * in quotes BEFORE JSON.parse so 64-bit IDs never lose precision in JS Number.
 */
export function quoteNumericJsonField(
  rawJson: string,
  targetKey = 'uid'
): string {
  let out = '';
  let i = 0;
  let inString = false;
  let escaped = false;

  while (i < rawJson.length) {
    const ch = rawJson[i];
    if (inString) {
      out += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      i += 1;
      continue;
    }

    if (ch === '"') {
      // Read entire string literal to inspect if it's `"uid"` followed by `: <int>`
      let j = i + 1;
      let strEsc = false;
      while (j < rawJson.length) {
        const c2 = rawJson[j];
        if (strEsc) {
          strEsc = false;
        } else if (c2 === '\\') {
          strEsc = true;
        } else if (c2 === '"') {
          break;
        }
        j += 1;
      }
      const keyToken = rawJson.slice(i, j + 1);
      out += keyToken;
      i = j + 1;

      if (keyToken === `"${targetKey}"`) {
        let k = i;
        while (k < rawJson.length && /\s/.test(rawJson[k])) k += 1;
        if (rawJson[k] === ':') {
          k += 1;
          while (k < rawJson.length && /\s/.test(rawJson[k])) k += 1;
          const numMatch = rawJson.slice(k).match(/^-?\d+(?=\s*[,}\]])/);
          if (numMatch) {
            out += rawJson.slice(i, k);
            out += `"${numMatch[0]}"`;
            i = k + numMatch[0].length;
          }
        }
      }
      continue;
    }

    out += ch;
    i += 1;
  }

  return out;
}

export function parseZhihuUserPayloadLossless(rawText: string): {
  ok: true;
  user: ZhihuOAuthUser;
} | {
  ok: false;
  error: string;
} {
  try {
    const losslessText = quoteNumericJsonField(rawText, 'uid');
    const parsed = JSON.parse(losslessText) as Record<string, unknown>;

    const bizCode =
      typeof parsed.code === 'number' ? parsed.code : undefined;
    // Per Zhihu 2077 OAuth observations, code === 20000 or 0 means success; 404 etc. means error
    if (bizCode !== undefined && bizCode !== 0 && bizCode !== 20000) {
      const errMsg =
        typeof parsed.data === 'string'
          ? parsed.data
          : typeof parsed.message === 'string'
          ? parsed.message
          : `Zhihu user API code ${bizCode}`;
      return { ok: false, error: errMsg };
    }

    const candidate =
      parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data)
        ? (parsed.data as Record<string, unknown>)
        : parsed.Data && typeof parsed.Data === 'object' && !Array.isArray(parsed.Data)
        ? (parsed.Data as Record<string, unknown>)
        : parsed.user && typeof parsed.user === 'object' && !Array.isArray(parsed.user)
        ? (parsed.user as Record<string, unknown>)
        : parsed;

    const uidRaw = candidate.uid ?? candidate.Uid ?? candidate.id;
    const uid = uidRaw !== undefined && uidRaw !== null ? String(uidRaw).trim() : '';
    const hashRaw = candidate.hash_id ?? candidate.HashId ?? candidate.url_token;
    const hashId =
      hashRaw !== undefined && hashRaw !== null ? String(hashRaw).trim() : '';
    const nameRaw =
      candidate.fullname ?? candidate.Fullname ?? candidate.name ?? candidate.Name;
    const fullname =
      nameRaw !== undefined && nameRaw !== null ? String(nameRaw).trim() : '';

    if (!uid && !hashId && !fullname) {
      return { ok: false, error: 'Zhihu /user payload missing user identity' };
    }

    const avatarRaw =
      candidate.avatar_path ?? candidate.avatar_url ?? candidate.AvatarUrl;
    const headlineRaw = candidate.headline ?? candidate.Headline;
    const descRaw = candidate.description ?? candidate.Description;
    const urlRaw = candidate.url ?? candidate.Url;

    return {
      ok: true,
      user: {
        uid,
        hashId,
        fullname: fullname || '知乎用户',
        gender: candidate.gender ? String(candidate.gender) : undefined,
        headline: headlineRaw ? String(headlineRaw) : undefined,
        description: descRaw ? String(descRaw) : undefined,
        avatarPath: avatarRaw ? String(avatarRaw) : undefined,
        url: urlRaw ? String(urlRaw) : undefined,
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Invalid user JSON',
    };
  }
}

export async function exchangeZhihuCodeForToken(params: {
  code: string;
  redirectUri: string;
}): Promise<{ accessToken: string; expiresIn: number }> {
  const appId = process.env.ZHIHU_OAUTH_APP_ID?.trim() ?? '';
  const appKey = process.env.ZHIHU_OAUTH_APP_KEY?.trim() ?? '';
  if (!appId || !appKey) {
    throw new Error('ZHIHU_OAUTH_APP_ID or ZHIHU_OAUTH_APP_KEY missing');
  }

  const form = new URLSearchParams();
  form.set('app_id', appId);
  form.set('app_key', appKey);
  form.set('grant_type', 'authorization_code');
  form.set('redirect_uri', params.redirectUri);
  form.set('code', params.code);

  const res = await fetch('https://openapi.zhihu.com/access_token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: form.toString(),
    cache: 'no-store',
    signal: AbortSignal.timeout(15000),
  });

  const rawText = await res.text();
  if (!res.ok) {
    throw new Error(`Token exchange HTTP ${res.status}`);
  }

  const parsed = JSON.parse(rawText) as Record<string, unknown>;
  const dataObj =
    parsed.data && typeof parsed.data === 'object'
      ? (parsed.data as Record<string, unknown>)
      : parsed.Data && typeof parsed.Data === 'object'
      ? (parsed.Data as Record<string, unknown>)
      : parsed;

  const accessToken =
    typeof dataObj.access_token === 'string'
      ? dataObj.access_token.trim()
      : typeof parsed.access_token === 'string'
      ? parsed.access_token.trim()
      : '';
  const expiresIn = Number(dataObj.expires_in ?? parsed.expires_in ?? 3600);

  if (!accessToken) {
    throw new Error(
      typeof parsed.message === 'string'
        ? parsed.message
        : 'Zhihu access_token missing in response'
    );
  }

  return {
    accessToken,
    expiresIn: Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn : 3600,
  };
}

export async function fetchZhihuOAuthUser(
  accessToken: string
): Promise<ZhihuOAuthUser> {
  const accessSecret = process.env.ZHIHU_ACCESS_SECRET?.trim() ?? '';
  const headerCandidates: Record<string, string>[] = [];
  if (accessSecret) {
    headerCandidates.push({
      Authorization: `Bearer ${accessSecret}`,
      'X-OAuth-Token': accessToken,
      'X-Request-Timestamp': Math.floor(Date.now() / 1000).toString(),
      'Content-Type': 'application/json',
    });
  }
  headerCandidates.push({
    Authorization: `Bearer ${accessToken}`,
  });

  for (const headers of headerCandidates) {
    try {
      const res = await fetch('https://openapi.zhihu.com/user', {
        method: 'GET',
        headers,
        cache: 'no-store',
        signal: AbortSignal.timeout(12000),
      });
      if (!res.ok) continue;
      const rawText = await res.text();
      const result = parseZhihuUserPayloadLossless(rawText);
      if (result.ok) {
        return result.user;
      }
    } catch {
      // Try next header format or graceful fallback
    }
  }

  return {
    uid: '',
    hashId: '',
    fullname: '知乎已授权用户',
  };
}

function deriveSealKey(): Buffer {
  return crypto
    .createHash('sha256')
    .update(`kanshan-oauth-seal-v2:${getHmacSecret()}`)
    .digest();
}

function sealSessionToken(session: Omit<OAuthServerSession, 'sessionId'>): string | null {
  try {
    const compact = {
      t: session.accessToken,
      e: session.expiresAt,
      c: session.createdAt,
      u: {
        uid: session.user.uid,
        hashId: session.user.hashId,
        fullname: session.user.fullname.slice(0, 60),
        headline: session.user.headline?.slice(0, 100),
        avatarPath: session.user.avatarPath?.slice(0, 260),
        url: session.user.url?.slice(0, 200),
      },
    };
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', deriveSealKey(), iv);
    const ct = Buffer.concat([
      cipher.update(JSON.stringify(compact), 'utf8'),
      cipher.final(),
    ]);
    const tag = cipher.getAuthTag();
    const token = `v2.${iv.toString('base64url')}.${tag.toString('base64url')}.${ct.toString('base64url')}`;
    return token.length <= 3600 ? token : null;
  } catch {
    return null;
  }
}

function unsealSessionToken(token: string): OAuthServerSession | null {
  if (!token.startsWith('v2.')) return null;
  const parts = token.split('.');
  if (parts.length !== 4) return null;
  try {
    const iv = Buffer.from(parts[1], 'base64url');
    const tag = Buffer.from(parts[2], 'base64url');
    const ct = Buffer.from(parts[3], 'base64url');
    const decipher = crypto.createDecipheriv('aes-256-gcm', deriveSealKey(), iv);
    decipher.setAuthTag(tag);
    const plain = Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(plain) as {
      t?: string;
      e?: number;
      c?: number;
      u?: ZhihuOAuthUser;
    };
    if (!parsed.t || !parsed.e || Date.now() >= parsed.e || !parsed.u) {
      return null;
    }
    return {
      sessionId: token,
      accessToken: parsed.t,
      expiresAt: parsed.e,
      createdAt: parsed.c ?? Date.now(),
      user: {
        uid: parsed.u.uid ?? '',
        hashId: parsed.u.hashId ?? '',
        fullname: parsed.u.fullname || '知乎用户',
        headline: parsed.u.headline,
        avatarPath: parsed.u.avatarPath,
        url: parsed.u.url,
      },
    };
  } catch {
    return null;
  }
}

export function createOAuthSession(params: {
  accessToken: string;
  expiresIn: number;
  user: ZhihuOAuthUser;
}): OAuthServerSession {
  hydrateSessionMapIfNeeded();
  const now = Date.now();
  const expiresAt = now + params.expiresIn * 1000;
  const sealed = sealSessionToken({
    accessToken: params.accessToken,
    createdAt: now,
    expiresAt,
    user: params.user,
  });
  const sessionId = sealed ?? crypto.randomBytes(24).toString('hex');
  const session: OAuthServerSession = {
    sessionId,
    accessToken: params.accessToken,
    createdAt: now,
    expiresAt,
    user: params.user,
  };
  sessionMap.set(sessionId, session);
  persistSessionMap();
  return session;
}

export function getOAuthSessionById(
  sessionId: string | undefined
): OAuthServerSession | null {
  if (!sessionId) return null;
  hydrateSessionMapIfNeeded();
  const cached = sessionMap.get(sessionId);
  if (cached) {
    if (Date.now() >= cached.expiresAt) {
      sessionMap.delete(sessionId);
      persistSessionMap();
      return null;
    }
    return cached;
  }
  const unsealed = unsealSessionToken(sessionId);
  if (unsealed) {
    sessionMap.set(sessionId, unsealed);
    return unsealed;
  }
  return null;
}

export function getOAuthSessionFromRequest(
  req: NextRequest
): OAuthServerSession | null {
  const sessionId = req.cookies.get(OAUTH_SESSION_COOKIE)?.value;
  return getOAuthSessionById(sessionId);
}

export function deleteOAuthSessionById(sessionId: string | undefined): void {
  if (!sessionId) return;
  hydrateSessionMapIfNeeded();
  sessionMap.delete(sessionId);
  persistSessionMap();
}

export function resolvePublicOrigin(req: NextRequest): string {
  const configured = process.env.ZHIHU_OAUTH_REDIRECT_URI?.trim();
  if (configured) {
    try {
      return new URL(configured).origin;
    } catch {
      // fall through
    }
  }
  const fwdHost = (
    req.headers.get('x-forwarded-host') ||
    req.headers.get('host') ||
    ''
  )
    .split(',')[0]
    .trim();
  const fwdProto = (
    req.headers.get('x-forwarded-proto') ||
    req.nextUrl.protocol.replace(':', '') ||
    'https'
  )
    .split(',')[0]
    .trim();
  if (
    fwdHost &&
    !fwdHost.startsWith('localhost') &&
    !fwdHost.startsWith('127.0.0.1') &&
    !fwdHost.startsWith('0.0.0.0')
  ) {
    return `${fwdProto}://${fwdHost}`;
  }
  return req.nextUrl.origin;
}

export function isHttpsRequest(req: NextRequest): boolean {
  return (
    resolvePublicOrigin(req).startsWith('https://') ||
    req.nextUrl.protocol === 'https:' ||
    req.headers.get('x-forwarded-proto') === 'https'
  );
}
