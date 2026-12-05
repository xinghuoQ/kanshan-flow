import { NextRequest, NextResponse } from 'next/server';
import { checkRateLimit } from '@/lib/cache';
import { challengeReefNode, type FlowNodeRecord } from '@/lib/flow-engine';
import type { EvidenceSourceItem } from '@/types/domain';

function getClientKey(req: NextRequest): string {
  const forwarded = req.headers.get('x-forwarded-for');
  const ip = forwarded ? forwarded.split(',')[0].trim() : 'local-dev';
  return `flow-challenge:${ip}`;
}

export async function POST(req: NextRequest) {
  const rate = checkRateLimit(getClientKey(req), 45, 600);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: '排雷校验请求过于频繁，请稍候片刻再试。' },
      { status: 429 }
    );
  }

  let body: {
    graphTitle?: string;
    reefNode?: FlowNodeRecord;
    userPlan?: string;
    activeConditions?: string[];
    existingNodeTitles?: string[];
    existingSources?: EvidenceSourceItem[];
    bypassCache?: boolean;
  };

  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: '请求体 JSON 格式错误。' }, { status: 400 });
  }

  if (!body.reefNode || !body.reefNode.id || !body.reefNode.title) {
    return NextResponse.json(
      { error: '缺少待排雷的暗礁节点信息。' },
      { status: 400 }
    );
  }

  const userPlan = (body.userPlan ?? '').trim();
  if (userPlan.length < 4) {
    return NextResponse.json(
      { error: '请至少写一句具体的应对打法（至少 4 个字），再提交反谄媚检验。' },
      { status: 400 }
    );
  }

  try {
    const verdict = await challengeReefNode({
      graphTitle: (body.graphTitle ?? body.reefNode.title).trim(),
      reefNode: body.reefNode,
      userPlan,
      activeConditions: Array.isArray(body.activeConditions)
        ? body.activeConditions
        : [],
      existingNodeTitles: Array.isArray(body.existingNodeTitles)
        ? body.existingNodeTitles
        : [],
      existingSources: Array.isArray(body.existingSources)
        ? body.existingSources
        : [],
      bypassCache: Boolean(body.bypassCache),
    });

    return NextResponse.json(verdict);
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : '暗礁排雷检验服务暂时异常，请稍后重试。',
      },
      { status: 500 }
    );
  }
}
