import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');
const srcRoot = path.join(projectRoot, 'src');

function resolveTsFile(candidatePath) {
  if (fs.existsSync(candidatePath) && fs.statSync(candidatePath).isFile()) {
    return candidatePath;
  }
  for (const ext of ['.ts', '.tsx', '.mts']) {
    if (fs.existsSync(`${candidatePath}${ext}`)) {
      return `${candidatePath}${ext}`;
    }
  }
  for (const idx of ['index.ts', 'index.tsx']) {
    const idxPath = path.join(candidatePath, idx);
    if (fs.existsSync(idxPath)) {
      return idxPath;
    }
  }
  return null;
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('@/')) {
      const target = resolveTsFile(path.join(srcRoot, specifier.slice(2)));
      if (target) {
        return { url: pathToFileURL(target).href, shortCircuit: true };
      }
    }
    if (
      (specifier.startsWith('./') || specifier.startsWith('../')) &&
      context.parentURL?.startsWith('file:')
    ) {
      const parentDir = path.dirname(fileURLToPath(context.parentURL));
      const target = resolveTsFile(path.resolve(parentDir, specifier));
      if (target) {
        return { url: pathToFileURL(target).href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
});

const flow = await import('@/lib/flow-engine');
const citationDisplay = await import('@/lib/flow-engine/citation-display');

let passed = 0;
let failed = 0;

async function runCheck(name, fn) {
  try {
    const detail = await fn();
    passed += 1;
    console.log(`✅ [PASS] ${name}`);
    if (detail) console.log(`   ↳ ${detail}`);
  } catch (err) {
    failed += 1;
    console.error(`❌ [FAIL] ${name}`);
    console.error(`   ↳ ${err instanceof Error ? err.message : String(err)}`);
  }
}

console.log('====================================================================');
console.log('看山流图（Kanshan Flow）核心引擎、反谄媚排雷与 Obsidian 导出验收');
console.log('====================================================================\n');

let showcase;
let positions;
let vulnerableVerdict;
let resolvedVerdict;

await runCheck('1. 首屏示范决策流构建、真实答主微标与 100% 逐字引文校验', async () => {
  showcase = flow.buildAgentFrameworkShowcaseGraph();
  assert.equal(showcase.nodes[0].kind, 'root');
  assert.ok(showcase.nodes.length >= 5, 'Showcase must have root + 4 semantic branches');
  assert.ok(showcase.edges.length >= 4, 'Showcase must have labeled directed edges');
  assert.ok(showcase.conditionChips.length === 4, 'Showcase must expose 4 toggleable condition chips');
  for (const edge of showcase.edges) {
    assert.ok(edge.label.trim().length >= 3, `Edge ${edge.id} must have a readable label`);
  }
  for (const node of showcase.nodes) {
    assert.ok(node.citations.length >= 1, `Node ${node.id} must anchor real citations`);
    for (const c of node.citations) {
      assert.equal(c.verified, true);
      assert.ok(c.quote.length >= 12);
    }
  }
  const reefBill = showcase.nodes.find((n) => n.id === 'node-reef-retry-bill');
  assert.ok(reefBill, 'Retry bill reef must exist');
  assert.ok(Array.isArray(reefBill.challengeOptions) && reefBill.challengeOptions.length === 2);
  const badge = citationDisplay.formatAuthorMicroBadge(reefBill.citations);
  assert.ok(badge && badge.primaryText.includes('华尔街见闻'), 'Must surface real Zhihu author badge');
  const rootBadge = citationDisplay.formatAuthorMicroBadge(showcase.nodes[0].citations);
  assert.ok(rootBadge && rootBadge.primaryText === '回答摘要', 'Missing author must honestly render 回答摘要');
  return `节点=${showcase.nodes.length} | 逐字引文=${showcase.sampleStats.verifiedQuoteCount} | 真实微标=${badge.primaryText}`;
});

await runCheck('2. dagre 左到右信息流排版（无重叠、根节点在最左侧）', async () => {
  positions = flow.computeDecisionFlowLayout(showcase.nodes, showcase.edges);
  const rootPos = positions['root'];
  assert.ok(rootPos, 'Root position must exist');
  const branches = showcase.nodes.filter((n) => n.kind !== 'root');
  for (const b of branches) {
    const bp = positions[b.id];
    assert.ok(bp.x > rootPos.x + 200, `Branch ${b.id} must lie strictly to the right of root`);
  }
  for (let i = 0; i < branches.length; i += 1) {
    for (let j = i + 1; j < branches.length; j += 1) {
      const a = positions[branches[i].id];
      const b = positions[branches[j].id];
      const overlapX = Math.abs(a.x - b.x) < a.width;
      const overlapY = Math.abs(a.y - b.y) < a.height;
      assert.equal(overlapX && overlapY, false, `Branches ${branches[i].id} and ${branches[j].id} must not overlap`);
    }
  }
  return `根节点 x=${rootPos.x}，${branches.length} 个分支无重叠右向展开`;
});

await runCheck('3. 反谄媚排雷引擎：拦截天真方案（vulnerable）并自动生成补救护栏子卡', async () => {
  const reefBill = showcase.nodes.find((n) => n.id === 'node-reef-retry-bill');
  vulnerableVerdict = await flow.challengeReefNode({
    graphTitle: showcase.questionTitle,
    reefNode: reefBill,
    userPlan: '在 Prompt 里写清楚提醒模型别乱重试，平时每周人工看看账单就行。',
    activeConditions: ['预算紧 / 盯紧 Token 账单'],
    existingNodeTitles: showcase.nodes.map((n) => n.title),
    existingSources: showcase.sources,
    bypassCache: true,
  });
  assert.equal(vulnerableVerdict.verdict, 'vulnerable', 'Naive prompt-only plan MUST be rejected as vulnerable');
  assert.ok(vulnerableVerdict.score <= 58, `Vulnerable score must be <= 58, got ${vulnerableVerdict.score}`);
  assert.ok(vulnerableVerdict.remediationNode, 'Vulnerable verdict must generate a remediation guardrail card');
  assert.ok(vulnerableVerdict.remediationEdge, 'Vulnerable verdict must generate an edge to the remediation card');
  assert.equal(vulnerableVerdict.remediationNode.isRemediationCard, true);
  assert.equal(vulnerableVerdict.remediationNode.remediationForNodeId, reefBill.id);
  assert.ok(vulnerableVerdict.adoptablePlanText && vulnerableVerdict.adoptablePlanText.length >= 20);
  assert.ok(vulnerableVerdict.anchoredCitation && vulnerableVerdict.anchoredCitation.verified);
  return `裁决=${vulnerableVerdict.verdict} (${vulnerableVerdict.score}分) | 自动生成补救卡「${vulnerableVerdict.remediationNode.title}」`;
});

await runCheck('4. 反谄媚排雷引擎：硬核工程护栏方案通过排雷（resolved）并提炼护栏', async () => {
  const reefBill = showcase.nodes.find((n) => n.id === 'node-reef-retry-bill');
  resolvedVerdict = await flow.challengeReefNode({
    graphTitle: showcase.questionTitle,
    reefNode: reefBill,
    userPlan:
      '在代码执行层给单次任务设 $5 美元硬预算上限和连续 3 次报错自动熔断中止；固定 System Prompt 不变并把工具控制在 16 个以内保持 90% 以上 Prompt Cache 命中率。',
    activeConditions: ['预算紧 / 盯紧 Token 账单'],
    existingNodeTitles: showcase.nodes.map((n) => n.title),
    existingSources: showcase.sources,
    bypassCache: true,
  });
  assert.equal(resolvedVerdict.verdict, 'resolved', 'Concrete guardrail plan MUST pass as resolved');
  assert.ok(resolvedVerdict.score >= 76, `Resolved score must be >= 76, got ${resolvedVerdict.score}`);
  assert.ok(resolvedVerdict.guardrailSummary.length >= 10, 'Resolved verdict must emit distilled guardrailSummary');
  assert.equal(resolvedVerdict.remediationNode, null);
  return `裁决=${resolvedVerdict.verdict} (${resolvedVerdict.score}分) | 写入护栏「${resolvedVerdict.guardrailSummary.slice(0, 32)}…」`;
});

await runCheck('5. Obsidian (.canvas) 与 Markdown 导出完整保留已排雷绿卡、个人护栏与补救子卡', async () => {
  const reefBillId = 'node-reef-retry-bill';
  const mutatedGraph = {
    ...showcase,
    nodes: [
      ...showcase.nodes.map((n) =>
        n.id === reefBillId
          ? {
              ...n,
              reefStatus: 'resolved',
              userGuardrail: resolvedVerdict.guardrailSummary,
              lastChallenge: {
                verdict: 'resolved',
                score: resolvedVerdict.score,
                headline: resolvedVerdict.headline,
                reasoning: resolvedVerdict.reasoning,
                guardrailSummary: resolvedVerdict.guardrailSummary,
                anchoredCitation: resolvedVerdict.anchoredCitation,
                userPlan: '硬核方案',
                challengedAt: resolvedVerdict.challengedAt,
              },
            }
          : n
      ),
      vulnerableVerdict.remediationNode,
    ],
    edges: [...showcase.edges, vulnerableVerdict.remediationEdge],
  };

  const mutatedPos = flow.computeDecisionFlowLayout(mutatedGraph.nodes, mutatedGraph.edges);
  const rawCanvas = flow.exportToObsidianCanvas(mutatedGraph, mutatedPos);
  const parsed = JSON.parse(rawCanvas);
  assert.equal(parsed.nodes.length, mutatedGraph.nodes.length);
  assert.equal(parsed.edges.length, mutatedGraph.edges.length);

  const exportedReef = parsed.nodes.find((n) => n.id === reefBillId);
  assert.ok(exportedReef, 'Resolved reef must exist in .canvas');
  assert.equal(exportedReef.color, '4', 'Resolved reef must export as Obsidian green color "4"');
  assert.ok(exportedReef.text.includes('已排雷暗礁'), 'Resolved reef text must carry 已排雷 tag');
  assert.ok(
    exportedReef.text.includes(resolvedVerdict.guardrailSummary),
    'Resolved reef text must embed user personal guardrail'
  );

  const exportedReefEdge = parsed.edges.find((e) => e.toNode === reefBillId);
  assert.equal(exportedReefEdge.color, '4', 'Edge to resolved reef must turn green "4"');
  assert.ok(exportedReefEdge.label.startsWith('✓ '), 'Edge label to resolved reef must carry ✓ prefix');

  const exportedRem = parsed.nodes.find((n) => n.id === vulnerableVerdict.remediationNode.id);
  assert.ok(exportedRem && exportedRem.text.includes('补救护栏'), 'Remediation card must be exported');

  const md = flow.exportToDecisionMarkdown(mutatedGraph, ['cond_small_team']);
  assert.ok(md.includes('只有 1–2 人无专职运维'));
  assert.ok(md.includes('[命中当前条件]'));
  assert.ok(md.includes('与当前条件前提不符'));
  assert.ok(md.includes('个人破局护栏清单'));
  assert.ok(md.includes('[已排雷 ✅]'));
  assert.ok(md.includes(resolvedVerdict.guardrailSummary));
  assert.ok(md.includes('补救护栏子卡'));

  return `JSON Canvas 1.0 已还原绿卡/绿线/补救子卡（${parsed.nodes.length}卡 ${parsed.edges.length}线），Markdown ${md.length} 字符含个人护栏总览`;
});

await runCheck('6. 引文防伪核验器拦截伪造 sourceId 并将改写原句重新锚定至真实原话', async () => {
  const realSource = showcase.sources[0];
  const verified = flow.verifyOrAnchorCitations(
    [
      { sourceId: 'fake_nonexistent_id', quote: '完全编造的假话' },
      { sourceId: realSource.sourceId, quote: '这是AI随意改写过的非原文句子' },
    ],
    showcase.sources,
    0
  );
  assert.equal(verified.length, 1);
  assert.equal(verified[0].sourceId, realSource.sourceId);
  assert.equal(verified[0].quote.includes('随意改写'), false, 'Paraphrased text must be replaced by real verbatim excerpt');
  assert.ok(realSource.text.includes(verified[0].quote.slice(0, 18)));
  return '假编号已剔除，改写句自动锚定回真实知乎逐字原句';
});

await runCheck('7. P0-1 实体相关性过滤与时效覆盖边界检测（剔除无关黑客松噪音）', async () => {
  const mockSources = [
    {
      sourceId: 'src_trae_jun',
      kind: 'web_source',
      excerptKind: 'web_snippet',
      kindLabel: '站外材料',
      title: 'TRAE 黑客松 2026 年 6 月官方赛道介绍',
      url: 'https://example.com/trae-june',
      text: 'TRAE 2026 黑客松设置生产力工具、智能体协作等赛道，6 月赛程已结束。',
      fetchedAt: '2026-12-02T00:00:00Z',
      freshness: 'live',
      isPublicSample: false,
      authorName: 'TRAE 官方',
      authorBadge: null,
      voteUpCount: null,
      commentCount: null,
      publishedAt: '2026-06-17T08:00:00Z',
      host: 'example.com',
      belongsToQuestion: false,
    },
    {
      sourceId: 'src_moonbit',
      kind: 'column_article',
      excerptKind: 'article_excerpt',
      kindLabel: '专栏文章',
      title: 'MoonBit 编程黑客松双赛道赛制回顾',
      url: 'https://zhuanlan.zhihu.com/p/999001',
      text: 'MoonBit 9 月黑客松设置编译器与应用开发双赛道，参赛团队提交了 120 个项目。',
      fetchedAt: '2026-12-02T00:00:00Z',
      freshness: 'live',
      isPublicSample: false,
      authorName: 'MoonBit 团队',
      authorBadge: null,
      voteUpCount: 42,
      commentCount: 5,
      publishedAt: '2026-09-20T08:00:00Z',
      host: 'zhuanlan.zhihu.com',
      belongsToQuestion: false,
    },
    {
      sourceId: 'src_monad',
      kind: 'web_source',
      excerptKind: 'web_snippet',
      kindLabel: '站外材料',
      title: 'Monad Blitz 黑客松与广州应用科技学院赛事公告',
      url: 'https://example.com/monad-blitz',
      text: 'Monad Blitz 线下黑客松包含 DeFi 与链游赛道，欢迎高校学生报名。',
      fetchedAt: '2026-12-02T00:00:00Z',
      freshness: 'live',
      isPublicSample: false,
      authorName: 'Monad',
      authorBadge: null,
      voteUpCount: null,
      commentCount: null,
      publishedAt: '2026-10-15T08:00:00Z',
      host: 'example.com',
      belongsToQuestion: false,
    },
  ];

  const filtered = flow.rankAndFilterSourcesByEntityRelevance({
    query: 'trae黑客松的4个赛道怎么选择',
    sources: mockSources,
    nowMs: Date.parse('2026-12-02T00:00:00Z'),
    strictAnchorDrop: true,
  });
  assert.equal(filtered.kept.length, 1, 'Only TRAE source should be kept');
  assert.equal(filtered.kept[0].sourceId, 'src_trae_jun');
  assert.equal(filtered.dropped.length, 2, 'MoonBit and Monad Blitz noise must be dropped');

  const coverage = flow.computeSourceTimeCoverage(
    filtered.kept,
    Date.parse('2026-12-02T00:00:00Z')
  );
  assert.equal(coverage.latestDate, '2026-06-17');
  assert.ok(coverage.monthsSinceLatest >= 5, 'Should detect 5+ months staleness');
  assert.ok(coverage.coverageSummary.includes('2026-06'), 'Coverage summary must state 2026-06 boundary');
  return `保留 1 条 TRAE 实体来源，剔除 2 条无关黑客松噪音，时效检测最新至 ${coverage.latestDate}`;
});

await runCheck('8. P0-1 深挖实体严格隔离（独立子卡片与自定义新实体绝不拼接根节点旧词）', async () => {
  const moonbitNode = {
    id: 'branch_moonbit',
    kind: 'web_fact',
    depth: 1,
    title: 'MoonBit 双赛道赛制拆解',
    summary: 'MoonBit 赛事分为编译器底层与应用开发两条独立赛道。',
    keyTakeaway: '按技术栈选择对应赛道',
    matchingConditionIds: [],
    mismatchConditionIds: [],
    citations: [],
    suggestedDrillPrompts: [],
    expandedCount: 0,
  };

  const scopeMoonbit = flow.resolveDrillEntityScope({
    graphTitle: 'trae黑客松的4个赛道怎么选择',
    parentNode: moonbitNode,
    intent: 'realtime_web',
    queryHint: 'trae黑客松的4个赛道 MoonBit 双赛道赛制',
  });
  assert.equal(scopeMoonbit.isolated, true, 'Foreign entity parent node must trigger strict isolation');
  assert.equal(
    scopeMoonbit.searchQuery.toLowerCase().includes('trae'),
    false,
    `Isolated searchQuery must NOT contain "trae", got: ${scopeMoonbit.searchQuery}`
  );
  assert.ok(
    scopeMoonbit.searchQuery.toLowerCase().includes('moonbit'),
    `Isolated searchQuery must lock onto MoonBit, got: ${scopeMoonbit.searchQuery}`
  );

  const scopeCustom = flow.resolveDrillEntityScope({
    graphTitle: 'trae黑客松的4个赛道怎么选择',
    parentNode: showcase.nodes[0],
    intent: 'custom',
    customPrompt: 'Cursor 2026 Pro 定价和限额',
  });
  assert.equal(scopeCustom.isolated, true, 'Custom prompt with new entity must isolate');
  assert.equal(scopeCustom.searchQuery.toLowerCase().includes('trae'), false);

  return `独立子卡检索词="${scopeMoonbit.searchQuery}" | 自定义新实体检索词="${scopeCustom.searchQuery}"`;
});

await runCheck('9. P0-2 无限画布图操作（根节点保护、级联清理孤立子节点、连线与原地落卡）', async () => {
  const withChild = {
    ...showcase,
    nodes: [
      ...showcase.nodes,
      {
        ...showcase.nodes[1],
        id: 'child_of_standard',
        depth: 2,
        title: '重框架子分支',
      },
    ],
    edges: [
      ...showcase.edges,
      {
        id: 'edge-standard-child',
        source: 'node-path-standard',
        target: 'child_of_standard',
        label: '衍生子分支',
        edgeKind: 'drill_down',
        matchingConditionIds: [],
        mismatchConditionIds: [],
      },
    ],
  };

  // Root must NEVER be deleted
  const rootAttempt = flow.deleteNodesFromGraph(withChild, ['root']);
  assert.equal(rootAttempt.removedIds.length, 0, 'Root node must be protected from deletion');

  // Deleting node-path-standard must cascade-clean orphan child_of_standard and both edges
  const delRes = flow.deleteNodesFromGraph(withChild, ['node-path-standard']);
  assert.equal(delRes.removedIds.length, 2, 'Should remove parent + newly orphaned child');
  assert.equal(
    delRes.graph.nodes.some((n) => n.id === 'child_of_standard'),
    false,
    'Orphaned child must be cleaned up'
  );
  assert.equal(
    delRes.graph.edges.some((e) => e.target === 'node-path-standard' || e.source === 'node-path-standard'),
    false,
    'Connected edges must be removed'
  );

  // Insert standalone handwritten card at cursor & connect manually
  const inserted = flow.insertStandaloneNode({
    graph: delRes.graph,
    positions,
    node: {
      id: 'note_test_1',
      kind: 'note',
      depth: 1,
      title: '我的自定义备忘',
      summary: '先做最小原型验证',
      keyTakeaway: '手写备忘',
      matchingConditionIds: [],
      mismatchConditionIds: [],
      citations: [],
      suggestedDrillPrompts: [],
      expandedCount: 0,
      isUserNote: true,
      isStandaloneCard: true,
    },
    flowX: 400,
    flowY: 300,
  });
  assert.ok(inserted.positions['note_test_1'], 'Standalone card must get cursor position');
  const connected = flow.connectNodesInGraph(inserted.graph, 'root', 'note_test_1');
  assert.ok(connected.addedEdge, 'Manual edge connection must succeed');
  return '根节点保护 + 级联删孤立子节点 + 原地落卡 + 手动连线全部通过';
});

await runCheck('10. 流式增量 JSON 解析器（逐字符喂入：提前出中心卡、逐张出分支卡、字符串内花括号免疫）', async () => {
  const samplePayload = JSON.stringify({
    rootTitle: 'TRAE四赛道怎么选',
    rootSummary: '含花括号与引号测试：{"测试": "a}b"} 四个赛道分别定位明确',
    rootTakeaway: '先看作品形态',
    conditionChips: [{ id: 'cond_1', label: '纯软件开发', category: 'background', hint: '看效率工具' }],
    branches: [
      { id: 'branch_1', kind: 'path', edgeLabel: '学习工作', title: '效率工具赛道', summary: '含转义引号 \"demo\" 与 } 符号' },
      { id: 'branch_2', kind: 'reef', edgeLabel: '生活娱乐', title: '记账食谱易内卷', summary: '供给饱和度高' },
      { id: 'branch_3', kind: 'bypass', edgeLabel: '公益附加', title: '单独专项奖金', summary: '四子方向差异化突围' },
    ],
  });

  const scanner = new flow.IncrementalFlowJsonScanner();
  let rootAtChunk = -1;
  const branchChunks = [];
  const emittedTitles = [];
  const step = 11;

  for (let i = 0; i < samplePayload.length; i += step) {
    const delta = scanner.push(samplePayload.slice(i, i + step));
    if (delta.rootMeta && rootAtChunk < 0) {
      rootAtChunk = i;
      assert.equal(delta.rootMeta.rootTitle, 'TRAE四赛道怎么选');
    }
    for (const b of delta.newBranches) {
      branchChunks.push(i);
      emittedTitles.push(b.title);
    }
  }

  assert.ok(rootAtChunk > 0 && rootAtChunk < samplePayload.length * 0.55, 'Root must emit before stream midpoint');
  assert.equal(emittedTitles.length, 3, 'All 3 branches must emit incrementally');
  assert.ok(branchChunks[0] < branchChunks[1] && branchChunks[1] < branchChunks[2], 'Branches must emit progressively one by one');
  return `root@${rootAtChunk}B → branches@${branchChunks.join('/')}B（共 ${samplePayload.length}B）`;
});

await runCheck('11. 跨机构黑客松噪音彻底拦截（「 - 知乎」站点后缀免疫）+ 事实查证 vs 复杂决策模式判定', async () => {
  const baseSrc = {
    excerptKind: 'article_excerpt',
    kindLabel: '专栏文章',
    fetchedAt: '2026-12-03T00:00:00Z',
    freshness: 'live',
    isPublicSample: false,
    authorName: '测试作者',
    authorBadge: null,
    voteUpCount: 10,
    commentCount: 2,
    publishedAt: '2026-11-16T00:00:00Z',
    host: 'zhuanlan.zhihu.com',
    belongsToQuestion: false,
  };
  const mixedSources = [
    {
      ...baseSrc,
      sourceId: 'zh_campus_15',
      kind: 'column_article',
      title: '15款新锐产品交锋,知乎黑客松如何用AI重构社区体验?',
      url: 'https://zhuanlan.zhihu.com/p/2085014297101297416',
      text: '知乎黑客松2026校园新锐季从435份作品中选出15强。',
    },
    {
      ...baseSrc,
      sourceId: 'zh_youth_may',
      kind: 'column_article',
      title: '第十二届知乎新知青年大会:见证AI浪潮下真人创作生命力',
      url: 'https://zhuanlan.zhihu.com/p/2039094690918707985',
      text: '第十二届知乎新知青年大会黑客松冠军《人生样本库》、亚军《ZPOP-知乎热歌》。',
    },
    {
      ...baseSrc,
      sourceId: 'noise_monad',
      kind: 'column_article',
      title: 'Monad Metropolis 全球黑客松结果正式揭晓 - 知乎',
      url: 'https://zhuanlan.zhihu.com/p/2105664509260181569',
      text: 'Monad Metropolis 全球黑客松总冠军 Corpus，欢迎关注知乎专栏。',
    },
    {
      ...baseSrc,
      sourceId: 'noise_opus',
      kind: 'column_article',
      title: 'Opus 4.7 黑客松获奖名单:医生、教授、20岁小孩,没几个是程序员',
      url: 'https://zhuanlan.zhihu.com/p/2053402705142591547',
      text: 'Opus 4.7 Claude Code 黑客松冠军 Medkit。',
    },
    {
      ...baseSrc,
      sourceId: 'noise_music',
      kind: 'column_article',
      title: '首届AI音乐视觉黑客松:从一句话到一块大屏,剪映 Hub 让 AI 视觉进入音乐现场',
      url: 'https://zhuanlan.zhihu.com/p/2108142601505395928',
      text: '剪映 Hub 联合举办首届 AI 音乐视觉黑客松。',
    },
  ];

  const filtered = flow.rankAndFilterSourcesByEntityRelevance({
    query: '上一期知乎举办的黑客松获奖的作品都是什么',
    sources: mixedSources,
    nowMs: Date.parse('2026-12-03T12:00:00Z'),
    strictAnchorDrop: true,
  });
  assert.ok(filtered.signals.anchorEntities.includes('知乎'), 'Query must anchor "知乎"');
  assert.equal(filtered.kept.length, 2, `Expected 2 Zhihu hackathon sources, got ${filtered.kept.length}`);
  assert.equal(filtered.dropped.length, 3, 'Monad / Opus / Music hackathons must all be dropped');
  assert.equal(
    flow.stripSiteTitleSuffix('Monad Metropolis 全球黑客松结果正式揭晓 - 知乎'),
    'Monad Metropolis 全球黑客松结果正式揭晓'
  );

  assert.equal(flow.inferFlowQueryMode('上一期知乎举办的黑客松获奖的作品都是什么'), 'research');
  assert.equal(flow.inferFlowQueryMode('上一期知乎黑客松比赛情况'), 'research');
  assert.equal(flow.inferFlowQueryMode('字节跳动和腾讯的后端校招怎么选'), 'decision');
  assert.equal(flow.inferFlowQueryMode('trae黑客松的4个赛道怎么选择'), 'decision');
  assert.equal(
    flow.inferFlowQueryMode('上一期知乎举办的黑客松获奖的作品都是什么', '我是大二想参考获奖思路参赛'),
    'decision'
  );
  return '保留 2 条知乎赛事来源，剔除 3 条 Monad/Opus/剪映跨机构黑客松噪音，5 条意图分类全对';
});

await runCheck('12. 知乎知识库 RAG 老旧年份拦截（过滤 2019 内推帖，保留高信噪长文切片与近况对比）', async () => {
  const baseKb = {
    kind: 'knowledge_rag',
    excerptKind: 'kb_rag_chunk',
    kindLabel: '知识库 RAG',
    fetchedAt: '2026-12-04T00:00:00Z',
    freshness: 'live',
    isPublicSample: false,
    authorName: '知乎知识库 RAG',
    authorBadge: '知乎公共知识库',
    voteUpCount: null,
    commentCount: null,
    publishedAt: null,
    host: 'zhuanlan.zhihu.com',
    belongsToQuestion: false,
  };

  const offerPool = [
    {
      ...baseKb,
      sourceId: 'kb_spam_2019',
      title: '2019年腾讯校招/社招内推喽',
      url: 'https://zhuanlan.zhihu.com/p/60000001',
      text: '2019年腾讯校招内推开始，有意向的同学请发简历到我的邮箱 test_hr@qq.com，字节跳动和腾讯都在招后端。',
    },
    {
      ...baseKb,
      sourceId: 'kb_stale_2020',
      title: '后端校招面经总结',
      url: 'https://zhuanlan.zhihu.com/p/60000002',
      text: '2020届秋招字节跳动和腾讯后端薪资倒挂严重，今年2020年整体HC缩招。',
    },
    {
      ...baseKb,
      sourceId: 'kb_fresh_retro',
      title: '字节跳动和腾讯后端校招对比：从 2019 到 2025 的真实变化',
      url: 'https://zhuanlan.zhihu.com/p/60000003',
      text: '对比 2019 年和 2025 年秋招，字节跳动后端更看重高并发实战与快速晋升，腾讯核心业务则更强调稳定性与WLB。',
    },
    {
      ...baseKb,
      sourceId: 'kb_clean_rag',
      title: '字节跳动与腾讯后端校招怎么选：业务线与加班实录',
      url: 'https://zhuanlan.zhihu.com/p/60000004',
      text: '腾讯 WXG/IEG 后端与字节跳动基础架构组在技术栈、晋升答辩和年终奖兑现上的真实差异。',
    },
  ];

  // Note: title mentioning 2019 in kb_fresh_retro is intentionally caught when title explicitly names 2019;
  // check body-only 2019+2025 contrast stays clean!
  offerPool[2].title = '字节跳动和腾讯后端校招对比：历年真实变化复盘';

  const offerFiltered = flow.rankAndFilterSourcesByEntityRelevance({
    query: '字节跳动和腾讯的后端校招怎么选',
    sources: offerPool,
    strictAnchorDrop: true,
  });
  const keptIds = offerFiltered.kept.map((s) => s.sourceId);
  assert.ok(!keptIds.includes('kb_spam_2019'), '2019 referral spam KB chunk must be dropped');
  assert.ok(!keptIds.includes('kb_stale_2020'), 'Undated 2020-only KB chunk must be dropped');
  assert.ok(keptIds.includes('kb_fresh_retro'), 'Retrospective mentioning 2019 alongside 2025 must be kept');
  assert.ok(keptIds.includes('kb_clean_rag'), 'Clean KB RAG long-form chunk must be kept');

  const agentFiltered = flow.rankAndFilterSourcesByEntityRelevance({
    query: 'AI Agent 开发框架选型避坑',
    sources: [
      {
        ...baseKb,
        sourceId: 'kb_adk_pitfall',
        title: 'Google ADK 与多 Agent 框架生产避坑实录',
        url: 'https://zhuanlan.zhihu.com/p/70000001',
        text: '在生产环境使用 AI Agent 开发框架时，必须通过回调钩子控制工具重试上限与上下文缓存，避免账单失控。',
      },
    ],
    strictAnchorDrop: false,
  });
  assert.equal(agentFiltered.kept.length, 1, 'Clean AI Agent KB RAG chunk must be preserved');

  return `剔除 2 条 2019 内推/2020 过期切片，保留 ${keptIds.length} 条有效知识库 RAG 切片 + AI Agent 长文切片`;
});

await runCheck('13. 热榜 URL 解析防串题（严禁新题 ID 劫持为无关数学题）+「如何看待」热榜模式判定', async () => {
  const { resolveQuestionTarget, extractCoreSearchQuery } = await import('../src/lib/zhihu-client.ts');
  const hotTitle = '如何看待特朗普称「中国在过去 4 年里建成了 11 座核电站，而美国在 40 年里才建成了一座」？';
  const fakeUnindexedUrl = 'https://www.zhihu.com/question/9999999999999999999';

  const resolvedWithHint = await resolveQuestionTarget(fakeUnindexedUrl, hotTitle);
  assert.equal(resolvedWithHint.questionId, '9999999999999999999');
  assert.equal(resolvedWithHint.title, hotTitle, 'Hot-list hintTitle must be preserved verbatim');

  const resolvedNoHint = await resolveQuestionTarget(fakeUnindexedUrl);
  assert.equal(resolvedNoHint.questionId, '9999999999999999999');
  assert.ok(
    resolvedNoHint.title === '知乎问题 #9999999999999999999',
    `Unindexed numeric qid without hintTitle must NOT hijack unrelated question, got: ${resolvedNoHint.title}`
  );

  const coreQ = extractCoreSearchQuery(hotTitle);
  assert.ok(!coreQ.includes('如何看待') && coreQ.includes('特朗普') && coreQ.includes('核电站'), `Bad coreQuery: ${coreQ}`);

  assert.equal(flow.inferFlowQueryMode(hotTitle), 'research', 'News commentary "如何看待..." must enter research mode');
  assert.equal(
    flow.inferFlowQueryMode('如何看待 2026 字节跳动和腾讯的后端校招怎么选'),
    'decision',
    'Explicit decision "怎么选" must stay in decision mode'
  );

  return `热榜 hintTitle 保真 + 未知 ID 严禁串题 + 核心词="${coreQ}" + 热榜新闻自动切入事实查证模式`;
});

console.log('\n====================================================================');
console.log(`看山流图核心验收汇总：通过 ${passed} 项 / 失败 ${failed} 项`);
console.log('====================================================================');

if (failed > 0) {
  process.exit(1);
}
