# 临时数据：Dev Event Timer、Aggregate3 与 Swap RPC 清单

更新时间：2026-06-27

> 临时数据：本文按当前源码整理，用于排查 `timer`、`swap-mode`、`swap-refresh`、`aggregate3`、`aggregate3Value` 与 swap 交易流程 RPC。后续如果 `src/pages/swap/SwapPage.tsx`、`src/features/swap/**`、`src/domains/rpc/**`、`src/domains/handler/**`、`src/domains/quotes/**` 或 `src/domains/wallet/**` 变化，应重新核对本文。

开发环境 dev event 默认输出全部 scope，不支持运行时按 scope 过滤。排查时直接在控制台按 `[w-debug:<scope>]`、`action` 或 `source` 字段筛选。

## 计时器事件

| Scope | Action | 什么时候触发 | 作用 | 关键字段 |
| --- | --- | --- | --- | --- |
| `timer` | `visibility:change` | 页面可见性变化时 | 页面重新可见时让 `visibleOnly` 任务尽快重排 | `visible`, `taskCount` |
| `timer` | `task:register` | 注册全局刷新任务时 | 记录任务进入 scheduler | `id`, `intervalMs`, `runImmediately`, `visibleOnly`, `skipIfInFlight`, `dependencyKey`, `nextRunInMs` |
| `timer` | `task:update` | 任务配置或依赖变化时 | 观察 token、account、amount 等依赖是否触发重排 | `id`, `dependencyChanged`, `dependencyKey`, `nextRunInMs` |
| `timer` | `task:unregister` | 页面卸载或任务取消时 | 确认任务移除 | `id`, `existed`, `taskCount` |
| `timer` | `task:runNow` | 代码显式调用 `runNow()` 时 | 输入 debounce 到期、init 完成、post-tx debounce 到期等触发立即刷新 | `id` |
| `timer` | `schedule:idle` | 当前没有可运行任务时 | scheduler 没有下一个 timer | `taskCount` |
| `timer` | `schedule:next` | scheduler 设置下一次 tick 时 | 观察下一轮刷新距离 | `delayMs`, `taskCount` |
| `timer` | `tick` | 全局 timer 到点执行时 | 找出本轮到期任务 | `dueTaskIds`, `taskCount` |
| `timer` | `task:skip` | 任务到点但不能执行时 | 解释跳过原因 | `id`, `reason`, `nextRunInMs` |
| `timer` | `task:run:start` | 某个任务开始执行前 | 标记任务实际开始 | `id`, `intervalMs`, `dependencyKey` |
| `timer` | `task:run:end` | 任务结束、reject 或 throw 时 | 记录执行结果、耗时和下次间隔 | `id`, `status`, `durationMs`, `nextRunInMs`, `error` |
| `timer` | `idle:scheduled` | `requestRefreshIdleCallback()` 排期后 | 首屏/选币预热已排期 | `label`, `mode`, `timeoutMs`, `fallbackDelayMs` |
| `timer` | `idle:run` | idle callback 或 fallback timeout 执行时 | 首屏/选币预热开始 | `label`, `mode` |
| `timer` | `idle:cancel` | idle 预热取消时 | 避免旧 token 上下文继续执行 | `label`, `mode` |
| `timer` | `idle:delayed-scheduled` | `requestDelayedRefreshIdleCallback()` 排期后 | 首屏稳定后的 idle 任务已排期 | `label`, `timeoutMs`, `fallbackDelayMs`, `minDelayMs` |
| `timer` | `idle:delayed-ready` | idle 条件或最小延迟条件满足时 | 观察 delayed idle 两个条件是否都已满足 | `label`, `reason`, `mode`, `minDelayMs` |
| `timer` | `idle:delayed-run` | idle 和最小延迟都满足后 | 真正开始首屏延后任务 | `label`, `timeoutMs`, `fallbackDelayMs`, `minDelayMs` |
| `timer` | `idle:delayed-cancel` | delayed idle 任务取消时 | 避免旧 token 或旧链上下文继续执行 | `label`, `timeoutMs`, `fallbackDelayMs`, `minDelayMs` |

`task:skip.reason` 当前常见值：`disabled`、`hidden`、`in-flight`。

## Aggregate3 事件

