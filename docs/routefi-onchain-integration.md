# RouteFi Onchain 接入规范

更新时间：2026-08-14

本文描述 BSC、Base、Ethereum、Arbitrum One、PGP、X Layer 与 Robinhood 七条已接入 EVM 链的普通 Swap 有效实现，以及各链 Handler 的安全边界；Robinhood 的当前发布状态单独以 [`project-status.md`](project-status.md) 为准。旧 Java API、Fast Swap、迁移过程和单次链上排查快照不再保留；历史实现请查 Git。路线协议与池字段见 [`routefi-protocol-pool-display.md`](routefi-protocol-pool-display.md)。

## 当前边界

| 项目 | 当前实现 |
| --- | --- |
| 询价 | 前端直连 `QuoteEngine`；`quoteBestExactInput/Output` 发现 Route，`quoteRouteExactInput/Output` 按固定 Route 更新数量 |
| 交易 | 用户钱包直接调用 `SwapExecutor`；Handler 不接收用户交易，但 fresh `trusted-exact` 方向税率可生成下述 Exact Output 兼容执行快照 |
| 授权 | ERC-20 向 `SwapExecutor` 授权；新用户默认无限授权，已有用户保留既有设置，可在设置中切换精准授权 |
| 测税与价格 | BSC Handler 提供池类型、科学计数展示价格与分级测税；Base/Ethereum/Arbitrum/PGP/X Layer/Robinhood Handler 提供链级锚定科学计数展示价格与 routed tax，Robinhood 额外允许受限 V4 independent-route；价格永远只展示，只有 fresh `trusted-exact` 方向税率可参与 Exact Output 兼容快照 |
| 可用网络 | 仓库 RouteFi 配置并启用 BSC Mainnet、Base Mainnet、Ethereum Mainnet、Arbitrum One、PGP、X Layer 与 Robinhood |
| Native Wrap | `native <-> wrappedNative` 直接调用 WETH9 `deposit/withdraw`，不进入 RouteFi |
| 后端 | 不依赖自建报价、签名或 token list 后端 |

旧 `/v1/quote`、`/v1/swap-preview`、`/v1/signed-quote`、`/v1/signed-multihop-quote` 与链上重新选路提交均已废弃，不得恢复。

## 链级配置

配置事实源是 `src/ecosystems/evm/domains/routefi/onchain/config.ts` 和 Handler 配置；地址变更时必须先修改代码、ABI/缓存版本和测试，再同步本文。

| 网络 | Chain ID | QuoteEngine | SwapExecutor / ApprovalSpender | Handler |
| --- | ---: | --- | --- | --- |
| BSC Mainnet | `56` | `0x2c4d3753396133b928115d3f77E5E616bCB93eAa` | `0x5676367988904FDc749ADC994686Bbb1DB2e2184` | `0x1f9E015D95F8FE0162bB2e3eC722CA569CA21309` |
| Base Mainnet | `8453` | `0xfE9A402B9684f0B1899CCc47C9A064B2D09CefD1` | `0xF497cD44341ECeb9127d5B63cf0823e34A7724F0` | `0x74e2E2B6e9213031Ee5f47aBB2c0828Eb3597042` |
| Ethereum Mainnet | `1` | `0x8d0E9B200739D102EdDfcBA77cb1d702ed8D1032` | `0xE017950655792c18DA965De44394BB19eDa3d309` | `0xE1710aFa506B405F99A8c6800087a63aab00148D` |
| Arbitrum One | `42161` | `0xdC7c03c7B00441564b47C59e1d2381e7f3E9B417` | `0xa8215C372E9647834F6Ef22C33D5F58BBf97bC59` | `0x44A47a0e5Ddc5CDCBaC4Dbdd3259C3381D4E76f3` |
| PGP | `860621` | `0x297322d895026FAEf94f3C0d2581685cBA470a8A` | `0x4e5F22A5f904DA446113D6F489169fc488F523D4` | `0x44A47a0e5Ddc5CDCBaC4Dbdd3259C3381D4E76f3` |
| X Layer | `196` | `0x0Cbc299fa9Df8A955119484dDCcDaA8139662A59` | `0xA9924b503955c82e665415c03Fd8BE4D0B4efB37` | `0xd8E86f547dfD20328536F80db59aAE73D800037E` |
| Robinhood | `4663` | `0xB283e38BD52551e9875ECFa29C6DfBA9c2E9a433` | `0x3a8f6D20505b8E6fA57b30270eBd6dBD0764E46f` | `0x75F3b572816b0f3519E8f10243a3eF2c4d2D39d1` |

