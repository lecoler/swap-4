# RouteFi Onchain CA 接入说明

更新时间：2026-07-19

本文档是 W 当前普通兑换询价与交易接入规范。旧 RouteFi Java 后端 API 询价方案已经弃用；普通兑换由前端直连 RouteFi Onchain V1 Pure Onchain 的 `QuoteEngine` 和 `SwapExecutor`。路线协议、池地址、`venueKey` 和 `adapterData` 展示细节见 `docs/routefi-protocol-pool-display.md`。

## 当前结论

| 项目 | 当前使用方案 |
| --- | --- |
| 询价 | 前端以 `QuoteEngine.quoteBestExactInput/Output` 低频发现路径，以 `quoteRouteExactInput/Output` 按固定路径更新当前数量 |
| 交易 | 用户钱包直接调用 `SwapExecutor` |
| 授权 | 前端按 chain/account/token/spender 首次读取并缓存 ERC20 raw `allowance`；金额变化只用缓存值比较本次所需输入，不足时向 `SwapExecutor` 授权 `uint256.max`。approve 确认后主动复查，swap 确认后后台复查 |
| 提交门禁 | RouteFi 初次提交必须已有同上下文 executable quote；其 3000ms freshness 到期不禁用按钮，后台继续刷新。输入币余额、allowance、钱包能力和当前 Gas Price 均提前准备；非批量点击后只执行 `eth_estimateGas` 和钱包交易请求 |
| 非批量 Gas | RouteFi swap 和 approve 均使用 `gasLimit = ceil(estimateGas * 120 / 100)`；`gasPrice` 来自设置弹层当前档位并在预检、估算和发送期间冻结 |
| EIP-5792 | 仅 allowance 不足且 fresh atomic capability 可用时提交 `[approve, swap]`；calls 只含 `to/data/value`，整批 gas 由钱包管理 |
| 界面预估 | 至少一侧为非常用代币时，RouteFi 输入上方/下方的预估展示值按方向做 0.8% 偏移：接收侧上浮、支付侧下调；两侧均为 common token 时不偏移。该规则只影响输入框显示，不影响 quote、`amountOutMin`、`maxAmountIn`、授权数量或交易 calldata |
| 后端角色 | 不在本项目范围内；当前项目仅负责前端和 Handler 合约，普通兑换由前端直连链上合约完成 |
| 旧 API | `/v1/quote`、`/v1/swap-preview`、`/v1/signed-quote`、`/v1/signed-multihop-quote` 全部弃用 |

2026-07-17 普通交易前端已切换 QuoteEngine 与 SwapExecutor/ApprovalSpender；参数化 Handler `0x8D0cB8a0d169f0f5425d882Ede7bA230B5927A48` 随后完成部署和只读门禁，前端地址、ABI、RouteFi 调用参数与测税缓存 schema 已一次性原子切换。2026-07-20 当前 Handler 已使用新 QuoteEngine `0x704E7698a6E50C896ED1b320dE1d9eFb14C81e95` 通过价格、internal/routed 测税与已部署 runtime 只读回归；由于 QuoteEngine 是每次调用参数，不需要重新部署 Handler。Handler 拒绝零地址与无 code 地址。普通用户交易不经过 Handler，仍按当前前端 QuoteEngine 的固定 Route 直接提交到当前 SwapExecutor。

## BSC 硬编码配置

当前生产可用链只有 BSC Mainnet。其他链可以保留 disabled 配置，但不能展示为可交易入口。

| 配置项 | 值 |
| --- | --- |
| Chain ID | `56` |
| Chain Name | `BNB Smart Chain` |
| Native Token | `BNB` |
| BNB sentinel | `0x0000000000000000000000000000000000000000` |
| QuoteEngine | `0x704E7698a6E50C896ED1b320dE1d9eFb14C81e95`（BSC checksum、非空 runtime） |
| SwapExecutor / ApprovalSpender | `0xCdC4ed21b5C3E9E9524C886501fA323EA1726eD6`（BSC checksum 与非空 runtime 已验证；本轮未广播真实兑换交易） |
| Handler | `0x8D0cB8a0d169f0f5425d882Ede7bA230B5927A48`（当前启用；参数化 ABI，源码匹配、非代理、余额与价格/测税只读验收通过） |
| WBNB | `0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c` |
| USDT | `0x55d398326f99059fF775485246999027B3197955` |
| USDC | `0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d` |
| 默认滑点 | `100` bps |
| 默认 deadline | `300` 秒 |

