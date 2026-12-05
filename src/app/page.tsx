import React from 'react';
import { buildAgentFrameworkShowcaseGraph } from '@/lib/flow-engine';
import { DecisionFlowCanvas } from '@/modules/flow-canvas/DecisionFlowCanvas';

export default function HomePage() {
  const initialGraph = buildAgentFrameworkShowcaseGraph();
  return <DecisionFlowCanvas initialGraph={initialGraph} />;
}
