# 性能预算与测量

核对日期：2026-09-06。预算读代码，旧测试数量和阶段体积从 Git 查；历史验收报告与测量数据通过 Git 追溯。

## 当前硬门禁

唯一实现：[assert-first-screen-runtime-boundary.mjs](../../scripts/assert-first-screen-runtime-boundary.mjs)。

| 指标 | 上限 |
| --- | ---: |
| EVM Swap 单 chunk gzip | 25 KiB |
| Liquidity 单 chunk gzip | 15 KiB |
| EVM viem + crypto gzip | 75 KiB，保持脚本要求的 vendor 边界 |
| SolanaShell 单 chunk gzip | 18 KiB |
| SolanaShell 传递静态依赖 gzip | 38,600 B |
| 首屏 CSS gzip | 11.5 KiB |
| Solana 常用币本地图片原始体积 | 24 KiB |

还必须满足禁止资源/模块提前加载的检查，以及静态图片、CSS、存储和日志门禁。
不能只看一个入口 chunk，不看传递依赖和实际请求。

## 验证方法

1. 记录 Git 提交、工具链、链/币对、钱包、缓存与网络条件。
2. `pnpm run build` 生成 production。`test:e2e` 会用 e2e 模式覆盖 dist，后续交付/测量前重新生成 production。
3. `pnpm run report:bundle` 检查 gzip、模块归属和静态闭包，输出在 `.tmp/bundle-report-latest.json`。
   总构建体积使用 `pnpm run measure:build-size -- <基线目录> [当前目录] [报告路径]`，分别统计 JS/CSS 原始、gzip、Brotli 与静态资源；默认当前目录为 dist，报告放 `.tmp`。只传入明确的构建产物目录。
4. 使用 preview 与 `measure:first-screen` / `measure:first-quote`；选项以 [测量脚本](../../scripts/measure-first-screen.mjs) 为准。同一 profile、地址和链/钱包条件重复采样。
5. 分别报告核心就绪、首次 RPC、首次报价、按钮就绪、脚本数/传输量及错误。核心就绪不是白屏时间，各入口闭包有重叠，不能相加作整站体积。
6. 分包策略或依赖变化时再运行 `report:evm-runtime-experiments`，并执行相关静态边界检查。

可复用的限速 profile：Slow 4G 为 300 ms / 0.8 Mbps / CPU 6 倍；Fast 4G 为 150 ms / 1.6 Mbps / CPU 4 倍。
模拟不是旧设备真机测试，公开 RPC 与小样本有波动。测试结果只对应记录中的提交。

## 已连接 Chrome 的报价测量

`pnpm run measure:browser-quotes -- enable|disable|status` 管理临时计量入口，默认关闭；它只修改本地 `index.html`，不启动浏览器、不发送请求。启用后在开发页面正常选币、输入金额，通过“更新测量报告 / 导出测量 JSON”读取累计记录，结束后执行 `disable`。打包前确认入口已移除。工具源码在 `scripts/performance/`，离线回归为 `tests/unit/quote-audit.test.mjs`。

- 确认选币及 URL 的 `i/o` 参数一致后，先清空再输入金额，避免同值填充没有触发输入事件；计时从本次金额输入开始，不代表首屏冷启动。换币后迟到结果不归入新样本。
- 分别记录首次数值显示、首次确认报价、确认后显示、完整候选比较结束；预览值与确认值分开。缓存固定路线、取消未接续、超时、候选不完整不计作完整报价成功。
- `layeredStages` 是来源增量引起的比较批次，`gasContinuations` 才是同一批次 Gas 游标续报；逻辑合约调用、实际 HTTP 尝试和固定路线刷新分别统计。相同 calldata 并发导致无法唯一归属的请求记为 `ambiguousHttp`，此时不宣称精确 RPC 计数。
- `layeredCalls` 对应新 `LayeredPathQuoter`；`legacyPathCalls` 对应现有 `PathQuoter` 的已知路线比较，不是旧 BSC `QuoteFacade` 请求。`fixedCalls` 对应固定路线报价。三者不包含市价、测税、识别等 RPC，不能作为页面全部 RPC 次数。
- 候选统计采用最新组 revision 的实际 DAG 终点路径数，分别报告组数和路径数；流结束还需等待报价处理结束。不同来源重复发送同组不重复累加。
- EI 固定支付 50 USDT；等规模 EO 目标由该次 EI 原始到账数量换算，不使用 UI 上浮后的数量。报告包含 `eoTargetFromRawQuote`；填入页面前按 `src/shared/amount-input.ts` 的小数有效位限制以字符串截断，实际输入记录在 `amount`，禁止浮点换算丢精度。EO 固定的是接收数量，不是再固定支付 50 USDT。
- 工具不清空业务缓存，默认标明自然缓存状态；未控制后端缓存时不能声称冷启动。30 秒仅结束计量，不取消业务请求；暂停实测仍须清空页面金额。报告只包含币对、金额、时序和计数，不输出 RPC 地址、账号、认证字段或原始错误。
- 排查取消重启时，`contextChanges` 只记录变化字段名，数值仅保留滑点/旧体系税率；固定报价记录调用位置，Layered 返回记录组状态和失败选择器。可选勾选“记录候选诊断”导出当前候选及公共池参数，回放收款人为中性测试地址；默认关闭。使用现有 `ca/swap/bsc/test/leg-selection.chain.test.ts` 的 `BSC_LEG_REPLAY/BSC_LEG_PROFILE` 只读回放时，额外池状态诊断 RPC 与报价 RPC 分开统计，不把中性地址回放数量当成真实账户成交量。

## 避免重复试错

- 既有 EVM 分包实验不足以支持改掉现有 unified 分包策略；新的调整应由依赖变化和测量驱动。
- 重 SDK、大 ABI、静态数据 controller、榜单、Banner、风险、图表、弹窗维持按需加载，不同时预取所有生态/链。
- BSC 输入意图并行加载当前引擎，普通报价不加载旧内盘详情；提交预取不争抢首次报价窗口。
- 小文件拆分也可能增加请求和加载等待；共享 helper 不能静态拖入重模块。
- 超预算先查新增静态 import、barrel、完整 ABI、重复 vendor 和预取时机，不直接抬高预算。
- 生产 JS 使用 Terser 两轮压缩，语法目标仍为 ES2020；不启用属性名混淆或 unsafe 优化。发布 ZIP 体积与首屏传输量分别测量，不能靠移除在用链/图片/兼容能力满足包大小目标。