前端配置里不要放 Registry、Adapter、QuoteModule、owner、keeper 或私钥。生产 RPC 只写入 `src/ecosystems/evm/config/rpc-nodes.json`，内部开发节点只写入 gitignored 的 `rpc-nodes.internal.local.json`，统一通过 `pnpm rpc:add` / `rpc:verify` 管理；钱包交易仍走用户钱包 provider。

金额刷新时，`routefi.quote` 与 `handler.price` 不得放进同一个 Multicall3 或 JSON-RPC Batch。当前前端为两者注册独立 direct `eth_call` 调度任务并显式设置 viem `batch: false`；有有效金额时两者保持1500ms周期、各自 in-flight 防重入、失败互不阻塞。已有 Route 后，金额变化和1500ms周期报价使用 `quoteRoute*`；同时，金额稳定100ms后在后台执行一次 `quoteBest*`，并从该次执行起每30秒后台刷新路径。路径发现不阻塞当前数量展示，页面隐藏或 final/approve/batch/swap 构造、发送期间暂停。冷币对一次输入 burst 的首个有效金额可立即 leading quote，后续编辑与已有 Rate 的热输入使用100ms trailing debounce；金额变化不重启 Handler 现价任务。Handler 的逐项 catch 会把内部 QuoteEngine 异常编码为零价，而部分公共节点允许 direct QuoteEngine、却会让 Handler 嵌套调用静默归零，因此不能再以 direct 探测成功保留零价。RouteFi 类型缺价时改用 Handler 可读的 BNB Chainlink USD 价为锚，发起约10美元的 direct `quoteBestExactInput`，扣除 `FROM_INPUT` 原生币手续费后换算候补 USD 价；该报价复用 RouteFi endpoint failover，成功结果缓存5秒、确定性无结果缓存15秒，并按 chain/token 和参考价读取 single-flight。正常 Handler 非零价格不增加请求，候补查询也不写 Footer 的真实 quote 延迟。Handler 价格失败只影响 USD 展示，多 item 普通读取仍可使用 Multicall3。

RouteFi direct quote 使用独立的 endpoint failover：按当前 RPC 测速顺序串行执行，遇到空 `execution reverted`、GasCap/out-of-gas、超时、429/5xx、网络、缺失状态或空响应时立即尝试下一节点；若后续节点成功，只给此前失败 endpoint 写 RouteFi 能力级冷却，其中执行能力不兼容冷却10分钟、运输层瞬时失败冷却30秒。备用节点成功 payload 必须继续由 Aggregate read 解码；当前金额的后台 `quoteBest*` 成功后同时回填 preview、executable snapshot 与被动侧金额，而不是只更新 Route 缓存。每次获得非空 direct quote 响应时同步记录该 endpoint 本次真实调用耗时，Footer 优先使用对应节点最近 5 次成功样本的滚动中位数；active endpoint 与实时延迟一次发布，样本只保存在当前标签页内存，不写健康快照、不改变通用 RPC 排名，也不增加独立探测请求。该冷却不影响余额、allowance、metadata 等轻量读取。带非空 revert data 的确定性合约错误直接抛出，成功解码但 `quote.ok=false` 的 `NO_ROUTE/QUOTE_FAILED` 按业务结果处理；若全部节点都失败，则不批量写能力冷却，避免把确定性合约问题误判成所有节点故障。当前不把重型 RouteFi 能力探针加入节点测速脚本。

Handler 对 FourMeme、OpenFour、Flap 的协议原始 `lastPrice` / `price` 统一按 quote asset X18 解释，再换算为 USD X18。quote asset 为原生 BNB 或 WBNB 时使用 BNB/USD Chainlink；其他 quote asset 通过 RouteFi 获取 USD 参考价。任何 quote asset 读取或 USD 换算失败都返回 0，不得回退成原始值。

