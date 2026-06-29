# W Swap 刷新性能与 Multicall3 方案

**Status:** 已执行完成（2026-06-25）。已落地全局调度器、Handler 池子类型/测税去 TTL、内盘 resolver 池子判断去 TTL、RouteFi/Handler 普通读取的 Multicall3 队列、Handler `aggregate3Value` 批量测税、主题适配 tax UI、启动一次性多 RPC 测速、gas/fee idle 预热、SwapPage `swap-refresh` 单任务、交易后 `post-tx-refresh` 触发余额与非公用 token 当前价刷新、selection 阶段非常用 token 池子类型、seed 预询价、缺失 metadata 和测税前置 quote 同一 idle 入口预热；Swap 高频 Handler 当前价在非常用 token pool kind 未预热且 source 未确认时会延后刷新，避免反复触发价格客户端内部池子类型 fallback 检测；关闭“节省 Gas”时的 RouteFi/内盘主动授权预检和当前选择余额读取已作为 `swap-refresh` dirty 子任务按 key 执行一次；approve receipt 确认后会重新构造 final quote 复查 allowance，并在复查成功时使用 no-approval final quote 进入确认交易。

**Superseded Note (2026-06-29):** 本计划正文中“RouteFi quote 稳定后触发测税”的旧口径已被后续修正。最新规则是：`routefi:init` 合并 `0.001 BNB -> token` 测税前置 quote，前置 quote ready 后立即通过 `aggregate3Value` 触发 `simulateTokenTaxes`；用户输入金额不再作为非常用 RouteFi token 测税的前置条件。

**Goal:** 将 Swap 询价、Handler 当前价、Handler 测税、余额等刷新类任务收敛到一个全局调度器；用 Multicall3 合并已验证可 `eth_call` 的合约读/模拟读，包含普通 `aggregate3` 和带 value 的 `aggregate3Value`，减少节点实际 call 次数；同时明确 seed 预询价、内盘测税和 tax UI 的刷新策略，为后续多 RPC 节点接入预留入口。

**Implementation Record (2026-06-25):**

