# RouteFi 交易按钮快速提交计划

更新时间：2026-07-18

状态：已确认，等待实施

## 1. 背景

当前 BSC 普通 Swap 使用 RouteFi Onchain V1。页面在用户输入金额后已经持续刷新报价，并提前准备余额、allowance、Gas Price 等 readiness；但用户点击交易按钮后，非批量 RouteFi 路径仍会串行执行余额/allowance 检查、独立 `eth_call`、Gas Price 兜底读取、`eth_estimateGas` 和 Gas 资金余额检查，之后才调用钱包发送接口。

该流程提高了最终提交前的防御强度，但也把多个钱包 RPC 延迟集中在点击之后，导致按钮先进入 loading，钱包签名弹层不能及时出现。

本计划将可提前完成的读取全部收敛到按钮 readiness 阶段。普通非批量交易在按钮已经可点击时，点击后的链上 RPC 只保留：

```text
eth_estimateGas
→ eth_sendTransaction
```

EIP-5792 原子批量交易由钱包管理整批 Gas，不执行前端 `eth_estimateGas`；其点击路径目标为直接调用 `wallet_sendCalls`。

## 2. 已确认产品决策

1. 支付代币余额由按钮状态提前拦截，正式提交路径不再读取余额。
2. allowance 由后台 readiness 提前加载，正式提交路径只消费缓存，不再读取链上新值。
3. Gas Price 直接使用设置弹层当前选中档位的已解析值，正式提交路径不再调用 `eth_gasPrice`。
4. 删除独立的最终 `eth_call` 静态模拟，以 `eth_estimateGas` 作为交易执行模拟和 Gas 估算。
5. 保留 `gasLimit = ceil(estimateGas × 120 / 100)`。
6. `eth_estimateGas` 失败时不得调用钱包发送接口。
7. 保留 fresh quote、固定 Route、提交上下文校验、同步 in-flight 锁、approve receipt 跟踪和交易记录能力。
8. 本次只调整 BSC RouteFi 普通交易提交链路，不改变 native wrap、FourMeme、OpenFour、Flap、Liquidity 或 Solana。

## 3. 当前实现与计划目标

| 项目 | 当前行为 | 计划行为 |
| --- | --- | --- |
| 支付代币余额 | 按钮已知不足时拦截；点击时可能再次读取 | 余额未就绪或不足时按钮不可提交；点击时不读余额 |
| 原生币 Gas 余额 | 点击后显式读取并校验 `value + gas × gasPrice` | 不再单独读取；交由 `eth_estimateGas` 和钱包处理 |
| allowance | readiness 缓存优先，但缺失/dirty 时点击可能补读 | 点击严格 cache-only；缺失/dirty 时按钮等待后台刷新 |
| Gas Price | 固定档位直接使用；默认档未解析时点击会兜底读取 | 所有非批量提交必须在点击前得到设置值；点击不读取 |
| 静态模拟 | 先 `eth_call`，再 `eth_estimateGas` | 删除独立 `eth_call`，只保留 `eth_estimateGas` |
| executable quote | 点击可命中 3000ms 缓存，过期时点击内重新询价 | 按钮只在 executable snapshot 有效时可点击；点击不重新询价 |
| 钱包能力 | allowance 不足时点击内刷新 EIP-5792 capability | 后台提前刷新；点击只消费 capability 快照 |
| 首次模块加载 | 提交模块可能在首次点击时动态加载 | 按钮即将可用时预热，不回流首屏核心 chunk |

## 4. 安全与正确性边界

### 4.1 必须保留

- 钱包、账户和 chainId 本地一致性校验。
- RouteFi fresh executable quote，持久化 QuoteRate 或 UI estimate 仍不得提交。
- 点击时冻结本次 Route；后台 Route 替换不得改写已认领 Route。
- `quoteKey + tokenIn + tokenOut + account` 提交上下文校验。
- ERC20 allowance 与 required input 的本地比较。
- Exact Input 的 `amountOutMin`、Exact Output 的 `maxAmountIn` 和退款规则。
- FST_SWAP Exact Input 的额外 1000 bps 提交边界规则。
- `eth_estimateGas` 使用最终 `to/data/value/gasPrice`。
- estimate 结果 120% 向上取整后再发送。
- estimate revert 原因解析，尤其是 `INSUFFICIENT_OUTPUT`、余额不足、allowance 不足和用户拒绝。
- approve receipt 成功后写入 allowance readiness，并重新取得 fresh fixed-route quote。
- 交易 hash/batch id 返回后的通知、历史、pending tracking 和余额 dirty 标记。