## Route ProtocolType 路径展示

`QuoteEngine` 返回的 `quote.route.legs[]` 用于普通兑换详情里的“兑换路径”箭头协议 badge。当前主界面只显示 DEX 图标，完整协议名保留在 `title` / `aria-label` 中，不作为可见文本展示；独立“DEX 类型”详情行已废弃并移除。

用户输入有效金额后，RouteFi 交易详情固定展示价格、滑点、税率、当前方向限额和兑换路径，不再等待每项数据返回后才插入 DOM。仍在请求且没有可复用值的字段显示行内 loading，请求结束仍不可用时显示 `--`；税率没有结果时保持“买-/卖-/转-”三段占位并在查询中附加 loading，兑换路径 loading 与其余字段统一右对齐；缓存价格、本地估算、测税结果或已有路径存在时继续展示现值，不因后台刷新回退到 loading。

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

RouteFi V1 Pure Onchain 合约支持原生主币与 wrapped native 的直接互转，并会以 `protocolType=5=NATIVE_BRIDGE` 返回 `BNB <-> WBNB` route。W 前端仍按链级 `wrappedNative` 配置优先短路该 direct pair，直接调用标准 WETH9 `deposit()` / `withdraw(uint256)`，不进入 `QuoteEngine` / `SwapExecutor`。RouteFi 模块仍需识别 `NATIVE_BRIDGE`，用于只读报价展示、调试和未来兼容。

## Native / Wrapped Native 直连交易

`native <-> wrappedNative` 不是 DEX 路由，不展示 DEX 类型，也不需要 ERC20 approve。前端使用 `native-wrap` QuoteSource 生成 1:1 报价，提交阶段用 `buildNativeWrapFinalQuote` 构造单笔 wrapper 合约交易：

- `native -> wrappedNative`：调用 `wrappedNative.deposit()`，交易 `value = amountIn`。
- `wrappedNative -> native`：调用 `wrappedNative.withdraw(amountIn)`，交易 `value = 0`。
- 是否支持由 `src/ecosystems/evm/config/chains.ts` 的 `wrappedNative` 配置决定；当前 BSC 支持 WBNB，Ethereum/Base 支持 WETH，未配置 wrapper 的链不启用该直连路径。
- 该路径主按钮固定显示 `Swap`，不再按方向展示“包装/解包”文案。

### Base Token

`BNB / WBNB / ETH / USDT / USDC / USD1 / FIST` 是当前 common/base token。BSC ETH 使用 Binance-Peg Ethereum Token `0x2170Ed0880ac9A755fd29B2688956BD959F933F8`（18 decimals，BscScan verified）。该集合必须直接复用 `src/ecosystems/evm/domains/tokens/common-tokens.ts`，后续更新常用代币时不得再单独修改 RouteFi 地址列表。用户选择 BNB 时，quote 和 swap 参数仍使用 `ZERO_ADDRESS`。

### FeeMode

| 值 | 名称 | 使用规则 |
| --- | --- | --- |
| `0` | `FROM_INPUT` | 固定路线下的 base -> token、base -> base；Handler 测税买入 |
| `1` | `FROM_OUTPUT` | 固定路线下的 token -> base；Handler 测税卖出 |
| `2` | `FROM_OUTPUT_CONVERT` | 不使用，合约会返回 `FEE_MODE_UNSUPPORTED` |

两个 token 都不是当前 common/base token 时，前端应在选币阶段保留用户刚选择的代币，并把另一侧重置为默认主币 BNB；防御性校验仍使用 `TOKEN_TO_TOKEN_NOT_ALLOWED`，但不得在组件渲染过程中抛出未捕获异常。历史非法缓存统一回退 `BNB -> USDT`。

## 固定路线 Exact Input 流程

前端先 quote 取得 route，再把同一 route 传给 `SwapExecutor`。交易内会重新 quote 同一路由，并校验 `userMinOut`。RouteFi 用户交易只允许这一提交模型。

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

