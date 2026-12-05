import { NextRequest, NextResponse } from 'next/server';
import { checkRateLimit } from '@/lib/cache';
import {
  confirmExperienceNote,
  evaluateRespondentReply,
  extractBoundaryFieldsFromTurns,
  getRespondentWorkspaceView,
  NoteError,
  saveRespondentDraft,
  withdrawExperienceNote,
  type ConfirmNoteInput,
  type NoteDialogueTurn,
  type SaveRespondentDraftInput,
} from '@/modules/experience-notes';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
};

function getClientKey(req: NextRequest): string {
  const forwarded = req.headers.get('x-forwarded-for');
  const ip = forwarded ? forwarded.split(',')[0].trim() : 'local-dev';
  return `notes-respondent:${ip}`;
}

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  const { token } = await context.params;
  const view = await getRespondentWorkspaceView(token);
  if (!view) {
    return NextResponse.json(
      { error: '未找到对应的受访者回复入口，请向发起人核对链接。', code: 'NOT_FOUND' },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }
  return NextResponse.json(view, { headers: NO_STORE_HEADERS });
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  const rate = checkRateLimit(getClientKey(req), 60, 600);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: '操作过于频繁，请稍候再试。' },
      { status: 429, headers: NO_STORE_HEADERS }
    );
  }

  const { token } = await context.params;
  let body: Partial<SaveRespondentDraftInput>;
  try {
    body = (await req.json()) as Partial<SaveRespondentDraftInput>;
  } catch {
    return NextResponse.json(
      { error: '请求体 JSON 格式不正确。' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const updated = await saveRespondentDraft(token, {
      expectedRevision: Number(body.expectedRevision),
      dialogueTurns: body.dialogueTurns,
      respondentRelation: body.respondentRelation,
      respondentDisplayName: body.respondentDisplayName,
      respondentOriginalText: body.respondentOriginalText,
      confirmedSummary: body.confirmedSummary,
      applicableConditions: body.applicableConditions,
      exceptionConditions: body.exceptionConditions,
      publicSupportingLinks: body.publicSupportingLinks,
      visibility: body.visibility,
    });
    return NextResponse.json(updated, { headers: NO_STORE_HEADERS });
  } catch (err) {
    if (err instanceof NoteError) {
      return NextResponse.json(
        {
          error: err.message,
          code: err.code,
          currentRevision: err.currentRevision,
        },
        { status: err.status, headers: NO_STORE_HEADERS }
      );
    }
    return NextResponse.json(
      { error: '保存草稿失败，请稍后重试。' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  const rate = checkRateLimit(getClientKey(req), 60, 600);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: '操作过于频繁，请稍候再试。' },
      { status: 429, headers: NO_STORE_HEADERS }
    );
  }

  const { token } = await context.params;
  let body: {
    action?: 'reply_turn' | 'confirm' | 'withdraw';
    expectedRevision?: number;
    round?: 1 | 2 | 3;
    question?: string;
    answer?: string;
    visibility?: ConfirmNoteInput['visibility'];
    respondentRelation?: ConfirmNoteInput['respondentRelation'];
    respondentDisplayName?: string;
    respondentOriginalText?: string;
    confirmedSummary?: string;
    applicableConditions?: string;
    exceptionConditions?: string;
    publicSupportingLinks?: string[];
  };

  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { error: '请求体 JSON 格式不正确。' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  try {
    if (body.action === 'withdraw') {
      const view = await withdrawExperienceNote(token);
      return NextResponse.json(view, { headers: NO_STORE_HEADERS });
    }

    if (body.action === 'confirm') {
      const { view, alreadyConfirmed } = await confirmExperienceNote(token, {
        expectedRevision: Number(body.expectedRevision),
        visibility: body.visibility ?? 'invite_participants',
        respondentRelation: body.respondentRelation,
        respondentDisplayName: body.respondentDisplayName,
        respondentOriginalText: body.respondentOriginalText,
        confirmedSummary: body.confirmedSummary,
        applicableConditions: body.applicableConditions,
        exceptionConditions: body.exceptionConditions,
        publicSupportingLinks: body.publicSupportingLinks,
      });
      return NextResponse.json(
        { ...view, alreadyConfirmed },
        { headers: NO_STORE_HEADERS }
      );
    }

    if (body.action === 'reply_turn') {
      const current = await getRespondentWorkspaceView(token);
      if (!current) {
        throw new NoteError('未找到对应的受访者入口。', 404, 'NOT_FOUND');
      }
      const round: 1 | 2 | 3 =
        body.round === 2 || body.round === 3 ? body.round : 1;
      const answer = (body.answer ?? '').trim();
      if (!answer) {
        throw new NoteError(
          '请先输入你的亲历回复（也可以直接填写「记不清」）。',
          400,
          'EMPTY_ANSWER'
        );
      }

      const evaluation = evaluateRespondentReply({
        round,
        answer,
        anchorQuote: current.anchorQuote,
        missingCondition: current.missingCondition,
        previousTurns: current.dialogueTurns.filter((t) => t.round < round),
      });

      const turnQuestion =
        (body.question ?? '').trim() ||
        (round === 1 ? current.followUpQuestion : '补充适用或例外条件');

      const nextTurn: NoteDialogueTurn = {
        round,
        question: turnQuestion,
        answer,
        answeredAt: new Date().toISOString(),
        ...(evaluation.nextQuestion
          ? { clarificationAsked: evaluation.nextQuestion }
          : {}),
        ...(evaluation.markedUnclear ? { markedUnclear: true } : {}),
      };

      const mergedTurns = [
        ...current.dialogueTurns.filter((t) => t.round !== round),
        nextTurn,
      ].sort((a, b) => a.round - b.round);

      const combinedOriginal = mergedTurns
        .map((t) => t.answer.trim())
        .filter(Boolean)
        .join('\n\n');

      const prevBoundaries = extractBoundaryFieldsFromTurns(current.dialogueTurns);
      const nextBoundaries = extractBoundaryFieldsFromTurns(mergedTurns);

      const shouldUpdateApplicable =
        !current.applicableConditions.trim() ||
        current.applicableConditions.trim() === prevBoundaries.applicable;
      const shouldUpdateException =
        !current.exceptionConditions.trim() ||
        current.exceptionConditions.trim() === prevBoundaries.exception;

      const nextApplicableConditions = shouldUpdateApplicable
        ? nextBoundaries.applicable ||
          (evaluation.markedUnclear ? evaluation.suggestedApplicableCondition : '')
        : current.applicableConditions;
      const nextExceptionConditions = shouldUpdateException
        ? nextBoundaries.exception
        : current.exceptionConditions;

      const updated = await saveRespondentDraft(token, {
        expectedRevision: Number(body.expectedRevision ?? current.revision),
        dialogueTurns: mergedTurns,
        respondentOriginalText: combinedOriginal,
        confirmedSummary:
          current.confirmedSummary || evaluation.suggestedDraftSummary,
        applicableConditions: nextApplicableConditions,
        exceptionConditions: nextExceptionConditions,
      });

      return NextResponse.json(
        {
          workspace: updated,
          evaluation,
        },
        { headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      { error: '未识别的 action，支持 reply_turn / confirm / withdraw。' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    if (err instanceof NoteError) {
      return NextResponse.json(
        {
          error: err.message,
          code: err.code,
          currentRevision: err.currentRevision,
        },
        { status: err.status, headers: NO_STORE_HEADERS }
      );
    }
    return NextResponse.json(
      { error: '处理受访者操作失败，请稍后重试。' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
