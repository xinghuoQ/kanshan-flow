import type { PublicNoteView } from './types';

export type ConditionMatchVerdict = 'applicable' | 'unclear' | 'counterexample';

export interface ConditionComparisonResult {
  verdict: ConditionMatchVerdict;
  label: string;
  explanation: string;
}

function extractMeaningfulTerms(text: string): string[] {
  const cleaned = text
    .toLowerCase()
    .replace(/[，。！？、；：（）()【】「」"'`·\-_/\\,.;:!?]/g, ' ')
    .trim();
  if (!cleaned) return [];

  const tokens = new Set<string>();
  const latinTokens = cleaned.match(/[a-z0-9]+/g) ?? [];
  for (const t of latinTokens) {
    if (t.length >= 2) tokens.add(t);
  }

  const cjkRuns = cleaned.match(/[\u4e00-\u9fa5]{2,}/g) ?? [];
  const stopFragments = new Set([
    '我们',
    '你们',
    '他们',
    '这个',
    '那个',
    '情况',
    '条件',
    '如果',
    '因为',
    '所以',
    '但是',
    '而且',
    '目前',
    '已经',
    '需要',
    '可以',
    '一个',
    '比较',
    '什么',
    '怎么',
  ]);
  for (const run of cjkRuns) {
    if (run.length <= 4 && !stopFragments.has(run)) {
      tokens.add(run);
    }
    for (let i = 0; i <= run.length - 2; i += 1) {
      const bi = run.slice(i, i + 2);
      if (!stopFragments.has(bi)) {
        tokens.add(bi);
      }
    }
  }
  return Array.from(tokens);
}

/**
 * Deterministic, purely explanatory comparison between a third reader's condition
 * and a respondent's confirmed applicable / exception conditions.
 * Output is ALWAYS presented under "系统解释（仅供参考）", never as respondent text.
 */
export function compareConditionAgainstNote(
  readerCondition: string,
  note: PublicNoteView
): ConditionComparisonResult {
  const clean = readerCondition.trim();
  if (!clean || !note.content) {
    return {
      verdict: 'unclear',
      label: '条件不明',
      explanation: '请先写一句你的具体限制条件（例如人数、预算、运维人手或使用场景），系统再与受访者填写的适用/例外条件作对照。',
    };
  }

  const queryTerms = extractMeaningfulTerms(clean);
  const appText = (note.content.applicableConditions || '').trim();
  const excText = (note.content.exceptionConditions || '').trim();

  if (!appText && !excText) {
    return {
      verdict: 'unclear',
      label: '条件不明',
      explanation:
        '受访者未单独填写适用或例外边界，无法仅凭规则判断你的处境是否一致，建议直接对照「受访者自述原话」和「公开材料」自行判断或进一步核查。',
    };
  }

  const appTerms = new Set(extractMeaningfulTerms(appText));
  const excTerms = new Set(extractMeaningfulTerms(excText));

  const appHits = queryTerms.filter((t) => appTerms.has(t));
  const excHits = queryTerms.filter((t) => excTerms.has(t));

  // Explicit polarity hints (e.g., reader mentions dedicated ops/large team vs small team)
  const readerMentionsDedicatedOrLarge =
    /(专职|大团队|平台团队|几十人|上百人|充裕|预算充足|多部门|复杂编排|10人|20人|50人)/.test(
      clean
    );
  const excMentionsDedicatedOrLarge =
    /(专职|大团队|平台团队|平台工程师|多部门|跨部门|复杂|预算充足)/.test(excText);
  const readerMentionsSmallOrLimited =
    /(1人|2人|3人|一人|两人|三人|小团队|独立开发|兼职|预算有限|没人值班|无专职)/.test(
      clean
    );
  const appMentionsSmallOrLimited =
    /(1人|2人|3人|一人|两人|三人|小团队|独立|预算有限|无专职|缺人|没人值班)/.test(
      appText
    );

  const excScore =
    excHits.length + (readerMentionsDedicatedOrLarge && excMentionsDedicatedOrLarge ? 2 : 0);
  const appScore =
    appHits.length + (readerMentionsSmallOrLimited && appMentionsSmallOrLimited ? 2 : 0);

  if (excScore > appScore && excScore >= 2) {
    return {
      verdict: 'counterexample',
      label: '能解释差异的反例',
      explanation: `你的处境与受访者写明的「例外 / 不适用条件」（${excText}）存在明显重合${
        excHits.length > 0 ? `（命中线索：${excHits.slice(0, 4).join('、')}）` : ''
      }。这条经验可能不直接适用于你的情况，建议以此作为边界反例另行核实。`,
    };
  }

  if (appScore >= 2 && appScore >= excScore) {
    return {
      verdict: 'applicable',
      label: '适用',
      explanation: `你的处境与受访者写明的「适用条件」（${appText}）相近${
        appHits.length > 0 ? `（重合线索：${appHits.slice(0, 4).join('、')}）` : ''
      }。但单人经验不代表行业规律，仍建议核对原链接与例外边界后再作决定。`,
    };
  }

  return {
    verdict: 'unclear',
    label: '条件不明',
    explanation: `你的描述「${clean.slice(0, 60)}」与受访者已记录的适用/例外条件未形成足够重合，暂时无法直接判定适用或反例，建议对照原话核对缺失前提或带入首页重新检索。`,
  };
}

/**
 * Single source of truth for copying and downloading a confirmed public note.
 * Keeps screen view, clipboard copy, and `.md` download aligned on exact version,
 * sourceId, verbatim anchor quote, and 4-layer provenance separation.
 */
export function buildPublicNoteMarkdown(
  note: PublicNoteView,
  exportedAt = new Date().toISOString()
): string {
  const revLabel = note.confirmedRevision ?? note.revision;
  const header = [
    `# 原文补注卡片：${note.questionTitle}`,
    `- **补注编号**：\`${note.publicId}\` ｜ **版本**：第 ${revLabel} 版`,
    `- **状态**：${note.status === 'withdrawn' ? '受访者已撤回' : '受访者本人已确认公开'}`,
    `- **确认时间**：${note.confirmedAt || '未知'} ｜ **导出时间**：${exportedAt}`,
    `- **原文来源版本**：\`${note.evidenceVersion}\``,
    `- **资料来源提示**：${
      note.isPublicSampleSource
        ? '锚定公开资料示例摘录（补注内容为受访者提交版本）'
        : '锚定知乎公开检索摘录'
    }`,
  ];

  if (note.status === 'withdrawn' || !note.content) {
    return [
      ...header,
      '',
      '---',
      '',
      '## 撤回说明',
      '- 依据授权与撤回规则，受访者原话与补充结论已停止展示。',
      `- 原知乎链接：${note.sourceUrl}`,
      '',
      '---',
      '*由「看山破壁｜原文追问与补注工作台」导出*',
    ].join('\n');
  }

  const evidenceLinksBlock =
    note.content.publicSupportingLinks.length > 0
      ? note.content.publicSupportingLinks.map((u) => `- ${u}`).join('\n')
      : '- 暂无受访者附带的外部独立公开链接（当前仅含上述公开原文与受访者自述）。';

  return [
    ...header,
    '',
    '---',
    '',
    `## 一、公开材料（${note.sourceKindLabel} · \`${note.sourceId}\`）`,
    `- **原知乎问题**：${note.questionTitle}（${note.questionUrl}）`,
    `- **出处链接**：${note.sourceUrl}`,
    `- **逐字锚定原句**：`,
    `  > ${note.anchorQuote.replace(/\n+/g, ' ')}`,
    `- **读者追问问题**：${note.followUpQuestion}`,
    '',
    '## 二、受访者自述（本人确认版本）',
    `- **对外称呼**：${note.content.respondentDisplayName}`,
    `- **身份说明**：${note.content.identityNotice}`,
    `- **经本人确认的一句补充**：${note.content.confirmedSummary}`,
    `- **受访者自述原话**：`,
    `  > ${note.content.respondentOriginalText.replace(/\n+/g, '\n  > ')}`,
    '',
    '## 三、其他证据（受访者主动提供并同意展示）',
    evidenceLinksBlock,
    '',
    '## 四、系统解释与边界说明（仅供参考）',
    `- **适用条件**：${
      note.content.applicableConditions || '受访者未额外限定适用条件，请结合原话判断。'
    }`,
    `- **例外 / 不适用条件**：${
      note.content.exceptionConditions || '受访者未填写例外条件，处境差异较大时仍建议核实。'
    }`,
    '- **边界声明**：本条补注代表该受访者本人认可的单例经验，不代表普遍行业规律。',
    `- **已收第三人自愿反馈**：共 ${note.usageFeedbackSummary.total} 条（改变选择 ${note.usageFeedbackSummary.changed_decision} / 确认原选择 ${note.usageFeedbackSummary.confirmed_decision} / 还需查证 ${note.usageFeedbackSummary.need_more_verification} / 无帮助 ${note.usageFeedbackSummary.not_helpful}）`,
    '',
    '---',
    `*由「看山破壁｜原文追问与补注工作台」按第 ${revLabel} 版导出 · 导出不代表自动同步个人知识库*`,
  ].join('\n');
}