界面显示说明：输入框里的 RouteFi 预估值在至少一侧为非常用代币时做 UI-only 0.8% 偏移，两侧均为 common token 时展示原始值；不得把偏移后的数值传回交易流程。提交边界沿用最近一次同上下文成功的 `QuoteEngine` 结果，并由 `eth_estimateGas` 校验当前可执行性；正式 `FST_SWAP` venue 的 Exact Input，最终 `userMinOut` 按“用户当前滑点 + 1000 bps”从该 quote 的 `amountOut` 重算，该额外保护不展示到 UI，也不写回滑点设置。

## Exact Output

Exact output 用于用户必须收到固定数量 token 的场景，但不是默认推荐。部分 Infinity / UniV4 路由可能不支持 exact output。

规则：

- `amountIn = 0`
- `amountOut = requestedAmountOut`
- 使用 `QuoteEngine.quoteBestExactOutput.staticCall(...)`
- ERC20 exact output 检查 `allowance` 是否覆盖 `quote.maxAmountIn`；不足时调用 `approve(SwapExecutor, uint256.max)`
- BNB exact output 时，交易 `value = quote.maxAmountIn`，多余 BNB 由合约退款
- 即使 route 包含 `FST_SWAP`，Exact Output 也不追加 1000 bps；输入框、最大支付详情、allowance、BNB `value` 和 calldata 全部使用最近一次同上下文成功 quote 的 `maxAmountIn`
- 不支持时提示用户切回 exact input

## 提交前门禁与状态跟踪

RouteFi 普通交易使用以下专用门禁，不改变 native-wrap、FourMeme、OpenFour、Flap、Liquidity 或 Solana：

1. 成功的 `quoteBest*` 或 `quoteRoute*` 会形成同上下文 executable snapshot；3000ms 只用于 freshness 与后台刷新调度，到期不得禁用按钮。点击认领最近一次同上下文成功 snapshot 并冻结 Route，再由 `eth_estimateGas` 校验当前链上可执行性；只有 snapshot 从未成功或金额、币对、方向、钱包上下文变化时才等待新报价。display Rate、Seed estimate 和本地比例永远不能提交。
2. RouteFi spender 已知后提前准备 raw allowance；allowance 按 chain/account/token/spender 稳定键只读取一次并缓存。金额或 amount-specific quote 变化时保留 allowance ready 状态，final builder 使用 cache-only 模式重新比较 required input，不得再次上链读取；代币、账户、链或 spender 变化才进入新的首次准备上下文。
3. Default Gas Price 与钱包原子批量能力同样在按钮可用前准备。设置弹层选择的 `Default / 低 / 标准 / 快速 / 即时` 档位是 RouteFi 非批量提交的唯一 gasPrice 来源；按钮事件不得重新调用 `eth_gasPrice` 或刷新 capability。
4. 非批量路径只执行携带冻结 `gasPrice` 且不预传 gasLimit 的 `eth_estimateGas`；swap 和 approve 的最终 `gasLimit` 都对真实 estimate 做120%向上取整，然后立即请求钱包发送。不再执行独立最终 `eth_call`、点击时余额/allowance 读取或包含 gas 成本的原生币资金门禁。
5. allowance 不足的非批量路径先提交 approve。receipt success 后立即复查链上 allowance；复查 RPC 暂时失败时保留已确认 approve 的乐观最大额度，避免诱导重复授权，并在后台刷新方向匹配的 executable `quoteRoute*`。swap receipt success 后将对应 allowance 标记 stale 并在后台复查；恢复跟踪的 approve 与 EIP-5792 batch 终态也执行相同刷新。receipt reverted 时标记 dirty、不进入确认交易。
6. 开启“节省 Gas”且预加载 capability 为 `supported/ready` 时，RouteFi 使用 EIP-5792 原子 `[approve, swap]`。批量 calls 不注入设置弹层 gas 档位或 120% gasLimit，由钱包管理整批 gas。
7. approve hash 或 batch id 返回后立即用同一 tracking id 写入全局通知和交易历史。RPC/transport 错误保持 `submitted/pending`；只有明确 receipt/status 终态才更新为 success/failed。
8. pending approve/batch 按 `chainId + wallet` 持久化，页面恢复后独立于当前 quote/token 继续轮询；24 小时后停止轮询并删除 tracking entry，但未知终态历史仍保持 submitted。
9. `approveReady`、`approvalPending`、`readyToSwap` 只表示等待用户或等待授权终态，不属于 quote 提交锁；有效金额仍按 1500ms 刷新 RouteFi quote 与 Handler 当前价。只有 final quote 构造、授权发送、batch 发送和 swap 发送期间暂停 quote，且授权 tracking 不受 quote 更新干扰。
10. `wallet_getCallsStatus` 只有 `status=200 + atomic=true + 非空 receipts 全部 status=0x1` 才算成功；`400/500/600`、非原子或任一 reverted receipt 都算失败。
11. RouteFi 使用同步 in-flight 锁；币对、账户或报价 key 变化后，旧 calldata 不得发送。