| Scope | Action | 什么时候触发 | 作用 | 关键字段 |
| --- | --- | --- | --- | --- |
| `multicall` | `aggregate3:queue:item` | `queueReadMulticall()` 入队时 | 观察普通读是否进入 16ms 队列 | `chainId`, `target`, `allowFailure`, `callDataBytes`, `queuedCount` |
| `multicall` | `aggregate3:start` | 队列 flush 或 direct `readMulticall()` 执行前 | 记录一次 Multicall3 `aggregate3` 内容 | `chainId`, `multicall3`, `source`, `itemCount`, `items`, `queueDelayMs` |
| `multicall` | `aggregate3:end` | `aggregate3` 返回并分发结果后 | 统计成功/失败 item 数和耗时 | `chainId`, `multicall3`, `source`, `itemCount`, `successCount`, `failureCount`, `durationMs` |
| `multicall` | `aggregate3:error` | 整个 `aggregate3` 调用失败时 | 定位整批失败原因 | `chainId`, `multicall3`, `source`, `itemCount`, `durationMs`, `error` |
| `value-multicall` | `aggregate3Value:start` | 调用 `valueMulticall()` 前 | 记录带 value 的批量 `eth_call` 内容 | `chainId`, `multicall3`, `itemCount`, `totalValueWei`, `items` |
| `value-multicall` | `aggregate3Value:end` | `aggregate3Value` 返回后 | 统计带 value 批次成功/失败数量 | `chainId`, `multicall3`, `itemCount`, `totalValueWei`, `successCount`, `failureCount`, `durationMs` |
| `value-multicall` | `aggregate3Value:error` | 整个 `aggregate3Value` 失败时 | 定位带 value 批次失败原因 | `chainId`, `multicall3`, `itemCount`, `totalValueWei`, `durationMs`, `error` |

说明：direct aggregate3 通过 `executeAggregateReadPlan({ source })` 进入，`source` 会写到 `aggregate3:start/end/error`；队列 aggregate3 没有业务 `source`，靠 16ms 队列合并。

## Swap Mode 事件

| Scope | Action | 什么时候触发 | 作用 | 关键字段 |
| --- | --- | --- | --- | --- |
| `swap-mode` | `selection:start` | 首屏稳定后的 delayed idle 或 token/account/chain 变化后执行 `selection-orchestrator` | 记录选币总事件输入和本次 aggregate3 item 数 | `chainId`, `tokenIn`, `tokenOut`, `owner`, `nativeWrap`, `itemCount`, `detectTokens` |
| `swap-mode` | `selection:end` | selection aggregate3 成功且模式确认后 | 输出最终 swap mode、池类型、余额/metadata 数量 | `chainId`, `mode`, `poolKinds`, `balanceCount`, `metadataCount` |
| `swap-mode` | `selection:error` | Handler detect 失败且 3 次 detect-only 重试仍失败时 | UI 提示错误，同时强制回退 RouteFi | `chainId`, `mode`, `poolKinds`, `warning` |
| `swap-refresh` | `tick:start` | `swap-refresh:*` scheduler tick 开始 | 观察本轮是否有 quote、price、balance、allowance dirty 工作 | `chainId`, `currentQuoteKey`, `tokenPriceKey`, `readinessPrecheckKey`, `balanceDirtyKey`, `hasActiveAmount` |
| `swap-refresh` | `tick:end` | 本轮 refresh 完成 | 记录各子任务状态和耗时 | `durationMs`, `results` |
| `swap-refresh` | `tick:error` | 本轮 refresh 抛错 | 定位 refresh 失败 | `durationMs`, `error` |

## 进入 Aggregate3 的 Swap 业务路径

