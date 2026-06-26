# 临时数据：Dev Event Timer、Aggregate3 与 Swap RPC 清单

更新时间：2026-06-26

> 临时数据：本文基于 2026-06-26 当前源码整理，用于排查 `timer`、`aggregate3`、`aggregate3Value` 相关开发日志，以及 swap 交易流程中的 RPC 调用事件。后续如果 `src/scheduler/global-refresh-scheduler.ts`、`src/rpc/read-multicall.ts`、`src/rpc/value-multicall.ts`、`src/pages/swap/SwapPage.tsx`、`src/quotes/**`、`src/handler/**` 或 `src/wallet/**` 发生变化，应重新核对本文。

开发环境 dev event 默认输出全部 scope，不支持运行时按 scope 过滤。排查特定事件时，请在浏览器控制台按 `[w-debug:<scope>]` 或 action 文本筛选。

## 计时器事件

| Scope | Action | 什么时候触发 | 作用 | 关键字段 |
| --- | --- | --- | --- | --- |
| `timer` | `visibility:change` | 页面可见性变化时 | 让 `visibleOnly` 任务在页面重新可见时尽快重排 | `visible`, `taskCount` |
| `timer` | `task:register` | 业务注册 scheduler task 时 | 记录任务进入全局调度器 | `id`, `intervalMs`, `runImmediately`, `visibleOnly`, `skipIfInFlight`, `dependencyKey`, `nextRunInMs` |
| `timer` | `tasks:clear` | 测试或全局重置清空任务时 | 确认 scheduler 任务被清空 | `taskCount` |
| `timer` | `task:update` | 任务配置或依赖更新时 | 观察 token、account、side 等依赖变化是否触发重排 | `id`, `dependencyChanged`, `dependencyKey`, `nextRunInMs` |
| `timer` | `task:unregister` | 页面卸载或任务取消注册时 | 确认任务从 scheduler 移除 | `id`, `existed`, `taskCount` |
| `timer` | `task:runNow` | 代码显式调用 `runNow()` 时 | 交易提交、receipt 到达等事件触发立即刷新 | `id` |
| `timer` | `schedule:idle` | 当前没有可运行任务时 | 表示 scheduler 没有设置下一个 timer | `taskCount` |
| `timer` | `schedule:next` | scheduler 计算出最近任务并设置 `setTimeout` 时 | 观察下次 tick 还有多久 | `delayMs`, `taskCount` |
| `timer` | `tick` | 全局 timer 到点执行时 | 找出本轮到期任务 | `dueTaskIds`, `taskCount` |
| `timer` | `task:skip` | 任务到点但不能执行时 | 解释为什么跳过本轮 | `id`, `reason`, `nextRunInMs` |
| `timer` | `task:run:start` | 某个任务开始执行前 | 标记任务实际开始 | `id`, `intervalMs`, `dependencyKey` |
| `timer` | `task:run:end` | 任务同步或异步结束、reject、throw 时 | 记录执行结果、耗时和下次间隔 | `id`, `status`, `durationMs`, `nextRunInMs`, `error` |
| `timer` | `idle:scheduled` | 调用 `requestRefreshIdleCallback()` 后 | 记录 idle 预热任务已排期 | `label`, `mode`, `timeoutMs`, `fallbackDelayMs` |
| `timer` | `idle:run` | idle callback 或 fallback timeout 真正执行时 | 确认首屏或选币预热开始跑 | `label`, `mode` |
| `timer` | `idle:cancel` | idle 预热被取消时 | 避免旧 token 或旧页面上下文继续执行 | `label`, `mode` |

`task:skip.reason` 当前有三类：`disabled`、`hidden`、`in-flight`。其中 `in-flight` 用于防止慢 RPC 未完成时同一任务堆积多次链上请求。

## Aggregate3 事件