- 已新增 `src/scheduler/global-refresh-scheduler.ts`，`useQuotePolling` 与 `useTokenPricePolling` 已迁入全局调度器，默认跳过 in-flight，页面隐藏时暂停可见性任务。
- 已移除 Handler 池子类型 TTL cache，保留同 key in-flight 防重入；同时移除 `internal-pool-resolver` 残留的 30s 结果缓存，池子类型和内盘判定都只跟随当前 selection 条件触发。
- 已新增 `src/rpc/read-multicall.ts`，默认 RouteFi `QuoteEngine` quote 和 Handler `getTokenPrices` 会进入同一链级 `aggregate3` 队列；普通读队列保留 16ms 合批窗口，确保同一 `swap-refresh` 周期内因 async 路径相差几毫秒入队的 quote / price 合并成一次 Multicall3。
- 已新增 `src/wallet/allowance.ts`，RouteFi / 内盘 final quote 的 ERC20 `allowance(owner, spender)` 默认通过 `queueReadMulticall` 进入普通 `aggregate3` 队列；提交前或关闭“节省 Gas”的授权预检仍按本次所需输入判断是否需要授权。
- 已新增 `src/rpc/value-multicall.ts`，Handler `simulateTokenTaxes` 通过 `aggregate3Value` 批量执行；每个唯一非常用 token item 传 `0.001 BNB`，顶层 `msg.value` 为 item value 之和，并显式传当前钱包 `account` 给 RPC 做余额校验。
- 已新增/接入多 RPC 启动测速：`src/rpc/nodereal.ts`、`src/rpc/rpc-config.ts`、`src/rpc/rpc-selector.ts`、`src/rpc/public-read-client.ts`；支持 HTTP/WSS、NodeReal URL 拼接、env 配置、钱包注入 provider 候选和 `rank:false` fallback。
- 已补充多 RPC 启动测速验收日志；后续开发事件日志已改为统一 `logDevEvent('rpc-selection', ...)`，开发环境允许输出完整 RPC endpoint / NodeReal URL / key，生产构建通过 `__DEV_EVENT_LOG__` 静态剔除和 `check:prod-logs` 扫描确保日志代码与调试字符串不进包。
- 已新增 `src/wallet/gas-price-cache.ts`，首屏通过 `requestIdleCallback` 预热一次默认 gas price；设置弹层后续优先复用缓存，统一 read RPC 失败时再回退钱包节点。
- 已扩展 `useTokenPricePolling` / `HandlerTokenPriceClient` 支持传入已知 Handler `poolKinds`；SwapPage 在 quote source 已确认后会把已知 RouteFi / 内盘 token kind 传给 Handler 当前价读取，减少稳定报价后的重复池子类型检测。
- 已将 Swap 表单上下币余额读取改为优先 `readTokenBalancesInfoMulticall` 批量读取，提交 hash 返回和 receipt 确认后的余额刷新会复用同一批量路径；批量失败时回退单 token 读取。
- 已修复 Handler 当前价 in-flight 去重 key：同一 token 在不同 `poolKinds` 下的请求不再互相复用，避免 RouteFi / 内盘价格请求串结果。
- 已将 SwapPage 的正式 quote 轮询与 Handler 当前价轮询收敛为一个 `swap-refresh` scheduler 任务；输入金额后的首笔 quote 也由 `QUOTE_DEBOUNCE_MS=200ms` 后触发 `swap-refresh.runNow()` 执行，后续再按 1200ms 周期刷新；同一 tick 内并发触发 quote 与 price，二者默认进入同一个普通 `aggregate3` 读队列。
- 已移除输入金额后独立抢跑的 Handler 当前价请求；当前价只跟随 `swap-refresh` 批次刷新，避免首笔输入时在正式询价之外多打一笔价格 RPC。
- 已将 RouteFi tax UI 改为买/卖/转三段主题色标签；内盘税率复用同款标签样式，不显示“模拟交易”项；刷新中保留旧值并显示左侧 loading。
- 已将交易 hash 返回和 receipt 确认后的刷新改为 `post-tx-refresh` scheduler one-shot 任务；显式 `runNow()` 立即执行，优先刷新上下币余额，非公用 token 当前价异步 source-aware 补刷，避免慢价格 RPC 阻塞 receipt 通知。
- 已新增 selection 阶段 Handler pool kind 预热：首屏已选 token、选币、导入自定义代币后通过 idle 只检测上下币里的非常用 token；常用币和 native 不再进入 `detectHandlerPoolTypes`，现有内盘自动校正 resolver 也已同步过滤常用币。
- 已将 selection 阶段 Handler pool kind 预热和 seed 预询价合并到同一个 idle 入口，并在入口内并发启动；避免首屏/选币后排两个独立 idle 任务。
- 已新增 Swap 当前价 pool kind ready gating：上下币存在非常用 token 且还没有 selection pool kind 或正式 quote source 时，不注册当前价请求 key；预热成功或正式 quote 确认后再带 `poolKinds` 刷新，避免 `swap-refresh` 高频路径触发 `handler-prices.ts` 内部 fallback 检测。
- 已将关闭“节省 Gas”时的 RouteFi/内盘主动授权预检并入 `swap-refresh` dirty 子任务；同一个 quote/token/account/source/executionMode key 只执行一次，不做 1200ms 授权轮询；预检进入 `approveReady` 后会暂停自动 quote 刷新，避免按钮被后返回的 quote 降级。
- 已新增 approve 后 allowance 复查：`submitApproveTx` 等 receipt 成功后重新走 `buildFinalQuoteForSource`，复用 `readErc20Allowance -> queueReadMulticall`；若复查得到 no-approval final quote，则用于后续确认交易，避免沿用仍带 approve 的旧 final quote；approve 等待和 allowance 复查期间会校验最新 quote/token/account 上下文，避免旧授权结果覆盖用户新输入。
- 已将当前选择余额读取并入 `swap-refresh` dirty 子任务；同一 wallet/tokenIn/tokenOut/balanceRefreshKey 只执行一次，交易后仍由 `post-tx-refresh` 立即刷新余额。
- 2026-06-26 验收修复：主动授权预检和当前选择余额 dirty 任务不再在 SwapPage effect 内立即抢跑链上请求，只标记 dirty key，统一等待下一次 `swap-refresh` 1200ms tick 执行；相关单测已改为 0ms 不触发、1200ms 触发一次、同 key 后续 tick 不重复。
- 2026-06-26 浏览器验收修复：输入金额后发现 RouteFi quote 与 Handler 当前价虽然同属 `swap-refresh`，但普通 `aggregate3` 队列 0ms flush 会把相差几毫秒入队的两个 item 拆成两个 RPC；已将 `queueReadMulticall` 改为 16ms 合批窗口，并新增短延迟入队仍合并为一次 aggregate3 的单测。
- 2026-06-26 验收修复：首笔 quote 不再独立调用 `requestQuoteFromRegistry`；输入金额只负责生成 `currentQuoteKey` 和 loading 状态，200ms debounce 到期后触发 `swap-refresh` 首跑。当前选择余额 dirty 和主动授权预检 dirty 会尽量在首次 `swap-refresh` 中进入同一个 `queueReadMulticall aggregate3`：ERC20/native 余额改走 queued read，native 使用 Multicall3 `getEthBalance(address)`；授权预检随本 tick 并发启动，由 `buildFinalQuoteForSource` 内部的 allowance 读取进入 queued read，完成后再做上下文校验并更新 UI。
- 2026-06-26 开发日志验收修复：`swap-refresh` 不再因为只选好上下币、但没有输入金额而注册 1200ms 空 tick；只有存在正式金额刷新任务，或余额 / 授权预检 dirty 子任务未完成时才启用。dirty 子任务执行完成后，调度器 `enabled()` 会阻止后续空 tick，避免控制台持续打印 `[w-debug:swap-refresh] tick:end`。
- 已将测税前置 quote 并入 selection idle 入口：上下币非常用 token 会在选币/首屏恢复后预热 `0.001 BNB -> token` 的 `buyExpectedOut`，RouteFi tax 模拟会优先消费该结果；输入金额变化不会重置 selection-prewarm 状态。
- 已将 RouteFi tax 模拟绑定到稳定 selection/account key；同一上下币、account 和测税前置 quote key 已完成后，后续 quote 周期刷新不再重复进入 tax loading，也不重复调用 `simulateTokenTaxes`。
- 已将缺失 metadata 预热并入 selection idle 入口：只对当前上下币中非原生且缺少 `name` 的 token 执行批量 metadata 读取并写入缓存，不强制替换当前选币对象，避免因为展示字段补齐导致 selection-prewarm 重跑。
- 交易后 allowance / 内盘税率补刷经审查改为不单独执行：成功提交 swap 后当前页面会清空输入、quote 和 finalQuote；下一次输入会重新询价并重新读取 allowance / 内盘税率。额外在 `post-tx-refresh` 中补旧 quote 的 allowance 或内盘税率会产生无效 RPC，且可能把已清空的旧交易状态带回 UI。

**Non-Goals:**

- 不把复制按钮状态恢复、弹层动画卸载、初始焦点延迟这类 UI 一次性 `setTimeout` 纳入第一阶段。
- 不用 viem 普通 `client.multicall` 直接包装 `simulateTokenTaxes`；测税需要单独封装 Multicall3 `aggregate3Value`，每个测税 item 显式传 `0.001 BNB` value，顶层 `msg.value` 必须等于所有 item value 之和，并从失败 item 的 `returnData` 解码 custom error。
- 不引入 HTTP JSON-RPC batch；gas/fee data、receipt/block 等非合约读保持按需普通 RPC，由调度器控制频率。`gas/fee data` 不是合约 view，不能进入 Multicall3，但可以在首屏 idle 阶段全局预热一次。
- 不用 Web Worker 或 Service Worker 承担第一阶段刷新调度；先用页面内单例调度器，避免跨线程状态同步复杂化。

---

## 当前刷新入口与计划处理

