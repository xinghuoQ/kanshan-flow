import { NextRequest, NextResponse } from 'next/server';
import { checkRateLimit } from '@/lib/cache';
import { createStandaloneTopicCard } from '@/lib/flow-engine';

function getClientKey(req: NextRequest): string {
  const forwarded = req.headers.get('x-forwarded-for');
  const ip = forwarded ? forwarded.split(',')[0].trim() : 'local-dev';
  return `flow-quick-card:${ip}`;
}

export async function POST(req: NextRequest) {
  const rate = checkRateLimit(getClientKey(req), 35, 600);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: '新建检索卡片过于频繁，请稍候片刻再试。' },
      { status: 429 }
    );
  }

  let body: {
    topic?: string;
    bypassCache?: boolean;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: '请求体 JSON 格式错误。' }, { status: 400 });
  }

  const topic = (body.topic ?? '').trim();
  if (topic.length < 2) {
    return NextResponse.json(
      { error: '请输入至少 2 个字的检索主题。' },
      { status: 400 }
    );
  }
  if (topic.length > 120) {
    return NextResponse.json(
      { error: '检索主题请控制在 120 字以内。' },
      { status: 400 }
    );
  }

  try {
    const result = await createStandaloneTopicCard({
      topic,
      bypassCache: Boolean(body.bypassCache),
    });
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : '主题检索卡片生成失败，请稍后重试。',
      },
      { status: 500 }
    );
  }
}
