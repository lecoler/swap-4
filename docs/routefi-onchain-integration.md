# RouteFi Onchain CA 接入说明

更新时间：2026-07-10

本文档整理自 `docs/archive/reference/routefi-v1-pure-onchain-frontend-handoff-static.html`，作为 W 当前最新的普通兑换询价与交易接入规范。旧 RouteFi Java 后端 API 询价方案已经弃用；后续普通兑换应改为前端直连 RouteFi Onchain V1 Pure Onchain 的 `QuoteEngine` 和 `SwapExecutor`。路线协议、池地址、`venueKey` 和 `adapterData` 展示细节见 `docs/routefi-protocol-pool-display.md`。

## 当前结论

| 项目 | 当前使用方案 |
| --- | --- |
| 询价 | 前端调用 `QuoteEngine.quoteBestExactInput.staticCall` / `quoteBestExactOutput.staticCall` |
| 交易 | 用户钱包直接调用 `SwapExecutor` |
| 授权 | 前端检查 ERC20 `allowance` 是否覆盖本次所需输入；不足时向 `SwapExecutor` 授权 `uint256.max` |
| 提交门禁 | 每次实际 RouteFi 提交都强制 fresh quote；非批量路径使用当前钱包 provider 做 fresh balance/allowance、`eth_call` 和 `eth_estimateGas`，任一适用门禁失败均不发送 |
| 非批量 Gas | 固定路线、极速模式 Exact Input 和 approve 均使用 `gasLimit = ceil(estimateGas * 120 / 100)`；`gasPrice` 来自设置弹层当前档位并在预检、估算和发送期间冻结 |
| EIP-5792 | 仅 allowance 不足且 fresh atomic capability 可用时提交 `[approve, swap]`；calls 只含 `to/data/value`，整批 gas 由钱包管理 |
| 界面预估 | RouteFi 输入上方/下方的预估展示值按方向做 0.8% 偏移：接收侧上浮、支付侧下调；该偏移只影响输入框显示，不影响 quote、`amountOutMin`、`maxAmountIn`、授权数量或交易 calldata |
| 后端角色 | 不在本项目范围内；当前项目仅负责前端和 Handler 合约，普通兑换由前端直连链上合约完成 |
| 旧 API | `/v1/quote`、`/v1/swap-preview`、`/v1/signed-quote`、`/v1/signed-multihop-quote` 全部弃用 |

RouteFi V1 Pure Onchain 升级已同步重新部署 `contracts/Handler.sol`，前端 Handler 配置已指向新版 BSC Handler，避免价格和测税展示继续依赖旧 RouteFi 合约。

## BSC 硬编码配置

当前生产可用链只有 BSC Mainnet。其他链可以保留 disabled 配置，但不能展示为可交易入口。

| 配置项 | 值 |
| --- | --- |
| Chain ID | `56` |
| Chain Name | `BNB Smart Chain` |
| Native Token | `BNB` |
| BNB sentinel | `0x0000000000000000000000000000000000000000` |
| QuoteEngine | `0x8dB0b1525c301e9b2D5766f8D29d62AAdfcEeCe0` |
| SwapExecutor | `0x0890ee5C3B1B3A3ba5f60f849acD9aCE6e5eC564` |
| Handler | `0x74e2E2B6e9213031Ee5f47aBB2c0828Eb3597042` |
| WBNB | `0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c` |
| USDT | `0x55d398326f99059fF775485246999027B3197955` |
| USDC | `0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d` |
| 默认滑点 | `100` bps |
| 默认 deadline | `300` 秒 |

前端配置里不要放 Registry、Adapter、QuoteModule、owner、keeper 或私钥。读取型 RPC 的普通 HTTP/WSS URL 节点和 NodeReal key 统一在 `src/config/node.ts` 按 `chainId` 管理；每个 NodeReal key 单独声明支持的 `http` / `wss` transport，其中 `http` 表示 HTTPS JSON-RPC endpoint，钱包交易仍走用户钱包 provider。

## Route ProtocolType 路径展示