| 任务 | 当前位置 | 当前频率/缓存 | 备注 |
| --- | --- | --- | --- |
| Swap 询价轮询 | `src/hooks/useQuotePolling.ts` | 1200ms | 已有 in-flight 防重入 |
| Handler 当前 USD 价 | `src/hooks/useTokenPricePolling.ts` + `SwapPage` `swap-refresh` | 有金额时 1200ms；无金额只读缓存 | 已迁入全局调度器并默认 skip in-flight；Swap 高频路径会等待 selection pool kind 预热或正式 quote source 确认后再带 `poolKinds` 读取；无金额输入时不请求 Handler 当前价 |
| Handler 测税 | `src/pages/swap/SwapPage.tsx` + `src/handler/handler-tax.ts` | UI debounce 300ms，无 TTL cache | 已改为 RouteFi source 稳定后按上下币非常用 token 批量触发一次，并优先消费 selection-prewarm 预热的 `buyExpectedOut` |
| Handler 池子类型 | `src/handler/handler-pool-types.ts` | 无 TTL cache，保留 in-flight 防重入 | 已由 selection 阶段 idle 预热触发；缺失 metadata 也已并入同一个 selection idle 入口 |
| 余额刷新 | `src/wallet/balances.ts` | 当前选择变化作为 `swap-refresh` dirty 子任务执行一次；交易后 `post-tx-refresh` one-shot | 已用 Multicall3 批量读取上下币余额；交易后 hash/receipt 各触发一次 |
| seed / tax 预热 | `src/pages/swap/SwapPage.tsx` | `requestIdleCallback` / 1s fallback | 改为首屏 idle、选币、导入自定义代币后的 selection key 一次性预热 |

---

## 浏览器调度策略

新增 `src/scheduler/global-refresh-scheduler.ts`，导出一个应用级单例。调度器使用一个全局 `window.setTimeout`，不用 `setInterval`。

核心设计：

- 使用 `performance.now()` 计算任务 deadline；兼容兜底为 `Date.now()`。
- 每次只调度最近到期的任务；任务完成、状态变化或依赖变化后重新计算下一次到期时间。
- 每个任务用稳定 `id` 注册，包含 `intervalMs`、`run()`、`enabled()`、`dependencyKey()`、`visibleOnly`、`runImmediately`、`skipIfInFlight`。
- 默认 `skipIfInFlight=true`，同一任务上一次 RPC 未结束时跳过本次 tick，避免慢 RPC 下请求堆积。
- `dependencyKey()` 变化时重置该任务的 `nextRunAt`，用于 token、amount、chain、account 切换。
- 页面隐藏时暂停 `visibleOnly` 任务；页面恢复可选择立即补跑或等下一周期。
- 任务执行异常只记录到任务状态，不向全局抛出，避免一个任务失败阻断其它任务。
- `requestIdleCallback` 用于首屏稳定后的低优先级 `idle-bootstrap`：触发一次 selection-prewarm，并全局预热一次 gas/fee data。
- 如果浏览器不支持 `requestIdleCallback`，由调度器降级到普通 timeout，不新增第二套轮询机制。
- `gas/fee data` 在 idle-bootstrap 中使用普通 RPC 读取，不能放进 Multicall3；selection-prewarm 中的合约 view 读仍进入 Multicall3。
- `requestAnimationFrame` 仅用于 UI 动画，不驱动 RPC 刷新。

建议接口草案：

```ts
export interface RefreshTask {
  id: string;
  intervalMs: number;
  run: () => Promise<void> | void;
  enabled?: () => boolean;
  dependencyKey?: () => string;
  visibleOnly?: boolean;
  runImmediately?: boolean;
  skipIfInFlight?: boolean;
}

export interface RefreshTaskHandle {
  update(task: RefreshTask): void;
  unregister(): void;
  runNow(): void;
}
```

实现已保留简体中文注释，说明为什么只使用一个 timer、为什么默认跳过 in-flight。

---

## Idle 首屏与选币预热策略

selection 预热只用于首屏 idle、选币、导入自定义代币后的本地估算和测税准备，不做后台固定轮询。

- 触发时机：
  - 首屏加载完成并恢复出 `tokenIn/tokenOut` 后，不立即执行，而是在 `requestIdleCallback` 的 idle-bootstrap 中执行一次。
  - 用户从列表选择 token 后执行一次。
  - 用户导入自定义代币并成为当前 `tokenIn` 或 `tokenOut` 后执行一次，流程与普通选币相同。
- seed key 按 `chainId:tokenIn:tokenOut:quoteSide:feeMode` 生成，同一个 key 只执行一次；token、方向、链或 feeMode 变化后生成新 key。
- tax key 按 `chainId:tokenIn:tokenOut:account:taxSampleAmount` 生成，同一个 key 在 selection 预热链路里只执行一次；不保留 tax TTL cache，只保留当前 UI 状态和 in-flight 防重入。
- Handler 池子类型不保留 TTL cache；selection key 变化时对上下币重新判断一次，只把结果写入当前页面状态。
- 常用代币跳过 Handler 池子类型检测，默认不参与内盘判断；如果上下币只有一个非常用代币，则只看这个非常用代币的池子类型；如果上下币都是常用代币，则不触发 Handler 池子类型检测。
- 常用代币跳过 Handler 测税，默认买税/卖税按 `1%`、转账税按 `0%` 参与 UI 加法展示。
- 常用代币跳过内盘判断不能破坏现有选币逻辑：
  - 如果另一个非常用 token 被 Handler 判断为 FourMeme / OpenFour / Flap 内盘，继续进入对应内盘 source，并保留募集币/私募币自动校正逻辑。
  - 如果另一个非常用 token 被判断为非内盘，必须退出内盘模式，回到 RouteFi / 普通兑换选择逻辑。
  - 常用代币只作为交易对手币，不允许单独触发或维持内盘模式。
- selection 预热批次可包含：Handler `detectTokenPoolTypes(nonCommonTokens)`、缺失 metadata、必要余额预热、seed quote、上下币非常用代币的测税前置 quote。
- 测税前置 quote 按非常用代币批量执行，单个 token 固定为 `0.001 BNB -> token`，用于得到该 token 的 `buyExpectedOut`，随后触发对应 token 的 `simulateTokenTaxes`。
- 如果测税前置 quote 与 seed quote 的语义一致，则取消单独 seed quote，直接用测税前置 quote 结果生成 `QuoteRate.source='seed'`：
  - 交易方向必须是 native/WBNB -> `targetToken`。
  - `quoteSide` 必须是 exact input。
  - `feeMode`、chain、token 地址归一化后必须一致。
  - 当前 quote source 必须是 RouteFi 普通兑换，不能是 FourMeme / OpenFour / Flap 内盘。
