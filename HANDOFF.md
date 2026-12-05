# HANDOFF.md — 「看山流图（Kanshan Flow）」一等奖冲刺交接手册

> **项目说明**：本文件记录 `kanshan-flow/` 的研发基线、验收记录与交付索引。

---

## 1. 目标与硬性边界

- **唯一目标**：冲刺 **知乎黑客松 S3 决赛一等奖**（作品提交窗口：`2026-12-05 10:00` ~ 硬截止 **`2026-12-07 10:00`**）。
- **当前原则**：暂不做路演页（`/pitch`）与 PPT；核心问答流质量、无限画布手感、知乎生态契合度已完成全链路打磨验收，下一步进入公网部署 + 新版计划书 + 3 分钟演示视频。
- **密钥与安全**：`kanshan-flow/.env.local` 已配置可用的真实 `ZHIHU_ACCESS_SECRET` 和 `DEEPSEEK_API_KEY`（严禁打印或提交密钥；打包脚本自动剥离 `.env.local`、`.cache/` 与 `data/runtime/`）。

---

## 2. 当前已完成基线（P0-1 ~ P1-4 全部落实并通过实机验收 ✅）

- **技术栈**：Next.js 15 + React 19 + TypeScript + Tailwind CSS + `@xyflow/react` + `@dagrejs/dagre` + `next/font/google`（`Inter` + `JetBrains Mono` 自托管）。
- **已完成能力**：
  - **Linear × Heptabase × Figma 精密工作台 UI**：固定 `52px` `#0F1117` 顶栏 + `#ECEEF2` 精密浅灰画布与 `18px` 点阵 + 纯白 `#FFFFFF` 左侧 `3px` 语义色条卡片 + `416px` 纯白右侧 Inspector 抽屉 + 磨砂白底部工具栏 + 暗色工作台切换；顶栏与暗夜工作台选区文字已修复为亮白 `#F8FAFC` 高可读样式；
  - **意图自适应问答流、具体化下钻引擎 & 严格实体隔离（P0-1 + 具体度重构 ✅）**：
    - `src/lib/zhihu-client.ts`：`fetchGlobalWebSearch` `snippet` 放宽至 `800` 字、`zhihu_search` 放宽至 `1500` 字；新增 **`fetchKnowledgeRagSources`** 接入知乎知识库 RAG（`POST /api/v1/knowledge/search`，500 次/日独立额度）：匿名访客仅召回 `RecallScopes: ['public']`，本人 OAuth 登录后自动叠加 `['personal', 'subscription']`（严格按用户隔离缓存、6.5s 超时防阻塞），并修复原有 `Data.Items[].Content[]` 解析；`zhihuGet` 新增 HTTP `429` / QPS 退避重试；
    - `src/lib/flow-engine/entity-relevance.ts`：新增英文品牌词 + **纯中文专名**双路锚定、站点后缀剥离、跨机构赛事噪音拦截、**`detectStaleOrSpamRagChunk` 无日期老旧年份（2015–2021）与内推广告守卫**、`inferFlowQueryMode` 事实查证 vs 复杂决策模式判定、`computeSourceTimeCoverage` 时效覆盖检测，以及 `resolveDrillEntityScope` 深挖实体严格隔离；
    - `src/lib/flow-engine/generator.ts`（`decision_flow_v5`）：四路并发召回（知乎站内 + **知乎知识库 RAG** + 全网实时 + 6.5s 知乎直答软超时），`sampleStats.kbRagSources` 全链路透传至前端顶栏/卡片/抽屉 `知识库 RAG` 徽章；针对 `research` 事实查证题自动收束为 3~4 张高密度事实拆解卡；彻底消灭硬编码泛用追问模板；
    - `src/lib/flow-engine/expander.ts`（`decision_expand_v3`）+ `EvidenceDrawer.tsx`：深挖支持多路子查询规划（220ms 错峰防 QPS 限流）+ 未来年份自动去噪重查 + 零命中诚实边界卡；来源目录透传真实 `publishedAt`，右侧抽屉出处卡带日历微标展示 `YYYY-MM-DD` 真实发布日期，每条下钻追问下方清晰呈现 `查证焦点`（`drillAngle`）并透传 `drillLabel` / `drillAngle` 至 `/api/flow/expand`；深挖独立子实体（如 `MoonBit`）时严格隔离，绝不串台根节点旧词；新增 `createStandaloneTopicCard` + `POST /api/flow/quick-card`；
  - **SSE 逐卡流式生长、事实/决策双模式皮肤 & 视口零裁切（体验收口 ✅）**：
    - `src/lib/deepseek-client.ts` + `src/lib/flow-engine/stream-parser.ts` + `POST /api/flow/generate/stream`：接入 DeepSeek `stream: true` 与字符串感知括号深度增量解析器 `IncrementalFlowJsonScanner`，按 `status → sources_ready → root_ready → branch_ready(逐张) → complete` 实时推送 SSE 事件；
    - `DecisionFlowCanvas.tsx` + `GeneratingOverlay.tsx` + `CommandTopBar.tsx` + `showcase-topics.ts`：顶栏占位语与 4 个精选示范决策题（新增「字节 vs 腾讯后端校招怎么选」）明确传达「复杂决策 & 深度调研」目标场景；收到 `sources_ready` 即撤掉阻塞遮罩并切为顶部非阻塞流式胶囊；全景 `fitView` 升级为像素级上下安全边距 `SAFE_FIT_VIEW_PADDING`（`top: 68px, bottom: 84px`），零顶/底裁切；
    - `SemanticCardNode.tsx` + `ConditionSwitchBar.tsx` + `EvidenceDrawer.tsx` + `layout.ts`：卡片摘要升级为 **3 行**（`line-clamp-3 text-[12.5px] leading-[1.54]`）并下调 LOD 阈值至 `0.50`、调校 Dagre `NODE_DIMENSIONS`（`368×224` / `resolvedReef: 278`、`nodesep: 20`）；`research` 事实查证模式自动切换中性标签（`查证主题`/`事实线索`/`易混提示`/`核查证据`）并隐藏「排雷闯关」按钮，消除违和感；
  - **Figma / Heptabase 级无限画布交互（P0-2 ✅）**：
    - `src/lib/flow-engine/graph-ops.ts` + `SemanticCardNode.tsx` + `DecisionFlowCanvas.tsx`：非根节点支持右上角悬停 `×` 与 `Delete`/`Backspace` 快捷键删除（保护根节点、级联清理孤立子节点与连带边、提供 4 秒「撤销」轻提示与 `Ctrl/Cmd+Z` 恢复），支持卡片手柄拖拽连线（`onConnect`）；
    - `QuickCreatePopover.tsx`：双击空白画布原点弹出浮窗，支持 **① 手写想法/备忘卡（`note`/`path`/`reef`）** 与 **② 就地发起新主题独立检索卡片**（调用 `/api/flow/quick-card` 原地落卡）；
    - 左下角统一堆栈：上方 **「选择 (V)」**（左键框选 + `Space` 临时抓手）与 **「抓手 (H)」**（左键平移）两态切换，下方缩放控制栏（`+`/`-`/`Fit`）零遮挡；
  - **核心杀招「暗礁排雷闯关（Reef Stress-Test）」**：`challenger.ts` + `POST /api/flow/challenge` + `ReefChallengePanel.tsx`——视口自适应聚光灯推镜 + 反谄媚裁决 + 补救护栏子卡 + 通关作战图；
  - **知乎生态优先「保存 / 导出」（P1-4 ✅）**：顶栏重构为 **「保存 / 导出」**，下拉依次为 **① 沉淀到知乎知识库**（`POST /api/knowledge/sync` 复用 `uploadMarkdownToZhihuKnowledge`，严格遵守本人 OAuth 隐私隔离并返回真实回执）、**② 导出决策作战备忘录 (`.md`)**、**③ 导出开放画布 (`.canvas` · 兼容 Obsidian)**；
  - **已通过检查与线上交付**：
    - `npm run typecheck` ✅
    - `npm run verify:flow`（**13/13 全部通过**，含知识库 RAG 老旧年份/内推广告过滤、热榜 URL 防串题与热榜时事自动切事实查证模式、跨机构黑客松噪音拦截、`research/decision` 意图分类、深挖隔离、图删改撤销及流式解析单测）✅
    - `npm run build`（17/17 路由编译通过，含 `/api/flow/generate/stream` 与知乎 OAuth 路由）✅
    - 桌面端 `1440×900` 真实浏览器全链路验收（`0` 未捕获报错；实测 `开源 AI Agent 开发框架生产落地避坑指南` 召回 6 条真实知识库 RAG 长文切片；实测 `字节跳动和腾讯的后端校招怎么选` 0 混入 2019 内推噪音；实测热榜「特朗普核电站」0 串题并自动切事实查证模式）✅
    - **在线部署（知乎 AI Works）**：https://ywfjmib6p2v5.aiworks.site （项目 ID：`211039`，`https://www.zhihu.com/project/detail/211039`）✅
    - **黑客松 S3 参赛项目页**：https://www.zhihu.com/hackathon/project/188?activity_code=zhihu_hackathon_2026_p3 （已配置回调 `https://ywfjmib6p2v5.aiworks.site/api/auth/zhihu/callback`、真人配音 2 分 32 秒演示视频、截图与计划书）✅
    - **知乎 OAuth**：已接入官方分配应用并完成无状态 AES-256-GCM 加密会话、反代公网 Origin 解析与 `iframe` 兼容 ✅
    - **GitHub 开源仓库**：https://github.com/xinghuoQ/kanshan-flow ✅