| 业务路径 | 使用方式 | 触发时机 | 当前 aggregate3 内容 |
| --- | --- | --- | --- |
| `selection-orchestrator` | direct `executeAggregateReadPlan()` | 首屏稳定后的 delayed idle、token/account/chain 变化 | 可选 Handler `detectTokenPoolTypes(address[])`、余额 `balanceOf/getEthBalance`、缺失 metadata `name/symbol/decimals`；`native-wrap` 跳过 detect；selection 永不包含 allowance |
| `selection-orchestrator:detect-retry` | direct `executeAggregateReadPlan()` | selection 中 Handler detect item 失败后 | 只重试 Handler `detectTokenPoolTypes(address[])`，最多 3 次；不重复余额/metadata |
| `routefi:init` | direct `executeAggregateReadPlan()` | selection 确认为 RouteFi 后 | `routefi.seedQuote` + 非常用/非排除 token 的 `handler.taxExpectedOut.*`；不读 allowance |
| `routefi:amount-refresh:quote` / `routefi:amount-refresh:price` | 两个独立 direct aggregate read plan | 有金额、debounce 到期、RouteFi mode、swap-refresh tick；等待授权、授权 pending、等待兑换期间继续 | `routefi.quote` 与 `handler.price` 各自 single-item `aggregate3`；HTTP RPC 支持时通过 JSON-RPC Batch 并发发送，否则 `Promise.allSettled` |
| `fourmeme:init` | direct `executeAggregateReadPlan()` | selection 确认为 FourMeme 后 | `_tokenInfos(mainToken)` + 可选 ERC20 `allowance(owner, fourMemeContract)`；init 结果用于募集币校正和 allowance cache 写入 |
| `fourmeme:amount-refresh` | direct `executeAggregateReadPlan()` | FourMeme init 完成且有金额，swap-refresh tick | `_tokenInfos(mainToken)` + `tryBuy` / `trySell`；sell exactOut 只读 `_tokenInfos`，本地按 `lastPrice` 反推，`lastPrice <= 0` 按 0 |
| `flap:init` | direct `executeAggregateReadPlan()` | selection 确认为 Flap 后 | `getTokenV7(mainToken)` + 可选 ERC20 `allowance(owner, flapContract)`；缓存 `quoteTokenAddress` |
| `flap:amount-refresh` | direct `executeAggregateReadPlan()` | Flap init 完成且 exactIn 有金额，swap-refresh tick | `getTokenV7(mainToken)` + `quoteExactInput(...)`；Flap exactOut 仍不支持 |
| `openfour:init` | direct `executeAggregateReadPlan()` | selection 确认为 OpenFour 后 | `tokens(mainToken)` + `tokenPhase()` + `getCurveLiquiditySnapshot(mainToken)` + 可选 ERC20 `allowance(owner, openFourContract)` |
| `openfour:amount-refresh` | direct `executeAggregateReadPlan()` | OpenFour init 完成且有金额，swap-refresh tick | snapshot + `estimateBuyByBudget` / `estimateBuy` / `estimateSell`；sell exactOut 只读 snapshot，本地按 `lastPrice` 反推，`lastPrice <= 0` 按 0 |
| `post-tx-refresh` | direct `executeAggregateReadPlan()` | swap hash/receipt 后 1500ms debounce 合并触发 | 余额 `balanceOf/getEthBalance` + 可选 `handler.price`；不读 quote 或 allowance |
| Handler 测税 | `valueMulticall()` -> `aggregate3Value` | `routefi:init` 的 tax expectedOut ready 后；不依赖用户输入金额 | Handler `simulateTokenTaxes`，显式 `0.001 BNB` value；内盘不跑；常用/排除 token 默认 0% |
| allowance readiness | 独立缓存 + `queueReadMulticall()` fallback | RouteFi final quote / 内盘 final quote 判断授权时 | 按 `{ chainId, owner, token, spender }` 读一次并缓存；missing/failed/stale 立即触发一次去重补查；approve 成功后乐观写 `uint256.max` |

## Swap RPC 调用事件清单