新授权和交易只使用当前链 Profile 的 SwapExecutor。授权管理额外保留 BSC 实际发布过的旧
`0x7DFF5d775C1cAf95797F465fc09E1982F87a59e9`、
`0x9120704eC1BB8c4A003a6C4ff2F5121A185a62cc`、
`0xCdC4ed21b5C3E9E9524C886501fA323EA1726eD6`、
`0xFfb3342C7f9d652ba94dC3828dAe522A36833Be7`，以及本次迁移前的 Base
`0x351D9bD045917cF41DC9BEbb14fdB0cE9b76e4c3`、Ethereum
`0xA0307F12D66F114465fFAE0De33041E22587812B`、Arbitrum
`0x4fF8077C12DAF666555C5f7d0a2f2BbC13F88a36`、PGP
`0xa08a53d67AD7e5Ede12EE0De8c583D567dF4779e`、X Layer
`0xADf8b491D43E0Fce4596927427c51d263D4B61cb`。当前与旧地址统一显示为
“MuskSwap交易路由”；旧地址只用于发现并撤销迁移前留下的 allowance，不得进入新报价、
授权或交易构造。未实际发布的 BSC 候选 SwapExecutor
`0xccb3bf1076c8CFe575D94D2AfA923fd0AB862396` 不进入授权管理扫描范围。

七条 EVM 链的 Native sentinel 均为 `0x0000000000000000000000000000000000000000`，RouteFi 配置滑点为 `100` bps。交易 deadline 统一复用 `EVM_SWAP_TRANSACTION_POLICY`，当前默认值为 `1200` 秒（20 分钟），不复用链级询价 freshness。各链的 fee 配置与 route/quote cache 按 Chain ID 隔离；BSC SwapExecutor 迁移已把 `feeConfigVersion` 从 `8` 提升到 `9`，本次 Cheese Handler 切换再把 Handler schema 从 `bsc-handler-v4-scientific-price` 提升到 `bsc-handler-v5-cheese`，避免复用旧地址的价格或测税缓存。Base、Ethereum、Arbitrum、PGP、X Layer 的最近一次合约迁移均已把各自 `feeConfigVersion` 从 `1` 提升到 `2`，并把 Handler 价格缓存身份绑定当前 QuoteEngine。

当前 BSC QuoteEngine 与 SwapExecutor 均为用户提供地址。2026-08-13 已在 BNB Chain 官方
公共 RPC 与独立 PublicNode 上复核新 SwapExecutor：两端 runtime 完全一致，为 `22647`
bytes；runtime hash 为
`0xfbcc4c9b7b9915b2d767f81cb23aa57d5243b20b3f501f3d9971883d6f1b5b47`，固定路线 Exact
Input/Output selector 均存在，EIP-1967 implementation/admin/beacon 三槽均为零。QuoteEngine
保持不变。Handler 现价、测税与固定 Route 验证均通过；Cheese Handler
`0x1f9E015D95F8FE0162bB2e3eC722CA569CA21309` 已于 2026-08-14 部署、固定充值
`0.001 BNB` 并通过 funded 测税验收，现已与 `bsc-handler-v5-cheese` 缓存身份原子写入当前
Profile。旧地址只保留在已完成迁移记录和受门禁保护的防重放工具中，其 `0.001 BNB` 已提取并由
双 RPC 回读为零。

