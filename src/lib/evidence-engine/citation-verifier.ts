import type {
  AssessmentVerdict,
  EvidenceConflictItem,
  EvidenceRelevance,
  EvidenceSourceItem,
  FollowUpQuestion,
  VerifiedCitation,
} from '@/types/domain';

interface NormalizedTextWithMap {
  normalized: string;
  indexMap: number[];
}

const PUNCTUATION_NORMALIZATION_MAP: Record<string, string> = {
  '“': '"',
  '”': '"',
  '「': '"',
  '」': '"',
  '『': '"',
  '』': '"',
  '‘': "'",
  '’': "'",
  '，': ',',
  '。': '.',
  '：': ':',
  '；': ';',
  '？': '?',
  '！': '!',
  '（': '(',
  '）': ')',
  '【': '[',
  '】': ']',
  '—': '-',
  '–': '-',
  '－': '-',
  '、': ',',
  '％': '%',
  '　': ' ',
};

function isAsciiWordChar(ch: string): boolean {
  return /[a-z0-9]/i.test(ch);
}

/**
 * Normalize punctuation and whitespace while keeping a character-level index map
 * back to the raw source text so verified quotes can be sliced verbatim.
 * Spaces adjacent to punctuation or CJK characters are ignored; single spaces
 * between ASCII alphanumeric words (e.g. "claude code") are preserved.
 */
export function normalizeTextWithIndexMap(raw: string): NormalizedTextWithMap {
  const chars: string[] = [];
  const indexMap: number[] = [];
  let pendingSpaceIndex = -1;

  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    const mapped = PUNCTUATION_NORMALIZATION_MAP[ch] ?? ch;
    const isSpace = /\s/.test(mapped);

    if (isSpace) {
      if (chars.length > 0 && pendingSpaceIndex === -1) {
        pendingSpaceIndex = i;
      }
      continue;
    }

    const lower = mapped.toLowerCase();
    if (
      pendingSpaceIndex !== -1 &&
      chars.length > 0 &&
      isAsciiWordChar(chars[chars.length - 1]) &&
      isAsciiWordChar(lower)
    ) {
      chars.push(' ');
      indexMap.push(pendingSpaceIndex);
    }
    pendingSpaceIndex = -1;

    chars.push(lower);
    indexMap.push(i);
  }

  return {
    normalized: chars.join(''),
    indexMap,
  };
}

