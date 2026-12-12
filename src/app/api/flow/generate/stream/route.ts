import { NextRequest, NextResponse } from 'next/server';
import { checkRateLimit } from '@/lib/cache';
import {
  generateDecisionFlowGraphStream,
  type FlowStreamEvent,
} from '@/lib/flow-engine';
import { getOAuthSessionFromRequest } from '@/lib/oauth-session';
import {
  NoZhihuResultsError,
  ZhihuServiceUnavailableError,
} from '@/lib/zhihu-client';

export const dynamic = 'force-dynamic';

function getClientKey(req: NextRequest): string {
  const forwarded = req.headers.get('x-forwarded-for');
  const ip = forwarded ? forwarded.split(',')[0].trim() : 'local-dev';
  return `flow-generate:${ip}`;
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
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const cleanupTimers = () => {
        if (heartbeat) {
          clearInterval(heartbeat);
          heartbeat = null;
        }
      };
      const onAbort = () => {
        closed = true;
        cleanupTimers();
      };
      req.signal?.addEventListener('abort', onAbort, { once: true });

      const send = (event: FlowStreamEvent) => {
        if (closed) return;
        try {
          controller.enqueue(
            encoder.encode(`data: ${JSON.stringify(event)}\n\n`)
          );
        } catch {
          closed = true;
          cleanupTimers();
        }
      };

      let heartbeat: ReturnType<typeof setInterval> | null = setInterval(() => {
        if (closed) {
          cleanupTimers();
          return;
        }
        try {
          controller.enqueue(encoder.encode(': keepalive\n\n'));
        } catch {
          closed = true;
          cleanupTimers();
        }
      }, 1500);

      try {
        controller.enqueue(encoder.encode(': connected\n\n'));
        await generateDecisionFlowGraphStream(
          {
            topicOrUrl:
              topicOrUrl || '有人调研过各大公司开源的AI Agent开发框架吗？',
            hintTitle:
              typeof body.hintTitle === 'string'
                ? body.hintTitle.trim()
                : undefined,
            userCondition: body.userCondition,
            presetId: body.presetId,
            oauthToken: oauthSession?.accessToken,
            userId: oauthSession?.user.uid || oauthSession?.user.hashId,
            bypassCache: Boolean(body.bypassCache),
          },
          send
        );
      } catch (err) {
        if (err instanceof NoZhihuResultsError) {
          send({ type: 'error', error: err.message, code: 'NO_ZHIHU_RESULTS' });
        } else if (err instanceof ZhihuServiceUnavailableError) {
          send({
            type: 'error',
            error: err.message,
            code: 'SERVICE_UNAVAILABLE',
          });
        } else {
          send({
            type: 'error',
            error:
              err instanceof Error
                ? err.message
                : '生成决策流图失败，请稍后重试。',
          });
        }
      } finally {
        req.signal?.removeEventListener('abort', onAbort);
        cleanupTimers();
        if (!closed) {
          closed = true;
          try {
            controller.close();
          } catch {
            // already closed by client abort
          }
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