| Scope | Action | 什么时候触发 | 作用 | 关键字段 |
| --- | --- | --- | --- | --- |
| `multicall` | `aggregate3:queue:item` | 每次调用 `queueReadMulticall()` 入队时 | 观察一个普通读或模拟读是否进入合批队列 | `chainId`, `target`, `allowFailure`, `callDataBytes`, `queuedCount` |
| `multicall` | `aggregate3:start` | 16ms 合批窗口结束，准备 flush 队列时 | 记录本次 Multicall3 `aggregate3` 批次内容 | `chainId`, `multicall3`, `itemCount`, `items`, `queueDelayMs` |
| `multicall` | `aggregate3:end` | `aggregate3` 返回并分发结果后 | 统计成功/失败 item 数和耗时 | `chainId`, `multicall3`, `itemCount`, `successCount`, `failureCount`, `durationMs` |
| `multicall` | `aggregate3:error` | 整个 `aggregate3` 调用失败时 | 定位整批失败的链、Multicall3 地址和错误 | `chainId`, `multicall3`, `itemCount`, `durationMs`, `error` |
| `value-multicall` | `aggregate3Value:start` | 调用 `valueMulticall()` 前 | 记录带 value 的批量 `eth_call` 内容 | `chainId`, `multicall3`, `itemCount`, `totalValueWei`, `items` |
| `value-multicall` | `aggregate3Value:end` | `aggregate3Value` 返回后 | 统计带 value 批次成功/失败数量 | `chainId`, `multicall3`, `itemCount`, `totalValueWei`, `successCount`, `failureCount`, `durationMs` |
| `value-multicall` | `aggregate3Value:error` | 整个 `aggregate3Value` 调用失败时 | 定位带 value 批次失败原因 | `chainId`, `multicall3`, `itemCount`, `totalValueWei`, `durationMs`, `error` |

## 进入 Aggregate3 的业务路径

| 业务路径 | 使用方式 | 什么时候触发 | 作用 |
| --- | --- | --- | --- |
| RouteFi quote | `queueReadMulticall()` -> `aggregate3` | Swap 输入金额后，`swap-refresh` tick 执行正式 quote | 把 QuoteEngine quote 纳入普通 Multicall3 读队列 |
| Handler 当前价 | `queueReadMulticall()` -> `aggregate3` | Swap 当前 USD 价刷新时 | 与 quote 尽量合并为同一次 `aggregate3` |
| ERC20 allowance | `queueReadMulticall()` -> `aggregate3` | 构造 final quote 或主动授权预检时 | 批量读 `allowance(owner, spender)` |
| 余额 dirty 读取 | `queueReadMulticall()` -> `aggregate3` | 当前选择余额刷新、交易后刷新时 | ERC20 `balanceOf` 和 native `getEthBalance` 合批读取 |
| Handler 测税 | `valueMulticall()` -> `aggregate3Value` | selection/tax 前置 quote 成功后 | 每个非常用 token 用 `0.001 BNB` value 模拟测税，并解码失败 item 的 `TaxSimulationResult` |

## Swap RPC 调用事件清单

范围说明：

- 仅统计 swap 交易流程相关的链上 RPC、钱包 JSON-RPC 和 Multicall3 调用。
- GoPlus 风险接口、行情 K 线等外部 HTTP 服务不计入 RPC。
- 项目没有显式调用 `estimateGas`；但钱包在 `sendTransaction` 内部可能自行发起 gas、nonce 或模拟类 RPC。