| 阶段 / 事件 | 触发时机 | RPC / 合约调用 | 作用 | 当前状态 |
| --- | --- | --- | --- | --- |
| RPC 节点测速 | App 启动；无已保存钱包冷启动延后到 delayed idle，已保存钱包恢复立即执行 | `eth_chainId`、`eth_blockNumber` | 选择最快 read RPC | 保留；非 swap 高频路径 |
| 钱包恢复/连接/切链 | App 启动或用户操作 | `wallet_getPermissions`、`eth_accounts`、`eth_chainId`、`wallet_switchEthereumChain` | 连接钱包和网络 | 必要钱包 RPC |
| Gas 价读取 | Swap 页面设置/预热 | `eth_gasPrice` | gas speed overrides | 首屏稳定后的 delayed idle 预热；设置或提交需要时仍可按需读取 |
| 批量交易能力检测 | 钱包连接和批量提交前 | `wallet_getCapabilities` | 判断 EIP-5792 能力 | 可后续按 wallet+chain 缓存 |
| 选币总事件 | idle 或 token/account/chain 变化 | 一次 `selection-orchestrator` aggregate3 | 确认 mode、读余额、补 metadata | 已改为 direct aggregate3；常用代币不进 Handler detect |
| Handler detect 失败兜底 | detect item 失败 | 最多 3 次 detect-only aggregate3 | 尽量确认内盘类型 | 3 次失败后 UI 提示并强制 RouteFi |
| RouteFi 初始化 | selection 确认为 RouteFi | 一次 `routefi:init` aggregate3 | seed quote + tax expectedOut | 已合并 |
| RouteFi 金额刷新 | 有金额后 debounce，之后 scheduler tick | 一次 `routefi:amount-refresh` aggregate3 | Handler price + RouteFi quote | 已合并；不再并发 price |
| FourMeme 初始化 | selection 确认为 FourMeme | 一次 `fourmeme:init` aggregate3 | `_tokenInfos`、可选 allowance、募集币校正 | 已合并 |
| FourMeme 金额刷新 | FourMeme init 完成且有金额 | 一次 `fourmeme:amount-refresh` aggregate3 | `_tokenInfos` + `tryBuy/trySell` 或 sell exactOut 本地反推 | 已合并 |
| Flap 初始化 | selection 确认为 Flap | 一次 `flap:init` aggregate3 | `getTokenV7`、可选 allowance、quote token 缓存 | 已合并 |
| Flap 金额刷新 | Flap init 完成且 exactIn 有金额 | 一次 `flap:amount-refresh` aggregate3 | `getTokenV7` + `quoteExactInput` | 已合并 |
| OpenFour 初始化 | selection 确认为 OpenFour | 一次 `openfour:init` aggregate3 | runtime、phase、snapshot、可选 allowance | 已合并 |
| OpenFour 金额刷新 | OpenFour init 完成且有金额 | 一次 `openfour:amount-refresh` aggregate3 | snapshot + estimator；sell exactOut 本地反推 | 已合并 |
| Native wrap | selection 先判定 native-wrap | selection 只读余额/metadata；金额 quote 走本地 NativeWrap source | 避免 RouteFi/allowance | 当前仍复用 `swap-refresh` 调度，本地 quote 不产生合约 RPC；价格展示仍可能走 Handler price |
| Handler 测税 | `routefi:init` 的 `handler.taxExpectedOut.*` 成功后 | `simulateTokenTaxes` via `aggregate3Value` | 展示买/卖/转税；自动滑点复用 | 保留，仅 RouteFi；输入金额不再作为非常用 token 测税前置条件 |
| 授权预检 / final quote | `previewReady` 或点击提交 | allowance cache，缺失时单次 fallback 读取 | 判断 approve | 已加 readiness cache；输入金额变化复用缓存值 |
| Approve 提交 | 需要授权时 | 钱包 `sendTransaction` + receipt polling | 发授权 | 必要钱包 RPC；receipt 成功后写 `uint256.max` cache，不主动复查 |
| Swap 提交 | `readyToSwap` 或 final no approve | 钱包 `sendTransaction` / `wallet_sendCalls` + receipt/status polling | 发交易 | 必要钱包 RPC |
| 交易后刷新 | hash/receipt 后 | 1500ms debounce 后一次 `post-tx-refresh` aggregate3 | 刷余额和价格 | 已合并；不读 quote/allowance |
| 提交前 executable preview | 点击提交且当前 preview 不 fresh | `requestQuoteFromRegistry()` | 防止旧报价提交 | 仍保留兜底；不是 1.5s 高频路径 |

## 当前优化效果与剩余注意点

| 项目 | 当前状态 | 对 RPC 次数的影响 |
| --- | --- | --- |
| 高频 RouteFi quote + price | 已从并发子任务改为 `routefi:amount-refresh` 单次 aggregate3 | 每 tick 从“quote 和 price 可能拆成两次 aggregate3”降为一次 aggregate3 |
| 内盘报价 | FourMeme/Flap/OpenFour init 与 amount-refresh 已 direct aggregate3 | 避免旧 `supports()` / `quote()` 高频重复读链 |
| selection | 常用代币过滤，detect/balance/metadata 同一次 aggregate3 | 选币阶段减少分散 RPC；detect 失败不重复余额/metadata |
| allowance | selection/amount-refresh 不读 allowance；init 可读并写 cache；final quote cache-miss 才补查 | 金额变化不重复读 allowance |
| approve 后复查 | approve receipt 成功后写 max allowance cache | 省掉 approve 后立即复查 allowance |
| post-tx | hash/receipt 触发合并为 1500ms debounce + 一次 aggregate3 | 减少交易后重复余额/价格刷新 |
| 测试覆盖 | 单测 mock `executeAggregateReadPlan` 并覆盖 `selection-orchestrator` / mode init / amount-refresh | 测试与页面高频路径保持同一 direct aggregate3 模型 |
| 剩余兜底 | 提交前 preview 不 fresh 时仍走 registry 刷新 | 低频安全兜底，后续可再改为按 active mode 调 direct aggregate |
| 首屏 RPC | 无已保存钱包冷启动下，`rpc-selection`、`idle-gas-preload`、`selection-orchestrator` 均走 delayed idle | 首屏 500ms 内 BSC RPC 为 0；最新测量三类 RPC 都在约 879-890ms 后触发 |
