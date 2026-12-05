import dagre from '@dagrejs/dagre';
import type {
  FlowEdgeRecord,
  FlowNodeRecord,
  NodePositionMap,
} from './types';

export const NODE_DIMENSIONS = {
  root: { width: 368, height: 224 },
  branch: { width: 368, height: 224 },
  resolvedReef: { width: 368, height: 278 },
} as const;

function getNodeDimensions(node: FlowNodeRecord): { width: number; height: number } {
  if (node.kind === 'root') return NODE_DIMENSIONS.root;
  if (node.kind === 'reef' && node.reefStatus === 'resolved' && node.userGuardrail) {
    return NODE_DIMENSIONS.resolvedReef;
  }
  return NODE_DIMENSIONS.branch;
}

/**
 * Compute deterministic Left-to-Right (LR) flow layout matching the architectural
 * directed card-stream metaphor without overlapping cards or labeled arrows.
 */
export function computeDecisionFlowLayout(
  nodes: FlowNodeRecord[],
  edges: FlowEdgeRecord[]
): NodePositionMap {
  const g = new dagre.graphlib.Graph();
  g.setDefaultEdgeLabel(() => ({}));
  g.setGraph({
    rankdir: 'LR',
    nodesep: 20,
    ranksep: 168,
    marginx: 32,
    marginy: 28,
    acyclicer: 'greedy',
    ranker: 'network-simplex',
  });

  for (const node of nodes) {
    const dim = getNodeDimensions(node);
    g.setNode(node.id, { width: dim.width, height: dim.height });
  }

  for (const edge of edges) {
    if (g.hasNode(edge.source) && g.hasNode(edge.target)) {
      g.setEdge(edge.source, edge.target);
    }
  }

  dagre.layout(g);

  const positions: NodePositionMap = {};
  for (const node of nodes) {
    const dim = getNodeDimensions(node);
    const positioned = g.node(node.id);
    if (positioned && Number.isFinite(positioned.x) && Number.isFinite(positioned.y)) {
      positions[node.id] = {
        x: Math.round(positioned.x - dim.width / 2),
        y: Math.round(positioned.y - dim.height / 2),
        width: dim.width,
        height: dim.height,
      };
    } else {
      positions[node.id] = {
        x: node.depth * 536,
        y: 0,
        width: dim.width,
        height: dim.height,
      };
    }
  }

  return positions;
}
