import type {
  DecisionFlowGraph,
  FlowEdgeRecord,
  FlowNodeRecord,
  NodePositionMap,
} from './types';

/**
 * Pure immutable node deletion with cascade cleanup of connected edges and
 * newly orphaned descendant nodes. The root node is always protected.
 */
export function deleteNodesFromGraph(
  graph: DecisionFlowGraph,
  targetIds: string[]
): {
  graph: DecisionFlowGraph;
  removedIds: string[];
} {
  const removed = new Set(
    targetIds.filter((id) => id && id !== 'root')
  );
  if (removed.size === 0) {
    return { graph, removedIds: [] };
  }

  // Cascade-remove descendants that become strictly orphaned once their parents are deleted
  let expanded = true;
  while (expanded) {
    expanded = false;
    for (const edge of graph.edges) {
      if (!removed.has(edge.source)) continue;
      const childId = edge.target;
      if (childId === 'root' || removed.has(childId)) continue;

      const hasSurvivingParent = graph.edges.some(
        (other) => other.target === childId && !removed.has(other.source)
      );
      if (!hasSurvivingParent) {
        removed.add(childId);
        expanded = true;
      }
    }
  }

  const nextNodes = graph.nodes.filter((n) => !removed.has(n.id));
  const nextEdges = graph.edges.filter(
    (e) => !removed.has(e.source) && !removed.has(e.target)
  );
  const verifiedQuoteCount = nextNodes.reduce(
    (sum, n) => sum + n.citations.length,
    0
  );

  return {
    graph: {
      ...graph,
      nodes: nextNodes,
      edges: nextEdges,
      sampleStats: {
        ...graph.sampleStats,
        verifiedQuoteCount,
      },
    },
    removedIds: Array.from(removed),
  };
}

/**
 * Pure helper to remove deleted node positions without mutating the input map.
 */
export function prunePositionsForRemoved(
  positions: NodePositionMap,
  removedIds: string[]
): NodePositionMap {
  if (removedIds.length === 0) return positions;
  const removedSet = new Set(removedIds);
  const next: NodePositionMap = {};
  for (const [id, pos] of Object.entries(positions)) {
    if (!removedSet.has(id)) {
      next[id] = pos;
    }
  }
  return next;
}

/**
 * Pure helper to add a manual directed connection between two cards on the canvas.
 */
export function connectNodesInGraph(
  graph: DecisionFlowGraph,
  sourceId: string,
  targetId: string,
  label = '手动关联'
): { graph: DecisionFlowGraph; addedEdge: FlowEdgeRecord | null } {
  if (!sourceId || !targetId || sourceId === targetId) {
    return { graph, addedEdge: null };
  }
  const hasSource = graph.nodes.some((n) => n.id === sourceId);
  const hasTarget = graph.nodes.some((n) => n.id === targetId);
  if (!hasSource || !hasTarget) {
    return { graph, addedEdge: null };
  }
  const duplicate = graph.edges.some(
    (e) => e.source === sourceId && e.target === targetId
  );
  if (duplicate) {
    return { graph, addedEdge: null };
  }

  const addedEdge: FlowEdgeRecord = {
    id: `edge-manual-${sourceId}-${targetId}`,
    source: sourceId,
    target: targetId,
    label,
    edgeKind: 'drill_down',
    matchingConditionIds: [],
    mismatchConditionIds: [],
  };

  return {
    graph: {
      ...graph,
      edges: [...graph.edges, addedEdge],
    },
    addedEdge,
  };
}

/**
 * Pure helper to insert a standalone card (handwritten note or quick-search card)
 * onto the canvas at the exact user double-click coordinates.
 */
export function insertStandaloneNode(params: {
  graph: DecisionFlowGraph;
  positions: NodePositionMap;
  node: FlowNodeRecord;
  flowX: number;
  flowY: number;
}): {
  graph: DecisionFlowGraph;
  positions: NodePositionMap;
} {
  const width = 368;
  const height = 198;
  const nextNodes = [...params.graph.nodes, params.node];
  const verifiedQuoteCount = nextNodes.reduce(
    (sum, n) => sum + n.citations.length,
    0
  );

  return {
    graph: {
      ...params.graph,
      nodes: nextNodes,
      sampleStats: {
        ...params.graph.sampleStats,
        verifiedQuoteCount,
      },
    },
    positions: {
      ...params.positions,
      [params.node.id]: {
        x: Math.round(params.flowX - width / 2),
        y: Math.round(params.flowY - height / 2),
        width,
        height,
      },
    },
  };
}
