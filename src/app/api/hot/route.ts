import { NextRequest, NextResponse } from 'next/server';
import { fetchZhihuHotList } from '@/lib/zhihu-client';

export async function GET(req: NextRequest) {
  const limitParam = Number(req.nextUrl.searchParams.get('limit') ?? '12');
  const limit = Number.isFinite(limitParam) ? Math.min(20, Math.max(4, limitParam)) : 12;
  const bypassCache = req.nextUrl.searchParams.get('fresh') === '1';

  const result = await fetchZhihuHotList(limit, bypassCache);
  return NextResponse.json(result);
}