当前 Base 与 Ethereum，以及最近一次 Arbitrum、PGP 与 X Layer 迁移使用的 RouteFi 地址均由用户提供并由用户确认；依照迁移要求，仓库未对这些新地址执行链上复核，并沿用既有 ABI。X Layer 的历史固定区块证据仅对应此前部署和既有 Adapter，不作为当前 QuoteEngine/SwapExecutor 的验证结论。其官方 Uniswap V3
Swap venue 使用 Adapter `0x9e097dCE445dA9F267993789252Df48cfBffADc6`。Factory、SwapRouter02、
QuoterV2 与 NonfungiblePositionManager 以
[Uniswap 官方 X Layer 部署表](https://developers.uniswap.org/docs/protocols/v3/deployments/v3-xlayer-deployments)
为准；前端交易授权仍只授予 SwapExecutor，不能改为 Adapter、Router 或
PositionManager。流动性管理中的 ERC-20 授权则按现有 V3 流程仅授予
NonfungiblePositionManager。

`defaultSlippageBps` 是 RouteFi 合约配置基线；用户交易的实际滑点仍由自动/手动滑点状态决定，不应把两者混为同一个 UI 默认值。

生产 RPC 只维护在 `src/ecosystems/evm/config/rpc-nodes.json`；内部节点写入 gitignored 的 `rpc-nodes.internal.local.json`。钱包交易始终走用户钱包 provider。

## 代币与 FeeMode

- common token 唯一来源为 `src/ecosystems/evm/domains/tokens/common-tokens.ts`：BSC 为 BNB/WBNB/ETH/USDT/USDC/USD1/FIST，Base 为 ETH/WETH/USDC/EURC，Ethereum 为 ETH/WETH/USDC/USDT/DAI，Arbitrum 为 ETH/WETH/USDC/USD₮0/DAI，PGP 为 PGA/WPGA/FIST/BTCD，X Layer 为 OKB/WOKB/USDT/USD₮0，Robinhood 为 ETH/WETH/USDG。X Layer 默认币对为 OKB/USDT；USDC 与 WETH 不再作为该链 common token。
- 普通 RouteFi 交易至少一侧必须是当前链 common token。异常缓存按链回退 BNB/USDT 或 ETH/USDC；选币时若两侧均非常用，保留新选择并把另一侧重置为当前链原生币。
- BNB、Base ETH、Ethereum ETH、Arbitrum ETH、Robinhood ETH、PGA 与 OKB 在 quote/swap 参数中使用零地址 sentinel。
- `FROM_INPUT=0`：base -> token、base -> base，以及 Handler 买入测税。
- `FROM_OUTPUT=1`：token -> base，以及 Handler 卖出测税。
- `FROM_OUTPUT_CONVERT=2` 当前不支持。

至少一侧为非常用代币时，输入框中的 RouteFi 预估值按方向应用 0.8% UI-only 偏移；该值不能生成 executable key、授权金额、保护金额、最小接收公式的输入或 calldata。税币 Exact Output 兼容模式的固定支付额是实际执行金额，不属于预估值，输入框与详情均展示原始固定值，不应用该偏移。

## 询价与路径刷新

1. 首屏币对恢复、切币、换向或上下文变化后，后台调用一次方向匹配的 `quoteBest*` 发现 Route。
2. 用户有效金额稳定 100ms 后再次执行 `quoteBest*`，随后以 30 秒为周期刷新 Route；页面隐藏或交易构造/发送期间暂停。
3. 已有 Route 时，金额变化和按 `max(1_000, floor(expectedBlockTimeMs / 0.3))`（单位 ms）计算的活跃刷新（BSC 1500ms、Base 6666ms、Ethereum 40000ms、Arbitrum 1000ms、PGP 10000ms、X Layer 3333ms、Robinhood 1000ms）调用 `quoteRoute*`，不等待后台路径发现。
4. Seed 与用户金额分 lane 调度；用户请求可抢占 Seed，迟到 Seed、旧金额和旧上下文不得写 Route、显示报价或 executable snapshot。
5. Exact Input 与 Exact Output 的 Route、缓存和请求上下文完全隔离。
6. 运输层失败可保留旧 Route；确定性 `NO_ROUTE`、route hash/legs 校验失败才使其失效。

含可信正税率的 Exact Output 仍以用户输入的下方接收数量作为 quote-side 身份，但 QuoteEngine 的目标数量会按 `ceil(requested × 10000 / (10000 - taxBps))` 向上补税；该兼容请求的 `slippageBps` 只携带市场波动部分，税率由独立 `exactOutTaxBps` 身份字段携带。税率、市场滑点和用户原始接收数量都写入 quote/Route/executable key；税率变化后旧快照不可提交。该规则位于共享 RouteFi EVM runtime，七条已接入 EVM 链不得逐链分叉。

Route、未偏移 baseline 和 display-only QuoteRate 保存在 `w.swapCache.v1`。缓存或本地估算只能改善显示速度，不能直接提交。

RouteFi quote 与 Handler price 是普通合批的例外：两者使用独立 direct `eth_call`、`batch:false` 和独立 in-flight；不得合并进 Multicall3 或 JSON-RPC Batch。

### 链级锚定价格

Base/Ethereum/Arbitrum/X Layer/Robinhood internal-anchor Handler，以及采用 BTCD 固定 1 USD 信任锚的 PGP stable-anchor Handler，均把现价覆盖与用户当前交易 Route 解耦：

1. 七条链前端统一调用科学计数现价 V2。Base/Ethereum/Arbitrum/PGP/X Layer/Robinhood 使用 `getTokenPricesV2(address quoteEngine, address[] tokens)`；BSC 保留带 `PriceRequest[]` 的链级输入结构，但同样调用 `getTokenPricesV2(RouteFiContracts, PriceRequest[])`。QuoteEngine 地址均来自当前链 RouteFi Profile；Handler runtime 不保存 QuoteEngine、SwapExecutor 或其他 RouteFi 地址。
2. Solidity 方法因 QuoteEngine 不能在 STATICCALL 上下文工作而声明为 nonpayable，但前端只能通过 direct `eth_call` 调用，不能发送交易。
3. Base/Ethereum/Arbitrum/Robinhood 以 ETH/WETH、X Layer 以 OKB/WOKB 作为 Oracle 锚；PGP 以 BTCD 固定 1 USD 作为显式信任锚。其他 token 通过独立 RouteFi Route 估值。
4. 完整 Route 的 V2/V3 pool spot 可读时返回 `POOL_SPOT`；V4、Infinity、Custom Router、Native Bridge 或池读取失败但 Quote 正常时，按探测输入/输出返回 `QUOTE_ESTIMATE`。
5. `QUOTE_ESTIMATE` 可能包含费用和小额价格冲击，仅用于近似展示；`POOL_SPOT` 与 `QUOTE_ESTIMATE` 均不得参与交易 Route、`minOut`、授权、提交、借贷或清算。
6. Quote/spot 偏差只作为 `POOL_SPOT` 的诊断数据，不再因为超过固定阈值而把正价格改为不可用。
7. QuoteEngine/SwapExecutor 仍由调用方传入测税方法的 `RouteFiContracts`；价格与测税都不在 Handler 内维护 RouteFi 地址。

七条链的当前 Handler Profile 均以 `priceFormat = usd-scientific-v2` 解码 `mantissa × 10^exponent10`，避免小于 `1e-18 USD` 的正价格被旧 X18 ABI 截断为零。非 BSC 价格调用只传当前链 QuoteEngine；BSC 额外沿用既有 pool kind 与 `RouteFiContracts` 输入，但所有链都不传用户交易 Route、方向或金额。涉及测税的 `simulateTokenTaxesWithRoutes` 仍由调用方传入完整 `RouteFiContracts`。旧地址与旧 X18 ABI 只保留在迁移快照中；地址、价格 ABI、schema/cache key 和调用参数必须保持原子一致。

## Exact Input / Exact Output

Exact Input：

1. 通过 `quoteBestExactInput` 或已有 Route 的 `quoteRouteExactInput` 得到成功 quote。
2. 设 quote 原始 `amountOut=Q`、当前有效 UI 滑点为 `S` bps，交易详情和普通 RouteFi 最终保护值统一由前端计算 `floor(Q × (10000 - S) / 10000)`；计算使用 `bigint` 并向下取整。QuoteEngine 返回的 `quote.amountOutMin` 只保留在 raw quote 中供诊断，不能进入 Exact Input 详情或 calldata。
3. 若固定 Route 含 `FST_SWAP`，只在最终 calldata 使用 `S + 1000 BPS` 重算保护值；交易详情仍显示第 2 项共享结果。该缓冲不与 V2 的 100 BPS 叠加。
4. ERC-20 在没有历史偏好时默认关闭精准授权，仅 allowance 不足时授权 `uint256.max`；已有用户保留既有设置。开启精准授权后，`required <= allowance <= required + floor(required / 10)` 时复用，区间外向 `SwapExecutor` 覆盖 required。
5. 使用同一固定 Route 调用 `swapExactInputWithRoute`；原生币输入时 `value=amountIn`。

### BSC 账户实际到账自动滑点

仅在 BSC（56）RouteFi Exact Input 且用户开启自动滑点时，报价准备阶段会复用当前 executable
quote 和 allowance snapshot，在现有 Swap refresh lane 中动态加载账户模拟：以当前连接账户为
`from`，复用正式 `swapExactInputWithRoute` calldata、SwapExecutor、Route、金额、fee mode、
recipient 和原生币 value，只把诊断性 `userMinOut` 设为 `1`，并通过公共 RPC 执行一次
`batch:false` 的 `eth_call`。该调用显式限制为 `12,000,000` gas，不持有钱包发送能力，也不应
弹出签名。

设固定 Route 原始报价为 `Q`、模拟返回实际到账为 `A`：动态扣除使用
`ceil(max(0,Q-A)×10000/Q)`，再加 100 bps 市场缓冲，得到本次账户模拟自动滑点。模拟模块只
返回 bps；详情与 FinalQuote 继续调用共享 Exact Input 最小接收公式，FST Route 的执行专用
1000 bps 仍只由 `resolveRouteFiSubmissionBounds()` 应用一次。报价与 Route key 使用模拟前的
seed slippage，账户结果只重建 FinalQuote，禁止形成滑点反馈重报价。

结果只保存在内存，并绑定 chain、account、SwapExecutor、token、amount、fee mode、routeHash、
recipient、seed quote、配置版本、allowance context/revision 与 `Q`。有效期为
`clamp(2×expectedBlockTime,15s,30s)`；相同交易上下文到期后继续使用 last-known-good 滑点，
后台静默重验，不把 CTA 切换为模拟 loading；固定 Route 仅 `Q` 更新时允许沿用缓存 bps，但提交
仍以当前报价重建 FinalQuote。用户主动提交不等待最新模拟快照。重验暂时不可用时继续保留该
缓存，不回滚到 Handler；只有从未成功模拟过的上下文才按既有自动滑点、已保存手动值依次
降级。账户、金额、Route、recipient 或 allowance revision 等执行上下文变化必须立即
丢弃旧值并重试，旧响应不能提交；新的 `A=0` 或所需自动滑点超过 80% 的 `blocked` 结果也必须
立即覆盖缓存并阻止本次交易。交易详情只显示最终有效滑点和最小接收，不展示自动滑点来源或
账户动态扣除。额度不足时先走现有分步
授权、等待 receipt 并复查 allowance，之后才模拟；此交易不使用 `[approve, swap]` 原子批次，
但不更改 Gas Saving 偏好。

2026-08-14 本地真实网页基线：样本
`0xd9D3dAd2EfeD7eE99F1363FAC549f5E476F19A5a` 卖出到 USDT，当前连接钱包输入 `1`/`100`
内部计算均得到 `11.08%` 动态扣除与 `12.08%` 有效自动滑点（同期旧自动值 `7.97%`）。界面只
显示最终 `12.08%（自动）`；只读模拟未弹签名、未发送交易。freshness 重验以及固定 Route 仅
`Q` 刷新期间保留兼容执行上下文的 last-known-good bps、展示和普通 CTA，提交按当前 quote
重建 FinalQuote 且不等待新快照。

同日静默刷新改动回归时，当前链上结果为 `12.49%（自动）`；连续 18 秒、每 500ms 共 36 次
采样均保持既有“滑点较高，继续交易”CTA，未显示模拟 loading，详情没有来源或动态扣除项，
项目自身 console error 为零。该动态数值会随账户与链上状态变化，验收重点是兼容执行上下文
的展示和 CTA 在后台重验期间保持稳定。

本次缓存提交修正后，同一页面输入 `1` 的新结果在 `12.55%`、`12.53%` 间随成功重验正常更新；
连续 37 秒共 74 次采样未出现 Handler `7.97%` 回退，交易按钮始终 enabled 且保持高滑点 CTA，
没有模拟 loading、详情诊断项或项目自身 console error。浏览器回归未点击交易按钮、未拉起钱包。

用户于 2026-08-15 确认生产构建、recipient 与自动开关、授权后重验、真实小额交易和发布验收
全部完成。仓库只保留当前行为结论，不保存测试账户、签名或临时交易载荷。

Exact Output：

- 使用方向匹配的 `quoteBestExactOutput/quoteRouteExactOutput`。
- 零税或没有 fresh `trusted-exact` 正税率时保留原生 `swapExactOutputWithRoute`；授权和原生币 `value` 使用 quote 的 `maxAmountIn`。
- 有 fresh `trusted-exact` 正税率时，先对用户原始接收量向上补税并取得同一固定 Route 的 `maxAmountIn`，再把该金额冻结为 Exact Input 的 `amountIn/value/required allowance`，调用 `swapExactInputWithRoute`；用户原始接收量直接作为硬 `amountOutMin`，不得再按税率或 UI 偏移下调。
- 兼容模式的交易详情显示“固定支付数量”，而不是“最大支付数量”；用户交互和 quote side 仍是 Exact Output。
- 自动滑点只把固定额外 `100 bps` 作为市场波动缓冲，Handler 税率由 gross-up 单独补偿，不能在 `maxAmountIn` 中重复计算；手动模式把用户手动滑点作为市场缓冲。
- 不支持 Exact Output 的 Infinity/V4 Route 应提示切回 Exact Input，不得伪造结果。

## 提交门禁

- 首次提交必须有与 chain、币对、方向、主动金额、滑点、fee 配置以及 Exact Output 兼容税率/市场滑点一致的 executable snapshot。软刷新边界取链级活跃报价周期的 2 倍，硬过期边界取同一周期的 8 倍（BSC 3000/12000ms、Base 13332/53328ms）；软边界只触发后台刷新，不禁用按钮，运输层刷新失败且未到硬边界时继续使用当前同上下文 snapshot，硬过期后才失效。周期报价的可刷新资格只绑定有效金额、当前 quote key、轮询上下文和提交暂停状态，不得反向依赖 `isPreviewFresh`；边界到期重渲染不得卸载调度器或中止唯一在途报价后永久停止刷新。
- 点击按钮同步进入 loading；选币或导入代币刚清空旧 `quoteResult` 时按当前 Swap mode 识别 RouteFi，并由同一次点击等待匹配的 executable snapshot 后继续；current quote、executable snapshot 和 quote result 必须再次匹配当前 key。
- 输入余额、allowance snapshot、钱包批量能力和 Gas Price 在后台提前准备；已有展示估算时，按钮可先接收提交意图并在同一 session 等待既有余额、capability 和 Gas 读取。按钮事件只消费 ready 且与当前 chain/account/token/spender/revision/mode/required 匹配的 allowance snapshot，不在点击路径新增 allowance RPC；快照 stale/unknown 时交易 CTA 保持禁用并触发后台刷新。精准授权或有限额度随 Handler 当前价共享 scheduler tick、在独立周期 lane 中安静核对，`uint256.max` 无限额度跳过周期读取；额度未变化只更新时间，不触发 quote 或 Handler 额外执行，receipt 终态、撤销授权、Gas Saving 切换和页面恢复才显式刷新。Gas Saving 关闭时，单按钮/授权布局统一由 `resolveSwapCtaModel()` 决定：仅在其他表单硬门禁通过且计划确实需要授权时显示授权布局；需要 reset 时为上二下一的三按钮布局，否则授权与交易左右并排。同一 chain/account/pair/side/amount/mode/spender 上下文的 allowance 短暂刷新保留已确认的 required plan 并禁用为检查态，不得闪退到单交易按钮或把交易按钮文案改成授权；上下文变化立即丢弃旧计划。allowance 满足后布局收敛回单交易按钮。普通路径只发送当前 `resetApproval`、`approve` 或 `swap` intent 对应的一笔交易，授权 receipt 后真实复查且不自动发起 Swap；其余依赖同样不得在点击阶段重复读取。
- 账户实际到账 protection snapshot 只保护 Swap calldata。精准“更新授权”和普通授权/重置授权在 token、spender、required amount、allowance revision 与 executable quote 已匹配时，不等待 `accountProtectionIdentity`，必须直接进入授权预估与钱包请求；同一 snapshot 不可用时 Swap 仍保持刷新门禁。不得把独立授权误判为 Swap 后清空 FinalQuote、短暂转圈再无交易结束。
- 非批量路径只执行携带冻结 gasPrice 的 `eth_estimateGas`，成功后以 120% gasLimit 请求钱包发送。GasCap、超时、限流和网络错误可使用公共 RPC fallback；钱包节点只返回无 reason 且无 revert data 的空回滚时，也允许通过公共 RPC 只读重验以恢复具体错误；`execution reverted: execution reverted`、`execution reverted: revert` 与同类 VM 通用包装不算明确 reason。带明确 reason 或非空 revert data 的确定性合约 revert 不换节点。Quote reason、Gas 预估和提交 revert 统一由 `routefi/onchain/contract-error.ts` 解析：支持 ASCII/keccak bytes32 reason、`ONCHAIN_V2_PAIR/SR02_V3/ALGEBRA/UNIV4/UNIV3/INF/V2/V3` adapter 前缀、Solidity `Error(string)`/`Panic(uint256)`、RouteFi 与代币 custom error、ERC-6093/SafeERC20，以及钱包常见 `data.originalError` / `rpcError` / `innerError` 嵌套；并输出当前语言消息及恢复动作。RouteFi Swap 的 Gas 预估若解析为 `action=refresh_quote`，当前提交会话必须失效旧 FinalQuote/executable、等待同上下文新报价及其账户 protection/readiness、重建 calldata 并最多自动重试一次；第二次失败展示新错误，不得循环。只有 Gas precheck 的顶层失败包装可进入该恢复，钱包发送阶段的模糊 RPC 错误不得自动重试，避免重复签名或广播。余额、授权、代币限制、用户拒签和 `do_not_retry` 错误不进入该恢复。RouteFi 自定义错误 ABI 以 [`RouteFiContractErrors.json`](RouteFiContractErrors.json) 的 23 项清单为基准，生产解码器保留既有兼容错误，单测必须逐项编码后验证 code、action 和 selector；keccak bytes32 映射必须由原始 reason 字符串计算验证，禁止手抄散列值。无法识别 ABI 时至少展示 custom error selector，带参数的错误不得在用户文案中泄露 token 地址或 calldata；空 revert、GasCap、out-of-gas、Gas Price、限流、超时、网络、节点状态和非法参数再由 RPC 层分别提示，不再统一降级成“Gas 预估失败，请重试”。合约说明中的额外 `simulateContract` 不进入当前点击快路径，最终 `eth_estimateGas` 仍是唯一可执行校验。
- Gas Saving 开启、需要改写 allowance 且 EIP-5792 atomic capability ready 时，通常直接提交 `[approve(0)?, approve(required|max)?, swap]`；BSC 账户实际到账模拟需要看到已生效 allowance，因此当前交易必须改走既有分步授权，receipt 与 allowance 复查后再模拟，不改变持久化偏好。没有授权步骤时继续走普通单笔 Swap，批量 gas 由钱包管理。
- approve/batch tracking 按 chainId + wallet 恢复；独立授权 pending 还按 token/spender/step 隔离，最多保留 20 条且 24 小时过期。只有拿到 hash 后才持久化，只有明确 receipt/status 终态才能标记成功或失败并复查真实 allowance。
- RouteFi 独立授权的当前提交和 pending 恢复在 receipt 成功后，必须与 standard/内盘共同调用 `refreshPostApprovalAllowance()`：优先通过选中钱包 Provider 读取授权后的 allowance，钱包拒绝或不支持只读 `eth_call` 时才回退公共 RPC。精准授权从过量额度覆盖到 required 时不得消费公共节点滞后的旧额度，否则会把已成功授权再次判为 `exceeds-precision-range`。该共享入口不改变 RouteFi 的 `preparePostApprovalRouteFiSubmit()`、quote 阶段锁存或 15 秒新等待窗口。
- 币对、账户或 quote key 变化时，旧 calldata 不得发送。
- “接收地址”模式的自定义 recipient 不参与询价或 Route 缓存；只在 FinalQuote/calldata、readiness 与提交上下文中使用。输入变化会递增请求身份并清除旧 FinalQuote，防止 A→B→A 的迟到结果回写。地址使用 viem checksum 规范化、禁止零地址；sender/from、allowance owner 与输入资产仍为连接钱包，exact input/output、授权后重建、普通发送和 EIP-5792 swap call 必须使用同一捕获 recipient。

原生币 `MAX` 必须按当前 Gas Price 预留 Gas。当前模式级初始 GasLimit：RouteFi `2,500,000`、内盘 `600,000`、native-wrap `120,000`；成功预估后仅在当前会话按 route profile 使用实际发送 GasLimit + 10% headroom，最终 `eth_estimateGas` 仍是唯一可执行校验。

## Handler 税率与自动滑点

Handler 能力按链拆分，配置入口为 `handler-config.ts`。GoPlus/Honeypot 风险展示、RouteFi 全协议报价与原生执行均不得被 Handler 失败阻断；第三方、bootstrap、display-only、stale、unavailable 或当前方向不完整的结果只能用于既有展示/滑点候补，禁止进入 Exact Output 兼容交易构造。整体 `status=failed` 但当前方向所需 BUY/SELL 阶段已完成时，可仅消费这些 fresh `trusted-exact` 方向证据；无关阶段失败不得抹除已完成测量。

- 纯 V2/V3 Route 使用严格反向逐腿配对，并在链上验证 route hash 后调用 paired-route 测税。
- BSC 的 Infinity/Uniswap V4 与 Robinhood 的 Uniswap V4 不伪造反向 adapterData，使用受链级协议白名单约束的 Handler independent-route 测税。
- Custom Router、Native Bridge、未知协议或不支持的 route shape 不借 independent-route 掩盖错误。
- evidence 独立保存在 `w.handlerTaxCache.v1`：完整成功或至少含一个有效阶段测量的部分结果均保留 1 小时 trusted、6 小时 bootstrap、30 天 display-only；没有任何有效阶段测量的失败只做 15 秒内存负缓存。观测税率按 bps 向上取整，避免代币整数截断低估执行保护。
- BSC RouteFi Exact Input 自动模式优先级为：账户实际到账模拟 > 既有自动计算 > 已保存手动值。这里的既有自动计算仍按当前方向 Handler fresh 实测 > GoPlus/Honeypot 有效方向最高值；第三方来源先分别规范化为 bps，买卖方向独立取最高有效值。账户模拟成功后不得重复叠加这些税率。其他链、Exact Output 和模拟不适用场景继续使用既有优先级。超过 10% 只切换 warning 样式，不额外阻止提交；账户模拟结果超过共享 80% 上限则硬阻止。
- 提交时可等待 selection 已启动的同一测税 Promise；无可用测税结果时沿用当前第三方/手动候补，不能重复测税或用“税率尚未确认”永久阻断。

Base/Ethereum/Arbitrum/PGP/X Layer 测税采用更窄的能力边界：只接受 V2/V3 单池 leg 的逐腿同池直接反转买卖 Route，不提供 `simulateTokenTaxes` independent-route 入口；其他 route family 统一不可用并沿用现有第三方/手动候补。固定预充值样本为 Base/Ethereum/Arbitrum `0.0001 ETH`、PGP `10 PGA`、X Layer `0.001 OKB`。锚定价格不绑定用户交易 routeHash，而以 chain、token、Handler schema 和 QuoteEngine identity 隔离缓存；这五条链均不调用 `detectTokenPoolTypes`。

Robinhood 的 V2/V3 路线继续使用 paired-route；只有 Route 含 `protocolType = 4` 时允许 V4 independent-route，不为 Infinity、Custom Router、Native Bridge、未知协议或不支持的 route shape 放宽。测税样本固定为 `0.0001 ETH`，关闭 pool detection；V4 pool state 不可读但 QuoteEngine 报价有效时，展示价格可回退 `QUOTE_ESTIMATE`，失败不得阻断用户 RouteFi 交易。

Base 测税准备阶段的 buy Route、反向 `hashRoute` 和 sell `quoteRouteExactInput` 必须全部传入 `createRouteFiQuoteRpcClient()`。这些调用不能落回通用 aggregate public client，否则首节点的空 revert 会被 viem 作为调用失败提前结束，后面的可用 Base 官方节点不会被消费。2026-07-23 已用 `0x0C5142BC58f9A61AB8C3D2085DD2F4e550c5cE0B` 与 `0x2e1d332893Dc16124194E598a29866D2d5e8786b` 完成真实只读 Route 与 Handler 三阶段测税复核。

## RPC 故障切换

RouteFi direct quote 按当前健康顺序逐节点尝试：

- 空 revert、GasCap/out-of-gas、超时、429/5xx、网络或空响应可切换节点；
- 有 revert data 的确定性合约错误和成功解码的 `quote.ok=false` 不切换；
- 备用节点成功后必须消费当前 payload 并更新 preview/executable，而不只是写 Route 缓存；
- 点击交易后的可恢复 RPC 失败必须清除旧 executable、保持 current quote key 并主动触发同上下文刷新；成功刷新同时清空旧错误，不能要求用户修改金额；
- 非空 direct quote 的真实耗时按 endpoint 保留最近 5 次成功样本，中位数驱动 Footer；不持久化、不影响通用排名、不新增探测。

BSC Handler 嵌套 QuoteEngine 返回零价时，价格候补使用 BNB/USD 锚点与约 10 美元 direct RouteFi quote；其余六条链由 Handler 按各自锚定策略独立寻路，可读的适用池状态返回 `POOL_SPOT`，其他 RouteFi 协议或池读取失败但 Quote 成功时返回 `QUOTE_ESTIMATE`。所有路径都只恢复 USD 展示，不改变用户交易 Route，也不覆盖 Footer quote 延迟。

## 展示与错误

- 有效金额后固定展示价格、滑点、税率、方向限额和兑换路径；请求中原位 loading，请求结束无值显示 `--`。
- 独立“DEX 类型”行已移除；主界面只显示路径箭头图标，完整协议名保留在 `title` / `aria-label`。
- `NO_ROUTE` 显示暂无可用流动性；QuoteEngine 因当前交易对仅存在未支持的 venue 而在所有 RPC 上稳定空回滚时，前端显示“当前交易对暂无可用交易路径”，不得向用户暴露 RouteFi、`Multicall3 item reverted` 等内部术语或读取实现；`QUOTE_FAILED` 允许重试；不得展示假报价。
- `TOKEN_TO_TOKEN_NOT_ALLOWED` 应由选币规则提前修复，异常状态受控阻止询价，不在 render 抛错。
- `INSUFFICIENT_OUTPUT` 提示实际到账低于保护值，并建议用户适当提高滑点或重新报价；`REQUOTE_BELOW_MIN_OUT` 提示价格变化并重新报价。前端不得静默提高滑点或自动重新提交交易。
- Infinity/V4 不支持 Exact Output 时提示用户切换方向模式。
- 询价错误已占用禁用按钮文案时，不在下方重复展示同一错误；钱包拒签、授权失败和提交 revert 仍进入错误区或全局通知。
- 合约业务码不得直接展示给用户。统一解析结果包含 `code/message/action/rawReason/selector`，UI 只展示国际化 `message`；`rawReason` 和 selector 仅用于脱敏诊断。合约文档中的 `PROVEN_BELOW_FLOOR` 只按通用重新报价提示展示，不暴露内部探测结论。

## 验证入口

| 场景 | 命令或结论 |
| --- | --- |
| 指定 token 路线 | `node scripts/verify-routefi-token-routes.mjs` |
| Handler 价格 | `pnpm run validate:handler-price` |
| Handler 税率与反向路线 | `pnpm run validate:handler-tax` |
| Base Handler 价格与安全 | `pnpm run validate:handler:base` |
| Ethereum Handler 价格与安全 | `pnpm run validate:handler:ethereum` |
| Arbitrum Handler 价格与安全 | `pnpm run validate:handler:arbitrum` |
| PGP Handler 价格与安全 | `pnpm run validate:handler:pgp` |
| X Layer Handler 价格与安全 | `pnpm run validate:handler:xlayer` |
| 自动化回归 | `pnpm run check` |
| BSC 真实钱包交易 | 用户已于 2026-07-22 确认完成小额真实交易闭环人工验收；仓库不保存账户和交易临时快照 |
| 七链 Handler V2 门禁 | 七链科学计数 V2 部署、充值、前端切换和旧 Handler 主币提取均已完成；BSC 于 2026-08-14 再切换到 Cheese Handler，紧邻上一版 `0x0BD9D995703c0a28C355435Fe8daBbC6603b79E8` 的 `0.001 BNB` 已于 2026-08-15 通过交易 `0x24650d74a85390e524e34566e9f402c157da247d35db8833ccae83c53fcf1536` 提取并回读为零 |
| 其余生产 EVM 链人工验收 | 用户已于 2026-08-04 确认 Base、Ethereum、Arbitrum One、PGP 与 X Layer 的现有真实钱包、授权、Swap、Gas、RPC 回退和跨链隔离清单全部通过 |

验证脚本输出、单个 token 可交易性、价格、税率和池状态都具有时效性，不写回长期文档。