| 阶段 / 事件 | 触发时机 | RPC / 合约调用 | 作用 | 优化关注点 |
| --- | --- | --- | --- | --- |
| RPC 节点测速 | App 启动时 | `eth_chainId`、`eth_blockNumber`，每个候选 endpoint 一次 | 选择最快 read RPC | 可缓存上次成功 endpoint，减少启动探测量。代码：`src/rpc/rpc-selector.ts` |
| 钱包恢复连接 | App 启动且本地有钱包记录 | `wallet_getPermissions`、`eth_accounts`、必要时 `eth_chainId` | 静默恢复钱包 | 已只在启动跑，影响不大。代码：`src/wallet/eip1193.ts` |
| 用户连接 / 切链 | 点击连接或提交时链不一致 | `eth_requestAccounts`、`eth_chainId`、`wallet_switchEthereumChain` / `wallet_addEthereumChain` | 获取账号和切到目标链 | 用户动作，基本不可省。代码：`src/wallet/eip1193.ts` |
| Gas 价读取 | Swap 页面挂载、gas 设置刷新 | `eth_gasPrice` | 生成 gas speed overrides | 如果默认不主动传 gas，可延迟到设置面板打开或提交前。代码：`src/wallet/gas-price-cache.ts` |
| 批量交易能力检测 | 钱包连接后、提交批量交易前 | `wallet_getCapabilities` | 判断是否支持 EIP-5792 atomic batch | 当前设置 hook 查一次，提交时还会再查一次；可按 wallet+chain 缓存。代码：`src/wallet/use-batch-settings.ts`、`src/pages/swap/SwapPage.tsx` |
| 选币预热：池类型 | `tokenIn` / `tokenOut` 变化后 idle | Handler `detectTokenPoolTypes(address[])` | 判断 RouteFi / FourMeme / OpenFour / Flap | 目前只 in-flight 去重、无 TTL；后续 source 筛选还可能重复读。代码：`src/handler/handler-pool-types.ts` |
| 选币预热：seed quote | 选币后无输入金额，idle 触发 | `requestQuoteFromRegistry()`；RouteFi 时走 QuoteEngine `quoteBestExactInput` via `aggregate3` | 无金额时先展示参考汇率 | 可和首次正式 quote 去重；用户已输入时已跳过。代码：`src/pages/swap/SwapPage.tsx` |
| 选币预热：测税 expectedOut | 非常用、非排除 token 变化后 | QuoteEngine `quoteBestExactInput` via `simulateContract`，每个 token 一次 | 为后续 Handler 测税准备买入期望值 | 当前即使最终是内盘 source 也可能预热，建议等 source 确认后只对 RouteFi 做。代码：`src/handler/handler-tax.ts` |
| 选币预热：缺失 metadata | token 缺 name / decimals 时 | ERC20 `name`、`symbol`、`decimals` via viem `multicall`，失败再单读 | 补齐 token 展示信息 | 已有本地缓存；保持低优先级即可。代码：`src/wallet/token-metadata-reader.ts` |
| 报价 source 筛选 | 每次 seed / 正式 / 提交前报价 | registry 顺序调用各 source `supports()`；内部池会触发 `resolveInternalPool()` | 决定用 NativeWrap、内盘还是 RouteFi | 明显重复点：`supports()` 读链，选中后 `quote()` 又读一次。代码：`src/quotes/quote-source-registry.ts` |
| 内盘池解析 | 内盘 supports / quote 阶段 | `detectHandlerPoolTypes()` + FourMeme `_tokenInfos` / Flap `getTokenV7` / OpenFour `tokens` + `tokenPhase` | 确认主 token 和 raised token | 与预热、source 筛选、quote 存在重复，建议做 request-scope 或短 TTL 缓存。代码：`src/quotes/internal/internal-pool-resolver.ts` |
| 正式 RouteFi quote | 输入金额 debounce 200ms 后，之后约 1.2s 刷新 | QuoteEngine `quoteBestExactInput` / `quoteBestExactOutput` via `queueReadMulticall()` -> `aggregate3` | 获取可执行 preview | 已可和 price / balance / allowance 合批；可考虑更长轮询或输入稳定后降频。代码：`src/quotes/routefi-onchain-quote-source.ts` |
| 正式内盘 quote | 同正式 quote | FourMeme / OpenFour / Flap 的 `readContract` / viem `multicall` | 获取内盘报价和进度信息 | 没走项目统一 `queueReadMulticall()`，不能和同 tick 的其他读取合并。代码：`src/quotes/internal/*-quote-source.ts` |
| Handler 价格刷新 | `swap-refresh` tick，当前有输入金额时约 1.2s 一次 | Handler `getTokenPrices` via `queueReadMulticall()` -> `aggregate3` | USD 估值 / 展示价格 | 展示类 RPC，可用 60s price cache 降频或按 UI 展开状态读取。代码：`src/handler/handler-prices.ts` |
| 余额 dirty 刷新 | 钱包、token、显式 refresh key 变化 | 原生 `getEthBalance` 或 ERC20 `balanceOf` via `queueReadMulticall()` | 展示上下币余额 | 已按 dirty key 只读一次；post-tx 触发两次可优化。代码：`src/wallet/balances.ts` |
| 授权预检 | `previewReady` 后、非 native-wrap、非 batch 模式 | ERC20 `allowance` via `queueReadMulticall()` | 提前把按钮切到 `approveReady` | 可延迟到提交时，或缓存 allowance。代码：`src/pages/swap/SwapPage.tsx` |
| Handler 测税 | RouteFi quote 稳定后 300ms | Handler `simulateTokenTaxes` via Multicall3 `aggregate3Value` | 展示买 / 卖 / 转账税 | 已按 token pair 跑一次；可延迟到详情展开。代码：`src/handler/handler-tax.ts` |
| 提交前刷新 executable preview | 用户点击提交且当前 preview 不 fresh | 再走一次 `requestQuoteFromRegistry()` | 防止用旧报价提交 | 可用更明确的 quote 过期时间减少重复刷新。代码：`src/pages/swap/SwapPage.tsx` |
| 构造 final quote | 点击提交或授权预检 | ERC20 `allowance` via `queueReadMulticall()` | 判断是否需要 approve，构造 calldata | 和授权预检可能重复。代码：`src/routefi/onchain/final-quote.ts`、`src/quotes/internal/internal-trade-plan.ts` |
| Approve 提交 | 需要授权时 | 钱包 `sendTransaction`，随后 `waitForTransactionReceipt` 轮询 | 发授权并等待确认 | 必要调用；approve 后 allowance 复查可考虑省略或用乐观缓存。代码：`src/wallet/transactions.ts` |
| Approve 后复查 | approve receipt 确认后 | 再读一次 ERC20 `allowance` | 确认授权已生效 | 可优化为 receipt 成功后直接更新 allowance 缓存。代码：`src/pages/swap/SwapPage.tsx` |
| Swap 提交 | `readyToSwap` / final no approve | 钱包 `sendTransaction`，之后 receipt 轮询 | 发交易并通知状态 | 必要调用；钱包内部还可能自己做 gas / nonce 估算。代码：`src/wallet/transactions.ts` |
| 批量 approve + swap | `gasSavingEnabled` 且钱包支持 | `wallet_sendCalls`，随后 `wallet_getCallsStatus` 最多 8 次 | 原子批量提交 | 可复用能力检测结果，按需减少 status polling。代码：`src/wallet/eip5792.ts` |
| 交易后刷新 | swap hash 返回立即一次，receipt 后再一次 | 余额 `aggregate3` + Handler 价格 `aggregate3` | 更新成交后余额 / 价格 | 明显可减：可改成 receipt-only，或 hash / receipt 合并防抖。代码：`src/pages/swap/SwapPage.tsx` |

