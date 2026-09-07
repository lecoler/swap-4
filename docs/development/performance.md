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

## 避免重复试错

- 既有 EVM 分包实验不足以支持改掉现有 unified 分包策略；新的调整应由依赖变化和测量驱动。
- 重 SDK、大 ABI、静态数据 controller、榜单、Banner、风险、图表、弹窗维持按需加载，不同时预取所有生态/链。
- BSC 输入意图并行加载当前引擎，普通报价不加载旧内盘详情；提交预取不争抢首次报价窗口。
- 小文件拆分也可能增加请求和加载等待；共享 helper 不能静态拖入重模块。
- 超预算先查新增静态 import、barrel、完整 ABI、重复 vendor 和预取时机，不直接抬高预算。
