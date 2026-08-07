# Robinhood 主网开发实施方案

更新时间：2026-08-07

状态：执行中，已完成 RPC、基础链上候选、Handler 候选、部署后双 RPC 指纹验收、前端
Registry/Profile、Exact Input/Output、V2/V3 Liquidity、Token List/Ranking 缺失回退、
自动化和本地 Chrome 只读验收。QuoteEngine 已注册 V4 PoolKey；LEVCAT
`0x02C2FaEdb05cc1dDd40738a975f57d217ad33ecc` 的真实 V3+V4 Route、SwapExecutor
simulation、Gas、Handler 市价/测税与浏览器询价均已通过。候选分支尚未发布到生产；
Handler 已按用户确认的 RouteFi Exact Output 交易完成 `0.0003 ETH` 充值并通过 funded
门禁；用户签名写入、生产包和线上发布仍待执行。

## 1. 交付目标与执行边界

本计划只对应一次完整的 Robinhood 接入。所有配置、Handler、Exact Input、Exact Output、
V2/V3/V4 RouteFi、V2/V3 流动性、Token List/Ranking 前端适配、自动化和主网验收必须在
同一接入版本完成；不设置隐藏链、试运行版或功能残缺版。

QuoteEngine V4 PoolKey 的注册属于同一版本内的外部执行依赖，不构成首版/后续版拆分；
该依赖现已完成，真实 V4 Route、Gas、测税和 Handler funded 验收也已通过。后续继续完成
主网签名写入和发布门禁，不拆分版本。

完成后必须同时满足：

- 钱包可添加、切换并识别 chain ID `4663`，所有前端 UI 统一显示 `Robinhood`；
- 默认交易对为 `ETH → USDG`，常用代币顺序为 `ETH → WETH → USDG`；
- RouteFi 可消费 V2、V3、V4 Route，Exact Input 与 Exact Output 两种 quote side 均可
  询价、构造和预估 Gas；V4 固定 Route 完成 Exact Input 可执行性验证，Exact Output
  只要求 QuoteEngine 返回可用最优 Route，不要求该 Route 必须包含 V4 leg；
- ETH/USDG 双向 Exact Input 与 Exact Output 均完成小额主网交易；
- ERC-20 RouteFi 授权对象始终只有 SwapExecutor；
- Handler 可计算 UI 所需市价，并使用固定 `0.0001 ETH` 样本完成 V2/V3 固定反向路线
  与 V4 independent-route 测税；
- Uniswap V2/V3 流动性管理可完成完整仓位生命周期；
- Token List 和 Ranking 可消费 chain `4663` 数据；后端尚未提供对应字段时安全降级，
  不影响常用代币和交易；
- 自动化、Control Chrome、生产构建、打包和线上冒烟全部通过。

执行角色：

1. 本仓库执行者负责代码、只读链上验证、Handler 候选、测试、构建和发布包；
2. QuoteEngine V4 PoolKey 注册以及 Handler 部署、充值、approve、Swap 和 Liquidity 等
   主网写入由用户核对完整参数后自行签名、广播，并将交易哈希交回验证；
3. Token List/Ranking 的内容生成、Manifest 修改和 CDN 发布属于后端职责，前端只负责
   按现有 EVM 数据结构接入、校验、缓存和缺失回退；
4. 生产 ZIP 由拥有部署权限的用户或运维发布，本仓库执行者负责发布后验证。

通用实现遵循：

- [`docs/evm-chain-integration-standard.md`](../evm-chain-integration-standard.md)
- [`docs/project-rules.md`](../project-rules.md)
- [`docs/routefi-onchain-integration.md`](../routefi-onchain-integration.md)
- [`docs/backend/static-json-data-backend-integration.md`](../backend/static-json-data-backend-integration.md)

本计划对 Robinhood 的明确覆盖为：

- WETH/USDG、用户提供的 QuoteEngine/SwapExecutor、只读 Oracle、官方 Uniswap
  基础设施和本项目新建的 Handler 均不读取 EIP-1967 implementation/admin/beacon 槽；
  只门禁配置地址、双 RPC 非空 runtime、metadata/ABI 行为、适用的官方来源，以及
  Handler 的部署 receipt、creation/runtime 候选指纹和 immutable owner；
- Handler 不接入 Sequencer Uptime Feed；
- Exact Output 不接受最终 `ok=false` 或 `NO_ROUTE` 作为完成结果，但它是产品 quote-side
  能力，不是“每种协议都必须返回 Exact Output Route”的门禁；
- Robinhood V4 使用 BSC Handler 已有的 independent-route 测税思路，不向其他链扩散；
- Token List/Ranking 的生产发布不属于前端交付。

## 2. 锁定参数

### 2.1 网络与刷新

| 参数 | 实施值 |
| --- | --- |
| chain key | `robinhood` |
| 官方网络名称 | `Robinhood Chain` |
| UI 名称 | `Robinhood` |
| Chain ID | `4663`，十六进制 `0x1237` |
| 原生币 | Ether / `ETH` / 18 |
| 原生币外部表示 | `0x0000000000000000000000000000000000000000` |
| 区块浏览器 | `https://robinhoodchain.blockscout.com` |
| `expectedBlockTimeMs` | `100` |
| 业务刷新周期 | `max(1_000, floor(expectedBlockTimeMs / 0.3)) = 1_000 ms` |
| 报价展示 freshness | `2_000 ms` |
| GeckoTerminal network | `robinhood` |
| Multicall3 | `0xcA11bde05977b3631167028862bE2a173976CA11` |
| Gas | EIP-1559，`presets: []`，使用钱包/RPC 实时值 |
| `feeConfigVersion` | `"1"` |

`expectedBlockTimeMs` 保留真实值用于 RPC 新鲜度和区块容差；业务刷新统一复用
`deriveChainRefreshIntervalMs()` 的 1 秒下限，不新增 Robinhood 私有轮询公式。

### 2.2 RPC

按以下顺序写入 `src/ecosystems/evm/config/rpc-nodes.json`：

| 顺序 | 类型 | URL | 用途 |
| ---: | --- | --- | --- |
| 1 | HTTPS | `https://practical-rough-shard.robinhood-mainnet.quiknode.pro/baacfabd8027f431404096a704f12a780a95913c/` | primary |
| 2 | HTTPS | `https://rpc.mainnet.chain.robinhood.com` | 独立来源 fallback |
| 3 | WSS | `wss://practical-rough-shard.robinhood-mainnet.quiknode.pro/baacfabd8027f431404096a704f12a780a95913c/` | 通用 WSS endpoint |

