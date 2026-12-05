import type { NoteDialogueTurn } from './types';

const VAGUE_ONLY_PATTERNS = [
  '综合考量',
  '结合自身实际',
  '具体问题具体分析',
  '权衡利弊',
  '因地制宜',
  '看情况',
  '看需求',
  '做好规划',
  '理性选择',
];

const UNCLEAR_MEMORY_REGEX = /^(记不清|记不太清|不太记得|忘了|不记得|不好说|说不清|跳过)/;

const QUALITATIVE_EXPERIENCE_SIGNALS =
  /(当时|后来|我们|我用|我选|换了|换成|放弃|改用|离开|离职|踩坑|翻车|卡在|卡住|退回|拒稿|打回|报错|崩溃|死锁|维护|值班|前提|除非|只有|一旦|如果|只要|因为|所以|结果|导致|发现|省下|耗时|花了|成本|预算|合同|条款|审批|客户|团队|同事|老板|线上|生产|测试|对比)/;

export interface GentleFollowUpResult {
  canFinishNow: boolean;
  needsConditionClarification: boolean;
  markedUnclear: boolean;
  gentleNote: string;
  nextQuestion: string | null;
  // Strictly a prompt hint for the respondent — NEVER written into respondent's own text!
  questionHintOnly: string | null;
  suggestedDraftSummary: string;
  suggestedApplicableCondition: string;
}

/**
 * Evaluate a respondent's answer under Route A rules:
 * - Accepts concrete qualitative experience immediately (NEVER rejects for missing numbers!)
 * - Allows finishing after Round 1 (up to 3 rounds max)
 * - Accepts "记不清" gracefully without forcing invented details
 * - Only suggests a gentle clarifying follow-up when a crucial applicability condition is still missing
 * - Keeps example hints strictly separate from the respondent's own words
 */
