import { NextRequest, NextResponse } from 'next/server';
import { checkRateLimit } from '@/lib/cache';
import {
  expandDecisionFlowNode,
  type FlowExpandIntent,
  type FlowNodeRecord,
} from '@/lib/flow-engine';
import type { EvidenceSourceItem } from '@/types/domain';

function getClientKey(req: NextRequest): string {
  const forwarded = req.headers.get('x-forwarded-for');
  const ip = forwarded ? forwarded.split(',')[0].trim() : 'local-dev';
  return `flow-expand:${ip}`;
}

export async function POST(req: NextRequest) {
  const rate = checkRateLimit(getClientKey(req), 40, 600);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: '深挖请求过于频繁，请稍候片刻再试。' },
      { status: 429 }
    );
  }

  let body: {
    graphTitle?: string;
    parentNode?: FlowNodeRecord;
    intent?: FlowExpandIntent;
    queryHint?: string;
    customPrompt?: string;
    drillLabel?: string;
    drillAngle?: string;
    existingNodeTitles?: string[];
    existingSources?: EvidenceSourceItem[];
    bypassCache?: boolean;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: '请求体 JSON 格式错误。' }, { status: 400 });
  }

  if (!body.parentNode || !body.parentNode.id) {
    return NextResponse.json(
      { error: '缺少待深挖的目标节点信息。' },
      { status: 400 }
    );
  }

  const intent: FlowExpandIntent =
    body.intent === 'prevent_reef' ||
    body.intent === 'counter_case' ||
    body.intent === 'realtime_web' ||
    body.intent === 'custom'
      ? body.intent
      : 'prevent_reef';

  try {
    const expanded = await expandDecisionFlowNode({
      graphTitle: (body.graphTitle ?? body.parentNode.title).trim(),
      parentNode: body.parentNode,
      intent,
      queryHint: body.queryHint,
      customPrompt: body.customPrompt,
      drillLabel: body.drillLabel,
      drillAngle: body.drillAngle,
      existingNodeTitles: Array.isArray(body.existingNodeTitles)
        ? body.existingNodeTitles
        : [],
      existingSources: Array.isArray(body.existingSources)
        ? body.existingSources
        : [],
      bypassCache: Boolean(body.bypassCache),
    });

    return NextResponse.json(expanded);
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : '节点深挖失败，请稍后重试。',
      },
      { status: 500 }
    );
  }
}