---

## 3. 交付物与提报核对（硬截止 `2026-12-07 10:00`）

1. **公网在线体验**：https://ywfjmib6p2v5.aiworks.site （知乎 AI Works 项目 `211039`）；
2. **黑客松项目页**：https://www.zhihu.com/hackathon/project/188?activity_code=zhihu_hackathon_2026_p3 （已发布，含真人配音演示视频、封面截图、产品介绍与 OAuth 回调）；
3. **开源仓库**：https://github.com/xinghuoQ/kanshan-flow （纯源码仓库，无明文密钥与运行时缓存）；
4. **产品说明计划书**：[docs/product-proposal.md](docs/product-proposal.md)。

---

## 4. 关键文件索引

- 流图引擎与检索：[src/lib/flow-engine/types.ts](src/lib/flow-engine/types.ts)、[entity-relevance.ts](src/lib/flow-engine/entity-relevance.ts)、[stream-parser.ts](src/lib/flow-engine/stream-parser.ts)、[graph-ops.ts](src/lib/flow-engine/graph-ops.ts)、[generator.ts](src/lib/flow-engine/generator.ts)、[expander.ts](src/lib/flow-engine/expander.ts)、[challenger.ts](src/lib/flow-engine/challenger.ts)、[citation-display.ts](src/lib/flow-engine/citation-display.ts)、[layout.ts](src/lib/flow-engine/layout.ts)、[exporters.ts](src/lib/flow-engine/exporters.ts)、[src/lib/zhihu-client.ts](src/lib/zhihu-client.ts)、[src/lib/deepseek-client.ts](src/lib/deepseek-client.ts)
- API 路由：[src/app/api/flow/generate/route.ts](src/app/api/flow/generate/route.ts)、[src/app/api/flow/generate/stream/route.ts](src/app/api/flow/generate/stream/route.ts)、[src/app/api/flow/expand/route.ts](src/app/api/flow/expand/route.ts)、[src/app/api/flow/quick-card/route.ts](src/app/api/flow/quick-card/route.ts)、[src/app/api/flow/challenge/route.ts](src/app/api/flow/challenge/route.ts)、[src/app/api/knowledge/sync/route.ts](src/app/api/knowledge/sync/route.ts)
- 画布 UI：[src/modules/flow-canvas/DecisionFlowCanvas.tsx](src/modules/flow-canvas/DecisionFlowCanvas.tsx)、[CommandTopBar.tsx](src/modules/flow-canvas/CommandTopBar.tsx)、[GeneratingOverlay.tsx](src/modules/flow-canvas/GeneratingOverlay.tsx)、[QuickCreatePopover.tsx](src/modules/flow-canvas/QuickCreatePopover.tsx)、[ConditionSwitchBar.tsx](src/modules/flow-canvas/ConditionSwitchBar.tsx)、[SemanticCardNode.tsx](src/modules/flow-canvas/SemanticCardNode.tsx)、[LabeledFlowEdge.tsx](src/modules/flow-canvas/LabeledFlowEdge.tsx)、[EvidenceDrawer.tsx](src/modules/flow-canvas/EvidenceDrawer.tsx)、[ReefChallengePanel.tsx](src/modules/flow-canvas/ReefChallengePanel.tsx)
- 验收与打包：[scripts/verify-flow.mjs](scripts/verify-flow.mjs)、[scripts/package-aiworks.ps1](scripts/package-aiworks.ps1)