## Swap RPC 优先优化点

| 优先级 | 优化点 | 原因 | 建议方向 |
| --- | --- | --- | --- |
| P0 | 报价 source 筛选 / 内盘解析重复读链 | `supports()`、`quote()`、selection-prewarm 之间可能重复调用 `detectHandlerPoolTypes()` 和内盘 raised token 读取 | 为单次 quote 增加 request-scope 缓存，或把 selection-prewarm 的 pool kind 结果传给 quote registry |
| P0 | 交易后双刷新 | hash 返回后和 receipt 确认后各读一次余额 / 价格 | 如果业务允许，改成 receipt-only；或对 hash / receipt 刷新做防抖合并 |
| P1 | Handler 价格轮询 | 价格只用于展示，但有输入金额时约 1.2s 刷新一次 | 复用 60s price cache，延长刷新间隔，或仅详情区域可见时刷新 |
| P1 | allowance 重复读取 | 授权预检、提交构造 final quote、approve 后复查都可能读同一组 `owner/token/spender` | 增加 allowance 缓存，并在 approve receipt 成功后乐观更新 |
| P1 | 测税 expectedOut 预热 | 内盘 token 也可能先跑 RouteFi expectedOut 预热 | 等 source 确认是 RouteFi 后再预热；或按 pool kind 跳过内盘 token |
| P2 | 内盘 quote 未进入统一读队列 | FourMeme / OpenFour / Flap 使用 viem `readContract` / `multicall`，不能和 `swap-refresh` 同 tick 合并 | 将可安全合批的 view 调用迁移到 `queueReadMulticall()`，或在内部 source 内部做更粗粒度合批 |