- 如果方向是 `targetToken -> native/WBNB`、稳定币路径、exact output，或 fee/source 不一致，则保留单独 seed quote；不使用反向推导代替，避免把买入路径参数误用于卖出估算。
- seed 产生的 `QuoteRate.source='seed'` 可以用于快速本地估算；当真实询价返回后，必须用 `QuoteRate.source='confirmed'` 覆盖 seed rate。
- seed 或测税前置 quote 失败不提示、不影响正式询价；某个非常用 token 的测税模拟只在该 token 的测税前置 quote 成功后触发。
- gas/fee data 首屏 idle 预热已独立落地：通过 `requestIdleCallback` 调用 `preloadDefaultGasPriceWei(chainId)`，只走普通 RPC，不进入 Multicall3。

---

## RPC 合并策略：Multicall3

Context7 viem 文档口径：

- `client.multicall` / `batch.multicall` 通过 Multicall3 合并多个合约读，可以包含不同合约和不同方法，适合安全的 `view`/只读调用；对 ABI 标记为 `nonpayable` 但仅供 `eth_call` 使用的特殊入口，需要实测后加入白名单。
- `allowFailure: true` 可做 item 级失败隔离；失败 item 不阻断其它成功 item，并可从返回数据中解码业务错误。

新增统一链上读取服务，例如 `src/rpc/public-read-client.ts`：

```ts
createPublicClient({
  chain,
  transport: http(rpcUrl),
  batch: { multicall: true },
})
```

新增两个 Multicall3 helper：

- `readMulticall` / `queueReadMulticall`：手动编码 Multicall3 `aggregate3`，用于不带 value 的合约读/模拟读；默认队列会收集同一事件循环窗口内的 RouteFi quote 和 Handler price 等读取。
- `valueMulticall`：手动编码 Multicall3 `aggregate3Value`，用于带 value 或需要解码失败 item returnData 的调用，例如 Handler 测税。

规则：

- 优先用 Multicall3 聚合可 `eth_call` 的合约读；即使目标合约方法本身已支持数组批量，也可以作为 Multicall3 的一个 item，和其它读取合并成一次节点 `eth_call`。
- 业务批次默认使用 item 级失败隔离：普通 `aggregate3` / `client.multicall` 要按需开启 `allowFailure`，确保 seed quote、metadata、余额、price 任一 item 失败时不阻断同批其它结果。
- `selection-prewarm` 允许在池子类型结果返回前同批发出 RouteFi seed/tax 前置 quote，但消费结果时必须先判断 pool kind；如果 token 被判定为内盘，则丢弃对应 RouteFi seed/tax 前置 quote，避免内盘 token 误用 RouteFi 参数。
- 已实测可进入普通 Multicall3：Handler `detectTokenPoolTypes(address[])`、Handler `getTokenPrices(PriceRequest[])`、RouteFi `QuoteEngine.quoteBestExactInput`、RouteFi `QuoteEngine.quoteBestExactOutput`。
- 2026-06-25 BSC exact input 实测样本：WBNB `0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c` -> USDT `0x55d398326f99059fF775485246999027B3197955`，`1 WBNB` exact input；直接 `simulateContract` 与 Multicall3 返回的 `amountOut`、`routeHash`、legs 完全一致。同期 Handler `detectTokenPoolTypes` 和 `getTokenPrices` 直接调用与 Multicall3 结果一致。
- 2026-06-25 BSC exact output 实测样本：WBNB `0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c` -> USDT `0x55d398326f99059fF775485246999027B3197955`，固定 `blockNumber=106290897`，请求 `10 USDT` exact output；直接 `simulateContract` 与 Multicall3 `aggregate3` 返回完全一致：`amountIn=17767428207472002`、`maxAmountIn=17945102489546723`、`routeHash=0x72d6ae666cf39ba56891d8b555e15ef9965d477f6985967c38c2e035ee5d048a`、legs 完全一致。随后用 viem `client.multicall({ allowFailure: true })` 固定 `blockNumber=106291013` 再次验证通过，direct 与 multicall 的 `amountIn`、`maxAmountIn`、`amountOut`、`routeHash`、legs 均一致。
- exactOut / exactIn 回归测试必须固定同一 `blockNumber`；否则 latest 连续调用可能因新块或池状态变化导致金额微小差异，不能据此判断 Multicall3 不一致。
- 已实测可进入 `aggregate3Value`：Handler `simulateTokenTaxes`，与一个成功的 `detectTokenPoolTypes` item 同批执行时，测税 item `success=false`，但 `returnData` 可解码出 `TaxSimulationResult` custom error。
- `simulateTokenTaxes` 的实现方式：上下币先按地址去重，每个测税 item `value=0.001 BNB`、`allowFailure=true`；`aggregate3Value` 顶层 `msg.value=sum(item.value)`，例如同批 2 个非常用 RouteFi token 时顶层传 `0.002 BNB`。前端把失败 item 当作预期结果，解码 `returnData` 得到买/卖/转税。
- 不做 HTTP JSON-RPC batch，也不做普通并发 fallback；Multicall3 整体失败时本轮刷新记为失败，等待调度器下一轮重试。
- Multicall3 内使用 `allowFailure: true` 做 item 级失败隔离；某个 item 失败只更新该数据块失败状态，不阻断其它成功结果。
- gas/fee data、receipt/block 等非合约读保持独立普通 RPC，并通过缓存、debounce、可见性和全局调度器控制频率。

当前 Swap 业务流程里的 Multicall3 执行点：

