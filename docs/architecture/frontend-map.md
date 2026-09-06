# 前端代码入口索引

核对日期：2026-09-06。这里只回答“去哪里改、复用什么”，不复制实现和修复流水。

## 顶层边界

| 位置 | 职责 |
| --- | --- |
| [src/app](../../src/app/) | 启动、路由、生态选择与外壳 |
| [src/shared](../../src/shared/) | 链无关 UI、金额、存储、调度、静态数据与日志 |
| [EVM](../../src/ecosystems/evm/) | 动态链配置、钱包、交易领域和业务页面 |
| [Solana](../../src/ecosystems/solana/) | 独立钱包、SDK、报价、交易及视图 adapter |
| [ca](../../ca/) | 各链合约、部署记录和验证脚本 |

App/shared 不静态导入生态重 runtime；domain 不反向依赖 feature/page。
详细边界见 [运行时约束](runtime-boundary.md)。交易专属约束按 [交易体系索引](../trading/README.md) 查阅，Liquidity 按 [独立功能入口](../liquidity/README.md) 查阅；下面仅定位代码，不将领域模块的规则提升为所有链的共用规则。

## EVM Swap 编排

下列文件除特别标注外，位于 [features/swap/page](../../src/ecosystems/evm/features/swap/page/)。

| 能力 | 唯一或优先入口 |
| --- | --- |
| 页面组合 | `SwapPage.tsx`，负责组合视图，不继续堆积独立异步状态机 |
| 金额草稿、编辑、清空、反转 | `use-swap-amounts.ts` |
| 报价身份、失效、防抖、唤醒 | `use-swap-quote-request.ts`、`swap-async-context.ts` |
| 首次报价优先窗口 | `use-quote-critical-window.ts` |
| 周期任务与刷新策略 | `use-swap-refresh-effect.ts`、`swap-refresh-policy.ts` |
| 报价协调 | `swap-refresh-runtime.ts`，按来源调用已有 registry |
| RouteFi / 旧内盘刷新 | `routefi-quote-refresh-runtime.ts`、`legacy-internal-quote-refresh-runtime.ts`；后者是兼容入口 |
| 余额、FinalQuote、allowance、账户保护 | `swap-readiness-runtime.ts` |
| 价格与额度周期核对 | `swap-price-refresh-runtime.ts` |
| 提交意图与依赖等待 | `use-swap-submit-attempt.ts`、`swap-submit-controller.ts`、`swap-submit-readiness.ts` |
| 按来源提交 | `swap-submit-runtime.ts` 及 `swap-unified-submit-runtime.ts` / `swap-routefi-submit-runtime.ts` / `swap-standard-submit-runtime.ts` |
| 授权后强制复查 | `swap-post-approval-allowance.ts` |
| 交易后刷新与成交价格 | `use-post-tx-refresh.ts`、`post-tx-refresh-runtime.ts`、`trade-execution-price-runtime.ts` |

[tx](../../src/ecosystems/evm/features/swap/tx/) 中的 `swap-submit-attempt.ts` 和 `swap-action-model.ts` 定义执行阶段与 CTA 纯模型；
[quote](../../src/ecosystems/evm/features/swap/quote/) 维护 feature 层报价投影。

## EVM 领域能力

| 能力 | 入口 |
| --- | --- |
| 生产引擎选择 | [unified/core/chain-engine.ts](../../src/ecosystems/evm/domains/unified/core/chain-engine.ts) |
| BSC 部署与辅助合约 | [unified/chains/bsc](../../src/ecosystems/evm/domains/unified/chains/bsc/) |
| Unified V7 适配、报价、模拟、缓存 | [unified/versions/single-plan-v7](../../src/ecosystems/evm/domains/unified/versions/single-plan-v7/) |
| 通用报价源、时序、估算、缓存 | [domains/quotes](../../src/ecosystems/evm/domains/quotes/)；不能反向 import 页面 |
| RouteFi 固定路线、final quote、提交 | [routefi/onchain](../../src/ecosystems/evm/domains/routefi/onchain/) |
| 钱包与授权、Gas、批量、hash | [domains/wallet](../../src/ecosystems/evm/domains/wallet/) |
| Handler 和风险 | [domains/handler](../../src/ecosystems/evm/domains/handler/)、[domains/risk](../../src/ecosystems/evm/domains/risk/) |
| 链配置与 capability | [config](../../src/ecosystems/evm/config/)、[orchestration](../../src/ecosystems/evm/features/swap/orchestration/) |
| 授权管理 | [features/approval-management](../../src/ecosystems/evm/features/approval-management/) |
| V2/V3 Liquidity | [features/liquidity](../../src/ecosystems/evm/features/liquidity/)；复用 page/hooks、adapters 与 math |

新交易入口应接入既有 Gas 预检、hash 归一、receipt/通知、历史与 post-tx refresh，不复制旁路。

## Solana 与 shared

| 能力 | 入口 / 边界 |
| --- | --- |
| Solana 页面 | [SolanaShell.tsx](../../src/ecosystems/solana/SolanaShell.tsx) 与 [pages](../../src/ecosystems/solana/pages/) |
| Solana 报价生命周期 | [use-solana-quote.ts](../../src/ecosystems/solana/pages/use-solana-quote.ts)、`solana-refresh-task.ts` |
| Solana SDK 加载 | [sdk-runtime.ts](../../src/ecosystems/solana/domains/sdk-runtime.ts)，先 Buffer 后 SDK |
| Solana quote/swap/wallet/代币 | [domains](../../src/ecosystems/solana/domains/)，不复用 EVM 类型或状态 |
| lazy loader | [lazy-module.ts](../../src/shared/async/lazy-module.ts)，并发复用、失败后可重试 |
| 调度 | [global-refresh-scheduler.ts](../../src/shared/scheduler/global-refresh-scheduler.ts) |
| 弹层与基础控件 | [shared/components](../../src/shared/components/)，沿 BaseDialog 的视口、滚动锁和焦点契约 |
| Swap 视图与选币壳 | [components/swap](../../src/shared/components/swap/)，生态只注入 view model 和动作 |
| 钱包按钮 | [WalletActionButton.tsx](../../src/shared/components/wallet/WalletActionButton.tsx)，只共享呈现 |
| 金额 | [amount.ts](../../src/shared/amount.ts)、[amount-input.ts](../../src/shared/amount-input.ts) |
| 榜单、公告、静态数据 | [token-ranking](../../src/shared/token-ranking/)、[announcements](../../src/shared/announcements/)、[static-data](../../src/shared/static-data/) |
| 存储与 key 注册 | [shared/storage](../../src/shared/storage/)，不要另建重复 key 或同步大对象缓存 |

## 修改前先找现有回归

[tests/unit](../../tests/unit/) 与 [e2e](../../e2e/) 按能力命名。
优先定位对应测试而不是重做同一功能。关键入口包括
`quote-runtime-boundary.test.ts`、`swap-amounts.test.tsx`、`swap-refresh-runtime.test.ts`、
`swap-submit-runtime.test.ts`、`unified-v7-production-abi.test.ts`、
`solana-quote-controller.test.tsx` 和 `token-ranking-render-isolation.test.tsx`。