### 4.2 明确接受的变化

- 点击时不再主动验证最新支付代币余额；外部应用刚刚转走代币时，最终由 `eth_estimateGas` 拒绝。
- 点击时不再主动验证最新 allowance；外部应用刚刚撤销授权时，最终由 `eth_estimateGas` 拒绝并把 allowance readiness 标记为 dirty。
- 不再单独计算并拦截 BNB `value + Gas` 资金缺口；最终由 `eth_estimateGas` 或钱包拒绝。
- 删除独立 static call 后，不再保留 `ROUTEFI_STATIC_CALL_FAILED` 作为单独错误阶段；可解析的底层 revert 统一从 estimate error cause 提取。

### 4.3 不允许的退化

- 不得为减少点击延迟而删除 `eth_estimateGas`。
- 不得用显示用 QuoteRate、本地 estimate 或 0.8% UI-only 偏移生成 calldata。
- 不得在 executable snapshot 已过期时继续发送旧交易。
- 不得因 allowance 缓存缺失而乐观假设已授权。
- 不得在 Gas Price 未解析时使用 `0`、硬编码默认值或点击时临时读链兜底。
- 不得改变 EIP-5792 calls 的 `to/data/value` 约束，也不得给批量 calls 注入前端 gasLimit。
- 不得把提交 runtime 静态导入 App/EvmShell/SwapPage 首屏图。

## 5. 规则文档迁移

本计划与当前规则中“最终 static simulation、Gas 资金门禁继续保留”以及 RouteFi 专项文档中的 fresh balance/allowance、`eth_call` 门禁存在直接冲突。实施代码前先更新规则，避免代码与文档同时存在两套事实源。

实施时按以下顺序修改文档：

1. `docs/project-rules.md`
   - 将点击提交门禁改为：readiness 前置、提交 cache-only allowance、设置态 Gas Price、最终 `eth_estimateGas`。
   - 删除普通非批量 RouteFi 必须执行独立 static simulation 和显式 Gas 余额门禁的要求。
   - 保留 estimateGas、fixed Route、fresh executable quote 和 120% Gas buffer。
2. `docs/routefi-onchain-integration.md`
   - 更新“提交门禁”“非批量 Gas”和“提交前门禁与状态跟踪”。
   - 明确普通非批量 ready-click 的 RPC 顺序。
   - 明确 EIP-5792 是无前端 estimateGas 的例外。
3. `docs/frontend-reuse-guide.md`
   - 更新 RouteFi final/submit 稳定规则和职责入口。
4. 功能完成后更新 `docs/project-status.md`、`docs/completed-work.md`，删除本计划文件并从计划索引移除。

## 6. 目标状态模型

### 6.1 普通 Swap 可提交条件

普通非批量 RouteFi Swap 只有同时满足以下条件时，按钮才能进入可提交状态：

- 钱包已连接且 chainId 与页面一致。
- tokenIn/tokenOut、支付金额和 quoteSide 有效。
- 支付代币余额 readiness 为 ready，且显示余额不小于支付金额。
- 当前 quoteKey 对应 executable snapshot，且 snapshot 未过 3000ms 有效期。
- Route 已确认并可认领。
- ERC20 allowance readiness 为 ready。
- allowance 足够时进入 Swap 提交态；不足时进入 Approve 或原子批量态。
- 当前 Gas 档位已解析出大于 0 的 `gasPriceWei`。
- 当前没有 final/approve/batch/swap 提交中的 in-flight 请求。

### 6.2 按钮阻断优先级

保持现有 token、金额、余额、quote 错误优先级，并补充以下 readiness：

