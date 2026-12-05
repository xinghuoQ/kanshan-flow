import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { appendVerifiedKnowledgeSnippet, checkRateLimit } from '@/lib/cache';
import { getOAuthSessionFromRequest } from '@/lib/oauth-session';
import {
  isOAuthConfigured,
  uploadMarkdownToZhihuKnowledge,
} from '@/lib/zhihu-client';

function getClientKey(req: NextRequest): string {
  const forwarded = req.headers.get('x-forwarded-for');
  const ip = forwarded ? forwarded.split(',')[0].trim() : 'local-dev';
  return `knowledge-sync:${ip}`;
}

function sanitizeFileName(raw: string): string {
  const base = (raw || 'kanshan-decision-memo')
    .replace(/[\\/:*?"<>|\r\n]+/g, '-')
    .replace(/\s+/g, '-')
    .slice(0, 64)
    .replace(/^-+|-+$/g, '');
  const safe = base || 'kanshan-decision-memo';
  return safe.endsWith('.md') ? safe : `${safe}.md`;
}

export async function POST(req: NextRequest) {
  const rate = checkRateLimit(getClientKey(req), 25, 600);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: '知识库同步过于频繁，请稍候片刻再试。' },
      { status: 429 }
    );
  }

  let body: {
    title?: string;
    fileName?: string;
    markdownContent?: string;
    knowledgeBaseId?: string;
    metricsTag?: string;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: '请求体 JSON 格式错误。' }, { status: 400 });
  }

  const title = (body.title ?? '').trim().slice(0, 120);
  const markdownContent = (body.markdownContent ?? '').trim();

  if (!title || markdownContent.length < 10) {
    return NextResponse.json(
      { error: '缺少作战图标题或 Markdown 内容，无法同步。' },
      { status: 400 }
    );
  }

  if (markdownContent.length > 150000) {
    return NextResponse.json(
      { error: '作战图文档内容超出上限（150KB）。' },
      { status: 413 }
    );
  }

  const fileName = sanitizeFileName(body.fileName || `kanshan-${title.slice(0, 24)}`);
  const knowledgeBaseId = (body.knowledgeBaseId ?? '').trim().slice(0, 64) || undefined;
  const metricsTag = (body.metricsTag ?? '看山流图作战备忘录').trim().slice(0, 48);

  const session = getOAuthSessionFromRequest(req);
  const syncedAt = new Date().toISOString();
  const vaultId = `kb_flow_${crypto
    .createHash('sha1')
    .update(`${title}:${fileName}`)
    .digest('hex')
    .slice(0, 10)}`;

  // 1. Authenticated Zhihu OAuth user -> push directly to user's own Zhihu Knowledge Base
  if (session?.accessToken) {
    const uploadRes = await uploadMarkdownToZhihuKnowledge({
      fileName,
      markdownContent,
      knowledgeBaseId,
      oauthToken: session.accessToken,
    });

    if (uploadRes.uploaded) {
      appendVerifiedKnowledgeSnippet({
        id: vaultId,
        title: `【知乎知识库】${title}`,
        summary: markdownContent.slice(0, 280),
        metricsTag,
        source: 'zhihu_kb',
        updatedAt: syncedAt,
      });

      return NextResponse.json({
        synced: true,
        zhihuSynced: true,
        localSaved: true,
        requiresOAuth: false,
        oauthConfigured: isOAuthConfigured(),
        fileName,
        knowledgeBaseId: uploadRes.knowledgeBaseId,
        recallContentId: uploadRes.recallContentId ?? null,
        vaultId,
        syncedAt,
        message: uploadRes.recallContentId
          ? `已真实沉淀至你的知乎个人知识库（内容 ID: ${uploadRes.recallContentId}）`
          : '已真实沉淀至你的知乎个人知识库！',
      });
    }

    return NextResponse.json(
      {
        synced: false,
        zhihuSynced: false,
        localSaved: false,
        requiresOAuth: false,
        oauthConfigured: isOAuthConfigured(),
        fileName,
        error: uploadRes.error || '知乎知识库上传失败，请稍后重试。',
      },
      { status: 502 }
    );
  }

  // 2. Strict privacy isolation: never push to project owner's personal KB without user's own OAuth token.
  // Save cleanly to local verified vault and return an honest, actionable receipt.
  appendVerifiedKnowledgeSnippet({
    id: vaultId,
    title,
    summary: markdownContent.slice(0, 280),
    metricsTag,
    source: 'verified_vault',
    updatedAt: syncedAt,
  });

  const oauthReady = isOAuthConfigured();
  return NextResponse.json({
    synced: true,
    zhihuSynced: false,
    localSaved: true,
    requiresOAuth: true,
    oauthConfigured: oauthReady,
    fileName,
    knowledgeBaseId: '',
    recallContentId: null,
    vaultId,
    syncedAt,
    message: oauthReady
      ? `已暂存本地档案（${fileName}）；点击右上角「知乎登录」完成本人 OAuth 授权即可直接沉淀至你的知乎知识库。`
      : `已生成标准知乎知识库文档并归档至本地（${fileName}）；待平台配置知乎 OAuth 后即可一键直传本人知乎知识库。`,
  });
}
