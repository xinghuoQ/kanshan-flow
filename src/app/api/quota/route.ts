import { NextRequest, NextResponse } from 'next/server';
import { getCacheStats, inspectRateLimit } from '@/lib/cache';
import {
  fetchQuota,
  isDeepSeekConfigured,
  isOAuthConfigured,
  isZhihuConfigured,
} from '@/lib/zhihu-client';
import type { QuotaSummary } from '@/types/domain';

function getClientKey(req: NextRequest): string {
  const forwarded = req.headers.get('x-forwarded-for');
  const ip = forwarded ? forwarded.split(',')[0].trim() : 'local-dev';
  return `client:${ip}`;
}

export async function GET(req: NextRequest) {
  const fresh = req.nextUrl.searchParams.get('fresh') === '1';
  const { quotas, source } = await fetchQuota(fresh);
  const cacheStats = getCacheStats();
  const rateLimitStatus = inspectRateLimit(getClientKey(req), 60, 600);

  const summary: QuotaSummary = {
    quotas,
    cacheStats,
    rateLimitStatus,
    zhihuConfigured: isZhihuConfigured(),
    deepseekConfigured: isDeepSeekConfigured(),
    oauthConfigured: isOAuthConfigured(),
    source,
    updatedAt: new Date().toISOString(),
  };

  return NextResponse.json(summary);
}
