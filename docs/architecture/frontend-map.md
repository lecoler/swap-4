# 前端代码入口索引

核对日期：2026-09-20。这里只回答“去哪里改、复用什么”，不复制实现和修复流水。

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

## Swap 分享链接

- Swap 的规范路径为 `/<network.key>`，例如 `/bsc`、`/base`、`/solana`；根路径和旧 `/swap` 仍进入 Swap。链标识取自 `src/config/networks.ts`。
- 查询参数 `i`、`o` 分别表示支付与接收代币，值为 EVM 合约地址或 Solana mint。只缺一侧时该侧为当前链主币；两侧都缺失时恢复本地或默认币对。生成链接时省略主币参数，不写金额、账户或交易设置。
- 轻量解析和 URL 更新见 `src/app/swap-share-url.ts`；AppShell 优先按有效链路径选生态，EVM/Solana 的页面各自解析代币并遵守已有币对与风险规则。未知代币只读取元数据，不因打开链接加入自定义代币列表。
- 部署静态站点时，直接访问或刷新链路径需返回前端入口页面；当前仓库不包含可确认生产站点该重写行为的配置。

## EVM Swap 编排

下列文件除特别标注外，位于 [features/swap/page](../../src/ecosystems/evm/features/swap/page/)。

| 能力 | 唯一或优先入口 |
| --- | --- |
| 页面组合 | `SwapPage.tsx`，负责组合视图，不继续堆积独立异步状态机 |
| 金额草稿、编辑、清空、反转 | `use-swap-amounts.ts` |
| 报价会话 | `use-swap-quote-state.ts`，通过业务动作维护缓存预览、当前可执行报价与失效规则；不向运行器开放原始 setter |
| 报价身份、失效、防抖、唤醒 | `use-swap-quote-request.ts`、`swap-async-context.ts` |
| 首次报价优先窗口 | `use-quote-critical-window.ts` |
| 周期任务与刷新策略 | `use-swap-refresh-effect.ts`、`swap-refresh-policy.ts` |
| 报价协调 | `swap-refresh-runtime.ts`，按来源调用已有 registry |
| 发行详情与税率 | `use-market-details.ts` 调用模式 Provider 独立预取/刷新；`use-market-taxes.ts` 统一税率输入，`use-mode-path-tax.ts` 消费模式路径测税；不等待金额、不阻塞报价 |
| 余额、FinalQuote、allowance、账户保护 | `swap-readiness-runtime.ts` |
| 价格与额度周期核对 | `swap-price-refresh-runtime.ts` |
| 提交意图与依赖等待 | `use-swap-submit-attempt.ts`、`swap-submit-controller.ts`、`swap-submit-readiness.ts` |
| 模式注册、按钮、准备与提交 | [modes](../../src/ecosystems/evm/features/swap/modes/)；`swap-submit-runtime.ts` 按当前注册来源调度，协议控制器继续复用 `swap-onchain-submit-runtime.ts` |
| 公共税率证据、滑点与只读任务 | [domains/trading](../../src/ecosystems/evm/domains/trading/)、`auto-slippage.ts`、`modes/use-trade-protection.ts`、`modes/create-protection-session.ts`；[模式契约](../trading/evm-trade-mode-contract.md) |
| 授权后强制复查 | `swap-post-approval-allowance.ts` |
| 交易后刷新与成交价格 | `use-post-tx-refresh.ts`、`post-tx-refresh-runtime.ts`、`trade-execution-price-runtime.ts` |

[tx](../../src/ecosystems/evm/features/swap/tx/) 中的 `swap-submit-attempt.ts` 和 `swap-action-model.ts` 定义执行阶段与 CTA 纯模型；
[quote](../../src/ecosystems/evm/features/swap/quote/) 维护 feature 层报价投影。

## EVM 领域能力