`rpc:add` 已完成以下通用能力：

- 公共配置不存在目标 chain ID 时，首次调用必须传正整数
  `--probe-interval-ms`；
- 首个 endpoint 验证通过并确认后，链配置和节点一次原子写入；失败或取消不留下空链；
- 已存在链拒绝 `--probe-interval-ms`，避免添加节点时修改链级间隔；
- 内部节点不能创建公共链，目标 chain ID 必须已存在于公共配置；
- 交互流程遇到异常也会关闭 readline；
- 单测覆盖新链创建、缺失/非法间隔和既有链防漂移。

Robinhood 节点写入命令固定为：

```powershell
pnpm rpc:add --scope public --chain-id 4663 --probe-interval-ms 100 --transport http --url https://practical-rough-shard.robinhood-mainnet.quiknode.pro/baacfabd8027f431404096a704f12a780a95913c/ --origin https://app.muskswap.club --yes
pnpm rpc:add --scope public --chain-id 4663 --transport http --url https://rpc.mainnet.chain.robinhood.com --origin https://app.muskswap.club --yes
pnpm rpc:add --scope public --chain-id 4663 --transport wss --url wss://practical-rough-shard.robinhood-mainnet.quiknode.pro/baacfabd8027f431404096a704f12a780a95913c/ --yes
pnpm rpc:verify --write
pnpm run check:rpc-config
```

两个 HTTP 必须分别验证 chain ID、Batch、`eth_feeHistory`、生产 Origin CORS 和常用 RPC
能力；WSS 验证握手和 `eth_chainId`。日志、endpoint ID、sessionStorage 和报告不得输出
完整 QuickNode URL。

### 2.3 常用代币与默认币对

| 顺序 | 代币 | 链上 `name()` | 地址 | decimals | 本地图标 |
| ---: | --- | --- | --- | ---: | --- |
| 1 | ETH | `Ether` | `0x0000000000000000000000000000000000000000` | 18 | `/assets/chains/robinhood.webp` |
| 2 | WETH | `WETH` | `0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73` | 18 | `/assets/chains/robinhood.webp` |
| 3 | USDG | `Global Dollar` | `0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168` | 6 | `/assets/tokens/4663/usdg.webp` |

实施规则：

- `defaultTokenOutAddress` 固定为 USDG；
- ETH、WETH、USDG 同时作为 common token 和可能收到的 RouteFi 手续费币；
- `feeToken` 按报价真实返回值解析：零地址按 ETH，WETH 18 位，USDG 6 位；
- 原生 ETH 不写入远程 Token List，由链级 Token Profile 提供；
- WETH/USDG 只验证配置地址 EIP-55、双 RPC `eth_getCode` 非空且一致，以及
  `name/symbol/decimals` 链上结果一致；
- 即使代币地址当前是代理，也不跟踪 implementation/admin，不把代理升级漂移作为
  Robinhood 前端接入或运行门禁。

### 2.4 RouteFi Swap

| 参数 | 实施值 |
| --- | --- |
| QuoteEngineV2 | `0xB283e38BD52551e9875ECFa29C6DfBA9c2E9a433` |
| SwapExecutor | `0x3a8f6D20505b8E6fA57b30270eBd6dBD0764E46f` |
| RouteFi ERC-20 spender | 同一个 SwapExecutor |
| 支持协议 | V2 / V3 / Uniswap V4 |
| ABI | 复用当前 BSC RouteFi ABI，不复制 ABI |
| 默认滑点 | `100 bps` |
| deadline | 复用 `EVM_SWAP_TRANSACTION_POLICY`，当前为 `1200 s` |

交易规则：

- QuoteEngine 返回的固定 Route 必须原样交给 SwapExecutor；
- 不向 V2/V3/V4 Router、PoolManager、Quoter 或 Permit2 发起 RouteFi 用户授权；
- V4 使用 `protocolType = 4`、`UNISWAP_V4` 和现有 `adapterData` decoder；
- V4 leg 的 `pool` 可为零地址，真实 poolId 从 `adapterData` 解析；
- Exact Input 和 Exact Output 都是强制能力，缓存、金额、滑点、Route hash 和交易 calldata
  必须按 quote side 隔离；
- ETH↔USDG、WETH↔USDG 双向 Exact Input 与 Exact Output 都必须获得有效 Route；
  `NO_ROUTE` 只能作为运行时错误展示，不能作为接入完成例外。
- QuoteEngine 某个候选协议失败但最终结果 `ok=true`、`reason=0x00…00` 且金额和 Route
  有效时，视为本次询价成功；`failedCandidateCount > 0` 只记诊断，不把成功报价改成失败；
- 新 QuoteEngine/SwapExecutor 只配置在 chain `4663` 的 Robinhood Profile；不修改其他链
  合约地址、能力开关、缓存 schema 或交易行为，也不因 Robinhood 单个候选失败修改全局
  Quote reason 映射。

Exact Output 产品门禁只使用常用币对 ETH↔USDG、WETH↔USDG。WOOF
`0xe15db7C8547A0adD11eB26A700246cCa08aEfCe5` 是特殊诊断币，只可选用于复核
“最终 `ok=true` 时不因部分候选失败拒绝结果”的语义，不属于候选、发布或完成门禁。
单币报价金额、Route 和池状态具有时效性，只写入当次审计输出，不写成计划长期断言。

V4 最终验收已在 PoolKey 注册后一次完成到 Exact Input 可执行性和 Handler 测税验证，且未
广播 V4 实盘交易：

1. 在双 RPC 共同固定区块，使用用户确认的非特殊币种从当前 QuoteEngine 取得
   `ok=true` 且至少包含一个 `protocolType = 4` leg 的 V4 Exact Input Route；不得使用历史
   交易重放或特殊币种替代当前 Route；
2. 对该当前 V4 Exact Input Route 完成解码、连续性、poolId、hash 和 calldata 校验；
3. 使用有效账户上下文对 SwapExecutor 执行只读 simulation；
4. 对最终 calldata 执行 `eth_estimateGas` 并得到正整数 Gas；
5. 用 Robinhood Handler 的 `simulateTokenTaxes` 对 V4 用户路线触发 independent-route
   买入、转账和卖出测税，并取得可解码结果；