`contracts/Handler.sol` 不参与上述提交门禁、gas 或 EIP-5792 编排；Uniswap V2/V3 venue 继续复用现有 `protocolType=0/1` 读取能力。新版 Handler 只调整测税路径和 BNB 提取能力，不改变 RouteFi 用户交易。

Handler 测税固定使用买入 `feeMode=0`、卖出 `feeMode=1`，并按买入 Route family 分级执行：

- 纯 V2/V3 Route 自动反转 1–4 条连续、单 pool hop legs。若买入为 `[L1, ... Ln]`，卖出必须为 `[reverse(Ln), ... reverse(L1)]`；V2/V3 adapterData、token、fee、pool、adapter 和 venue 均需逐腿校验。反向 Route 必须调用链上 `hashRoute` 后再以 `quoteRouteExactInput` 验证，完整配对后调用 `simulateTokenTaxesWithRoutes`，结果标记为 `paired-route`。
- Route 含 `protocolType=2` Pancake Infinity 或 `protocolType=4` Uniswap V4 时，不伪造反向 adapterData，直接调用 Handler 原始 `simulateTokenTaxes`，由 Handler 分别 `quoteBest` 买卖路线，结果标记为 `independent-route`。该 fallback 只用于 `eth_call` 测税，不改变用户交易按最近一次同上下文成功固定 Route 提交、再由 `eth_estimateGas` 校验的边界。
- V2/V3 adapter、连续性、fee、pool 或 route hash 校验失败，以及 Custom Router、Native Bridge、未知协议和不支持的 route shape，仍返回 `unavailable/failed`，不得借 independent-route 掩盖实现错误。

selection 在没有有效金额时先独立取得并消费 seed quote，使主卡后续报价不等待测税。selection 的池类型/余额读取结束后必须重新读取当前金额：此时有有效金额就按当前 quoteSide 发用户优先级路径发现，没有有效金额才发 Exact Input Seed，禁止继续使用等待前的金额快照。BNB/base -> 非常用代币且 seed route 兼容时，Infinity/V4 直接复用其 route context 做协议分类；V2/V3 若样本金额不等于 `0.001 BNB`，只复用 Route，并用 `quoteRouteExactInput` 按固定样本重新计算 expected amount，绝不复用旧 `amountOut`。非常用代币 -> BNB/base 的纯 V2/V3 seed route 则直接复用为 sell route，严格反转并链上 `hashRoute` 后按固定样本 `quoteRouteExactInput` 补齐 buy quote，减少一次 `quoteBest` 与一次反向 sell quote。不兼容或因已有金额跳过 Seed 时，执行专用 tax buy quote。依赖型调用不合并为一个 Aggregate3。