| 流程节点 | Multicall3 批次 | 放入同批的 item | 不进同批的内容 | 触发与缓存 |
| --- | --- | --- | --- | --- |
| 首屏 idle / 选币 / 导入自定义代币后 | `selection-prewarm` 普通 `aggregate3` | Handler `detectTokenPoolTypes(nonCommonTokens)`；当前上下币缺失 metadata 的 ERC20 `name/symbol/decimals` 预热；必要的 ERC20 `balanceOf` 预热；RouteFi seed quote；上下币非常用代币的 RouteFi 测税前置 quote `0.001 BNB -> token` | 常用代币不进 Handler 池子类型和 Handler 测税，买/卖默认 `1%`、转账默认 `0%`；`simulateTokenTaxes` 不进本批，因为它依赖测税前置 quote 的 `buyExpectedOut` | 首屏 token 恢复后由 `requestIdleCallback` 触发一次；选择/导入 token、chain、side、feeMode 变化后按 key 执行一次；pool kind 不做 TTL cache；同批 item 使用失败隔离，且内盘判定后丢弃对应 RouteFi seed/tax 前置 quote |
| 首屏 gas/fee 预热 | `idle-gas-preload` 普通 RPC | gas price / fee data / priority fee 预热 | 不能进 Multicall3，因为不是合约 view；不等待 selection-prewarm 成功 | 首屏 `requestIdleCallback` 中全局只执行一次；失败静默，后续提交交易时仍可按需重新查 |
| 用户输入金额后的主刷新 | `swap-refresh` 普通 `aggregate3` | RouteFi 分支：RouteFi `QuoteEngine` 正式 quote、Handler `getTokenPrices(PriceRequest[])`；内盘分支：FourMeme/OpenFour/Flap quote、内盘现价、内盘税率；通用条件项：当前选择 `balanceOf/getEthBalance`、dirty `allowance(owner, spender)` | Handler `detectTokenPoolTypes` 和缺失 metadata 不放这里，避免金额轮询反复查 selection 类数据；`simulateTokenTaxes` 不放这里，因为它依赖测税专用 `0.001 BNB -> token` expectedOut；gas/fee data 不进 Multicall3；无金额输入时不执行正式 quote 和 Handler 当前价轮询 | 输入金额后 200ms debounce 触发首跑；后续 1200ms；页面可见；skip in-flight；amount/token/side/source 变化立即重置；source 未确定时不 quote，等待 selection-prewarm |
| Handler 测税模拟 | `tax-simulation` 带 value 的 `aggregate3Value` | 上下币非常用且非内盘 token 的 Handler `simulateTokenTaxes(request)` 批量 item；先按 token 地址去重；每个 item `value=0.001 BNB`、`allowFailure=true`，顶层 `msg.value=sum(item.value)` | 常用代币跳过并按买/卖 `1%`、转账 `0%` 填入；内盘 token 不调用 Handler `simulateTokenTaxes`，改用内盘自身税/费字段或显示 `--` | selection-prewarm 的对应 token 测税前置 quote 成功后执行一次；不做 tax TTL cache；预期 item `success=false`，从 `returnData` 解码 `TaxSimulationResult` |
| 交易提交后刷新 | `post-tx-refresh` one-shot | 已执行：tokenIn/tokenOut/native 余额；非公用 token source-aware 当前价刷新 | receipt/block 普通 RPC；approve 后 allowance 复查已执行；swap 成功后会清空输入和 quote，不再补旧 quote 的 allowance / 内盘税率 | hash 返回和 receipt 确认后各 `runNow()` 一次 |

---

## 多 RPC 节点与 NodeReal 配置策略

目标：应用全局首次启动时只测速一次，选择最快 RPC 节点；后续不启用 viem `rank: true` 这类持续测速能力。

配置设计：

- 新增 `src/rpc/rpc-config.ts`，集中声明不同环境的 RPC endpoint 列表。
- 通过 `import.meta.env.MODE` / `import.meta.env.PROD` 选择 development / production 配置。
- 支持 `.env.development.local`、`.env.production.local` 或部署平台 env 注入：
  - `VITE_BSC_NODEREAL_KEYS`：逗号分隔的 NodeReal key 列表。
  - `VITE_BSC_RPC_HTTP_URLS`：逗号分隔的完整 HTTP RPC URL 补充列表。
  - `VITE_BSC_RPC_WSS_URLS`：逗号分隔的完整 WSS RPC URL 补充列表。
- 开发环境默认应把用户提供的 NodeReal key 放到本地 `.env.development.local`，再追加当前公共节点 `https://bsc-dataseed.binance.org`；不要把私有 key 直接硬编码进仓库。
- 生产环境使用独立 env key 列表；如果生产 env 为空，则回退到链配置中的公共节点，避免构建失败。
- 钱包环境注入的 EIP-1193 provider 也可作为候选 endpoint，例如 TP / MetaMask 当前网络背后的 RPC；它没有可暴露 URL，但可以通过 `provider.request` 做读取测速。

NodeReal URL 拼接：

- 新增 `src/rpc/nodereal.ts`，参考 `D:\items\.tmp\musk-swap3.0\apps\web\src\utils\node\nodeReal.ts` 的思路。
- BSC HTTP：`https://bsc-mainnet.nodereal.io/v1/{key}`。
- BSC WSS：`wss://bsc-mainnet.nodereal.io/ws/v1/{key}`。
- 方法建议：

```ts
export function getNodeRealRpcUrl(input: {
  chainId: number;
  key: string;
  transport: 'http' | 'wss';
}): string | null;
```

测速策略：

- 新增 `src/rpc/rpc-selector.ts`。
- 应用启动后立即开始一次全局测速，不挂到 `requestIdleCallback`，避免首个链上读取等太久才知道可用节点。
- 每个 endpoint 并发执行轻量探测：
  - 校验 `eth_chainId` 是否匹配。
  - 获取 `eth_blockNumber`。
  - 记录耗时、失败原因、transport 类型。
- HTTP endpoint 用 `fetch` 直接发 JSON-RPC，避免为测速创建大量 viem client。
- WSS endpoint 用原生 `WebSocket` 做一次 JSON-RPC 探测，完成后关闭；被选中后再创建正式 viem `webSocket` transport。
- injected wallet provider 用 EIP-1193 `request` 探测 `eth_chainId` / `eth_blockNumber`，不得调用 `eth_requestAccounts`，避免测速阶段弹钱包授权。
- wallet provider 只有在启动时已注入、链 ID 匹配、只读请求可用且耗时进入预算时才参与排序；否则静默跳过，不阻断其它 RPC 节点测速。
- 单 endpoint 建议超时 `1200ms`；全局测速预算建议 `1500ms`。超时 endpoint 记失败。
- 选择成功耗时最低的 endpoint；如果全部失败，使用当前链配置的第一个公共 HTTP RPC。

客户端构造：

- 新增 `src/rpc/public-read-client.ts`，统一导出读取型 public client。
- 等待全局测速结果后，用最快 endpoint 作为 primary。
- 为故障切换构造 viem `fallback([...], { rank: false })`：
  - 第一个 transport 是测速最快节点。
  - 后续 transport 按测速结果排序追加。
  - 未测速成功但配置存在的节点可作为末尾 fallback。
- HTTP endpoint 使用 viem `http(url)`。
- WSS endpoint 使用 viem `webSocket(url)`。
- injected wallet provider 使用 viem `custom(provider)`，只作为读取型 fallback transport，不改变交易发送路径。
- `batch.multicall` 保持开启，用于普通 `readMulticall`；带 value 的 Handler 测税仍走手写 `aggregate3Value`。