1. 未连接钱包：允许点击连接钱包。
2. 未选币/金额无效：禁用并显示现有提示。
3. 余额 loading、unknown、failed 或 dirty：禁用并显示余额准备提示。
4. 余额不足：禁用并显示余额不足。
5. executable quote 缺失/过期：禁用并显示正在刷新最终报价。
6. allowance 未就绪：禁用并显示正在检查授权。
7. 非批量路径 Gas Price 未就绪：禁用并显示正在准备 Gas 价格。
8. allowance 不足：显示 Approve/Approve and Swap。
9. allowance 足够：显示 Swap/Confirm Swap。

按钮文案继续由 `features/swap/tx/submit-state.ts` 统一生成，不在页面组件复制判断。

### 6.3 executable snapshot 生命周期

- quote 成功时保存 `createdAt/expiresAt`，而不仅保存 preview 数据。
- Quote scheduler 继续每 1500ms 刷新，正常情况下始终早于 3000ms 过期点续期。
- 页面根据明确的 expiresAt 更新按钮状态；不能只在点击时调用 `getCachedPreview()` 才发现过期。
- 点击处理器仍做一次同步 cache guard，防止过期边界竞争。
- 同步 guard 失败时立即终止本次提交，不执行 estimateGas 或钱包调用；交给既有 quote scheduler 立即刷新。
- 不在同一次点击中等待新 quote 后继续发送，确保 ready-click 链上 RPC 只有 estimateGas 和发送。

## 7. 详细实现任务

### 7.1 强化余额按钮门禁

涉及文件：

- `src/ecosystems/evm/features/swap/tx/submit-state.ts`
- `src/ecosystems/evm/features/swap/components/SwapPanel.tsx`
- `src/ecosystems/evm/features/swap/page/SwapPage.tsx`
- 必要时复用 `domains/wallet/balance-readiness.ts` 的状态

任务：

1. 为 `SubmitStateInput` 增加明确的余额 readiness，而不是只通过可选 `payBalance` 推断。
2. 钱包已连接且存在有效支付金额时，余额为 loading/unknown/failed/dirty 均不得落入默认可提交态。
3. 保留当前精确十进制余额比较，不使用 `Number` 处理链上金额。
4. 余额失败触发既有后台重试，不在按钮点击处理器内补读。
5. 不新增点击时 BNB Gas 余额读取。

### 7.2 allowance 提交改为 cache-only

涉及文件：

- `src/ecosystems/evm/domains/wallet/allowance-readiness.ts`
- `src/ecosystems/evm/domains/routefi/onchain/final-quote.ts`
- `src/ecosystems/evm/features/swap/page/swap-refresh-runtime.ts`
- `src/ecosystems/evm/features/swap/page/swap-submit-runtime.ts`

任务：

1. 提供只消费 ready cache 的 allowance 读取入口；返回值必须区分 ready、missing、failed 和 stale。
2. final quote 构造显式区分：
   - `refresh-if-needed`：仅供后台 readiness 使用，允许发起 allowance RPC。
   - `cache-only`：仅供正式提交使用，禁止 RPC。
3. 后台 `refreshReadinessPrecheck` 继续负责取得 allowance 并设置 approveReady/previewReady。
4. 提交路径始终使用 cache-only；缓存不可用时抛出专用的 readiness 错误并终止。
5. cache-only 仍比较 Exact Input `amountIn` 或 Exact Output `maxAmountIn`，不得只判断“存在缓存”。
6. approve receipt success 后继续使用 `writeApprovedAllowanceFromTx()` 写入 `uint256.max`。
7. estimateGas 返回 allowance 相关 revert 时标记当前 key stale，交给后台刷新。

### 7.3 Gas Price 完全前置

涉及文件：

- `src/ecosystems/evm/domains/wallet/use-gas-speed-settings.ts`
- `src/ecosystems/evm/domains/wallet/wallet-gas-price.ts`
- `src/ecosystems/evm/domains/wallet/gas-overrides.ts`
- `src/ecosystems/evm/features/swap/page/SwapPage.tsx`
- `src/ecosystems/evm/features/swap/tx/submit-state.ts`

任务：