`QuoteEngine` 返回的 `quote.route.legs[]` 用于普通兑换详情里的“兑换路径”箭头协议 badge。当前主界面只显示 DEX 图标，完整协议名保留在 `title` / `aria-label` 中，不作为可见文本展示。

`protocolType` 只能判断基础协议族；需要展示具体 venue 或池详情时，应继续读取 `venueKey`、`pool`、`fee` 和 `adapterData`，规则见 `docs/routefi-protocol-pool-display.md`。特别注意：`protocolType=0` 是 V2-like，不一定是 Pancake V2；`protocolType=2/4` 的 `leg.pool` 是 `address(0)`，真实 `poolId` 在 `adapterData` 内。

| protocolType | DEX 类型 |
| --- | --- |
| `0` | `V2-like`，具体展示优先看 `venueKey` |
| `1` | `PancakeSwap V3` |
| `2` | `Pancake Infinity CL` |
| `3` | `Custom Router` |
| `4` | `Uniswap V4` |
| `5` | `Native Bridge`，仅用于 `BNB <-> WBNB` 的 RouteFi 兼容展示 |

多跳路线按出现顺序保留每跳协议，例如底层 route label 为 `PancakeSwap V2 -> Uniswap V4`，UI 展示为 `BNB --[Pancake 图标]--> USDT --[Uniswap 图标]--> Token`。可见路径中不展示 `PancakeSwap`、`Uniswap`、`V2/V3/V4` 或 FourMeme / Flap 文本；FourMeme / Flap 内盘也在同一个路径箭头段只显示图标。未知枚举保留为 `Protocol #n` 数据标签，避免误标具体 DEX。

## 参数规则

### Native / Wrapped Native 直连限制

RouteFi V1 Pure Onchain 合约支持原生主币与 wrapped native 的直接互转，并会以 `protocolType=5=NATIVE_BRIDGE` 返回 `BNB <-> WBNB` route。W 前端仍按链级 `wrappedNative` 配置优先短路该 direct pair，直接调用标准 WETH9 `deposit()` / `withdraw(uint256)`，不进入 `QuoteEngine` / `SwapExecutor`，实现计划见 `docs/plans/archive/completed/2026-06-20-w-native-wrap-unwrap.md`。RouteFi 模块仍需识别 `NATIVE_BRIDGE`，用于只读报价展示、调试和未来兼容。

## Native / Wrapped Native 直连交易

`native <-> wrappedNative` 不是 DEX 路由，不展示 DEX 类型，也不需要 ERC20 approve。前端使用 `native-wrap` QuoteSource 生成 1:1 报价，提交阶段用 `buildNativeWrapFinalQuote` 构造单笔 wrapper 合约交易：

- `native -> wrappedNative`：调用 `wrappedNative.deposit()`，交易 `value = amountIn`。
- `wrappedNative -> native`：调用 `wrappedNative.withdraw(amountIn)`，交易 `value = 0`。
- 是否支持由 `src/config/chains.ts` 的 `wrappedNative` 配置决定；当前 BSC 支持 WBNB，Ethereum/Base 支持 WETH，未配置 wrapper 的链不启用该直连路径。
- 该路径主按钮固定显示 `Swap`，不再按方向展示“包装/解包”文案。

### Base Token

`BNB / WBNB / USDT / USDC` 是当前 base token。用户选择 BNB 时，quote 和 swap 参数使用 `ZERO_ADDRESS`；判断 base token 时应把 `ZERO_ADDRESS` 规范化成 WBNB。

### FeeMode

| 值 | 名称 | 使用规则 |
| --- | --- | --- |
| `0` | `FROM_INPUT` | 固定路线下的 base -> token、base -> base |
| `1` | `FROM_OUTPUT` | 固定路线下的 token -> base；极速模式 Exact Input 不分方向统一使用；Handler 测税的买入预询价和买卖参数统一使用 |
| `2` | `FROM_OUTPUT_CONVERT` | 不使用，合约会返回 `FEE_MODE_UNSUPPORTED` |

