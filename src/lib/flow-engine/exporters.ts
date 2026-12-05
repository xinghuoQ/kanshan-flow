import { formatIsoDateYmd } from './entity-relevance';
import { computeDecisionFlowLayout } from './layout';
import type {
  DecisionFlowGraph,
  FlowEdgeKind,
  FlowNodeKind,
  FlowNodeRecord,
  NodePositionMap,
} from './types';

// Open JSON Canvas 1.0 color palette (1=red, 2=orange, 3=yellow, 4=green, 5=cyan, 6=purple)
const OBSIDIAN_NODE_COLOR: Record<FlowNodeKind, string> = {
  root: '6',
  path: '4',
  reef: '1',
  bypass: '5',
  web_fact: '3',
  note: '2',
};

const OBSIDIAN_EDGE_COLOR: Record<FlowEdgeKind, string> = {
  condition_path: '4',
  reef_warning: '1',
  bypass_route: '5',
  drill_down: '6',
  web_verify: '3',
};

const NODE_KIND_TAG: Record<FlowNodeKind, string> = {
  root: '🎯 中心决策',
  path: '🟢 顺风路径',
  reef: '🔴 高频暗礁',
  bypass: '🟣 破局旁路',
  web_fact: '🔵 实时事实',
  note: '📝 手写备忘',
};

function getExportNodeTag(node: FlowNodeRecord): string {
  if (node.kind === 'reef' && node.reefStatus === 'resolved') {
    return '✅ 已排雷暗礁';
  }
  if (node.kind === 'reef' && node.reefStatus === 'vulnerable') {
    return '⚠️ 未排雷暗礁';
  }
  if (node.isRemediationCard) {
    return '🛡️ 补救护栏';
  }
  return NODE_KIND_TAG[node.kind];
}

function getExportNodeColor(node: FlowNodeRecord): string {
  if (node.kind === 'reef' && node.reefStatus === 'resolved') {
    return '4'; // Emerald green in Obsidian Canvas
  }
  if (node.isRemediationCard) {
    return '5'; // Cyan guardrail card
  }
  return OBSIDIAN_NODE_COLOR[node.kind];
}

/**
 * Export the current decision flow directly as an Obsidian JSON Canvas 1.0 (.canvas) file.
 * Preserves resolved reef green state, user-earned personal guardrails, remediation cards,
 * verbatim Zhihu citations, and labeled directed arrows.
 */