| 能力 | 入口 |
| --- | --- |
| 生产引擎选择 | [默认报价源注册](../../src/ecosystems/evm/features/swap/modes/default-quote-source-registry.ts)：新聚合 Swap 与 Native Wrap；[链注册](../../src/ecosystems/evm/config/registrations/) 提供选币与市价能力 |
| BSC 新聚合部署与辅助合约 | [swap-aggregator/deployments/bsc.ts](../../src/ecosystems/evm/domains/swap-aggregator/deployments/bsc.ts)、[接入边界](../trading/swap-aggregator/bsc.md)；旧 Unified 配置保留历史兼容 |
| 报价对照与只读发现 | `ca/swap/shared/quote-comparison/` 保存旧 v2 候选客户端、FastPathQuoter 对照入口和 BSC 只读快报；后者也由后端 v3 复用，前端不导入。`unified/versions/single-plan-v7/` 保留历史消费者和只读发现依赖 |
| 通用报价源、时序、估算、缓存 | [domains/quotes](../../src/ecosystems/evm/domains/quotes/)；不能反向 import 页面 |
| RouteFi 查询与历史工具 | [routefi/onchain](../../src/ecosystems/evm/domains/routefi/onchain/)；只保留仍有消费者的工具、ABI 与回归资料，不注册生产交易入口 |
| 钱包与授权、Gas、批量、hash | [domains/wallet](../../src/ecosystems/evm/domains/wallet/) |
| Handler 和风险 | [domains/handler](../../src/ecosystems/evm/domains/handler/)、[domains/risk](../../src/ecosystems/evm/domains/risk/) |
| 链配置与 capability | [config](../../src/ecosystems/evm/config/)、[orchestration](../../src/ecosystems/evm/features/swap/orchestration/) |
| 授权管理 | [features/approval-management](../../src/ecosystems/evm/features/approval-management/)；`use-approval-management.ts` 控制扫描与撤销，`ApprovalRecordList` / `ApprovalRevokeConfirmation` 负责展示 |
| V2/V3 Liquidity | [features/liquidity](../../src/ecosystems/evm/features/liquidity/)；`use-liquidity-v2-amount-link` 控制配比，`use-liquidity-v3-range` 拥有区间草稿、解析及编辑动作，`v3-amount-actions` 控制预算联动；添加表单分为 `AddLiquidityPanel`、`LiquidityDepositFields`、`LiquidityRangeFields` |
| 协议错误解释 | `domains/trading/contract-error.ts` 只处理 Solidity、ERC20 与上游 DEX 通用错误；新合约 ABI/错误映射在 `domains/swap-aggregator/contract-error.ts`；`modes/failure.ts` 统一恢复动作，旧 RouteFi/Unified 解码器已移除 |
| Unified 证据缓存 | `unified/core/evidence-cache.ts` 共用读写与淘汰；模拟和税率缓存分别保留身份构造及独立内存实例 |

新交易入口应接入既有 Gas 预检、hash 归一、receipt/通知、历史与 post-tx refresh，不复制旁路。

## Solana 与 shared

| 能力 | 入口 / 边界 |
| --- | --- |
| Solana 页面 | [SolanaShell.tsx](../../src/ecosystems/solana/SolanaShell.tsx) 与 [pages](../../src/ecosystems/solana/pages/) |
| Solana 报价生命周期 | [use-solana-quote.ts](../../src/ecosystems/solana/pages/use-solana-quote.ts)、`solana-refresh-task.ts` |
| Solana 代币与余额 | `pages/use-solana-tokens.ts` 拥有目录、program 元数据和币对持久化；`pages/use-solana-balances.ts` 拥有账户隔离、部分结果发布与刷新；`domains/balance-reader.ts` 负责请求缓存与去重 |
| Solana 提交 | `pages/solana-trade-execution.ts` 延迟构造 swap/wrap/unwrap 并在钱包调用前复核交易意图；页面负责交互反馈 |
| Solana SDK 加载 | [sdk-runtime.ts](../../src/ecosystems/solana/domains/sdk-runtime.ts)，先 Buffer 后 SDK |
| Solana quote/swap/wallet/代币 | [domains](../../src/ecosystems/solana/domains/)，不复用 EVM 类型或状态 |
| lazy loader | [lazy-module.ts](../../src/shared/async/lazy-module.ts) 负责 Promise 缓存；`use-async-resource.ts` 负责加载/失败、有限自动补试及旧结果隔离；`useLazyComponentResource` 与 `LazyContentFallback` 为交互界面提供手动恢复入口 |
| 调度 | [global-refresh-scheduler.ts](../../src/shared/scheduler/global-refresh-scheduler.ts) |
| 弹层与基础控件 | [shared/components](../../src/shared/components/)，沿 BaseDialog 的视口、滚动锁和焦点契约 |
| Swap 视图与选币壳 | [components/swap](../../src/shared/components/swap/)，生态只注入 view model 和动作 |
| 金额输入视图 | `components/swap/TokenAmountField.tsx`；Liquidity 的 `AmountBox` 是 EVM 展示适配层，不另行实现输入校验和布局 |
| Banner 加载 | `components/swap/use-banner-content.ts`；调用方决定缓存读取与后台刷新时机 |
| 节目单 | `token-ranking/use-token-ranking-content.ts` 共用缓存回显、后台刷新及切链/币表隔离；`TokenRankingLoading.tsx` 提供品牌占位，`TokenRankingPanel.tsx` 完整展示列表并在刷新时保留内容，随页面自然滚动 |
| 第三方 HTTP | `shared/http/source-http.ts` 管理缓存/在途共享；`source-transport.ts` 管理来源隔离、冷却及有限重试；`market-source-options.ts` 为 DEX/Gecko 配置直连失败回退，规则见池来源文档 |
| 交易记录页 | `shared/transaction-records/` 供 EVM/Solana 共用。后端迁移期间，`client.ts` 默认返回空记录与空积分/排名，不发送 HTTP；远程客户端保留，迁移完成后由此恢复接入。交易提交后的本地历史及回执跟踪仍归各生态 |
| K 线数据 | `shared/market/gecko-kline-client.ts` 复用公共 HTTP；`use-kline-request.ts` 管理页面请求生命周期。生态保留地址、网络和池解析，分别创建传输状态实例 |
| Solana 轻量展示 | `solana/components/solana-token-view.tsx`；`domains/risk-cache.ts` 在风险请求完成后生成摘要，`domains/mint-program-observer.ts` 按选中代币延迟探测，首屏不静态加载这些实现 |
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