1. 固定档位继续直接使用 preset `gasPriceWei`。
2. 默认档继续由后台 `eth_gasPrice` 加载，但不得在正式提交中调用。
3. 除现有 delayed idle 外，在以下用户意图发生时提前触发默认 Gas Price 加载，并复用 in-flight/cache 去重：
   - 用户首次输入有效金额；
   - 用户打开设置弹层；
   - executable quote 首次 ready。
4. 暴露 `gasPriceReady` 和已解析 `gasPriceWei`。
5. 非批量提交在 Gas Price 未就绪时禁用；EIP-5792 批量路径不受此门禁影响。
6. `resolveGasSpeedOverrides` 或替代 helper 必须返回明确的成功/未就绪结果，禁止用空对象隐式表示“点击时再查”。
7. 切换 chain、wallet、account 或 Gas 档位后使旧提交上下文失效。

### 7.4 精简 `prepareRouteFiTransaction`

涉及文件：

- `src/ecosystems/evm/domains/routefi/onchain/submit-precheck.ts`
- `src/ecosystems/evm/domains/routefi/onchain/submit-policy.ts`
- `src/ecosystems/evm/features/swap/page/swap-submit-runtime.ts`

任务：

1. 删除 `RouteFiSubmitPublicClient` 中仅用于正式余额/allowance/static call/Gas Price 查询的方法；提交准备只要求 `estimateGas`。
2. 从 `PrepareRouteFiTransactionInput` 删除 `funding` 参数。
3. 删除 `assertRouteFiInputFunding`；若实施时仍有其他调用方，先迁移调用方再删除，不保留死代码。
4. 删除 `client.call(executionPayload)`。
5. 删除 `client.getGasPrice()` 兜底。
6. 删除最终 `client.getBalance()` 和 `value + gas × gasPrice` 校验。
7. `gasPriceWei` 改为必填并验证为正整数。
8. estimate payload 固定包含：
   - `account`
   - `to`
   - `data`
   - 非 0 时的 `value`
   - 已冻结的 `gasPrice`
9. 不向 estimate 预传旧 gas/gasLimit。
10. estimate 成功后继续执行 120% 向上取整。
11. 返回的发送 payload 只带最终 `gas`、冻结 `gasPrice` 和原始 `to/data/value`。

计划后的核心函数语义：

```text
prepareRouteFiTransaction(finalTx, account, gasPriceWei)
  → validate configured gasPrice
  → eth_estimateGas(final payload)
  → ceil(estimate × 120%)
  → prepared send payload
```

### 7.5 精简普通 Swap/Approve 点击流程

涉及文件：

- `src/ecosystems/evm/features/swap/page/use-swap-submit.ts`
- `src/ecosystems/evm/features/swap/page/swap-submit-runtime.ts`
- `src/ecosystems/evm/domains/wallet/transactions.ts`

普通 Swap：

1. 同步检查 in-flight、钱包、chain、金额、quoteKey 和 executable expiresAt。
2. 认领并冻结当前 Route。
3. 使用 cache-only allowance 构造 final quote；不得读取链。
4. 使用设置态 Gas Price 调用一次 `eth_estimateGas`。
5. estimate 成功后立即调用 `submitSwapTx()`。
6. hash 返回后按现有流程记录历史、清空输入、刷新余额并跟踪 receipt。

普通 Approve：

1. readiness 已确认 allowance 不足后进入 approveReady。
2. 使用当前设置 Gas Price 估算 approve Gas。
3. estimate 成功后立即调用 `submitApproveTx()`。
4. approve hash 返回后保存 pending tracking。
5. receipt success 后写 allowance readiness。
6. 使用已认领 Route 执行方向匹配的后台 fresh quote，并进入 readyToSwap。
7. Swap 的第二次点击仍执行一次 swap estimateGas，然后拉取钱包交易。

禁止事项：

- 点击内不得调用 `requestQuoteFromRegistry()` 取得新报价。
- 点击内不得调用 balance、allowance 或 Gas Price RPC。
- estimate 失败后不得尝试让钱包自行估算并发送。

### 7.6 EIP-5792 原子批量路径

涉及文件：

- `src/ecosystems/evm/domains/wallet/wallet-capabilities-cache.ts`
- `src/ecosystems/evm/domains/routefi/onchain/batch-submit.ts`
- `src/ecosystems/evm/features/swap/page/swap-refresh-runtime.ts`
- `src/ecosystems/evm/features/swap/page/swap-submit-runtime.ts`

