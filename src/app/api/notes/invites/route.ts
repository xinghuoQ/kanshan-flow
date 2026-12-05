import { NextRequest, NextResponse } from 'next/server';
import { checkRateLimit } from '@/lib/cache';
import {
  createExperienceInvite,
  NoteError,
  type CreateInviteInput,
} from '@/modules/experience-notes';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
};

function getClientKey(req: NextRequest): string {
  const forwarded = req.headers.get('x-forwarded-for');
  const ip = forwarded ? forwarded.split(',')[0].trim() : 'local-dev';
  return `notes-invite:${ip}`;
}

export async function POST(req: NextRequest) {
  const rate = checkRateLimit(getClientKey(req), 40, 600);
  if (!rate.allowed) {
    return NextResponse.json(
      {
        error: '创建邀请过于频繁，请稍后再试。',
        rateLimitStatus: rate,
      },
      { status: 429, headers: NO_STORE_HEADERS }
    );
  }

  let body: Partial<CreateInviteInput>;
  try {
    body = (await req.json()) as Partial<CreateInviteInput>;
  } catch {
    return NextResponse.json(
      { error: '请求体 JSON 格式不正确。' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const result = await createExperienceInvite({
      idempotencyKey: body.idempotencyKey,
      questionId: body.questionId ?? '',
      questionUrl: body.questionUrl ?? '',
      questionTitle: body.questionTitle ?? '',
      sourceId: body.sourceId ?? '',
      sourceKind: body.sourceKind ?? 'answer_summary',
      sourceKindLabel: body.sourceKindLabel ?? '回答摘要',
      excerptKind: body.excerptKind ?? 'summary_excerpt',
      sourceTitle: body.sourceTitle ?? '',
      sourceUrl: body.sourceUrl ?? '',
      anchorQuote: body.anchorQuote ?? '',
      evidenceVersion: body.evidenceVersion ?? 'ev_unknown',
      sharedCondition: body.sharedCondition,
      missingCondition: body.missingCondition ?? '',
      followUpQuestion: body.followUpQuestion ?? '',
      distinguishes: body.distinguishes ?? '',
      isPublicSampleSource: Boolean(body.isPublicSampleSource),
    });

    return NextResponse.json(result, {
      status: result.reusedExisting ? 200 : 201,
      headers: NO_STORE_HEADERS,
    });
  } catch (err) {
    if (err instanceof NoteError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status, headers: NO_STORE_HEADERS }
      );
    }
    return NextResponse.json(
      { error: '创建追问邀请失败，请稍后重试。' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