6. V4 Exact Input simulation、Gas 或 Handler V4 测税任一不通过，均阻塞生产 Registry 和
   发布，修正后重新执行本门禁；
7. Handler 不存储 PoolKey，QuoteEngine/SwapExecutor 仍由调用方运行时传入；注册 PoolKey
   不要求重新部署 Handler。

2026-08-07 严格门禁以 LEVCAT
`0x02C2FaEdb05cc1dDd40738a975f57d217ad33ecc` 取得包含 `[1, 4]` 的 V3+V4 Route，
Route hash 为
`0x1a39e0179e92b25f58ac298e6f866d00876eb219fd6886550714b89d79982adc`；两个 HTTP
endpoint 的 SwapExecutor Gas 估算分别为 `1,301,482` 与 `1,301,419`。当前 V4 PoolKey、
Route、simulation、Gas 和 Handler 只读联调均已通过，发布前仍按同一严格命令重跑以排除
链上流动性或 Route 漂移。

V4 Exact Output 不是 Robinhood 完成门禁。若 Exact Output 的成功最优 Route 为 V2、V3
或混合路线，继续按该 Route 构造交易；不得伪造 V4 Exact Output，也不得顺带放开 Infinity
或修改其他链的 V4 行为。

### 2.5 Uniswap 依赖与流动性

| 范围 | 合约 | 地址 | 前端用途 |
| --- | --- | --- | --- |
| V2 Liquidity | Factory | `0x8bcEaA40B9AcdfAedF85AdF4FF01F5Ad6517937f` | Pair 创建和读取 |
| V2 Liquidity | Router02 | `0x89e5DB8B5aA49aA85AC63f691524311AEB649eba` | 添加/移除和 LP 授权 |
| V3 Liquidity | Factory | `0x1f7d7550B1b028f7571E69A784071F0205FD2EfA` | Pool 创建和读取 |
| V3 Liquidity | PositionManager | `0x73991a25C818Bf1f1128dEAaB1492D45638DE0D3` | 仓位 NFT 生命周期和授权 |
| RouteFi 依赖 | V3 SwapRouter02 | `0xCaf681a66D020601342297493863E78C959E5cb2` | 只读核验 |
| RouteFi V4 | PoolManager | `0x8366a39CC670B4001A1121B8F6A443A643e40951` | RouteFi 核验 |
| RouteFi V4 | Universal Router | `0x8876789976dEcBfCbBbe364623C63652db8C0904` | RouteFi 核验 |
| RouteFi V4 | Quoter | `0x8Dc178eFB8111BB0973Dd9d722ebeFF267c98F94` | RouteFi 核验 |
| Handler V4 现价 | StateView | `0xF3334192D15450CdD385c8B70e03f9A6bD9E673b` | `getSlot0/getLiquidity` |
| RouteFi V4 | Permit2 | `0x000000000022D473030F116dDEE9F6B43aC78BA3` | RouteFi 核验 |

V3 fee tier：

| fee | 展示 | tick spacing | 默认 |
| ---: | ---: | ---: | --- |
| `100` | `0.01%` | `1` | 是 |
| `500` | `0.05%` | `10` | 否 |
| `3000` | `0.3%` | `60` | 否 |
| `10000` | `1%` | `200` | 否 |

Liquidity Profile 设置 `estimateContractGasBeforeSubmit: true`。流动性管理只接入 V2/V3；
V4 只属于 RouteFi Swap。V2 Router 和 V3 PositionManager 只接收各自 Liquidity 操作
所需授权，不改变 RouteFi 只授权 SwapExecutor 的规则。

Liquidity Profile 的两个 DEX 条目必须同时保存来源元数据：

- V2：`sourceUrl: "https://developers.uniswap.org/docs/protocols/v2/deployments"`、
  `verifiedAt: "2026-08-07"`；
- V3：
  `sourceUrl: "https://developers.uniswap.org/docs/protocols/v3/deployments/v3-robinhood-chain-deployments"`、
  `verifiedAt: "2026-08-07"`。

### 2.6 Handler 与预言机

| 参数 | 实施值 |
| --- | --- |
| Handler 架构 | 复用 Base/Ethereum `internal-anchor` |
| 前端 schema | `robinhood-handler-v1-internal-anchor` |
| ETH/USD Oracle | `0x78F3556b67E17Df817D51Ef5a990cDaF09E8d3A9` |
| Oracle decimals | `8` |
| `maxOracleStaleSeconds` | `86_400` |
| Sequencer Feed | 不接入，内部模式使用 `disabled-explicit-l2` |
| `sequencerFeed` | `null` |
| `sequencerGracePeriodSeconds` | `null` |
| `taxSampleWei` | `100_000_000_000_000 wei`，固定等于 `0.0001 ETH` |
| 能力 | `priceMode: internal-anchor`、`routedTax: true`、`independentTax: true` |
| independent tax 范围 | `independentTaxProtocolTypes: [4]`，仅 `UNISWAP_V4` |
| 无 Route 上下文回退 | `allowUnscopedIndependentTax: false` |
| 禁用 | `poolDetection: false`；不支持 Infinity/Custom Router/Native Bridge 测税 |

本地预检已确认 Chainlink 官方目录存在上述 ETH/USD feed，Uniswap 官方 Robinhood V4
部署表存在上述 StateView，二者均可通过双 RPC 读取。该结论只证明方案可实施；latest
round、runtime hash、poolId、slot 和 liquidity 都由 3.1 在执行时重新验证并写入审计，
不在长期计划中固化时效性快照。

Handler 实现边界：

- 直接读取 ETH/USD feed，校验正答案、round、`answeredInRound`、时间、decimals 和 stale；
- 不定义或调用 Sequencer Uptime Feed，也不使用 WSS/RPC 状态伪装 Sequencer 判断；
- Sequencer Uptime Feed 不是价格源，也不参与价格公式；它只用于判断 L2 排序器是否停机。
  本计划按用户明确决定不做该可用性判断，Handler 只需要可靠 ETH/USD 锚点与池/报价数据；
- Handler 市价和测税仅用于 UI 展示与现有滑点辅助，不参与 `minOut`、授权或交易构造；
- feed 或 Handler 调用失败时返回不可用，RouteFi 报价和提交继续工作；
- `taxSampleWei`、候选验证、部署配置、前端 Profile 和 funded 检查全部固定使用
  `100_000_000_000_000 wei`，不得沿用 BSC 的 `0.001 BNB`；