任务：

1. allowance 不足且“节省 Gas”开启时，在后台刷新 atomic capability。
2. capability unknown 时按钮等待，不在点击时执行 refresh。
3. capability supported/ready 时，点击直接提交 `[approve, swap]`。
4. capability unsupported 时进入普通 approve 路径，并要求 Gas Price readiness。
5. 删除批量点击前的 `assertRouteFiInputFunding`。
6. 批量 calls 继续只包含 `to/data/value`，不得注入 gasPrice 或 gasLimit。
7. 保留 batch id tracking、`wallet_getCallsStatus` 终态规则和 pending 恢复。

### 7.7 提交模块预热

涉及文件：

- `src/ecosystems/evm/features/swap/page/use-swap-submit.ts`
- `src/ecosystems/evm/features/swap/page/SwapPage.tsx`

任务：

1. 暴露可去重的 submit runtime preload 方法。
2. 只在钱包已连接、存在有效金额且 executable quote 即将 ready/已经 ready 时预热。
3. 需要时同时预热 final quote 和 wallet transaction 子模块，但继续保留动态 chunk 边界。
4. 加载失败清理单例 promise，允许点击时重试。
5. 不把相关模块静态导入 SwapPage 或首屏 runtime。

### 7.8 错误模型和日志

涉及文件：

- `src/ecosystems/evm/domains/routefi/onchain/errors.ts`
- `src/ecosystems/evm/domains/routefi/errors.ts`
- `src/ecosystems/evm/domains/routefi/onchain/submit-precheck.ts`

任务：

1. 删除 `static-call` precheck stage 和 `ROUTEFI_STATIC_CALL_FAILED`。
2. 保留并强化 estimate error cause 递归解析。
3. estimate cause 含 `INSUFFICIENT_OUTPUT` 时继续提示滑点不足或价格变化，且明确交易未发送。
4. estimate cause 含 allowance/transferFrom 失败时标记 allowance stale。
5. estimate cause 含余额不足时标记对应余额 dirty。
6. Gas Price 未就绪应由按钮拦截；防御性提交错误仍映射为明确提示。
7. 结构化开发日志保留 method、account、to、selector、value、gasPrice 和脱敏错误摘要，不输出完整 RPC URL、内部 Key 或任意敏感数据。

## 8. 预期请求序列

### 8.1 allowance 足够的普通 Swap

```text
后台：quote / balance / allowance / default gas price
点击：eth_estimateGas
钱包：eth_sendTransaction
提交后：receipt tracking / balance refresh
```

### 8.2 allowance 不足的非批量路径

```text
后台：quote / balance / allowance / default gas price / capability
第一次点击：approve eth_estimateGas
钱包：approve eth_sendTransaction
后台：approve receipt → allowance cache write → fresh fixed-route quote
第二次点击：swap eth_estimateGas
钱包：swap eth_sendTransaction
```

### 8.3 allowance 不足且支持 EIP-5792

```text
后台：quote / balance / allowance / capability
点击：wallet_sendCalls([approve, swap])
提交后：wallet_getCallsStatus tracking
```

### 8.4 executable quote 恰好过期

```text
点击同步 guard：发现过期 → 终止，不 estimate、不发送
后台：立即刷新 quote
按钮：fresh 后重新可用
```

## 9. 测试计划

### 9.1 `submit-state` 单元测试

更新 `tests/unit/submit-state.test.ts`：

- 钱包连接后余额 loading 时禁用。
- 余额 unknown/failed/dirty 时禁用。
- 已知余额不足时保持现有提示。
- executable snapshot 过期时禁用。
- allowance readiness 未完成时禁用。
- 非批量默认 Gas Price 未就绪时禁用。
- 固定 Gas 档位立即可用。
- EIP-5792 batch ready 不受 Gas Price readiness 阻断。

### 9.2 final quote/allowance 单元测试

更新 `tests/unit/routefi-onchain-final-quote.test.ts` 和 allowance readiness 测试：

