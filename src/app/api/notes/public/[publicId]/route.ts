import { NextRequest, NextResponse } from 'next/server';
import { checkRateLimit } from '@/lib/cache';
import {
  getPublicNoteView,
  NoteError,
  submitPublicUsageFeedback,
  type SubmitUsageFeedbackInput,
} from '@/modules/experience-notes';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
};

function getClientKey(req: NextRequest): string {
  const forwarded = req.headers.get('x-forwarded-for');
  const ip = forwarded ? forwarded.split(',')[0].trim() : 'local-dev';
  return `notes-public:${ip}`;
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ publicId: string }> }
) {
  const { publicId } = await context.params;
  const revParam = req.nextUrl.searchParams.get('rev');
  const requestedRevision =
    revParam && /^\d+$/.test(revParam) ? Number(revParam) : undefined;

  const view = await getPublicNoteView(publicId, requestedRevision);
  if (!view) {
    return NextResponse.json(
      {
        error: '该条补注尚未公开，或仅限邀约双方查看。',
        code: 'NOT_PUBLIC',
      },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json(view, { headers: NO_STORE_HEADERS });
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ publicId: string }> }
) {
  const rate = checkRateLimit(getClientKey(req), 30, 600);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: '提交反馈过于频繁，请稍候再试。' },
      { status: 429, headers: NO_STORE_HEADERS }
    );
  }

  const { publicId } = await context.params;
  let body: Partial<SubmitUsageFeedbackInput>;
  try {
    body = (await req.json()) as Partial<SubmitUsageFeedbackInput>;
  } catch {
    return NextResponse.json(
      { error: '请求体 JSON 格式不正确。' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const updated = await submitPublicUsageFeedback(publicId, {
      readerContext: body.readerContext,
      outcome: body.outcome as SubmitUsageFeedbackInput['outcome'],
      reason: body.reason,
      noteRevision: body.noteRevision,
    });
    return NextResponse.json(updated, {
      status: 201,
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
      { error: '提交使用反馈失败，请稍后重试。' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

function forbiddenForPublicReader() {
  return NextResponse.json(
    {
      error: '公开案例页面为只读模式，匿名读者不能编辑、确认或撤回他人补注。',
      code: 'PUBLIC_READONLY_FORBIDDEN',
    },
    { status: 403, headers: NO_STORE_HEADERS }
  );
}

export async function PATCH() {
  return forbiddenForPublicReader();
}

export async function DELETE() {
  return forbiddenForPublicReader();
}
