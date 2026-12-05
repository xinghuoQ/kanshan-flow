import { NextRequest, NextResponse } from 'next/server';
import { getOAuthSessionFromRequest } from '@/lib/oauth-session';
import { isDeepSeekConfigured, isOAuthConfigured, isZhihuConfigured } from '@/lib/zhihu-client';

export async function GET(req: NextRequest) {
  const session = getOAuthSessionFromRequest(req);
  const envStatus = {
    zhihuConfigured: isZhihuConfigured(),
    deepseekConfigured: isDeepSeekConfigured(),
    oauthConfigured: isOAuthConfigured(),
  };

  if (!session) {
    return NextResponse.json(
      {
        signedIn: false,
        user: null,
        suggestedContextTags: [],
        envStatus,
      },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  }

  const tags: string[] = [];
  if (session.user.headline) {
    tags.push(session.user.headline.slice(0, 16));
  }
  if (session.user.description) {
    tags.push(session.user.description.slice(0, 16));
  }

  return NextResponse.json(
    {
      signedIn: true,
      user: {
        fullname: session.user.fullname,
        headline: session.user.headline ?? '',
        avatarPath: session.user.avatarPath ?? '',
      },
      suggestedContextTags: tags.slice(0, 3),
      envStatus,
    },
    { headers: { 'Cache-Control': 'no-store, max-age=0' } }
  );
}