- cache-only 命中时不调用 read client。
- cache-only missing/failed/stale 时返回专用错误且不调用 RPC。
- allowance 足够/不足分别生成正确 final quote。
- Exact Output 使用 `maxAmountIn` 比较 allowance。
- approve receipt 写入后 cache-only 立即可用。

### 9.3 submit precheck 单元测试

重写 `tests/unit/routefi-submit-precheck.test.ts`：

- 调用序列只有一次 `estimateGas`。
- client 接口不再要求 `readContract/call/getBalance/getGasPrice`。
- estimate payload 使用最终 account/to/data/value/gasPrice。
- 不预传旧 gas、gasLimit 或 fee 字段。
- 返回 Gas Limit 等于 estimate 的 120% 向上取整。
- 未提供、为 0 或非法 Gas Price 时不 estimate、不发送。
- estimate 失败时不返回可发送 payload。
- 结构化错误日志不包含 raw RPC data。

### 9.4 submit runtime 单元测试

更新 `tests/unit/swap-submit-runtime.test.ts`、`tests/unit/use-swap-submit.test.tsx`：

- fresh ready-click 不调用 quote、balance、allowance、Gas Price 或 static call。
- 普通 Swap 顺序为 prepare/estimate 成功后调用 submitSwapTx。
- estimate 失败时 submitSwapTx 调用次数为 0。
- stale executable snapshot 不 estimate、不发送，并释放 in-flight 锁。
- approve 路径 estimate 后立即拉取钱包。
- approve receipt success 后使用缓存 allowance 并等待 fresh quote。
- EIP-5792 capability 已知时不在点击内 refresh。
- batch 路径不执行前端 estimateGas。
- 双击仍只产生一次提交。
- 钱包、币对、金额或 quoteKey 改变后旧 calldata 不发送。

### 9.5 错误映射测试

更新 `tests/unit/routefi-errors.test.ts`：

- 删除 static-call 专用断言。
- estimate cause 中的 `INSUFFICIENT_OUTPUT` 映射为滑点/价格变化。
- allowance、余额和用户拒绝映射保持正确。
- 所有 estimate 失败提示明确“交易未发送”。

### 9.6 页面和 E2E 验收

- 扩展 SwapPage 单元测试，覆盖 readiness 到按钮文案/disabled 的映射。
- 使用测试 provider 记录 EIP-1193 method 顺序，确认 ready-click 不出现 `eth_call`、`eth_getBalance`、allowance read 或 `eth_gasPrice`。
- 使用 Control Chrome 验证开发页面交互和按钮状态。
- 不广播真实兑换交易；使用拒绝签名、测试 provider 或只到钱包确认页的方式验收。

## 10. 验收标准

以下条件必须全部满足：

1. 普通 RouteFi Swap 在按钮已可用时，点击后的应用侧链上 RPC 仅为一次 `eth_estimateGas`，成功后立即进入钱包 `eth_sendTransaction`。
2. 普通 Approve 在按钮已可用时遵守同样的 estimate → send 顺序。
3. ready-click 不出现余额、allowance、Gas Price 或独立 static call RPC。
4. EIP-5792 batch 点击直接进入 `wallet_sendCalls`，不执行前端 estimateGas。
5. executable quote 缺失或过期时不得 estimate 或发送。
6. allowance 缓存缺失/failed/stale 时不得乐观发送。
7. 默认 Gas Price 未就绪时普通非批量按钮不可提交。
8. estimate 失败时钱包签名不会出现，且提示能够说明主要失败原因。
9. 最终 gasLimit 仍是实际 estimate 的 120% 向上取整。
10. 现有 RouteFi fixed Route、Exact Input/Output、FST slippage、approve tracking、batch tracking 和交易历史测试全部通过。
11. native wrap、内盘、Liquidity、Solana 行为无变化。
12. 首屏 runtime 和 SwapPage chunk 预算不回退。

## 11. 验证命令

实施阶段至少执行：

```bash
pnpm exec vitest run tests/unit/submit-state.test.ts tests/unit/routefi-onchain-final-quote.test.ts tests/unit/routefi-submit-precheck.test.ts tests/unit/swap-submit-runtime.test.ts tests/unit/use-swap-submit.test.tsx tests/unit/routefi-errors.test.ts
pnpm run lint
pnpm run build
pnpm run check:first-screen-runtime
pnpm run check
pnpm run check:full
```