function stripOuterQuoteDecorators(rawQuote: string): string {
  return rawQuote
    .trim()
    .replace(/^[“”"'「」『』…\.]+/, '')
    .replace(/[“”"'「」『』…\.]+$/, '')
    .trim();
}

export interface VerbatimMatchResult {
  verified: boolean;
  exactQuote: string;
  matchStart: number;
  matchEnd: number;
}

/**
 * Strictly verify that a quote appears verbatim inside `source.text`
 * (allowing only Chinese/English punctuation and whitespace normalization).
 * Never uses fuzzy guessing or allows hallucinated wording.
 */
export function verifyQuoteInSource(
  candidateQuote: string,
  source: EvidenceSourceItem
): VerbatimMatchResult {
  const rawSource = source.text ?? '';
  if (!rawSource.trim()) {
    return { verified: false, exactQuote: '', matchStart: -1, matchEnd: -1 };
  }

  const cleanedQuote = stripOuterQuoteDecorators(candidateQuote ?? '');
  if (!cleanedQuote) {
    return { verified: false, exactQuote: '', matchStart: -1, matchEnd: -1 };
  }

  const sourceNorm = normalizeTextWithIndexMap(rawSource);
  const quoteNorm = normalizeTextWithIndexMap(cleanedQuote).normalized;

  const minLength = Math.min(8, Math.max(4, Math.floor(sourceNorm.normalized.length * 0.6)));
  if (quoteNorm.length < minLength) {
    return { verified: false, exactQuote: '', matchStart: -1, matchEnd: -1 };
  }

  const foundAt = sourceNorm.normalized.indexOf(quoteNorm);
  if (foundAt < 0) {
    return { verified: false, exactQuote: '', matchStart: -1, matchEnd: -1 };
  }

  const matchStart = sourceNorm.indexMap[foundAt];
  const lastNormIdx = foundAt + quoteNorm.length - 1;
  const matchEnd = Math.min(rawSource.length, sourceNorm.indexMap[lastNormIdx] + 1);
  const exactQuote = rawSource.slice(matchStart, matchEnd).trim();

  if (!exactQuote) {
    return { verified: false, exactQuote: '', matchStart: -1, matchEnd: -1 };
  }

  return {
    verified: true,
    exactQuote,
    matchStart,
    matchEnd,
  };
}

export interface CitationCandidate {
  sourceId: string;
  quote: string;
  relevance?: EvidenceRelevance;
  applicabilityCondition?: string;
  relationToContext?: string;
}

export interface FollowUpCandidate {
  id?: string;
  sourceId: string;
  anchorQuote: string;
  missingCondition: string;
  question: string;
  distinguishes: string;
}

export interface VerificationOutcome {
  verdict: AssessmentVerdict;
  summaryAdjusted: boolean;
  verifiedCitations: VerifiedCitation[];
  verifiedConflicts: EvidenceConflictItem[];
  verifiedFollowUp: FollowUpQuestion | null;
  droppedUnverifiedCount: number;
}

function normalizeRelevance(raw?: string): EvidenceRelevance {
  if (
    raw === 'direct' ||
    raw === 'supporting' ||
    raw === 'background' ||
    raw === 'unrelated'
  ) {
    return raw;
  }
  return 'supporting';
}

/**
 * Verify all citations, conflicts, and follow-up anchor quotes against the exact
 * server-side source catalog. Drops any unverified item and recomputes verdict.
 */
export function verifyCitationsAndFollowUp(params: {
  candidateVerdict: AssessmentVerdict;
  candidateCitations: CitationCandidate[];
  candidateConflicts?: EvidenceConflictItem[];
  candidateFollowUp?: FollowUpCandidate | null;
  sources: EvidenceSourceItem[];
  maxCitations?: number;
}): VerificationOutcome {
  const {
    candidateVerdict,
    candidateCitations,
    candidateConflicts = [],
    candidateFollowUp = null,
    sources,
    maxCitations = 3,
  } = params;

  const sourceMap = new Map<string, EvidenceSourceItem>(
    sources.map((s) => [s.sourceId, s])
  );

  let droppedUnverifiedCount = 0;
  const seenSpans = new Set<string>();
  const verifiedCitations: VerifiedCitation[] = [];

  for (const cand of candidateCitations) {
    const source = sourceMap.get((cand.sourceId ?? '').trim());
    if (!source) {
      droppedUnverifiedCount += 1;
      continue;
    }

    const match = verifyQuoteInSource(cand.quote, source);
    if (!match.verified) {
      droppedUnverifiedCount += 1;
      continue;
    }

    const spanKey = `${source.sourceId}:${match.matchStart}:${match.matchEnd}`;
    if (seenSpans.has(spanKey)) {
      continue;
    }
    seenSpans.add(spanKey);

    verifiedCitations.push({
      sourceId: source.sourceId,
      sourceKind: source.kind,
      excerptKind: source.excerptKind,
      sourceKindLabel: source.kindLabel,
      sourceTitle: source.title,
      sourceUrl: source.url,
      quote: match.exactQuote,
      matchStart: match.matchStart,
      matchEnd: match.matchEnd,
      relevance: normalizeRelevance(cand.relevance),
      applicabilityCondition:
        (cand.applicabilityCondition ?? '').trim() ||
        (source.belongsToQuestion
          ? `仅基于该条${source.kindLabel}在原文上下文中的表述`
          : `站内/站外${source.kindLabel}（非原题下直接回答），需核对测试或使用前提`),
      relationToContext:
        (cand.relationToContext ?? '').trim() ||
        '提供了与当前问题相关的公开原文线索，请核对适用条件。',
      verified: true,
    });

    if (verifiedCitations.length >= maxCitations) {
      break;
    }
  }

  const verifiedConflicts: EvidenceConflictItem[] = candidateConflicts.filter(
    (conflict) =>
      Boolean(conflict?.summary?.trim()) &&
      sourceMap.has(conflict.sideA?.sourceId) &&
      sourceMap.has(conflict.sideB?.sourceId) &&
      conflict.sideA.sourceId !== conflict.sideB.sourceId
  );

  const usableCitations = verifiedCitations.filter(
    (c) => c.relevance !== 'unrelated'
  );

  // Recompute verdict strictly from remaining verified citations
  let verdict: AssessmentVerdict = candidateVerdict;
  let summaryAdjusted = false;
  if (usableCitations.length === 0) {
    if (verdict !== 'insufficient_evidence') {
      summaryAdjusted = true;
    }
    verdict = 'insufficient_evidence';
  }

  // Verify follow-up anchor quote (never attach a follow-up to an unrelated or nonexistent source)
  let verifiedFollowUp: FollowUpQuestion | null = null;
  if (
    candidateFollowUp &&
    verdict !== 'insufficient_evidence' &&
    usableCitations.length > 0 &&
    candidateFollowUp.question?.trim()
  ) {
    const anchorSource = sourceMap.get((candidateFollowUp.sourceId ?? '').trim());
    if (!anchorSource) {
      droppedUnverifiedCount += 1;
    } else {
      const anchorMatch = verifyQuoteInSource(
        candidateFollowUp.anchorQuote,
        anchorSource
      );
      if (!anchorMatch.verified) {
        droppedUnverifiedCount += 1;
      } else {
        const anchorCitation = verifiedCitations.find(
          (c) => c.sourceId === anchorSource.sourceId
        );
        if (!anchorCitation || anchorCitation.relevance !== 'unrelated') {
          verifiedFollowUp = {
            id: candidateFollowUp.id?.trim() || `fu_${anchorSource.sourceId}`,
            sourceId: anchorSource.sourceId,
            anchorQuote: anchorMatch.exactQuote,
            matchStart: anchorMatch.matchStart,
            matchEnd: anchorMatch.matchEnd,
            missingCondition:
              candidateFollowUp.missingCondition?.trim() ||
              '原文未明确说明该结论在你的具体条件下的适用边界。',
            question: candidateFollowUp.question.trim(),
            distinguishes:
              candidateFollowUp.distinguishes?.trim() ||
              '能区分该经验在你的处境下是可直接参考，还是需要改选其他路径。',
          };
        }
      }
    }
  }

  // If verdict claims missing_condition but no follow-up survived verification, keep missing_condition
  // only when usable citations exist; otherwise already downgraded above.
  return {
    verdict,
    summaryAdjusted,
    verifiedCitations,
    verifiedConflicts,
    verifiedFollowUp,
    droppedUnverifiedCount,
  };
}