- V2/V3 使用 `simulateTokenTaxesWithRoutes`：反转可验证的单池逐腿路线，核对 route hash，
  并按买入 Route 与严格反向卖出 Route 完成测税；
- V4 使用 `simulateTokenTaxes`：参考 BSC Handler，买入和卖出分别调用当前 Robinhood
  QuoteEngine 的 `quoteBestExactInput`，再由当前 SwapExecutor 执行独立 Route；不尝试
  反转 V4 adapterData；
- V4 adapterData 使用零地址表示 native ETH，但 QuoteEngine 的价格发现 leg 可能使用
  WETH 作为 `tokenIn`；Handler 只在 V4 pool spot 的币种匹配中将
  `WETH ↔ native zero address` 视为同一锚点，不改写 QuoteEngine 返回的 Route、
  adapterData 或交易参数；
- 前端沿用现有 BSC Handler 的选择顺序：先校验 1–4 legs、首尾币种、leg 连续性、
  `poolHopCount` 总和和非零 Route hash，再根据实际协议决定 paired-route 或
  independent-route，不根据用户给出的代币分组猜测协议；
- 仅含 V2/V3（`protocolType = 0/1`）的 Route 走 paired-route；含不可反转高级协议 leg
  的混合 Route，仅当该 Route 中**全部**高级协议类型都在当前链
  `independentTaxProtocolTypes` 白名单内时走 independent-route，V2/V3 leg 可与高级协议
  leg 共存；
- BSC 显式使用 `[2, 4]`，因此保留现有 Infinity、Uniswap V4、Infinity+V4 以及它们与
  V2/V3 混合时的 independent-route 行为；Robinhood 只使用 `[4]`，因此纯 V4 或
  V2/V3+V4 可进入 independent-route，任何包含 Infinity 的 Route 均不可用；
- Custom Router、Native Bridge、未知协议或结构校验失败的 Route 均不可用；无 Route
  上下文时，仅 `allowUnscopedIndependentTax: true` 的链可沿用内部寻路回退，BSC 保持
  当前行为，Robinhood 固定为 `false`；
- V4 independent-route 测的是代币买税、卖税和转账税，不承诺复现用户 V4 池本身的
  协议费或价格冲击；Handler 内部重新发现的最优买卖 Route 可以是 V2/V3/V4；
- Robinhood 遇到 Infinity、Custom Router、Native Bridge 和未知路线时返回不可用，
  不影响 Swap；
- Handler 地址只能写入用户真实部署并通过只读验收的地址。

Handler 对外功能固定为：

1. `getTokenPrices(quoteEngine, tokens)`：最多 20 个代币；ETH/WETH 直接使用 ETH/USD，
   其他代币以约 10 USD 等值 WETH 发现独立 Route。V2/V3 池状态可读时按 reserve 或
   `sqrtPriceX96` 公式返回 `POOL_SPOT`；V4 从 adapterData 解码 poolId、currency、fee
   与 PoolManager，核对官方 PoolManager 后，通过官方 StateView 读取
   `sqrtPriceX96/liquidity`，并在只读价格计算中规范化 WETH/native 后计算
   `POOL_SPOT`。任一协议池状态不可读但报价有效时按 `amountIn/amountOut` 返回
   `QUOTE_ESTIMATE`；
2. `simulateTokenTaxesWithRoutes(routeFi, request)`：V2/V3 paired-route 测税；
3. `simulateTokenTaxes(routeFi, request)`：仅为 Robinhood V4 用户路线提供
   independent-route 测税；
4. 两种测税均使用固定 `0.0001 ETH` 预充值样本，测量实际买入、转账接收和卖出到账，
   通过 `TaxSimulationResult` revert 携带结果并回滚全部临时状态；
5. `receive()` 接受测税充值；`withdrawAllNative()` 与 `withdrawAllToken(token)` 仅允许
   immutable owner 提取余额；
6. QuoteEngine/SwapExecutor 由前端按 Robinhood Profile 传入，Handler runtime 不固化
   RouteFi 地址，也不固化任何 V4 PoolKey；因此 Handler 可在 PoolKey 注册前部署，注册后
   直接使用真实 Route 完成部署后验收。

实施时从用户提供的样本池动态锁定最小协议回归集：同一共同固定区块中，至少各选择一个
实际 QuoteResult 为 V2、V3、V4 且能够完成价格和固定 `0.0001 ETH` 测税的代币。优先
复核下列预检候选，但不把“某个固定代币永远走某协议”写成门禁：

| 目标协议 | 优先候选 | 预期 Handler 入口 |
| --- | --- | --- |
| V2 | WOOD `0xF8BC08092C06dB6148114DCf82AF881F1085f92b` | paired-route |
| V3 | CASHCAT `0x020bfC650A365f8BB26819deAAbF3E21291018b4` | paired-route |
| V4 | LEVCAT `0x02C2FaEdb05cc1dDd40738a975f57d217ad33ecc` | independent-route |

动态替代地址池保留用户原始分组，但协议归属仍以执行区块的实际 Route 为准：

- V2 组：`0xc6911796042b15d7Fa4F6CDe69e245DdCd3d9c31`、
  `0xF8BC08092C06dB6148114DCf82AF881F1085f92b`、
  `0x8Ff92566f2e81BDd68EDfAa8cde73942A723796b`、
  `0xf2915d1e3C1B0c769d0c756Ec43F1c1f6c99cD03`；
- V3 组：`0x020bfC650A365f8BB26819deAAbF3E21291018b4`、
  `0x5Cb6F181081301b44905F3ae15419112ecaBd8A6`、
  `0x45242320DBB855EeA8Fd36804C6487E10E97FCF9`、
  `0x232CDFc415D10b673845D83Dc02ba2eaBe7e30d1`；
- V4 组：`0x02C2FaEdb05cc1dDd40738a975f57d217ad33ecc`、
  `0xe934e36A439C94017B64a3FecE66AF12099aBF50`、
  `0x76761d4aEE1e7D6b2B8DEdbd13925d6C220b0725`、
  `0x6245e67affA44a23077f0Ea7f981a8DC743a0c47`、
  `0x2E8c31162b855A2ffa90F6F8634643Ad6F111e18`。

