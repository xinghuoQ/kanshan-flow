import { NextRequest, NextResponse } from 'next/server';
import {
  buildZhihuAuthorizeRequest,
  getOAuthSessionFromRequest,
  isHttpsRequest,
  OAUTH_STATE_COOKIE,
  resolvePublicOrigin,
} from '@/lib/oauth-session';
import { isOAuthConfigured } from '@/lib/zhihu-client';
import type { ZhihuAuthStatus } from '@/types/domain';

export async function GET(req: NextRequest) {
  const configured = isOAuthConfigured();
  const session = getOAuthSessionFromRequest(req);
  const wantLoginRedirect = req.nextUrl.searchParams.get('login') === '1';

  if (wantLoginRedirect) {
    const publicOrigin = resolvePublicOrigin(req);
    if (!configured) {
      return NextResponse.redirect(
        new URL('/?auth_error=oauth_not_configured', publicOrigin)
      );
    }

    const { authorizeUrl, state } = buildZhihuAuthorizeRequest(publicOrigin);
    const res = NextResponse.redirect(authorizeUrl);
    const secure = isHttpsRequest(req);
    res.cookies.set(OAUTH_STATE_COOKIE, state, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      secure,
      maxAge: 600,
    });
    return res;
  }

  const payload: ZhihuAuthStatus = {
    configured,
    loggedIn: Boolean(session),
    mode: session ? 'oauth' : 'access_secret_fallback',
    user: session?.user ?? null,
    authorizeUrl: configured ? '/api/auth/zhihu?login=1' : undefined,
    message: !configured
      ? 'OAuth 待 12-05 官方开放激活，当前使用号主直连与免登录体验模式。'
      : session
      ? `已登录知乎账号：${session.user.fullname}`
      : '知乎 OAuth 已就绪，可点击登录获取个人授权画像。',
  };

  return NextResponse.json(payload);
}