首屏最终币对恢复或用户切币/换向后，selection 在后台按当前 quoteSide 执行一次 `quoteBest*`；自定义代币导入预览只提前聚合 metadata、可选钱包余额与池类型，不新增导入按钮专用 `quoteBest*`。有有效金额时使用该精确金额，没有金额时使用 Exact Input Seed。切币继续清空旧币对 preview、executable key 与被动侧金额并保留主动输入；有有效金额时，新币对 display QuoteRate 缓存恢复在 token effect 中立即启动，不进入 selection idle/链上读取调度队列。chain、方向、Exact Input/Output、feeMode、fee config、QuoteEngine identity 匹配后可在 pool 检测完成前立即用保留金额生成 display-only estimate，不等待 `quoteRoute*` 返回；本地估算监听完整 QuoteRate 实例，连续历史币对即使同为 `routefi-onchain-cache` 来源也会重新计算；selection 若确认进入内盘则清除该乐观 Rate。自动滑点在切币后可能先使用第三方候补、随后切到 Handler 实测，因此 display Rate 允许跨 slippage 选取最近 baseline；严格 Route lookup、正式报价和 executable snapshot 仍包含有效 slippage。用户修改有效金额后100ms再触发一次后台 `quoteBest*`，随后每30秒以当前金额周期发现最优 Route；固定路径执行率跨100bps档位或确定性失效可提前触发同一协调器。协调器按 chain、方向、Exact Input/Output、feeMode、slippage、fee config 和 QuoteEngine identity 保证唯一，并按 `seed/user` 双 lane 调度：同金额且同优先级复用 Promise；Seed 在飞行时用户金额立即并行启动并使 Seed 逻辑过期；用户在飞行时 Seed 直接 supersede；同优先级不同金额只保留最新 pending。lane、generation、amountKey 与 pending 状态共同阻止任何迟到请求写缓存；Route hash 真正变化时才触发一次测税路径重新准备。选币按钮在 `pointerdown`、`focus`、桌面 `pointerenter` 和 click 兜底时通过同一个模块级 Promise 并行预加载 selector/list/selection/route-discovery runtime，预加载不等待、不改 UI，也不发链上请求。发现的 Route、未偏移 baseline 和 display QuoteRate 统一写入 IndexedDB `w.swapCache.v1` 的 `routefi/routes` 单记录；内存上限全局64、单链32，连续30天未访问或结构失效数据会清理，IndexedDB/BigInt structured clone 不可用时回退内存。Route/Rate 不按时间过期，运输层错误保留缓存。0.8%偏移和本地估算只用于显示，不能生成 executable key。

单 token 测税 evidence 使用内存热层和独立 IndexedDB `w.handlerTaxCache.v1`：内存每链最多64条、全局最多128条，完整键包含 chain、target token、effective account、paired/independent 模式、buy/sell route hash 或 independent route context、Handler/QuoteEngine 配置、schema、固定样本、transfer probe 和 flags；持久层分为 `evidence` 与轻量 `hints` store，不修改 `w.swapCache.v1`。成功结果1小时内为 `trusted-exact`、6小时内可作 bootstrap、30天内仅展示；失败和 unavailable 只保留15秒内存负缓存。exact point read、写入队列和 idle 清理均在 Handler 动态 runtime 内执行，IndexedDB 不可用时回退内存。相同 exact key 的 selection、后台刷新和提交等待共享 in-flight Promise，并有30秒刷新冷却。

点击交易按钮时在事件同步阶段直接进入 `finalLoading`，动态 chunk 或测税协调随后继续执行，避免按钮短暂无反馈；模块加载失败必须恢复 `previewReady` 并给出重试提示。自动滑点开启时，快速点击不会另起测税，而是等待 selection 已启动的同一测税请求完成并确认结果已进入当前页面状态。结果为 trusted exact，或虽为 failed 但当前方向已得到完整 fresh 税率时，按该实测值更新自动滑点；failed/unavailable 且当前方向无可用结果，或只有 bootstrap/display-only 时，税率行继续显示已有结果/占位，但提交沿用当前 GoPlus/Honeypot 或手动候补滑点，不再以“税率尚未确认”阻断。之后用 chain、币对、方向、用户主动金额、当前有效滑点和 fee 配置同步派生期望 quote key；current quote、executable snapshot 与 quote result 三者均匹配该 key 才可继续，不匹配时切回 `previewLoading` 并对同 key 主动刷新一次，禁止在 `finalLoading/swapSubmitting` 中等待一个已被暂停的报价。3000ms display freshness 到期不单独判定 snapshot 不可执行。等待最多15秒，主动金额、方向、币对、钱包或链变化会取消旧提交；被动侧预估金额随新报价变化不会取消。trusted 缓存提交遇到 `INSUFFICIENT_OUTPUT/ROUTEFI_ESTIMATE_GAS_FAILED` 且同 context 后台测税仍在执行时，只复用该 Promise；仅有效滑点真实变化才重报价并重试一次，GasCap/运输层节点 fallback 不会启动第二次测税。