export function exportToObsidianCanvas(
  graph: DecisionFlowGraph,
  customPositions?: NodePositionMap
): string {
  const positions =
    customPositions && Object.keys(customPositions).length >= graph.nodes.length
      ? customPositions
      : computeDecisionFlowLayout(graph.nodes, graph.edges);

  const nodeById = new Map(graph.nodes.map((n) => [n.id, n]));

  const canvasNodes = graph.nodes.map((node) => {
    const pos = positions[node.id] ?? { x: 0, y: 0, width: 332, height: 234 };
    const isResolvedReef = node.kind === 'reef' && node.reefStatus === 'resolved';
    const isVulnerableReef = node.kind === 'reef' && node.reefStatus === 'vulnerable';

    const citationLines = node.citations
      .slice(0, 2)
      .map((c) => {
        const authorMeta = c.authorName
          ? `${c.authorName}${c.authorBadge ? ` · ${c.authorBadge}` : ''}`
          : c.sourceKindLabel;
        const votePart = c.voteUpCount !== null ? ` (${c.voteUpCount} 赞)` : '';
        const datePart = formatIsoDateYmd(c.publishedAt);
        const dateSuffix = datePart ? ` · ${datePart}` : '';
        return `> 「${c.quote}」\n> — ${authorMeta}${votePart}${dateSuffix} [原文](${c.url})`;
      })
      .join('\n\n');

    const mdParts = [
      `### ${getExportNodeTag(node)} · ${node.title}`,
      '',
      node.summary,
      '',
      `**关键要点**：${node.keyTakeaway}`,
    ];

    if (isResolvedReef && node.userGuardrail) {
      mdParts.push(
        '',
        `> 🛡️ **我的破局护栏（已通过反谄媚实证检验）**：${node.userGuardrail}`
      );
      if (node.lastChallenge) {
        mdParts.push(
          `> 抗礁评分：${node.lastChallenge.score}/100 · ${node.lastChallenge.headline}`
        );
      }
    } else if (isVulnerableReef && node.lastChallenge?.flawPoint) {
      mdParts.push(
        '',
        `> ⚠️ **尚未化解的硬伤**：${node.lastChallenge.flawPoint}`
      );
    }

    if (citationLines) {
      mdParts.push('', citationLines);
    }

    const extraHeight = isResolvedReef && node.userGuardrail ? 92 : 56;

    return {
      id: node.id,
      type: 'text',
      text: mdParts.join('\n'),
      x: Math.round(pos.x * 1.16),
      y: Math.round(pos.y * 1.2),
      width: Math.max(352, pos.width + 32),
      height: Math.max(256, pos.height + extraHeight),
      color: getExportNodeColor(node),
    };
  });

  const canvasEdges = graph.edges.map((edge) => {
    const targetNode = nodeById.get(edge.target);
    const targetResolved =
      targetNode?.kind === 'reef' && targetNode.reefStatus === 'resolved';
    return {
      id: edge.id,
      fromNode: edge.source,
      fromSide: 'right',
      toNode: edge.target,
      toSide: 'left',
      toEnd: 'arrow',
      label: targetResolved
        ? edge.label.startsWith('✓')
          ? edge.label
          : `✓ ${edge.label}`
        : edge.label,
      color: targetResolved ? '4' : OBSIDIAN_EDGE_COLOR[edge.edgeKind],
    };
  });

  return JSON.stringify(
    {
      nodes: canvasNodes,
      edges: canvasEdges,
    },
    null,
    2
  );
}

/**
 * Export a clean, shareable Decision Memo Markdown report reflecting the user's
 * toggled conditions, resolved reef guardrails, remediation cards, and verbatim citations.
 */