两个 token 都不是 base token 时，前端应直接阻止交易并提示 `TOKEN_TO_TOKEN_NOT_ALLOWED`。

设置弹层开启“极速模式”时，RouteFi Exact Input 的 seed quote、金额刷新、点击提交 fresh quote 和最终 `swapBestExactInput` calldata 必须使用同一个 `feeMode=1`。极速设置下的 Exact Output 仍属于固定路线，继续按币对方向推导，不受该覆盖规则影响。`feeMode` 已进入 quote cache key，切换极速模式后不得复用旧模式报价。

## Mode A：默认 Exact Input 流程

Mode A 是默认方案：先 quote 拿 route，再把 route 传给 `SwapExecutor`。交易内会重新 quote 同一路由，并校验 `userMinOut`。

1. 确认钱包网络为 BSC `chainId=56`。
2. 构造 `QuoteParams`：
   - `tokenIn`
   - `tokenOut`
   - `amountIn`
   - `amountOut = 0`
   - `feeMode = inferFeeMode(...)`
3. 使用 `QuoteEngine.quoteBestExactInput.staticCall(params, slippageBps)`。
4. 如果 `quote.ok=false`，展示 `QuoteResult.reason`，不要伪造报价。
5. 如果输入是 ERC20，检查 `allowance` 是否覆盖 `amountIn`；不足时调用 `approve(SwapExecutor, uint256.max)`。
6. 调用 `SwapExecutor.swapExactInputWithRoute(params, quote.route, quote.amountOutMin, recipient, deadline)`。
7. BNB exact input 时，交易 `value = amountIn`；ERC20 exact input 时，`value = 0`。
8. hash 返回后记录交易历史、清空输入并立即刷新一次余额；随后异步等待 receipt，确认后再刷新一次余额。

界面显示说明：输入框里的 RouteFi 预估值可以按产品要求做 UI-only 0.8% 偏移，但不得把偏移后的数值传回交易流程。通常提交边界沿用 fresh `QuoteEngine` 结果；唯一例外是正式 `FST_SWAP` venue 的 Exact Input，最终 `userMinOut` 按“用户当前滑点 + 1000 bps”从 fresh `quote.amountOut` 重算，该额外保护不展示到 UI，也不写回滑点设置。

## Exact Output

Exact output 用于用户必须收到固定数量 token 的场景，但不是默认推荐。部分 Infinity / UniV4 路由可能不支持 exact output。

规则：

- `amountIn = 0`
- `amountOut = requestedAmountOut`
- 使用 `QuoteEngine.quoteBestExactOutput.staticCall(...)`
- ERC20 exact output 检查 `allowance` 是否覆盖 `quote.maxAmountIn`；不足时调用 `approve(SwapExecutor, uint256.max)`
- BNB exact output 时，交易 `value = quote.maxAmountIn`，多余 BNB 由合约退款
- 即使 route 包含 `FST_SWAP`，Exact Output 也不追加 1000 bps；输入框、最大支付详情、allowance、BNB `value` 和 calldata 全部使用 fresh `quote.maxAmountIn`
- 不支持时提示用户切回 exact input

## Mode B：Fast Swap

Mode B 不传 route，交易里由 `SwapExecutor` 调 `QuoteEngine.quoteBest...` 找当前最佳路线。它适合“一键交易”，但 UI 仍必须先做 indicative quote。

规则：

- 使用 `feeMode=1` 调用 `quoteBestExactInput` 获取 `amountOutMin`，不得复用 `feeMode=0` 的旧报价
- `userMinOut` 不能传 `0`
- 使用同一份 `feeMode=1` params 调用 `swapBestExactInput(params, quote.amountOutMin, recipient, deadline)`
- BNB / ERC20 的 `value` 和授权规则同 Mode A

当前前端通过设置弹层“极速模式”控制 Mode B。开启后仅 RouteFi exact input 使用 `swapBestExactInput`；exact output 仍使用 `swapExactOutputWithRoute`，避免不同协议 exact output 支持不一致。