export function evaluateRespondentReply(params: {
  round: 1 | 2 | 3;
  answer: string;
  anchorQuote: string;
  missingCondition: string;
  previousTurns: NoteDialogueTurn[];
}): GentleFollowUpResult {
  const clean = (params.answer ?? '').trim();

  if (UNCLEAR_MEMORY_REGEX.test(clean)) {
    return {
      canFinishNow: true,
      needsConditionClarification: false,
      markedUnclear: true,
      gentleNote:
        '已如实记录「记不清」，不会替你补写细节。你可以直接结束，或留一句目前确定的提醒。',
      nextQuestion: null,
      questionHintOnly: null,
      suggestedDraftSummary: '',
      suggestedApplicableCondition: '受访者对细节记不清，建议读者另行核实。',
    };
  }

  const vagueHits = VAGUE_ONLY_PATTERNS.filter((p) => clean.includes(p));
  const hasQualitativeFact = QUALITATIVE_EXPERIENCE_SIGNALS.test(clean);
  const hasNumbers = /\d/.test(clean);
  const isTooVague =
    clean.length < 12 ||
    (vagueHits.length >= 2 && !hasQualitativeFact && !hasNumbers);

  const allAnswersText = [
    ...params.previousTurns.map((t) => t.answer.trim()),
    clean,
  ]
    .filter(Boolean)
    .join('\n');

  const mentionsBoundary =
    /(前提|除非|只有|如果|不适合|不适用|超过|低于|少于|超过|一旦|换了|离开|换方案|小团队|人手|预算|例外)/.test(
      allAnswersText
    );

  // Extract a clean draft strictly from the respondent's own words (never injecting AI examples!)
  const firstMeaningfulSentence =
    clean
      .split(/[。！？!?\n]+/)
      .map((s) => s.trim())
      .find((s) => s.length >= 8) ?? clean.slice(0, 140);

  if (params.round >= 3) {
    return {
      canFinishNow: true,
      needsConditionClarification: false,
      markedUnclear: false,
      gentleNote: '已达到最多 3 轮，请核对下方你的原话与整理后的表述，按你认可的版本确认即可。',
      nextQuestion: null,
      questionHintOnly: null,
      suggestedDraftSummary: firstMeaningfulSentence,
      suggestedApplicableCondition: mentionsBoundary
        ? '已包含适用或触发条件，请在下方核对并可单独标出例外情况。'
        : '',
    };
  }

  if (isTooVague) {
    return {
      canFinishNow: true,
      needsConditionClarification: true,
      markedUnclear: false,
      gentleNote:
        '这句话目前偏概括，读者还看不出具体在什么条件下算数。如果方便，可以补一件实际发生过的小事（不必凑数字，定性经历同样有效）；也可以直接进入核对或写「记不清」。',
      nextQuestion:
        '能补一个当时实际发生的触发点吗？比如具体因为哪件事或哪个限制，你们才做出这个判断的？',
      questionHintOnly:
        '提示方向（仅作提问参考，不会写入你的经历）：例如“当时唯一熟悉这套工具的人离开后，我们才决定换方案”。',
      suggestedDraftSummary: firstMeaningfulSentence,
      suggestedApplicableCondition: '',
    };
  }

  if (!mentionsBoundary && params.round === 1) {
    return {
      canFinishNow: true,
      needsConditionClarification: true,
      markedUnclear: false,
      gentleNote:
        '这段亲历已经很具体，可以直接进入核对确认！如果你还有 30 秒，也可以顺手补一句“换成什么情况就不适用了”。',
      nextQuestion:
        '如果下一位读者的预算、人手或使用环境跟你们不一样，换成什么条件时你这条经验就不再适用了？',
      questionHintOnly:
        '提示方向（仅作提问参考，不会写入你的经历）：比如指出在多大团队规模、什么频次或什么前提下结论会反过来。',
      suggestedDraftSummary: firstMeaningfulSentence,
      suggestedApplicableCondition: '',
    };
  }

  return {
    canFinishNow: true,
    needsConditionClarification: false,
    markedUnclear: false,
    gentleNote:
      '已经说清了具体经历和关键条件，可以直接进入核对与确认（也可以选择继续补充一句例外提醒）。',
    nextQuestion:
      params.round === 1
        ? '还有没有一个容易让人照搬踩坑的「例外情况」需要顺带提醒后来人？（可跳过，直接核对确认）'
        : null,
    questionHintOnly: null,
    suggestedDraftSummary: firstMeaningfulSentence,
    suggestedApplicableCondition: mentionsBoundary
      ? '请核对下方从你原话整理的适用条件与例外条件。'
      : '',
  };
}

/**
 * Derive initial editable applicable/exception boundary drafts strictly from
 * the respondent's own Round 2-3 answers (never injecting AI prose or prompt hints).
 */
export function extractBoundaryFieldsFromTurns(turns: NoteDialogueTurn[]): {
  applicable: string;
  exception: string;
} {
  const applicableParts: string[] = [];
  const exceptionParts: string[] = [];

  const sorted = [...turns].sort((a, b) => a.round - b.round);
  for (const turn of sorted) {
    if (turn.round < 2) continue;
    const ans = (turn.answer ?? '').trim();
    if (!ans || turn.markedUnclear || UNCLEAR_MEMORY_REGEX.test(ans)) continue;

    const q = turn.question ?? '';
    const asksException = /(不再适用|不适用|例外|翻车|失效|踩坑)/.test(q);
    const asksApplicable = /(触发点|适用前提|前提条件|适用条件)/.test(q);

    if (asksException && !asksApplicable) {
      exceptionParts.push(ans);
    } else if (asksApplicable && !asksException) {
      applicableParts.push(ans);
    } else if (applicableParts.length === 0) {
      applicableParts.push(ans);
    } else {
      exceptionParts.push(ans);
    }
  }

  return {
    applicable: applicableParts.join('；'),
    exception: exceptionParts.join('；'),
  };
}