若优先候选在执行区块改变最优 Route 或无 Route，验证脚本从整个用户样本池中选择实际可用
替代币，并把选择依据、QuoteResult、Route hash 和结果写入当次审计。WOOF 与 MOW
`0x76761d4aEE1e7D6b2B8DEdbd13925d6C220b0725` 都是特殊币种，可作为附加诊断，但不得
成为候选、Handler、发布或完成门禁，也不得用 MOW 的实时 `NO_ROUTE` 构造长期负向断言。
DEALSEAL `0xC45435B1B1B6DbB64c220a3ad1e5f2e32276e31A` 由已移除的历史交易解码，用户已确认它是
特殊币种；不得用于 RouteFi V4、Handler 价格/测税、Gas、候选、发布或完成门禁，也不得
从历史交易、链上扫描结果或审计缓存重新引入，验证脚本不得将其作为输入或附加诊断。
后续非特殊 V4 替代样本必须先由用户确认，再追加到当次候选审计的输入集。
用户已确认 LEVCAT PoolKey 注册完成。2026-08-07 严格候选验证在当前区块取得其实际
`protocolType = [1, 4]` 混合 Route，并通过 simulation 与 Gas，因此将 LEVCAT 锁定为当前
V4 回归样本。其他 V4 组地址当次选择 V3 fallback 不影响结论；协议归属仍以每次执行的
QuoteResult 为准。
LEVCAT 的 checksum、metadata 和非空 runtime 已核对；该代币是标准 EIP-1167 minimal
proxy，指向已验证实现 `0xb7d4470443689995E286bEaAf456d24762703F05`。这只用于确认样本
身份，不把代币代理实现升级状态加入项目核心地址门禁。
用户提供的 V2/V3/V4 分组仅描述预期流动性来源，前端和验收脚本始终以当次 QuoteResult
的实际 `protocolType` 选择 Handler 入口。

V4 价格实现必须覆盖 adapterData 使用 native ETH 零地址、价格 leg 使用 WETH 的情况；
该 WETH/native 只读规范化使用稳定 fixture 测试，不依赖任何固定代币在未来区块仍选择 V4。

### 2.7 图片与 Token List/Ranking 前端接入

已完成本地资源：

| 用途 | 本地文件 | 规格 |
| --- | --- | --- |
| 链图和浏览器图 | `public/assets/chains/robinhood.webp` | WebP，72×72，1,256 bytes |
| USDG | `public/assets/tokens/4663/usdg.webp` | WebP，96×96，4,480 bytes |

静态数据只做前端消费适配：

- 不在本计划创建 Token List/Ranking 内容、远程图标、hash、Manifest revision、
  发布脚本或 CDN 回滚；
- 读取 chain entry 必须使用可选链：
  `manifest.resources.tokenLists?.[String(chainId)]` 和
  `manifest.resources.tokenRankings?.[String(chainId)]`；
- 上述两个访问点在共享 `token-resource.ts` 中全局修改，不增加
  `chainId === 4663` 私有分支；所有 EVM 链都使用相同的 `?.[chainId]` 缺失语义，以便
  后续接入尚未进入后端 Manifest 的新链；
- chain `4663` entry 缺失时返回 `unavailable` 或继续使用 last-known-good，不抛出未捕获
  异常、不伪造后端数据、不阻断 ETH/WETH/USDG 常用代币和 Swap；
- 后端按既有 EVM 结构补上 chain `4663` 后，前端无需重新发版即可按现有 parser、
  hash 校验、缓存和刷新流程加载；
- 自动化必须覆盖“两个 entry 均缺失”“只到一个 entry”“两个 entry 后续出现”
  三种情况。

## 3. 一次性实施清单

以下项目属于同一接入版本，不允许只完成其中一部分后启用 Robinhood。

### 3.1 链上基础候选与 V4 可执行性验证

新增：

- `scripts/validate-robinhood-candidate.mjs`
- `docs/audits/robinhood-chain-candidate-audit.md`
- `package.json` 的 `validate:robinhood:candidate`

同一验证脚本保留开发期 `--allow-pending-v4-registration` 兼容能力，但当前 PoolKey 已注册，
执行和生产验收一律不带该参数；V4 未通过时直接返回失败。该参数从不忽略 RPC、地址、
runtime、Oracle、常用币对、Exact Output 或其他 RouteFi 错误。

验证脚本必须完成：

1. 两个 HTTP、WSS、CORS、Batch、EIP-1559 和常用 RPC 能力；
2. 本文合约地址的 EIP-55、双 RPC 非空 runtime 和一致性；WETH/USDG、RouteFi、
   Oracle 和官方 Uniswap 合约不读取 EIP-1967 槽；
3. WETH/USDG 地址、metadata 和双 RPC 返回一致性，不读取代理实现槽；
4. V2/V3 Router、Factory、WETH、PositionManager 与四档 fee 关系；
5. V4 PoolManager、Universal Router、Quoter、StateView、Permit2 与 RouteFi 关系；
6. Oracle 官方目录匹配、runtime、decimals、最新及历史 rounds、heartbeat/stale；
7. ETH↔USDG、WETH↔USDG 的 Exact Input/Output 固定 Route、feeToken 和 calldata；
8. 使用用户确认的非特殊当前 V4 样本完成 Exact Input 的 decode、hash、simulation 与
   `eth_estimateGas`，不得使用 V2/V3 fallback 或伪造 V4 Route；
9. 对 2.6 地址池及用户确认的非特殊 V4 替代样本执行约 10 USD WETH 价格探测和固定
   `0.0001 ETH` 测税买入询价；部署前至少锁定 V2、V3 回归代币，PoolKey 注册后的生产
   验收必须再按当次实际 Route 锁定 V4 回归代币；
10. 固定区块窗口的区块时间采样。

审计文档记录验证时间、区块号、RPC 来源、runtime hash、Oracle round、Route hash、Gas
估算结果和 PoolKey 注册状态。Handler 候选尚未编译时不得执行 Handler 测税完成门禁。
地址、metadata、runtime、产品级 Exact Output 或非 V4 基础验证任一不通过即停止接入。
当前已不带豁免参数完成本节：LEVCAT 返回 `[1, 4]` Route，两个 HTTP endpoint 的
SwapExecutor simulation 与 Gas 均通过，候选报告状态为 `passed`。随后 3.2 的真实 Handler
价格与 V4 测税也已通过。
WOOF、MOW 只允许输出附加诊断结果，成功、失败或无 Route 均不改变本节结论，也不得成为
动态回归币；DEALSEAL 完全排除，不进入验证输入或审计结果。

### 3.2 Handler 候选、用户部署与验收

