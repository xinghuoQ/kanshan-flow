import { NextRequest, NextResponse } from 'next/server';
import {
  deleteOAuthSessionById,
  isHttpsRequest,
  OAUTH_SESSION_COOKIE,
  OAUTH_STATE_COOKIE,
  resolvePublicOrigin,
} from '@/lib/oauth-session';

function clearAuthCookies(req: NextRequest, res: NextResponse): void {
  const sessionId = req.cookies.get(OAUTH_SESSION_COOKIE)?.value;
  deleteOAuthSessionById(sessionId);

  const secure = isHttpsRequest(req);
  res.cookies.set(OAUTH_SESSION_COOKIE, '', {
    httpOnly: true,
    sameSite: secure ? 'none' : 'lax',
    path: '/',
    secure,
    maxAge: 0,
  });
  res.cookies.set(OAUTH_STATE_COOKIE, '', {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure,
    maxAge: 0,
  });
}

export async function POST(req: NextRequest) {
  const res = NextResponse.json({ ok: true, loggedIn: false });
  clearAuthCookies(req, res);
  return res;
}

export async function GET(req: NextRequest) {
  const res = NextResponse.redirect(new URL('/', resolvePublicOrigin(req)));
  clearAuthCookies(req, res);
  return res;
}
