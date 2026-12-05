import { NextRequest, NextResponse } from 'next/server';
import { getReaderInviteView } from '@/modules/experience-notes';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
};

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  const { token } = await context.params;
  const view = await getReaderInviteView(token);
  if (!view) {
    return NextResponse.json(
      { error: '未找到对应的追问邀请进度，请核对链接是否正确。', code: 'NOT_FOUND' },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }
  return NextResponse.json(view, { headers: NO_STORE_HEADERS });
}

function forbiddenForReader() {
  return NextResponse.json(
    {
      error: '读者入口仅可查看进度，没有代替受访者编辑、确认或撤回的权限。',
      code: 'READER_FORBIDDEN',
    },
    { status: 403, headers: NO_STORE_HEADERS }
  );
}

export async function POST() {
  return forbiddenForReader();
}

export async function PATCH() {
  return forbiddenForReader();
}

export async function DELETE() {
  return forbiddenForReader();
}