按现有生产结构创建：

```text
ca/robinhood/
  Handler.sol
  README.md
  .env.example
  .gitignore
  remix.config.json
  deployments/robinhood-mainnet.json
  scripts/handler-deployment-config.mjs
  scripts/validate-internal-anchor-price.mjs
  scripts/validate-handler-security.mjs
  scripts/withdraw-handler-assets.mjs
  scripts/withdraw-handler-assets.test.mjs
  test/HandlerValidationHarness.sol
```

同时增加 Robinhood 的 candidate price/security、部署后 price/security、funded、withdraw
和总体验证命令。命令与状态变更顺序固定为：

候选和部署验收结果记录在 `docs/audits/robinhood-handler-predeploy-audit.md`；源码、测试和
部署资料位于 `ca/robinhood/`。Handler `0xF8E8bbb159D552Af62A1085Ae18F90d70F7c8D17`
已通过双 RPC receipt、creation input、runtime 与 owner 验收，deployment JSON 已记录部署
交易；真实 V4 价格、测税与 funded 门禁也已通过，当前状态为
`deployed-v4-validated-funded`。

```powershell
pnpm run validate:handler:robinhood:price:candidate
pnpm run validate:handler:robinhood:security:candidate
pnpm run test:handler:robinhood-withdraw
# 用户部署并返回地址、交易哈希后
pnpm run validate:handler:robinhood:security
pnpm run validate:handler:robinhood:price
# PoolKey 已注册，且不带豁免参数的 validate:robinhood:candidate 已通过
# 用户确认的 0.0003 ETH RouteFi Exact Output 充值已记录
pnpm run validate:handler:robinhood:funded
pnpm run validate:handler:robinhood
```

执行要求：

1. 以 Ethereum/Base internal-anchor 价格结构为基线，只移植 BSC 的 Uniswap V4
   adapterData decoder、StateView spot reader 和 `simulateTokenTaxes` independent-route
   测税入口；不得复制 BSC pool detection、内盘价格、Infinity reader 或 BSC 地址；
2. 固化 2.6 的 Oracle、stale、无 Sequencer 调用分支和 `0.0001 ETH` 样本；
3. 候选阶段使用 V2/V3 动态回归代币以及稳定 V4 fixture；PoolKey 注册后必须再用真实
   QuoteEngine/SwapExecutor Route 验证 `POOL_SPOT`、WETH/native 规范化、
   independent-route、买入/卖出/转账三阶段以及 `TaxSimulationResult` 解码；
4. 通过编译、批量价格隔离、Oracle/stale/非法 round、V2/V3/V4 `POOL_SPOT`、
   V4 WETH/native 只读规范化、`QUOTE_ESTIMATE` 回退、V2/V3 paired-route、
   V4 independent-route、混合协议白名单、最多四 legs、Route hash、owner 和提款测试；
5. 展示 `Robinhood / 4663`、完整部署者地址、creation bytecode、Gas、最大费用和编译
   设置，由用户自行部署并返回交易哈希；
6. 双 RPC 核对部署 receipt、creation/runtime 和 owner，不读取 EIP-1967 槽；
7. 将真实地址、部署交易和代码指纹写入 deployment JSON 与前端 Profile；
8. 不带豁免参数运行 3.1，使用真实 `protocolType = 4` Route 对已部署 Handler 验证价格与
   independent-route；该项现已通过；
9. 展示完整 Handler 地址和充值需求，由用户自行充值；记录并核对充值交易的外层调用、
   recipient、内部原生币转账和当前余额，再运行 funded、V2/V3 paired-route 与 V4
   independent-route 部署后总体验证；
10. WOOF、MOW 不参与上述门禁，DEALSEAL 不进入 Handler 验证输入。

用户已确认交易
`0xae7b431a7a53a23c5a6b85b8f58c44595722f9836770bfb8404eb7c90b71045d` 中
为 Handler 充值：外层是由
`0x489988D19a52A5a2f450F057F4ADEc9028a70edA` 调用 SwapExecutor 的 Exact Output，
requested native output 为 `300000000000000 wei`，recipient 为
`0xF8E8bbb159D552Af62A1085Ae18F90d70F7c8D17`；调用轨迹中 SwapExecutor 成功内部转入
`300000173103631 wei`，当前余额为 `0.000300000173103631 ETH`。deployment JSON 已记录
交易哈希、发起人、requested/received wei。funded 门禁同时解码外层 calldata、校验双 RPC
交易/receipt、在支持 callTracer 的主 RPC 核对唯一内部转账，并使用真实余额完成 V2/V3 与
V4 三阶段测税；现已通过，不再使用 state override。

### 3.3 前端原子接入

同一实现提交必须覆盖：

| 文件 | 改动 |
| --- | --- |
| `src/config/evm-chains.ts` | 新增 `name: "Robinhood"` descriptor、chain ID 和链图 |
| `src/ecosystems/evm/config/chains.ts` | 新增兼容 `AppChain`、explorer、wrapped native 和 `expectedBlockTimeMs: 100` |
| `src/ecosystems/evm/config/chain-addresses.ts` | 新增 WETH、USDG |
| `src/ecosystems/evm/config/rpc-nodes.json` | 通过 `rpc:add` 写入三个 endpoint |
| `src/ecosystems/evm/config/profiles/robinhood/tokens.ts` | ETH/WETH/USDG、默认输出 USDG |
| `src/ecosystems/evm/config/profiles/robinhood/gas.ts` | EIP-1559、`presets: []` |
| `src/ecosystems/evm/config/profiles/robinhood/routefi.ts` | QuoteEngine、SwapExecutor、Exact Input/Output、V4 |
| `src/ecosystems/evm/config/profiles/robinhood/handler.ts` | 真实 Handler、Oracle schema、固定测税样本、仅 V4 independent tax |
| `src/ecosystems/evm/config/profiles/bsc/handler.ts` | 显式补齐 `[2, 4]` 和 unscoped 回退，只固化既有行为 |
| `src/ecosystems/evm/config/chain-registration.ts` | Handler Profile 增加可选的 independent protocol 白名单和无 Route 回退开关 |
| `src/ecosystems/evm/domains/handler/handler-config.ts` | 按 chain 读取 scoped/unscoped independent-tax 能力 |
| `src/ecosystems/evm/domains/handler/handler-tax-route-pair.ts` | 保留实际 protocol type，不再把 Infinity 与 Uniswap V4 合并后丢失协议身份 |
| `src/ecosystems/evm/features/swap/page/handler-tax-selection-runtime.ts` | 依链级白名单决定高级/混合 Route 是否跳过反向路线构造 |
| `src/ecosystems/evm/domains/handler/handler-tax.ts` | 仅在链级白名单允许实际 Route 协议时选择 independent-route |
| `src/ecosystems/evm/config/profiles/robinhood/liquidity.ts` | V2/V3、四档 V3 fee、Gas 预估 |
| `src/ecosystems/evm/config/registrations/robinhood.ts` | 注册 core 和动态 Profile |
| `src/ecosystems/evm/config/chain-registry.ts` | 动态导入 Robinhood registration |
| `src/ecosystems/evm/domains/wallet/wallet-network.ts` | chain `4663` 回退名为 `Robinhood` |
| `src/ecosystems/evm/assets/asset-manifest.ts` | Robinhood 链图和 explorer 图 |
| `src/ecosystems/evm/assets/token-asset-manifest.ts` | ETH、WETH、USDG 本地图标映射 |
| `src/shared/static-data/token-resource.ts` | Token List/Ranking chain entry 使用 `?.[...]` |
| `vite.config.ts` | Robinhood Profile 独立 grouped chunk |
| 首屏/资源检查脚本 | 增加 Robinhood 地址、分包和图片门禁 |

