import { NextRequest, NextResponse } from 'next/server';
import { checkRateLimit } from '@/lib/cache';
import {
  buildAgentFrameworkShowcaseGraph,
  generateDecisionFlowGraph,
} from '@/lib/flow-engine';
import { getOAuthSessionFromRequest } from '@/lib/oauth-session';
import {
  NoZhihuResultsError,
  ZhihuServiceUnavailableError,
} from '@/lib/zhihu-client';

function getClientKey(req: NextRequest): string {
  const forwarded = req.headers.get('x-forwarded-for');
  const ip = forwarded ? forwarded.split(',')[0].trim() : 'local-dev';
  return `flow-generate:${ip}`;
}

export async function GET() {
  const graph = buildAgentFrameworkShowcaseGraph();
  return NextResponse.json(graph);
}

export async function POST(req: NextRequest) {
  const rate = checkRateLimit(getClientKey(req), 25, 600);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: '请求过于频繁，请稍候片刻再试。' },
      { status: 429 }
    );
  }

  let body: {
    topicOrUrl?: string;
    hintTitle?: string;
    userCondition?: string;
    presetId?: string;
    bypassCache?: boolean;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: '请求体 JSON 格式错误。' }, { status: 400 });
  }

  const topicOrUrl = (body.topicOrUrl ?? '').trim();
  if (!topicOrUrl && !body.presetId) {
    return NextResponse.json(
      { error: '请输入你想推演的决策问题或知乎链接。' },
      { status: 400 }
    );
  }

  const oauthSession = getOAuthSessionFromRequest(req);

  try {
    const graph = await generateDecisionFlowGraph({
      topicOrUrl: topicOrUrl || '有人调研过各大公司开源的AI Agent开发框架吗？',
      hintTitle: typeof body.hintTitle === 'string' ? body.hintTitle.trim() : undefined,
      userCondition: body.userCondition,
      presetId: body.presetId,
      oauthToken: oauthSession?.accessToken,
      userId: oauthSession?.user.uid || oauthSession?.user.hashId,
      bypassCache: Boolean(body.bypassCache),
    });
    return NextResponse.json(graph);
  } catch (err) {
    if (err instanceof NoZhihuResultsError) {
      return NextResponse.json(
        {
          error: err.message,
          code: 'NO_ZHIHU_RESULTS',
          suggestions: err.suggestions,
        },
        { status: 404 }
      );
    }
    if (err instanceof ZhihuServiceUnavailableError) {
      return NextResponse.json(
        {
          error: err.message,
          code: 'SERVICE_UNAVAILABLE',
          suggestions: err.suggestions,
        },
        { status: 503 }
      );
    }
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : '生成决策暗礁流失败，请稍后重试。',
      },
      { status: 500 }
    );
  }
}
