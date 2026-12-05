import React from 'react';
import Link from 'next/link';
import { BookOpenCheck } from 'lucide-react';
import PublicNoteViewClient from '@/modules/experience-notes/PublicNoteView';

export const dynamic = 'force-dynamic';

export default async function PublicExperienceNotePage({
  params,
  searchParams,
}: {
  params: Promise<{ publicId: string }>;
  searchParams: Promise<{ rev?: string }>;
}) {
  const { publicId } = await params;
  const resolvedSearch = await searchParams;
  const requestedRevision =
    resolvedSearch.rev && /^\d+$/.test(resolvedSearch.rev)
      ? Number(resolvedSearch.rev)
      : undefined;

  return (
    <div className="min-h-screen flex flex-col bg-wb-canvas text-wb-ink">
      <header
        data-workbench-header
        className="border-b border-wb-line bg-wb-card/95 backdrop-blur-md"
      >
        <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-2.5 sm:px-6">
          <Link href="/" className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-wb-brand text-white">
              <BookOpenCheck className="h-4 w-4" aria-hidden="true" />
            </span>
            <span className="text-sm font-bold text-wb-ink">看山破壁</span>
            <span className="hidden text-xs text-wb-meta sm:inline">
              · 原文补注（公开只读）
            </span>
          </Link>
          <span className="text-[11px] text-wb-meta">亲历者本人确认 · 可溯回原句</span>
        </div>
      </header>
      <main className="mx-auto w-full max-w-4xl flex-1 px-3.5 py-5 sm:px-6">
        <PublicNoteViewClient
          publicId={publicId}
          requestedRevision={requestedRevision}
        />
      </main>
    </div>
  );
}