复用共享 RouteFi ABI、V4 decoder、Exact Output 流程、V2/V3 Liquidity Adapter、
`ROUTEFI_ONLY_SELECTION_CAPABILITY` 和现有页面；不得创建 Robinhood 专属页面、ABI
副本、Router 授权路径或隐藏开关。Robinhood RouteFi 地址和 Handler independent-tax
能力只进入 chain `4663` Profile；BSC 保持原 Infinity/V4 能力，Base、Ethereum、
Arbitrum、PGP、X Layer 的 `independentTax` 和测税行为保持不变。

共享 Handler 能力扩展必须保持向后兼容：Robinhood 配置
`independentTaxProtocolTypes: [4]`、`allowUnscopedIndependentTax: false`；BSC 显式配置
`independentTaxProtocolTypes: [2, 4]` 并保留当前无 Route 上下文回退；其余链不改变现有
开关和值。不得用 Robinhood 条件分支硬编码协议判断。

Registration 固定为：

```ts
capabilities: {
  routeFi: true,
  handler: 'internal-anchor',
  poolDetection: false,
  internalPools: [],
  marketFallback: 'highest-volume',
  riskDetection: true,
  kline: true,
  currentPrice: true,
}
```

PoolKey pending 不得引入隐藏链、临时 capability 或 Robinhood 私有开关。完整 Registration、
Profile 和页面代码仍在同一版本实现；在真实 V4 门禁通过前只是不发布该版本到生产环境。

### 3.4 自动化与人工验收

必须增加 Registry、Profile、RPC、RouteFi、V4、Handler、Liquidity、静态数据和 E2E
测试，至少覆盖：

- UI 只显示 `Robinhood`；
- chain ID、地址、默认币对、common token、feeToken decimals 和唯一 spender；
- Exact Input/Output route/cache/calldata 隔离；
- 产品级 Exact Output 接受 V2/V3/混合成功 Route，不要求 protocolType 4；
- V4 零 `leg.pool`、adapterData poolId、Exact Input simulation 和 Gas；
- `--allow-pending-v4-registration` 只能接受用户确认的未注册 PoolKey，且当前样本全部没有
  `protocolType = 4` Route（允许结构化 `NO_ROUTE` 或合法 V2/V3 fallback）；不能屏蔽 RPC、
  地址、runtime、Oracle、常用币对、Route/hash 或其他错误；严格生产运行不带该参数且
  pending 状态必须失败；
- WETH/USDG 地址、runtime 和 metadata 双 RPC 一致；
- Handler Oracle、固定 `0.0001 ETH`、V2/V3 paired-route、V4 independent-route、
  V4 StateView `POOL_SPOT`、WETH/native 只读规范化、无 Sequencer 外部调用和失败不阻断交易；
- Robinhood 的纯 V4 与 V2/V3+V4 混合 Route 进入 independent-route；Infinity、
  V4+Infinity、V2/V3+Infinity、Custom Router、Native Bridge、未知协议、结构无效和无
  Route 上下文均返回 unavailable；
- BSC 的 Infinity、V4、Infinity+V4、它们与 V2/V3 的混合 Route，以及既有无 Route
  上下文回退快照保持不变；纯 V2/V3 在两条链仍走 paired-route；
- 无 Route 负向用例使用稳定 mock/fixture，不以 WOOF 或 MOW 的实时可交易性作断言；
  DEALSEAL 不进入测试输入；
- Robinhood 之外的 RouteFi 地址、Exact Output、错误映射和 Handler capability 快照不变；
- V2/V3 fee、授权对象和 `estimateContractGasBeforeSubmit`；
- 100 ms 区块时间对应 1,000 ms 业务刷新；
- Token List/Ranking 的共享读取全局使用 `?.[chainId]`，覆盖 chain entry 缺失、部分
  存在、完整存在和缓存回退，并验证现有 EVM 链结果不变；
- 跨链切换后 quote、allowance、Gas、缓存和交易记录不串链。

按顺序运行：

```powershell
pnpm run validate:robinhood:candidate
pnpm run validate:handler:robinhood:price:candidate
pnpm run validate:handler:robinhood:security:candidate
pnpm run test:handler:robinhood-withdraw
# Handler 已部署并已记录地址、交易哈希
pnpm run validate:handler:robinhood:security
pnpm run validate:handler:robinhood:price
# 已记录并验证用户确认的 RouteFi Exact Output 充值
pnpm run validate:handler:robinhood:funded
pnpm run validate:handler:robinhood
pnpm run check
pnpm run report:bundle
pnpm run check:full
```

Control Chrome 与用户签名验收结果统一写入
`docs/manual-verification/robinhood-mainnet.md`：

1. 添加网络、切链、刷新、错误链、explorer、Header 和网络选择器；
2. 默认 ETH→USDG、余额、1 秒刷新、Route、feeToken 和 Gas；
3. ETH→USDG、USDG→ETH 双向 Exact Input 小额成交；
4. ETH→USDG、USDG→ETH 双向 Exact Output 小额成交；
5. ERC-20 approve spender 只能为
   `0x3a8f6D20505b8E6fA57b30270eBd6dBD0764E46f`；