极速模式不会跳过询价。前端仍必须以 `feeMode=1` 调用 `QuoteEngine.quoteBestExactInput.staticCall` 获取预估数量和预估路径，并把同一 feeMode 传入最终交易；最终 `userMinOut` 不使用界面 0.8% 偏移值，普通 venue 沿用 fresh quote 边界，正式 `FST_SWAP` venue 则应用仅提交时可见的额外 1000 bps。极速模式 Exact Input 提交前先执行不带 gas/fee 字段的 `eth_call`，再使用设置弹层当前 Gas 档位的冻结 `gasPrice` 对同一 payload 执行 `eth_estimateGas`，最终发送真实 estimate 的 120% gasLimit；估算失败不得发送。开发环境会通过全局 `routefi-submit` dev event 以 `console.error` 级别输出 method、目标、selector、value、gasPrice 以及筛选后的 Error/cause 链，明确排除 raw calldata、RPC request body、signed tx 和 error `data`；该调用点由 `__DEV_EVENT_LOG__` 编译期分支保护，生产构建必须通过 `check:prod-logs` 确认剔除。

## 提交前门禁与状态跟踪

RouteFi 普通交易使用以下专用门禁，不改变 native-wrap、FourMeme、OpenFour、Flap、Liquidity 或 Solana：

1. 每次点击 RouteFi 主按钮（包括“确认交易”）都重新询价，旧 preview/final payload 不能直接发送。
2. final builder 使用当前钱包 provider fresh 读取 allowance；FST Exact Input 的额外 1000 bps 只在这里生成提交边界。
3. 非批量路径先执行 fresh 输入余额/allowance 和无 gas/fee 字段的 `eth_call`，再执行携带冻结 `gasPrice`、不预传 gasLimit 的 `eth_estimateGas` 和包含 gas 成本的原生币资金检查；固定路线、极速模式 Exact Input 和 approve 的最终 `gasLimit` 都对真实 estimate 做 120% 向上取整。
4. 极速模式 Exact Input 恢复前端 gas 预估并复用设置弹层的 `Default / 低 / 标准 / 快速 / 即时` gasPrice；极速设置下的 Exact Output 实际仍走固定路线，使用同一套预估规则。只有 EIP-5792 原子批量继续由钱包管理整批 gas。
5. allowance 不足的非批量路径先提交 approve。receipt success 后废弃旧 quote/payload 并 fresh quote；receipt reverted 时不写 allowance cache、不进入确认交易。
6. 开启“节省 Gas”且 fresh capability 为 `supported/ready` 时，RouteFi 使用 EIP-5792 原子 `[approve, swap]`。批量 calls 不注入设置弹层 gas 档位或 120% gasLimit，由钱包管理整批 gas。
7. approve hash 或 batch id 返回后立即用同一 tracking id 写入全局通知和交易历史。RPC/transport 错误保持 `submitted/pending`；只有明确 receipt/status 终态才更新为 success/failed。
8. pending approve/batch 按 `chainId + wallet` 持久化，页面恢复后独立于当前 quote/token/mode 继续轮询；24 小时后停止轮询并删除 tracking entry，但未知终态历史仍保持 submitted。
9. `wallet_getCallsStatus` 只有 `status=200 + atomic=true + 非空 receipts 全部 status=0x1` 才算成功；`400/500/600`、非原子或任一 reverted receipt 都算失败。
10. RouteFi 使用同步 in-flight 锁，异步上下文包含极速模式；币对、账户、报价 key 或执行模式变化后，旧 calldata 不得发送。

`contracts/Handler.sol` 不参与上述提交门禁、gas 或 EIP-5792 编排；新增 Uniswap V2/V3 venue 继续复用现有 `protocolType=0/1` 读取能力。2026-07-10 的后续 Handler 源码升级只调整测税执行模式和 BNB 提取能力，不改变 RouteFi 真实交易提交门禁。

