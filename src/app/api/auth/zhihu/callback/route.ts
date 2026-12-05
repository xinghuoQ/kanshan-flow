import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import {
  createOAuthSession,
  exchangeZhihuCodeForToken,
  fetchZhihuOAuthUser,
  isHttpsRequest,
  OAUTH_SESSION_COOKIE,
  OAUTH_STATE_COOKIE,
  resolveOAuthRedirectUri,
  resolvePublicOrigin,
  verifySignedOAuthState,
} from '@/lib/oauth-session';
import { isOAuthConfigured } from '@/lib/zhihu-client';

function clearStateCookie(res: NextResponse, secure: boolean): void {
  res.cookies.set(OAUTH_STATE_COOKIE, '', {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure,
    maxAge: 0,
  });
}

function redirectWithAuthError(
  req: NextRequest,
  errorCode: string
): NextResponse {
  const target = new URL('/', resolvePublicOrigin(req));
  target.searchParams.set('auth_error', errorCode);
  const res = NextResponse.redirect(target);
  clearStateCookie(res, isHttpsRequest(req));
  return res;
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf-8');
  const bufB = Buffer.from(b, 'utf-8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export async function GET(req: NextRequest) {
  if (!isOAuthConfigured()) {
    return redirectWithAuthError(req, 'oauth_not_configured');
  }

  const { searchParams } = req.nextUrl;
  const code = (
    searchParams.get('authorization_code') ||
    searchParams.get('code') ||
    ''
  ).trim();
  const returnedState = searchParams.get('state')?.trim() || '';
  const cookieState = req.cookies.get(OAUTH_STATE_COOKIE)?.value;

  // Validate server-issued signed state cookie; if Zhihu returns `state`, require exact match.
  // Note: Zhihu 2077 OAuth tests observed callbacks omitting `state`, so absent `state` falls back to
  // verifying the short-lived HMAC-signed HttpOnly state cookie unless ZHIHU_OAUTH_STRICT_STATE=1.
  if (!verifySignedOAuthState(cookieState)) {
    return redirectWithAuthError(req, 'invalid_state');
  }
  if (returnedState && !safeEqual(returnedState, cookieState!)) {
    return redirectWithAuthError(req, 'state_mismatch');
  }
  if (!returnedState && process.env.ZHIHU_OAUTH_STRICT_STATE === '1') {
    return redirectWithAuthError(req, 'missing_state');
  }

  if (!code) {
    return redirectWithAuthError(req, 'missing_authorization_code');
  }

  try {
    const publicOrigin = resolvePublicOrigin(req);
    const redirectUri = resolveOAuthRedirectUri(publicOrigin);
    const tokenRes = await exchangeZhihuCodeForToken({ code, redirectUri });
    const user = await fetchZhihuOAuthUser(tokenRes.accessToken);
    const session = createOAuthSession({
      accessToken: tokenRes.accessToken,
      expiresIn: tokenRes.expiresIn,
      user,
    });

    const successUrl = new URL('/', publicOrigin);
    successUrl.searchParams.set('auth', 'ok');
    const res = NextResponse.redirect(successUrl);
    const secure = isHttpsRequest(req);

    clearStateCookie(res, secure);
    res.cookies.set(OAUTH_SESSION_COOKIE, session.sessionId, {
      httpOnly: true,
      sameSite: secure ? 'none' : 'lax',
      path: '/',
      secure,
      maxAge: tokenRes.expiresIn,
    });
    return res;
  } catch {
    return redirectWithAuthError(req, 'oauth_exchange_failed');
  }
}