6. 使用用户确认的非特殊 V4 样本完成 Exact Input 最终 calldata 的 `eth_estimateGas`，
   无需广播 V4 交易；
7. Handler 展示当前价，并用固定 `0.0001 ETH` 完成非 common token 的 V2/V3
   paired-route 与 V4 independent-route 测税；
8. WETH/USDG 完成 V2 add/remove；
9. WETH/USDG 默认 `0.01%` 完成 V3 mint/increase/decrease/collect/burn；
10. 在生产 Manifest 尚无 chain `4663` 时确认页面安全降级，使用测试 fixture 验证数据
    出现后可正常加载；
11. 验证用户拒签、RPC fallback、Gas 不足、确定性 revert、receipt、余额和交易历史。

### 3.5 文档、构建与发布

完成代码和验收后：

1. 更新 `docs/project-status.md`、`docs/project-rules.md`、
   `docs/frontend-reuse-guide.md`、RouteFi 文档和
   `docs/manual-verification/robinhood-mainnet.md`；
2. 执行 `pnpm run package:zip`，记录 ZIP 路径、SHA-256、构建提交和回滚包；
3. 用户或运维部署到 `https://app.muskswap.club/`；
4. 使用无缓存 Chrome 复核 UI 名称、选链、Exact Input/Output 报价、V4 Gas、
   Handler、Liquidity、静态数据缺失回退、图标、RPC fallback 和 explorer；
5. 保存发布版本和前端回滚点。Token List/Ranking 后端发布时间不作为前端发布门禁。

## 4. 完成门禁

- [x] `rpc:add` 新链初始化实现、文档和测试通过；
- [x] Robinhood 链图、浏览器图和 USDG 图标已转为本地 WebP，静态资源预算通过；
- [x] 三个 RPC 由脚本写入，chain ID、Batch、EIP-1559、CORS/WSS 和 fallback 通过；
- [x] UI 名称全部为 `Robinhood`；
- [x] 本文合约地址 checksum、双 RPC runtime 和关系验证通过；不读取 EIP-1967 槽；
- [x] WETH/USDG 配置地址、runtime、name、symbol、decimals 双 RPC 一致；
- [x] RouteFi V2/V3 Route、Exact Input 与 Exact Output 产品流程，以及 V4 Route 消费、
      simulation 与 Gas 只读门禁已通过；
- [x] 用户已注册 QuoteEngine V4 PoolKey；不带豁免参数的候选验证返回 passed，且当前
      QuoteResult 至少包含一个有效 `protocolType = 4` leg；
- [x] V4 Exact Input 的 simulation 和 `eth_estimateGas` 均成功；
- [x] RouteFi ERC-20 唯一 spender 为 SwapExecutor；
- [x] Handler 由用户部署，部署 receipt、runtime、owner、Oracle、提款和候选 fixture 验证通过；
- [x] 已部署 Handler 的真实价格、V2/V3 paired-route 和 V4 independent-route 测税通过；
      V4 使用 LEVCAT 与真实余额中的固定 `0.0001 ETH` 样本，WOOF/MOW 不参与门禁，
      DEALSEAL 完全排除；
- [x] Handler 的 `0.0003 ETH` RouteFi Exact Output 充值已由用户确认并写入
      `fundingTxHash`；外层 calldata、内部转账、当前余额和真实余额 V2/V3/V4 测税通过
      funded 门禁；
- [x] Handler 候选通过 V4 StateView 读取非零 pool state 并计算 `POOL_SPOT`，读取失败时
      `QUOTE_ESTIMATE` 回退可用；V4 adapter 使用 native zero、价格 leg 使用 WETH 时
      仍返回正价格；
- [x] Handler 不调用 Sequencer Feed，失败不阻断 RouteFi；
- [ ] ETH/USDG 双向 Exact Input 均有成功 receipt；
- [ ] ETH/USDG 双向 Exact Output 均有成功 receipt；
- [ ] V2/V3 Liquidity 生命周期完成；
- [x] Token List/Ranking 使用可选 chain entry，缺失时不影响 common token 和交易；
- [x] Lint、类型、单元测试、候选构建、bundle、完整 E2E 和 Control Chrome
      只读验收通过；
- [ ] `docs/manual-verification/robinhood-mainnet.md` 已记录当前只读证据；真实写入和
      异常路径待用户签名验收后补齐；
- [ ] 生产包、线上冒烟、状态文档、人工记录和 Git 提交全部完成。

上述任一最终门禁未通过，包含 Robinhood Registry 的候选提交不得进入生产发布分支，
不生成或发布最终生产包。

## 5. 提交与回滚

建议按可独立审查的边界提交，但只在全部提交同时通过后启用链：

1. `fix(rpc): allow verified bootstrap for a new EVM chain`
2. `feat(handler): add Robinhood Handler`
3. `feat(evm): add complete Robinhood integration`
4. `test(evm): verify Robinhood trading and liquidity`
5. `docs(evm): record Robinhood launch evidence`

若上线后出现阻断问题，回滚 Robinhood descriptor、Registry、Profile 和 RPC 的原子启用
提交，使网络不可选；不修改其他链，不删除用户资产或交易历史。Handler 提款仍属于独立
主网写入，必须由用户再次确认并签名。

## 6. 参数来源

- [Robinhood Chain 网络与 RPC](https://docs.robinhood.com/chain/connecting/)
- [Robinhood Chain WETH 与 USDG](https://docs.robinhood.com/chain/contracts/)
- [Uniswap V2 Deployments](https://developers.uniswap.org/docs/protocols/v2/deployments)
- [Uniswap V3 Robinhood Deployments](https://developers.uniswap.org/docs/protocols/v3/deployments/v3-robinhood-chain-deployments)
- [Uniswap V4 Deployments](https://developers.uniswap.org/docs/protocols/v4/deployments)
- [Chainlink Robinhood Feed Directory](https://reference-data-directory.vercel.app/feeds-robinhood-mainnet.json)
- [Robinhood Chain Blockscout](https://robinhoodchain.blockscout.com)

RouteFi QuoteEngineV2 和 SwapExecutor 为用户提供的闭源业务合约。接入依赖双 RPC
runtime、ABI 行为、Exact Input/Output、V4 Exact Input simulation 和 Gas 预估证据，
不依赖源码公开，也不读取其代理实现槽。