原生币输入点击 `MAX` 时不再把完整余额作为交易 `value`。前端按当前 Gas Price 与模式级安全 GasLimit 先保留 Gas；RouteFi 初始预算为 2,500,000 gas，用于覆盖高税代币多跳路径及提交时的 120% GasLimit buffer，内盘为 600,000 gas，native wrap 为 120,000 gas。某个 chain/mode/pair/routeHash 成功通过最终 Gas 预估后，当前页面会话可改用实际发送 GasLimit 加 10% headroom 的观测值；该值不写持久层，且不替代提交时的真实预估。Gas 档位变化会清空按旧价格计算的原生币 MAX，ERC-20 MAX 行为不变。

自动滑点在没有历史偏好时默认开启；用户选择任一手动预设或自定义滑点后关闭并持久化自动偏好。当前优先级为：当前方向非 `null` 且非 stale 的 Handler 实测 > GoPlus/Honeypot 第三方估算 > 已保存手动滑点。GoPlus fraction 与 Honeypot percent 先归一化为 `0–10000 bps`；同一方向两者有效时取算术平均并向上取整，只有一个时使用该来源，Honeypot `simulationSuccess=false` 时忽略其残留税值。当前交易方向组合为 `tokenIn.sellTax + tokenOut.buyTax`，common token 计 0；第三方候补同样使用 `税率 + 1%` 和统一滑点上限。Handler 不与第三方比较或验证，Swap UI 不新增来源/差异提示；全部不可用时保留自动偏好但临时使用手动滑点。有效滑点超过 10% 时继续允许报价和提交，只把 Swap 交易按钮显示为 warning 背景，不改变滑点值或增加额外提交门禁。

SwapExecutor 返回 `INSUFFICIENT_OUTPUT` 时，Gas 估算错误会优先显示“滑点不足或价格已变化，请重试。”；提交上下文或报价来源变化时显示“最新报价已更新，请重试。”。余额不足、Gas 预估失败等原“交易未发送”结尾统一收敛为“请重试”。

QuoteEngine 对原生 BNB 报价可能返回以 WBNB 开始或结束的 Route；Handler 在 Route 首尾与 params 比较时把 `ZERO_ADDRESS` 和 WBNB 视作同一资产，相邻 legs 连续性仍严格校验。2026-07-12 使用 `0xE054017a2F0ECFa294b08a74AF319bce0b985A39` 完成单腿部署 Handler 只读回归：正反方向均使用 pool `0x8562FAEA3faa2fB9fd5a9281d3CB4f27749a73Aa`，buy `449 bps`、sell `450 bps`；另以 `0xBABA357E8629362c22d5dEAeb37e1d9789251C24` 完成 V3+V2 两腿逆序反向回归，`statusBits=3`、`failedStage=0`；均未发送交易。

### POWER 测税排查结论

2026-07-15 对用户提供的 BSC 地址 `0x9dc44ae5be187eca9e2a67e33f27a4c91cea1223` 完成只读校验；其 EIP-55 地址为 `0x9dC44ae5BE187ECA9e2A67e33f27A4c91cEA1223`，链上 metadata 为 `Power / POWER / 18`，runtime bytecode 非空且 BscScan 源码为 Exact Match。

