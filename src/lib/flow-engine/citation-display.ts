import type {
  FlowNodeRecord,
  FlowVerifiedCitation,
  ReefChallengeOption,
} from './types';

export interface AuthorMicroBadgeInfo {
  primaryText: string;
  secondaryTag: string | null;
  isLowVoteGem: boolean;
  isVerifiedOrg: boolean;
  extraCount: number;
}

/**
 * Pick the most informative real citation to display on a card's author badge
 * (preferring one with a verified Zhihu author name), without ever fabricating data.
 */
export function pickPrimaryCitation(
  citations: FlowVerifiedCitation[]
): FlowVerifiedCitation | null {
  if (!citations || citations.length === 0) return null;
  const withRichAuthor = citations.find((c) => Boolean(c.authorName && c.authorBadge));
  if (withRichAuthor) return withRichAuthor;
  const withAuthor = citations.find((c) => Boolean(c.authorName));
  if (withAuthor) return withAuthor;
  return citations[0];
}

/**
 * Format real Zhihu author / badge / vote metadata strictly from retrieved fields.
 * Missing author or vote counts are honestly shown as their real source kind (e.g. "回答摘要").
 */
export function formatAuthorMicroBadge(
  citations: FlowVerifiedCitation[]
): AuthorMicroBadgeInfo | null {
  const primary = pickPrimaryCitation(citations);
  if (!primary) return null;

  const extraCount = Math.max(0, citations.length - 1);
  const authorName = primary.authorName?.trim() || null;
  const authorBadge = primary.authorBadge?.trim() || null;
  const votes = typeof primary.voteUpCount === 'number' ? primary.voteUpCount : null;

  if (authorName) {
    const primaryText = authorBadge ? `${authorName} · ${authorBadge}` : authorName;
    let secondaryTag: string | null = null;
    let isLowVoteGem = false;

    if (votes !== null) {
      if (votes >= 1 && votes <= 20) {
        secondaryTag = `${votes} 赞低赞神贴`;
        isLowVoteGem = true;
      } else if (votes > 20) {
        secondaryTag = `${votes} 赞`;
      } else {
        secondaryTag = authorBadge ? primary.sourceKindLabel : '专栏实录';
      }
    } else {
      secondaryTag = primary.sourceKindLabel || null;
    }

    return {
      primaryText,
      secondaryTag,
      isLowVoteGem,
      isVerifiedOrg: Boolean(authorBadge),
      extraCount,
    };
  }

  return {
    primaryText: primary.sourceKindLabel || '回答摘要',
    secondaryTag: votes !== null ? `${votes} 赞` : '知乎原题',
    isLowVoteGem: false,
    isVerifiedOrg: false,
    extraCount,
  };
}

/**
 * Provide 2 realistic 1-click coping strategies for any Reef card
 * (preset curated options if present, otherwise sharp contextual options).
 */
export function getChallengeOptionsForNode(
  node: FlowNodeRecord
): ReefChallengeOption[] {
  if (Array.isArray(node.challengeOptions) && node.challengeOptions.length >= 2) {
    return node.challengeOptions.slice(0, 2);
  }

  const shortTitle = node.title.replace(/^高频暗礁\s*[①②③④]?\s*[：:]\s*/, '').slice(0, 16);
  const shortKey = node.keyTakeaway.slice(0, 24);

  return [
    {
      id: `${node.id}_opt_naive`,
      label: '常见直觉做法：先推进试试，出问题再人工补救',
      planText: `我准备先按主流经验推进，针对「${shortTitle}」平时多留意一下，真遇到风险再靠人工盯盘和临时调整来解决。`,
    },
    {
      id: `${node.id}_opt_guardrail`,
      label: '硬核防线打法：设量化止损上限 + 最小验证护栏',
      planText: `不靠口头自觉，把「${shortKey}」做成硬护栏：先限定 2 周低成本最小验证并设明确预算/时间硬上限与隔离审批，只要触达止损阈值就自动熔断回滚并切换备选路径。`,
    },
  ];
}