若完整 E2E 因外部钱包环境不可用而失败，必须单独记录失败场景和已完成的替代验证，不得把未运行写成通过。

## 12. 实施顺序

1. 先修改 `project-rules.md` 和 RouteFi 专项规则，建立新的事实边界。
2. 补充/调整失败测试，固定新请求序列和按钮门禁。
3. 实现 allowance cache-only API。
4. 强化余额、quote expiry、allowance、Gas Price 和 capability readiness。
5. 精简 `prepareRouteFiTransaction`。
6. 精简 Swap、Approve 和 batch 提交编排。
7. 完成错误映射和提交 runtime 预热。
8. 运行定向测试并修复回归。
9. 运行 lint、build、first-screen boundary、完整 check 和 E2E。
10. 使用 Control Chrome 做非广播交互验收。
11. 更新 project status、completed work 和专项文档。
12. 删除本计划文件并更新 `docs/plans/README.md`，只保留最终事实文档。

## 13. 影响文件预估

预计主要修改：

- `src/ecosystems/evm/features/swap/tx/submit-state.ts`
- `src/ecosystems/evm/features/swap/components/SwapPanel.tsx`
- `src/ecosystems/evm/features/swap/page/SwapPage.tsx`
- `src/ecosystems/evm/features/swap/page/use-swap-submit.ts`
- `src/ecosystems/evm/features/swap/page/swap-submit-runtime.ts`
- `src/ecosystems/evm/features/swap/page/swap-refresh-runtime.ts`
- `src/ecosystems/evm/domains/routefi/onchain/final-quote.ts`
- `src/ecosystems/evm/domains/routefi/onchain/submit-precheck.ts`
- `src/ecosystems/evm/domains/routefi/onchain/errors.ts`
- `src/ecosystems/evm/domains/routefi/errors.ts`
- `src/ecosystems/evm/domains/wallet/allowance-readiness.ts`
- `src/ecosystems/evm/domains/wallet/use-gas-speed-settings.ts`
- `src/ecosystems/evm/domains/wallet/gas-overrides.ts`
- `src/ecosystems/evm/domains/wallet/wallet-capabilities-cache.ts`
- 对应单元测试、E2E 和当前有效文档

实际实施时以引用搜索结果为准，不为满足本清单强行修改无关文件。

## 14. 风险与回退

### 风险

- 钱包或 RPC 的 `eth_estimateGas` 对余额/allowance错误的具体消息不一致，错误归类可能比独立 static call 更依赖 cause 解析。
- 默认 Gas Price 后台加载失败会使非批量按钮保持不可用，需要明确的重试入口。
- executable snapshot 过期状态若没有定时驱动，可能在点击瞬间才发现，需要正确实现 expiresAt 状态更新。
- 外部应用改变余额或 allowance 后，本页面缓存可能短暂滞后；estimateGas 必须成为最后一道不可绕过的门禁。
- readiness 增多可能造成按钮状态抖动，需要保证 quote 1500ms 刷新不会反复覆盖 approve/pending 状态。

### 回退策略

- 每个实施提交保持职责单一，可单独回退 readiness、precheck 或错误映射变更。
- 如果特定钱包的 estimateGas 无法可靠返回 revert 原因，只允许针对错误解析增加兼容，不恢复点击时所有重复读取。
- 若默认 Gas Price 长期不可用，优先引导用户选择固定档位；不得恢复正式提交内 `eth_gasPrice` 读取，除非重新更新产品决策和规则文档。
- 回退不得恢复旧报价、UI estimate 提交或跳过 estimateGas。

## 15. Git 提交建议

实施时建议拆分为：

1. `docs(swap): define RouteFi ready-click submit boundary`
2. `refactor(swap): move RouteFi readiness before submit`
3. `perf(swap): reduce RouteFi click-time prechecks`
4. `test(swap): cover RouteFi estimate-then-send flow`
5. `docs(swap): record completed RouteFi submit flow`

每次只暂存本计划相关文件，保留工作区中不属于本任务的用户改动。