运行边界：

- 不使用 viem `rank: true`，避免持续测速。
- 不把钱包 provider 替换成这个 read client；钱包交易仍通过用户钱包发起。
- wallet provider 参与的只是只读测速和读取 fallback；如果钱包后续切链或断开，读取 client 应丢弃该 transport 或在下一次应用启动重新测速，不在本阶段做运行时重新 ranking。
- 不把 gas/fee data、receipt/block 放进 Multicall3；这些只复用选出的 RPC client 或普通 RPC 方法。
- 如果选中的 WSS 后续断开，允许 fallback transport 切到 HTTP；不在本阶段做复杂的运行时重新测速。

---

## Handler Tax 与 UI 策略

`simulateTokenTaxes` 不支持 FourMeme / OpenFour / Flap 内盘测税。当前 quote source 为内盘时：

- 不调用 `simulateTokenTaxes`。
- 清空或忽略旧 Handler tax 状态，避免从 RouteFi 切到内盘后残留旧值。
- 使用内盘合约自身提供的税/费字段：
  - Flap：`getTokenV7().taxRate`
  - OpenFour：helper estimate fee rate
  - FourMeme：如果后续确认合约字段能稳定提供，再单独接入；否则不显示 Handler tax。

RouteFi 普通兑换下，`simulateTokenTaxes` 的 UI 改为三段标签：

测税前置 quote 不是测税执行本身；它在 selection-prewarm 阶段按上下币非常用 token 批量执行，只用于计算每个 token 的 `buyExpectedOut` 基准值。实际测税仍直接调用 Handler `simulateTokenTaxes(request)`，在 Multicall3 中表现为 `aggregate3Value` 的多个 item：`target=Handler`、单 item `value=0.001 BNB`、`callData=simulateTokenTaxes(request)`，顶层 `msg.value` 等于所有测税 item 的 value 之和。某个 token 没有 `buyExpectedOut` 时，不触发该 token 的测税模拟，避免显示无法计算百分比的半成品结果。

单 token 税率来源：

- 常用代币：不调用 Handler，买税/卖税按 `1%`，转账税按 `0%`。
- 非常用 RouteFi 普通代币：通过测税前置 quote + Handler `simulateTokenTaxes` 得到买税/卖税/转账税。
- 非常用内盘代币：不调用 Handler `simulateTokenTaxes`，沿用当前已经实现的“税率”来源；显示时复用买/卖/转三段标签样式，但不新增或显示“模拟交易”项目。

交易详情 UI 显示综合税，按当前上下币做加法：

- 买：`上币卖税 + 下币买税`。
- 卖：`上币买税 + 下币卖税`。
- 转：`上币转账税 + 下币转账税`。

如果某一侧为 `--`，综合值显示 `--`；如果某一侧正在刷新且已有旧值，保留旧综合值并在标签左侧显示 loading。内盘税率进入同一套综合加法 UI；UI 标签只显示买/卖/转结果，不额外展示“模拟交易”字样。

测税前置 quote 与 seed quote 的复用规则：

- 当前交易就是 native/WBNB exact input 买入 `targetToken` 时，测税前置 quote 的 `amountIn=0.001 BNB` 可以同时作为 seed rate 来源，跳过额外 seed quote。
- 当前交易是卖出 `targetToken`、稳定币路径、exact output，或 fee/source 不一致时，不能用测税前置 quote 代替 seed；必要时继续执行一次独立 seed quote。
- 真实正式 quote 返回后仍然覆盖 seed rate；测税前置 quote 只负责首屏/选币后的快速估算和测税准备。

- 买：主题适配的 positive 色，显示买税。
- 卖：主题适配的 danger 色，显示卖税。
- 转：主题适配的 warning 色，显示转账税。

颜色要求：

- 不写死单一亮色值；使用 CSS 变量或主题 token，分别提供浅色/深色主题下的背景、文字和边框。
- 三个标签在浅色和深色主题下都要保持足够对比度，loading 图标继承当前标签文字色或使用同组 token。
- 标签语义色只用于区分买/卖/转，不改变结果含义；查询失败仍显示 `--` 或保留旧值。

状态规则：

- 初次查询且没有旧值：标签值区域显示 `LoadingInline`。
- 查询完成但无结果：显示 `--`。
- 已有旧值时触发后续刷新：不清空旧值，在标签左侧显示小号 `LoadingInline`，查询完成后再替换新值。
- 查询失败只更新为 `--` 或保留旧值并标记本轮失败；不得阻断交易按钮。

---

## 迁移阶段

### Phase 1 - 调度器基础与测试

- 已执行：新增 scheduler 模块和单元测试。
- 已执行：覆盖任务注册、注销、最近到期调度、in-flight 跳过、dependency key 变化、页面隐藏暂停。
- 已执行：调度器先独立落地，再接入 quote / price hook。

### Phase 2 - 首屏与选币预热一次性化

- 已执行：seed warmup 已使用 `requestIdleCallback`，首屏已选 token 和选币变化会按 key 触发；当前已与 Handler pool kind、缺失 metadata、测税前置 quote 预热合并为同一个 selection idle 入口。
- 已执行：gas/fee data idle-bootstrap 全局预热；默认 gas price 使用统一 public read client 读取并按链缓存，统一 read RPC 失败时保留钱包节点兜底。
- 已执行：seed warmup 按 seed key 只执行一次。
- 已执行：移除 Handler 池子类型 TTL cache 和 `internal-pool-resolver` 30s 结果缓存；当前保留 Handler in-flight 防重入。SwapPage 已增加 selection 阶段 pool kind idle 预热，只检测上下币里的非常用 token，并将结果提供给 Handler 当前价读取；pool kind 与 seed 预询价已在同一个 idle 入口内并发启动。
- 已执行：缺失 metadata 预热并入 selection idle 入口；只对当前上下币中非原生且缺少 `name` 的 token 执行批量读取并写入缓存，不改当前选币状态，避免 metadata 补齐造成预热重复。
- 已执行：移除 Handler tax TTL cache；当前 RouteFi quote 稳定后按上下币非常用 token 批量触发一次。
- 已执行：测税前置 quote 已并入 selection-prewarm idle 入口，按上下币非常用 token 批量预热 `0.001 BNB -> token` 的 `buyExpectedOut`；RouteFi tax 模拟优先消费该预热结果，未预热路径仍由 `simulateHandlerTokenTaxes` 内部补算，保证非 Swap 调用方兼容。
- 已执行：常用代币跳过 Handler 池子类型和 Handler 测税，默认买/卖税率 `1%`、转账税 `0%`，且不参与内盘判断。
- 已执行：保留现有内盘选币逻辑；`internal-pool-resolver` 只把非常用 token 送入 Handler 检测，私募币/募集币自动校正仍由非常用内盘 token 的检测结果驱动，选择非常用非内盘 token 时会退出内盘模式。
- 当测税前置 quote 与 seed quote 语义一致时，跳过单独 seed quote，用测税前置 quote 结果生成 seed `QuoteRate`。
- 当测税前置 quote 与 seed quote 方向或模式不一致时，保留独立 seed quote，不做反向推导。
- 真实询价返回后用 confirmed `QuoteRate` 覆盖 seed `QuoteRate`。
- 增加 idle-bootstrap、导入自定义代币、seed/tax key 切换、常用代币过滤、内盘模式退出、私募币自动校正、上下币综合税加法、confirmed 覆盖相关单测。