- 原先没有结果的原因不是 Handler 预充值余额。该 token 的买入最佳路线包含 `protocolType=2`（Pancake Infinity），旧前端只能安全反转 V2/V3，因而在 route preparation 阶段提前返回 `unavailable`。
- 直接调用 Handler internal 入口时，`msg.value=0`（使用 Handler 预充值）和 `msg.value=0.001 BNB`（模拟调用者 value）均返回 `statusBits=7`、`failedStage=0`，本次快照三项税率均为 0。`eth_call` 不消耗调用者或 Handler 资金。
- 因两种资金模式都成功，当前不增加“用户钱包 value 重试”；它不能解决 Infinity Route 无法安全反转的问题，还会掩盖真实的 route capability 状态。
- 当前实现已在检测到 Infinity/Uniswap V4 时跳过前端反向构造，调用 Handler 原始 `simulateTokenTaxes` 做 independent-route 实测，因此 POWER 不再因“不支持 V4-family 反转”直接变为 unavailable。该能力仍只用于只读测税，不用于用户交易重选路线。

## 新开盘池子

外部 RouteFi 服务可能存在新池发现或注册流程，但不属于当前 W 前端+Handler 项目的交付范围。前端不要注册池，也不要提交 pool 注册交易。

用户刚打开新盘时可能遇到：

- `NO_ROUTE`
- `QUOTE_FAILED`

前端处理：

- 不展示假报价。
- 沿用现有错误映射：`NO_ROUTE` 显示“暂无可用流动性”，`QUOTE_FAILED` 显示报价失败并允许重试。
- 有有效金额时沿用现有 1500ms RouteFi quote 调度和 in-flight 防重入，不再建立新盘专用轮询器或额外超时状态机。
- 尚无 Route 时以 `quoteBest*` 发现一次；已有 Route 后轮询只调用方向匹配的 `quoteRoute*`，不要发交易。

## 错误处理

| 错误 | 含义 | 前端处理 |
| --- | --- | --- |
| `NO_ROUTE` | 没有可执行路由 | 新盘可轮询；普通交易提示暂无可用流动性 |
| `QUOTE_FAILED` | 候选池报价失败或 route 重报价失败 | 提示报价失败，允许重试 |
| `TOKEN_TO_TOKEN_NOT_ALLOWED` | 两个 token 都不是当前 common/base token | 正常 UI 应在选币阶段自动补齐 BNB；外部或异常状态进入时受控阻止询价，不得抛出渲染异常 |
| `REQUOTE_BELOW_MIN_OUT` | 交易内重报价低于用户保护值 | 提示价格变化，重新报价 |
| `MAX_AMOUNT_IN_EXCEEDED` | exact output 所需输入超过用户上限 | 重新 quote 或提高 maxAmountIn |
| `REQUESTED_AMOUNT_OUT_NOT_MET` | exact output 实际收到不足 | 重新 quote |
| `TAX_TOO_HIGH` | token 税费超过安全配置 | 阻止交易，提示 token 税费过高 |
| `EXPIRED` | deadline 已过 | 重新发起交易 |
| `UNSUPPORTED_EXACT_OUTPUT_PROTOCOL` | 某些 V4/Infinity 路由不支持 exact output | 建议用户切回 exact input |

开发环境捕获到合约返回 `TOKEN_TO_TOKEN_NOT_ALLOWED` 时，统一通过 `logDevEvent('quote', 'routefi:TOKEN_TO_TOKEN_NOT_ALLOWED', payload, 'error')` 输出红色 error 日志。payload 保留 chainId、quoteSide、tokenIn、tokenOut、requestKey、完整 message 和原始 Error 对象，方便展开查看 viem/Multicall 回滚细节；该调用受编译期 `__DEV_EVENT_LOG__` 保护，生产构建必须由 `check:prod-logs` 确认已剔除。

普通兑换的询价预估未返回前，若另一侧预估值为空或 0，主交易按钮应禁用并显示“正在寻找最优交易路径”；若已有非 0 本地估算值，则保留正常提交流程，等待链上 quote 刷新后再更新最终可执行报价。询价错误会阻断交易时，前端应把短错误文案展示到禁用的主交易按钮上，例如“暂无可用流动性。”；按钮下方 `ErrorBanner` 不再重复展示同一条询价错误。提交阶段错误、钱包拒签、授权失败和链上 revert 仍保留在按钮下方错误区域或全局交易提示中。