当前已部署的旧 Handler 仍固定通过 `swapBestExactInput` 模拟买卖；前端在新合约部署前继续按旧 ABI 工作。待 2026-07-10 新版 Handler 部署并提供地址后，前端再把设置页极速模式映射到 `TaxSimulationRequest.useFastSwap`：`true` 使用 `swapBestExactInput`，`false` 由 Handler 即时 quote 后使用 `swapExactInputWithRoute`。两种模式的测税预询价、`buyParams.feeMode` 和 `sellParams.feeMode` 必须分别与实际执行口径一致，Handler 不替调用方改写 fee mode。复杂 token 路径可能因节点 `eth_call` gas 上限只完成部分阶段；前端只在 `TaxSimulationResult.statusBits` 含对应买/卖/转账成功位时计算该阶段税率，失败阶段显示 `--` 且不参与自动滑点，不能把失败阶段的 `actualOut=0` 误算成 `100%` 税。

## 新开盘池子

外部 RouteFi 服务可能存在新池发现或注册流程，但不属于当前 W 前端+Handler 项目的交付范围。前端不要注册池，也不要提交 pool 注册交易。

用户刚打开新盘时可能遇到：

- `NO_ROUTE`
- `QUOTE_FAILED`

前端处理：

- 不展示假报价。
- 显示“正在发现/验证池子，请稍后重试”。
- 每 2-5 秒重新 quote 一次，最多轮询 60-90 秒。
- 轮询期间只调用 `QuoteEngine.quoteBestExactInput.staticCall`，不要发交易。

## 错误处理

| 错误 | 含义 | 前端处理 |
| --- | --- | --- |
| `NO_ROUTE` | 没有可执行路由 | 新盘可轮询；普通交易提示暂无可用流动性 |
| `QUOTE_FAILED` | 候选池报价失败或 route 重报价失败 | 提示报价失败，允许重试 |
| `TOKEN_TO_TOKEN_NOT_ALLOWED` | 两个 token 都不是 base token | 禁止 token -> token，要求一边是 base token |
| `REQUOTE_BELOW_MIN_OUT` | 交易内重报价低于用户保护值 | 提示价格变化，重新报价 |
| `MAX_AMOUNT_IN_EXCEEDED` | exact output 所需输入超过用户上限 | 重新 quote 或提高 maxAmountIn |
| `REQUESTED_AMOUNT_OUT_NOT_MET` | exact output 实际收到不足 | 重新 quote |
| `TAX_TOO_HIGH` | token 税费超过安全配置 | 阻止交易，提示 token 税费过高 |
| `EXPIRED` | deadline 已过 | 重新发起交易 |
| `UNSUPPORTED_EXACT_OUTPUT_PROTOCOL` | 某些 V4/Infinity 路由不支持 exact output | 建议用户切回 exact input |

普通兑换的询价预估未返回前，若另一侧预估值为空或 0，主交易按钮应禁用并显示“正在寻找最优交易路径”；若已有非 0 本地估算值，则保留正常提交流程，等待链上 quote 刷新后再更新最终可执行报价。询价错误会阻断交易时，前端应把短错误文案展示到禁用的主交易按钮上，例如“暂无可用流动性。”；按钮下方 `ErrorBanner` 不再重复展示同一条询价错误。提交阶段错误、钱包拒签、授权失败和链上 revert 仍保留在按钮下方错误区域或全局交易提示中。

## 最短接入顺序

1. 新增 RouteFi Onchain 硬编码配置。
2. 新增 `QUOTE_ENGINE_ABI`、`SWAP_EXECUTOR_ABI`、`ERC20_ABI`。
3. 把普通兑换 quote source 从 Java API 改为 `QuoteEngine.staticCall`。
4. 把普通兑换提交从后端 calldata 改为 `SwapExecutor` 合约调用。
5. 保留 FourMeme / Flap 内盘直连合约逻辑，不回退旧 RouteFi API。
6. 更新交易明细和错误文案，展示实际 `amountOutMin` / `maxAmountIn`。
7. 移除 `/v1/swap-preview`、`/v1/signed-multihop-quote` 在普通兑换主路径中的依赖。