### Phase 3 - Swap 刷新主队列接入

- 已执行：SwapPage 内正式 quote 轮询与 Handler 当前价轮询已收敛为一个 `swap-refresh:<chainId>:<priceKey>:<quoteKey>` scheduler 任务；正式首笔询价由输入 debounce 触发 `swap-refresh.runNow()` 首跑，后续刷新由 `swap-refresh` 同 tick 触发 quote 与 price。
- 已执行：`useTokenPricePolling` 作为共享 hook 已改为注册 `globalRefreshScheduler` 任务，Liquidity 等复用方不再在 hook 内部创建业务 `setInterval`。
- 已执行：`swap-refresh` 统一负责 quote、Handler 当前价；内盘税率随内盘 quote 的 `internalDetails` 返回展示。
- 已执行：关闭“节省 Gas”时的 RouteFi/内盘主动授权预检、当前选择余额读取已并入 `swap-refresh` dirty 子任务，分别按 key 只执行一次；内盘首次确认 source 后的重报价会释放预检 key，恢复 `previewReady` 后重新执行。
- 已执行：`swap-refresh` 级别的 in-flight 跳过已启用，避免 quote、当前价或 readiness 任一慢请求导致重叠刷新。
- 已执行：RouteFi quote、Handler `getTokenPrices`、内盘 quote、内盘现价、内盘税率已统一收敛进 `swap-refresh`，按当前 source 选择分支执行。
- 已执行：`useTokenPricePolling` 和 `HandlerTokenPriceClient` 已支持传入 `poolKinds`，SwapPage 在 quote source 已确认后会传入已知 kind，避免稳定报价后的高频价格刷新重新触发池子类型检测。
- 已执行：Swap 高频当前价在 source 未确定且 selection pool kind 未准备好时会延后刷新，避免 `swap-refresh` 重复触发 `getHandlerTokenPrices` 内部 fallback 检测；`getHandlerTokenPrices` 底层仍保留兼容 fallback，供 Liquidity 等未传入 `poolKinds` 的低频调用路径继续使用。
- 已执行：将原 `tx-readiness` 合并为 `swap-refresh` 的 dirty 条件项：必要余额、需要授权预检时的 `allowance(owner, spender)`；余额和 allowance 首次 dirty 读取应进入 `queueReadMulticall` 普通读队列，metadata 已归入 selection-prewarm，不进入 1200ms 主刷新。
- `allowance` 不做 1200ms 无条件轮询，只在 token/account/spender 变化、关闭“节省 Gas”、打开确认前、approve 成功后进入下一轮 `swap-refresh`。
- 已执行：RouteFi quote 和 Handler 当前价在同一个 `swap-refresh` tick 内触发，并默认通过 `queueReadMulticall` 进入普通 `aggregate3` 队列；RouteFi / 内盘 final quote 的 `allowance` 读取也已默认进入 `queueReadMulticall`，关闭“节省 Gas”时的 RouteFi/内盘主动授权预检和当前选择余额读取触发时机已纳入 `swap-refresh`；metadata readiness 已归入 selection-prewarm。
- 已执行：RouteFi exactOut 已通过 WBNB -> USDT 同块 Multicall3 回归样本；exactOut 与 exactIn 一样纳入 `swap-refresh` 普通 `aggregate3`。如果 exactOut item 失败，本轮按现有 exactOut 不可用逻辑展示错误，不回退 HTTP batch。
- 询价和现价轮询仍为 1200ms。

### Phase 4 - Handler 测税策略与 UI

- 已执行：内盘 source 下不调用 `simulateTokenTaxes`。
- 已执行：RouteFi source 下测税不做 TTL cache、不做固定轮询；当前由正式 RouteFi quote 稳定后触发。
- 已执行：上下币非常用 token 的固定 `0.001 BNB -> token` `buyExpectedOut` 已在 selection-prewarm 中批量执行，并通过页面状态传给 `simulateHandlerTokenTaxes` 消费。
- 已执行：测税前置 quote 成功后，再用 `aggregate3Value` 批量调 Handler `simulateTokenTaxes`；每个唯一 token 一个 item，item `allowFailure=true`、`value=0.001 BNB`，顶层 `msg.value=sum(item.value)`，从失败 item `returnData` 解码 `TaxSimulationResult`。
- 已执行：如果某个非常用 token 没有得到 `buyExpectedOut`，本轮不调用该 token 的 `simulateTokenTaxes`，对应单侧税率显示 `--`。
- 已执行：tax UI 改为买/卖/转三段综合标签，按 `上币卖 + 下币买`、`上币买 + 下币卖`、`上币转 + 下币转` 加法显示，支持初次 loading、无值 `--`、刷新中保留旧值。
- 已执行：内盘 token 沿用当前“税率”结果，只把值渲染成同一套标签样式，不显示“模拟交易”项目。

### Phase 5 - 余额、allowance 与交易后刷新收敛