export function exportToDecisionMarkdown(
  graph: DecisionFlowGraph,
  activeConditionIds: string[] = []
): string {
  const activeChips = graph.conditionChips.filter((c) =>
    activeConditionIds.includes(c.id)
  );
  const activeSet = new Set(activeConditionIds);
  const reefNodes = graph.nodes.filter((n) => n.kind === 'reef');
  const resolvedReefs = reefNodes.filter((n) => n.reefStatus === 'resolved');
  const remediationNodes = graph.nodes.filter((n) => n.isRemediationCard);

  const lines: string[] = [
    `# 看山流图 · 决策抗礁作战备忘录：${graph.questionTitle}`,
    '',
    `- **知乎原问题**：${graph.questionUrl}`,
    `- **生成时间**：${graph.generatedAt.slice(0, 19).replace('T', ' ')} UTC`,
    `- **实证样本**：共 ${graph.sampleStats.totalSources} 条公开来源（知乎回答 ${graph.sampleStats.zhihuAnswers} · 专栏 ${graph.sampleStats.zhihuArticles} · 全网 ${graph.sampleStats.webSources}），已逐字核验引文 ${graph.sampleStats.verifiedQuoteCount} 处`,
    activeChips.length > 0
      ? `- **当前激活的个人条件**：${activeChips.map((c) => `\`${c.label}\``).join(' / ')}`
      : '- **当前激活的个人条件**：未限定（全景视图）',
    reefNodes.length > 0
      ? `- **暗礁排雷进度**：已化解 **${resolvedReefs.length} / ${reefNodes.length}** 个暗礁${
          resolvedReefs.length === reefNodes.length ? '（抗礁作战图已成型 ✅）' : ''
        }${
          remediationNodes.length > 0
            ? ` · 衍生补救护栏卡 ${remediationNodes.length} 张`
            : ''
        }`
      : '- **暗礁排雷进度**：当前图谱无待排暗礁',
    '',
  ];

  if (resolvedReefs.length > 0) {
    lines.push('## 一、我的个人破局护栏清单（已通过反谄媚实证检验）', '');
    resolvedReefs.forEach((reef, idx) => {
      const scoreText = reef.lastChallenge ? `（抗礁评分 ${reef.lastChallenge.score}/100）` : '';
      lines.push(
        `${idx + 1}. **${reef.title}** ✅${scoreText}`,
        `   - **我的破局护栏**：${reef.userGuardrail || reef.keyTakeaway}`,
        ...(reef.lastChallenge?.reasoning
          ? [`   - **知乎实证裁决**：${reef.lastChallenge.reasoning}`]
          : []),
        ''
      );
    });
  }

  if (graph.zhidaOverview) {
    lines.push(
      resolvedReefs.length > 0 ? '## 二、知乎主流概览' : '## 一、知乎主流概览',
      '',
      graph.zhidaOverview,
      ''
    );
  }

  const edgeByTarget = new Map(graph.edges.map((e) => [e.target, e]));
  const sectionNum =
    resolvedReefs.length > 0
      ? graph.zhidaOverview
        ? '三'
        : '二'
      : graph.zhidaOverview
      ? '二'
      : '一';

  lines.push(`## ${sectionNum}、决策路径、暗礁排雷与补救节点`, '');

  for (const node of graph.nodes) {
    if (node.kind === 'root') continue;
    const incoming = edgeByTarget.get(node.id);
    const isMatched =
      activeSet.size > 0 &&
      node.matchingConditionIds.some((id) => activeSet.has(id));
    const isMismatched =
      activeSet.size > 0 &&
      !isMatched &&
      node.mismatchConditionIds.some((id) => activeSet.has(id));

    const statusBadge =
      node.kind === 'reef' && node.reefStatus === 'resolved'
        ? ' **[已排雷 ✅]**'
        : node.kind === 'reef' && node.reefStatus === 'vulnerable'
        ? ' **[待补漏洞 ⚠️]**'
        : node.isRemediationCard
        ? ' **[🛡️ 补救护栏子卡]**'
        : '';

    const matchBadge = isMatched
      ? ' **[命中当前条件]**'
      : isMismatched
      ? ' *(与当前条件前提不符)*'
      : '';

    lines.push(
      `### ${getExportNodeTag(node)} ${node.title}${statusBadge}${matchBadge}`
    );
    if (incoming) {
      lines.push(`- **触发条件 / 流入关系**：\`${incoming.label}\``);
    }
    lines.push(`- **核心判断**：${node.summary}`);
    lines.push(`- **一句话提醒**：${node.keyTakeaway}`);

    if (node.kind === 'reef' && node.reefStatus === 'resolved' && node.userGuardrail) {
      lines.push(`- **我的破局护栏**：${node.userGuardrail}`);
      if (node.lastChallenge) {
        lines.push(
          `- **反谄媚裁决结论**（${node.lastChallenge.score}/100）：${node.lastChallenge.headline} — ${node.lastChallenge.reasoning}`
        );
      }
    } else if (
      node.kind === 'reef' &&
      node.reefStatus === 'vulnerable' &&
      node.lastChallenge?.flawPoint
    ) {
      lines.push(`- **暴露硬伤**：${node.lastChallenge.flawPoint}`);
    }

    for (const c of node.citations) {
      const authorLabel = c.authorName
        ? `${c.authorName}${c.authorBadge ? ` · ${c.authorBadge}` : ''}`
        : c.sourceKindLabel;
      const datePart = formatIsoDateYmd(c.publishedAt);
      lines.push(
        `- **逐字原文出处**（${authorLabel}${
          c.voteUpCount !== null ? ` · ${c.voteUpCount} 赞` : ''
        }${datePart ? ` · ${datePart}` : ''}）：> 「${c.quote}」 [查看原帖](${c.url})`
      );
    }
    lines.push('');
  }

  lines.push(
    '---',
    '*由「看山流图（Kanshan Flow）」生成：所有原文引用均经服务端逐字核验，个人护栏由用户经知乎真实案例压力测试亲手打通。*'
  );

  return lines.join('\n');
}
