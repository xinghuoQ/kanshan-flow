# 看山流图（Kanshan Flow）· 知乎决策暗礁流工作台

> **2026 知乎黑客松 S3｜湾区共创季（AI × 知识与探索赛道）参赛作品**  
> 遇到拿不定主意的大事时，把知乎上的真实一线经验、知乎知识库长文和踩坑案例铺成一张**可切换条件、可定向深挖、还能对你的想法做「反谄媚排雷压力测试」**的决策卡片画布。

- **在线体验（知乎 AI Works 云端部署）**：https://ywfjmib6p2v5.aiworks.site
- **AI Works 作品主页**：https://www.zhihu.com/project/detail/211039
- **黑客松 S3 参赛项目页**：https://www.zhihu.com/hackathon/project/188?activity_code=zhihu_hackathon_2026_p3
- **完整产品说明计划书**：[docs/product-proposal.md](docs/product-proposal.md)

---

## 核心能力

1. **四路并发检索 + 真·知乎知识库 RAG + SSE 逐卡流式生长**
   - 并发调用 **知乎站内搜索**、**知乎知识库 RAG（`POST /api/v1/knowledge/search`，支持公共知识库 + OAuth 登录后叠加个人/订阅知识库）**、**全网实时搜索** 与 **知乎直答（6.5s 软超时）**。
   - 内置实体相关性过滤、跨机构噪音拦截与**无日期老旧年份/内推广告守卫**，通过 SSE 流式增量扫描器边推理边在画布逐张长出分支卡片。
   - 每张卡片标注真实知乎作者、赞数、「低赞神贴」或「知识库 RAG」徽章；右侧抽屉提供 **100% 服务端逐字核验原话**、真实发布日期与原帖直达链接。

2. **底部现实条件开关（0 毫秒切轨）**
   - 点选你的真实约束（人手规模、预算上限、风险底线），画布立刻高亮适用路径、弱化前提不符的高赞方案。

3. **核心杀招：反谄媚「暗礁排雷闯关（Reef Stress-Test）」**
   - 点击任意红色踩坑暗礁卡片进入聚光灯压力测试，提交你的应对策略。
   - **绝不顺着夸**：若方案流于口号或遗漏关键边界，系统直接援引知乎真实翻车原话指出漏洞，并在右侧自动长出一张蓝色 **「补救护栏子卡」**；只有给出带硬阈值、止损线或可验证兜底措施的方案才判通过，红卡翻绿并把你的护栏刻在卡面上。

4. **意图自适应 + 定向深挖 + Figma/Heptabase 级画布交互**
   - 遇到热榜新闻或事实查证类提问自动切换极简 **「事实查证模式」**（隐藏排雷按钮，专注时间线与信源核对）。
   - 每张卡的追问按钮自带具体 **「查证焦点」**，深挖独立子实体时严格隔离旧词不串台；支持双击空白原地手写想法卡或就地发起新主题独立检索、删卡 4 秒撤销、框选/抓手切换与暗夜工作台。

5. **知乎生态双向闭环（OAuth + 知识库读写 + 开放导出）**
   - 支持 **知乎 OAuth 登录**（无损 64 位 `uid` 解析 + 无状态加密会话 + 严格用户数据隔离）。
   - 排完雷的决策作战图支持一键 **沉淀到知乎知识库**，也可导出 **Markdown 决策备忘录（`.md`）** 或 **JSON Canvas 1.0（`.canvas`，兼容 Obsidian）**。

---

## 技术栈与目录结构

- **框架**：Next.js 15 (App Router) + React 19 + TypeScript + Tailwind CSS
- **可视化画布**：`@xyflow/react` + `@dagrejs/dagre`
- **关键目录**：
  - `src/lib/zhihu-client.ts`：知乎开放平台统一客户端（搜索、热榜、直答、知识库 RAG、知识库上传、429 退避与本地缓存）
  - `src/lib/oauth-session.ts`：知乎 OAuth 鉴权、无损 `uid` 解析与无状态 AES-256-GCM 会话管理
  - `src/lib/flow-engine/`：流图生成、SSE 增量解析、实体相关性与老旧切片拦截、反谄媚排雷引擎、Dagre 排版、图操作与导出器
  - `src/modules/flow-canvas/`：决策画布、顶部命令栏、右侧逐字证据抽屉、暗礁排雷面板、双击落卡浮窗与条件筛选栏
  - `src/app/api/`：流式生成、深挖、排雷、热榜、知识库同步、OAuth 回调与亲历者补注接口
  - `scripts/verify-flow.mjs`：13 项核心引擎与防伪/去噪自动化验收套件

---

## 本地运行与验收

```bash
# 1. 配置环境变量（复制 .env.example 为 .env.local 并填入真实密钥）
#    必填：ZHIHU_ACCESS_SECRET、DEEPSEEK_API_KEY
#    可选：ZHIHU_OAUTH_APP_ID、ZHIHU_OAUTH_APP_KEY、ZHIHU_OAUTH_REDIRECT_URI
cp .env.example .env.local

# 2. 安装依赖
npm install

# 3. 运行类型检查、13 项核心引擎验收与生产构建
npm run typecheck
npm run verify:flow
npm run build

# 4. 启动本地服务（http://localhost:3000）
npm run start
```

> **安全说明**：`.env.local`、`.cache/` 与 `data/runtime/` 均已加入 `.gitignore`，本仓库不含任何明文密钥或个人运行时数据。