- 已执行：Swap 表单上下币余额读取优先走 `readTokenBalancesInfoMulticall`，当前选择变化时作为 `swap-refresh` dirty 子任务按 key 执行一次；交易 hash 返回和 receipt 确认后的 `post-tx-refresh` 会复用批量余额读取；批量失败时回退旧单 token 读取或保留空余额。
- 已执行：交易 hash/receipt 到达后通过 scheduler `runNow()` 触发 `post-tx-refresh`；该任务优先刷新上下币余额，并对非公用 token 异步补刷 Handler 当前价。为避免慢价格 RPC 阻塞 receipt 后的余额/通知，当前价补刷不阻塞本轮任务完成。
- 已执行：RouteFi / 内盘授权检查的 `allowance` 读取已抽到共享 `readErc20Allowance`，默认走普通 Multicall3 队列；提交前和授权预检仍按本次所需输入判断，不改变 `uint256.max` 授权策略。
- 已执行：approve receipt 确认后会重新构造 final quote 复查 allowance，并把 no-approval final quote 写回页面状态；该复查读取默认进入 `queueReadMulticall`，写回前会检查当前 quote/token/account 上下文，避免旧授权结果覆盖新输入。
- 已清理过时项：swap 成功提交后页面会清空输入、quote 和 finalQuote，不再对旧 quote 执行 allowance / 内盘税率补刷；下一次输入会重新询价并重新读取 allowance / 内盘税率，避免 post-tx 额外无效 RPC。
- 已执行：关闭“节省 Gas”时的 RouteFi/内盘授权预检和当前选择余额刷新已作为 `swap-refresh` dirty 条件项进入 Multicall3；metadata readiness 已归入 selection-prewarm；gas/fee data 等非合约读保持普通按需 RPC。

### Phase 6 - 多 RPC 节点预留

- 已执行：新增 NodeReal URL 拼接工具，支持 BSC HTTP/WSS，并保留后续扩展其它链的 switch 结构。
- 已执行：新增环境化 RPC 配置，development / production 可使用不同 endpoint 列表；NodeReal key 和自定义 URL 从 env 读取。
- 已执行：应用启动后执行一次全局测速，校验 `eth_chainId`、读取 `eth_blockNumber`，按耗时选择最快 endpoint。
- 已执行：支持 HTTP 和 WSS endpoint 测速；WSS 测速使用原生 WebSocket 探测后关闭，正式 client 再使用 viem `webSocket` transport。
- 已执行：将启动时已注入的钱包 EIP-1193 provider 纳入候选测速列表；仅执行只读 `request`，不弹授权、不影响交易 provider。
- 已执行：对被纳入读取 fallback 的钱包 provider 监听 `chainChanged` / `disconnect`；发生变化时标记该 transport 不可用，避免钱包切链后继续用旧链读取。
- 已执行：构造统一 `public-read-client`，用最快 endpoint 做 primary，并用 viem `fallback(..., { rank: false })` 做失败切换。
- 已执行：调度器不直接选择 RPC，只调用统一链上读取服务；钱包交易仍走用户钱包 provider。

---

## 验收标准

- 全项目刷新类轮询不再直接创建业务 `setInterval`；Swap 高频刷新只剩调度器内部一个活动 timer，Liquidity 复用的价格刷新也必须迁入 scheduler 或明确为 scheduler 任务。
- Swap 询价和 Handler 当前价在慢 RPC 下不会重叠请求。
- SwapPage 高频 quote/price 刷新只保留 `swap-refresh` 一个业务队列；RouteFi 与内盘按 source 分支执行，不再保留独立 `internal-quote` 队列。
- `swap-refresh` 在内盘 source 下能同批获取内盘 quote、内盘现价和内盘税率。
- `swap-refresh` 能按 dirty 条件补充 `allowance` 和余额，不会在每 1200ms 无条件重复查授权；缺失 metadata 由 selection-prewarm 处理，不进入主刷新轮询。
- 页面隐藏时不继续刷新 quote / price。
- 首屏已选 token 通过 `requestIdleCallback` 触发一次 selection-prewarm；选币、导入自定义代币仍触发一次 selection-prewarm。
- gas/fee data 在首屏 idle-bootstrap 中全局预热一次，并保持普通 RPC，不进入 Multicall3。
- seed 预询价同一个 seed key 只执行一次，真实询价返回后覆盖 seed rate。
- Handler 池子类型不做 TTL cache；上下币非常用 token 在 selection 条件触发后检查一次，常用代币不参与内盘判断，且不会破坏私募币自动校正和退出内盘模式。
- Handler 测税不做 TTL cache；上下币非常用 RouteFi token 在 selection 条件触发后批量测一次，常用代币买/卖默认 `1%`、转账默认 `0%`。
- 测税前置 quote 同一个 tax key 只执行一次；对应 token 的测税模拟只在该 token 的测税前置 quote 成功后执行一次。
- 测税前置 quote 能在 native/WBNB exact input 买入同一 `targetToken` 时替代 seed quote；其它方向不做替代。
- selection-prewarm 能把 Handler 池子类型、缺失 metadata、seed quote 和测税前置 quote 合并进同一 idle 入口；合约读优先进入 Multicall3，metadata 只对缺失字段预热缓存。
- swap-refresh 能按 source 把 RouteFi quote / Handler 当前价或内盘 quote / 内盘现价 / 内盘税率与 dirty readiness item 合并进同一 Multicall3。
- 内盘 quote source 不触发 Handler `simulateTokenTaxes`。
- RouteFi Handler tax 通过 Multicall3 `aggregate3Value` 批量执行；每个唯一 token item 显式传 `0.001 BNB` value，顶层 `msg.value` 等于 item value 之和，并能从失败 item 解码 `TaxSimulationResult`。
- tax UI 满足：上下币税率加法显示、内盘税率使用同款标签样式且不显示“模拟交易”项目、初次 loading、无值 `--`、刷新中保留旧值并显示左侧 loading。
- tax UI 三段颜色随当前主题切换，不出现固定亮绿/亮红/亮黄在深色主题下刺眼或对比不足的问题。
- 多 RPC 节点只在应用启动时测速一次，选择最快节点；不启用持续 ranking。
- 开发环境和生产环境能使用不同 RPC 列表；NodeReal key 由 env 配置，不硬编码进源码。
- WSS endpoint 可参与测速和读取 client 构造；WSS 失败时能通过 fallback 切到 HTTP。
- 钱包注入 provider 在可用、链 ID 匹配且只读请求不弹授权时可参与测速；不可用时静默跳过，不能影响配置 RPC 的选择。
- 钱包注入 provider 如果参与读取 fallback，钱包 `chainChanged` / `disconnect` 后不能继续作为当前链读取来源。
- 现有 quote、price、tax、余额相关单元测试通过；新增 RouteFi exactOut direct vs Multicall3 同块回归测试；生产构建通过。
