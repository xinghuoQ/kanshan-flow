import React from 'react';
import Link from 'next/link';
import { BookOpenCheck } from 'lucide-react';
import ExperienceReplyWorkbench from '@/modules/experience-notes/ExperienceReplyWorkbench';

export const dynamic = 'force-dynamic';

export default async function ReplyInvitePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;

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
              · 亲历者补充与确认
            </span>
          </Link>
          <span className="text-[11px] text-wb-meta">免登录回复 · 随时可改或撤回</span>
        </div>
      </header>
      <main className="mx-auto w-full max-w-4xl flex-1 px-3.5 py-5 sm:px-6">
        <ExperienceReplyWorkbench respondentToken={token} standalone />
      </main>
    </div>
  );
}
