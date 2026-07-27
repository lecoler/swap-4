# X Layer 主网接入开发计划

更新时间：2026-07-25

状态：前端生产接入已完成。Chain ID `196` 已原子加入 descriptor、
AppChain、四个生产 RPC、Registration、Typed Registry 和网络入口；
Token、Gas、RouteFi、funded Handler、五个 V2、Manifest 缺失降级、
动态 chunk、全量自动化、Bundle、首屏矩阵与 Chrome 均已通过。关键参数、
多 RPC 只读核验、本地图片优化、固定区块链上样本、五个 V2 的 Explorer
来源与 ABI/费率证据，已固化到
`scripts/fixtures/xlayer-mainnet-evidence.json` 和
`scripts/validate-xlayer-candidate.mjs`。Handler 已由用户部署、精确充值
`0.001 OKB` 并通过双 RPC 真实余额三阶段测税。QuickSwap Algebra V3
仅保留为 RouteFi Swap 路径，不纳入流动性管理。Manifest 内容生成与发布
由后端负责，不属于本计划的前端交付。用户已明确保留真实钱包写入清单
自行后续执行，因此该清单作为上线后人工验收记录，不阻塞本次前端接入。

依据：

- [`../evm-chain-integration-standard.md`](../evm-chain-integration-standard.md)
- [`../ecosystem-runtime-boundary.md`](../ecosystem-runtime-boundary.md)
- [`../frontend-reuse-guide.md`](../frontend-reuse-guide.md)
- [`../rpc-node-management.md`](../rpc-node-management.md)
- [`../performance-budget.md`](../performance-budget.md)

## 1. 接入结论

X Layer 的 Swap、钱包、交易记录、Gas、Handler 调度和共享 UI 可以沿用现有 EVM 架构；链级差异只进入最小 descriptor、动态 Registration/Profile、RPC JSON、本地资产和 `ca/xlayer/`。链级 venue metadata 直接属于 `EvmRouteFiProfile`，与 RouteFi 地址一起动态加载。

流动性管理范围固定为五个 V2：

1. Uniswap、PotatoSwap、DYORSwap、XLS 和 OKIE 五个 V2 Router 初步具备通用 Router02 的添加/移除流动性方法，可复用共享 V2 Adapter；XLS 使用 `WOKB()` 而不是 `WETH()` 暴露 Wrapped Native，但当前 Adapter 使用 Profile 中显式 `wrappedNative`，无需复制一套 XLS 页面或业务状态机。
2. QuickSwap Algebra V3 仅作为 RouteFi Swap 的路径 venue 和 Handler 报价/测税验证对象；不得加入 Liquidity DEX 配置、类型、Adapter、池查询、position 查询或流动性交易 UI。
3. Handler 继续使用 Base/Ethereum/Arbitrum 已验收的 internal-anchor 方案：QuoteEngine 地址由前端每次传入，Handler 不保存任何 RouteFi 地址；无法读取 Algebra pool spot 时，只要小额 QuoteEngine 询价有效，就返回 `QUOTE_ESTIMATE`，不得直接把代币标记为现价不可用。

硬性边界：

1. 不复制现有 EVM 页面、Swap hook、提交器、Handler 客户端或 V2 Adapter。
2. QuickSwap Algebra V3 不提供流动性管理，不得为其新增或复用 Uniswap V3/Algebra 流动性 Adapter、固定费率档位或 position 生命周期。
3. Handler 未由用户部署、充值并通过双 RPC 只读验收前，不注册生产网络，不写零地址或临时地址；当前 Handler 与其他前端门禁均已通过，生产入口已原子启用。
4. X Layer Profile 必须动态加载；RPC、Token、RouteFi、Handler、DEX 地址不得进入 App/entry 首屏静态闭包。
5. BSC、Base、Ethereum、Arbitrum One、Solana 的默认网络、配置、缓存、风险源、流动性能力和加载性能不得改变。
6. 本计划不授权部署、充值、授权、签名或广播交易；所有真实主网写入必须由用户逐笔确认。
7. 不额外引入“隐藏链”、候选 Registry 或 `enabled: false` 链开关。候选 Profile 可由测试直接导入；只有 RPC、Handler、Registry 校验和测试全部就绪后，才在最终启用提交中原子加入 descriptor、`SUPPORTED_CHAINS`、`chains.ts`、RPC JSON、Registration 与 Registry，使 X Layer 同时进入运行时和网络选择器。

## 2. 用户原始参数

下表原样保存用户提供值。所有地址已通过本地 `viem getAddress()` 精确校验，不在本表自动改写。

| 分类 | 用户提供值 | 核验状态 |
| --- | --- | --- |
| 网络 | X Layer，Chain ID `196` | 官方文档及四个 RPC 均返回 `196 / 0xc4` |
| 原生币 | OKB | 官方文档确认为 Gas Token；候选为 `OKB / OKB / 18` |
| WOKB | `0xe538905cf8410324e03A5A23C1c177a474D59b2b` | checksum、双供应商 runtime、metadata、`deposit/withdraw(0)` 与授权模拟通过 |
| USDC | `0x74b7F16337b8972027F6196A17a631aC6dE26d22` | checksum、双供应商 runtime、metadata 与授权模拟通过；X Layer 官方页面数据包含该地址 |
| WETH | `0x5A77f1443D16ee5761d310e38b62f77f726bC71c` | checksum、双供应商 runtime、metadata 与授权模拟通过 |
| QuoteEngine | `0x63b97Dd0166818ca02105D61700D006d6dA64279` | checksum、双供应商 runtime、ABI、`hashRoute`、真实 exact-input/exact-output 与原生 OKB route 通过 |
| SwapExecutor / approve spender | `0xADf8b491D43E0Fce4596927427c51d263D4B61cb` | 用户确认二者为同一地址；双供应商 runtime、ERC-20 `approve(spender, 0)`、原生 exact-input/exact-output `eth_call` 与 `eth_estimateGas` 通过 |
| Uniswap V2 Router | `0x182a927119D56008d921126764bF884221b10f59` | checksum、runtime、Factory/WOKB 和 Router02 方法初检通过 |
| Potato V2 Router | `0xEFeeC38B53895D8228e2D63AE6e467C0AD6cd629` | checksum、runtime、Factory/WOKB 和 Router02 方法初检通过 |
| Dyor V2 Router | `0x7cCc1e278aCA552a1280af2fd44920C645caad35` | checksum、runtime、Factory/WOKB 和 Router02 方法初检通过 |
| XLS V2 Router | `0x8c3ceaBeBc63294704Eca5E6Db025C7495A3Fac1` | checksum、runtime、Factory 和 Router02 方法初检通过；Wrapped Native getter 为 `WOKB()` |
| OKIE V2 Router | `0x5B378bF43f63D6Bd1623D28d984549240EB7422e` | checksum、runtime、Factory/WOKB 和 Router02 方法初检通过 |
| 四个新增 V2 费率 | 用户提供 Potato/Dyor/XLS/OKIE 均为 `0.25%` | 链上 Router 数学验证：Potato/XLS/OKIE 为 `25 bps`；Dyor 实际为 `30 bps`，以链上行为修正；Uniswap V2 独立为 `30 bps` |
| QuickSwap Algebra V3 Router | `0x4B9f4d2435Ef65559567e5DbFC1BbB37abC43B57` | checksum、QuickSwap 官方部署页、双供应商 runtime 通过 |
| Algebra fee | 动态费率，无固定档位 | 仅作为 RouteFi Swap 路径协议事实；不进入流动性配置或费率 UI |
| GasPrice | 默认 / 中 `0.03` / 快 `0.1` / 即时 `0.5` gwei | 默认档实时读取；中映射现有 `standard` |
| RPC 1 | `https://rpc.ankr.com/xlayer/452888c29fef1821ce8a1f5934abaa0c16ac7fcab2e12549ba1af67a6491eb6b` | Chain ID、生产 Origin POST、HTTP Batch、CORS 初检通过 |
| RPC 2 | `https://rpc.ankr.com/xlayer/05487370960dbc399fd75508de1b8570f06f67b461919f655cf6bb36aefd1c4c` | Chain ID、生产 Origin POST、HTTP Batch、CORS 初检通过；与 RPC 1 同属 Ankr |
| Explorer | `https://www.oklink.com/zh-hans/x-layer/evm` | 页面及 `/tx/{hash}`、`/address/{address}` 拼接规则已验证 |
| 链图与 Explorer 图标 | `public/assets/chains/xlayer.webp` | 已优化为 `72×72 / 1.90KiB` 无损 WebP，通过链图预算 |

两个用户提供的 Ankr URL 已通过生产 Origin、Batch 和 CORS 检查。四条 URL 均按现有 endpoint 级模型独立测速、排序、冷却和回退；不新增 `supplier` / provider group 字段，也不共享健康度。为保持 quick 模式首次探测的来源多样性，RPC JSON 顺序固定为“Ankr 1、X Layer 官方 1、Ankr 2、X Layer 官方 2”。任何后续凭证轮换只更新 RPC JSON，不进入 Profile 或首屏静态闭包。

## 3. 多 RPC 只读核验

核验日期：2026-07-24。

### 3.1 官方链级事实

- X Layer 官方网络文档确认主网 Chain ID `196`、原生 Gas Token `OKB`，并列出官方 RPC `https://rpc.xlayer.tech` 与 `https://xlayerrpc.okx.com`。
- X Layer 官方当前架构文档将其描述为具有 Sequencer 的 OP Stack L2，因此 Handler 不能在未评估 Sequencer 风险时直接按 L1 模式禁用保护。
- 官方资料与最近 5,000 个区块的双 RPC 样本均显示约 `1,000ms` 出块时间。
- QuickSwap 官方部署页确认 X Layer Algebra 的 Factory 和 SwapRouter；本项目仅将其用于 RouteFi Swap 路径识别，不接入流动性管理。
- Chainlink 官方目录确认 X Layer OKB/USD Proxy 为 `0x4Ff345b18a2bF894F8627F41501FBf30d5C5e7BE`，`8` decimals、`86,400s` heartbeat、`0.5%` deviation，并标注为 High Market Risk。
- Chainlink 官方 L2 Sequencer Uptime Feed 文档确认 X Layer Proxy 为 `0x45c2b8C204568A03Dc7A2E32B71D67Fe97F908A9`。
- GeckoTerminal 的 X Layer network slug 为 `x-layer`。

来源：

- [X Layer network information](https://web3.okx.com/onchainos/dev-docs/xlayer/developer/build-on-xlayer/network-information)
- [X Layer architecture](https://web3.okx.com/zh-hans/onchainos/dev-docs/xlayer/developer/build-on-xlayer/about-xlayer)
- [QuickSwap contracts and addresses](https://docs.quickswap.exchange/overview/contracts-and-addresses)
- [Chainlink X Layer OKB/USD feed](https://data.chain.link/feeds/xlayer/xlayer/okb-usd)
- [Chainlink X Layer feed metadata](https://reference-data-directory.vercel.app/feeds-ethereum-mainnet-xlayer-1.json)
- [Chainlink L2 Sequencer Uptime Feeds](https://docs.chain.link/data-feeds/l2-sequencer-feeds)
- [GeckoTerminal X Layer](https://www.geckoterminal.com/x-layer/pools)
- [用户指定的 OKLink X Layer Explorer](https://www.oklink.com/zh-hans/x-layer/evm)

### 3.2 地址、runtime 与 Token metadata

用户 Ankr RPC 与 X Layer 官方 RPC 对下列地址返回一致的非空 runtime hash，且 EIP-1967 implementation/admin/beacon 三个标准槽当前均为空：

| 合约 | Runtime bytes |
| --- | ---: |
| WOKB | 3,474 |
| USDC | 1,550 |
| WETH | 5,802 |
| QuoteEngine | 13,777 |
| SwapExecutor | 22,092 |
| Uniswap V2 Router | 21,902 |
| Potato V2 Router | 23,897 |
| Dyor V2 Router | 23,801 |
| XLS V2 Router | 17,898 |
| OKIE V2 Router | 23,411 |
| QuickSwap Algebra Router | 12,697 |
| QuickSwap Algebra Factory | 13,503 |
| Multicall3 | 3,808 |
| Chainlink OKB/USD Proxy | 9,571 |
| Chainlink X Layer Sequencer Proxy | 9,484 |

Token metadata：

| 地址 | 链上 name | 链上 symbol | decimals |
| --- | --- | --- | ---: |
| `0xe538905cf8410324e03A5A23C1c177a474D59b2b` | Wrapped OKB | WOKB | 18 |
| `0x74b7F16337b8972027F6196A17a631aC6dE26d22` | USD Coin | USDC | 6 |
| `0x5A77f1443D16ee5761d310e38b62f77f726bC71c` | Wrapped Ether | WETH | 18 |

WOKB 的零金额 `deposit()` / `withdraw(0)` 以及 WOKB、USDC、WETH 对 SwapExecutor 的 `approve(spender, 0)` 均通过只读模拟。不得仅凭 symbol 把该 USDC/WETH 当作其他链资产；代码、文档和 UI 始终以 Chain ID `196 + address` 识别，不做跨链同名合并。

### 3.3 报价、执行与路径元数据

在用户 Ankr RPC 与 X Layer 官方 RPC 上获得相同结果：

- WOKB → USDC 的 `0.1 WOKB` exact-input 报价成功，输出 `7.940447 USDC`；exact-output 请求 `1 USDC` 成功，所需输入为 `0.012304571931192237 WOKB`。
- 原生 OKB → USDC 的 exact-input 与 exact-output 均可构造；SwapExecutor 的 `eth_estimateGas` 分别为 `409,162` 与 `413,948`，对应 `eth_call` 均成功。以上只是只读模拟，不代表已广播交易。
- QuoteEngine 返回的 route hash 与 `hashRoute(route)` 完全一致。
- 常用币与后续用户交易样本实际观察到三类 venue：
  - `venueKey=0xe1fff7275702fb7bdb38dec4d3e55fae9e8bcc7a7f1da9e828819f75bee600cb`、`protocolType=0`、pool `0x8BC3b18232DCEa4E10eCbCDE6d56F2C68Fe1F3C7`。该 pool 由 Potato Factory `0x630DB8E822805c82Ca40a54daE02dd5aC31f7fcF` 的 `getPair(WOKB, USDC)` 返回，因此冻结显示名为 `PotatoSwap V2`，图标使用 `/assets/pools/potatoswap.webp`。
  - `venueKey=0x4d54bdd82a67337865f543b126a788ce9b0fdfc11131e8a56134692fda52f854`、`protocolType=0`。2026-07-25 在固定区块 `66,190,226` 对用户提供的 NIUMA `0x87669801A1FaD6DAD9dB70d27Ac752f452989667` 执行 `USDC -> WOKB -> NIUMA` 只读报价时，该 leg 返回 pool `0xfeCB895879d7D8610759a5181BA49e11371E84F4`；pool 的 `factory()` 与 DYORSwap Factory `0x2CcaDb1e437AA9cDc741574bDa154686B1F04C09` 一致，因此冻结显示名为 `DYORSwap V2`，图标使用 `/assets/pools/dyorswap.webp`。
  - `venueKey=0xad0169d2ea53723b98b9d3998b523211cae89c519e3f0fc844f90e906f457b99`、`protocolType=6`，且该 key 等于 `keccak256("QUICKSWAP_ALGEBRA_V3")`。观察到的 USDC/WETH pool `0xac50cD06b1672E9E41E0D5EaaaD963eC3E49EA23` 与 Algebra Factory `poolByPair` 一致，因此冻结显示名为 `QuickSwap Algebra V3`，图标使用 `/assets/pools/QuickSwap.avif`。
- 当前 `protocol-label.ts` 的类型 `0..5` 和 BSC venue 表不是 X Layer 的事实来源。实现必须把显示名和图标解析改为按 Chain ID 加载的 venue metadata；BSC 表保持原行为，X Layer 显式支持 `protocolType=6`。未识别 venue 使用中性“交易路径”回退，不猜测 DEX，不向用户暴露 RouteFi、内部合约名或 `Protocol #N`。

### 3.4 V2 流动性与 Algebra Swap 路径验证

Router 返回的 Factory：

| DEX | Factory | Wrapped Native getter |
| --- | --- | --- |
| Uniswap V2 | `0xDf38F24fE153761634Be942F9d859f3DBA857E95` | `WETH() = WOKB` |
| PotatoSwap V2 | `0x630DB8E822805c82Ca40a54daE02dd5aC31f7fcF` | `WETH() = WOKB` |
| DYORSwap V2 | `0x2CcaDb1e437AA9cDc741574bDa154686B1F04C09` | `WETH() = WOKB` |
| XLS V2 | `0x717Ab5dE152bcB2F42BA10a6a087373db1A79F84` | `WOKB()`；`WETH()` 会 revert |
| OKIE V2 | `0xF1cBfB1b12408dEDbA6Dcd7BB57730bAef6584fB` | `WETH() = WOKB` |

五个 Router runtime 都包含通用 V2 的 `addLiquidity`、`addLiquidityETH`、`removeLiquidity`、`removeLiquidityETH` 和 supporting-fee-on-transfer 方法 selector。Factory `getPair`、非零 Pair 的 token/reserve/LP ABI 已验证；Router `getAmountOut` 的确定性链上数学结果为：

| DEX | 链上 swap fee | 结论 |
| --- | ---: | --- |
| Uniswap V2 | `30 bps` | 与标准 V2 一致 |
| PotatoSwap V2 | `25 bps` | 与用户参数一致 |
| DYORSwap V2 | `30 bps` | 与用户参数 `25 bps` 冲突，运行时必须使用链上 `30 bps` |
| XLS V2 | `25 bps` | 与用户参数一致 |
| OKIE V2 | `25 bps` | 与用户参数一致 |

费率只作为协议事实与展示字段，不能改写 add/remove 数学。真实余额 add/remove、fee-on-transfer 与授权流程仍留给人工小额写入验收。

QuickSwap Swap 路径识别地址：

| 合约 | 地址 | 核验结果 |
| --- | --- | --- |
| Algebra Factory | `0xd2480162Aa7F02Ead7BF4C127465446150D58452` | 双官方 RPC runtime 一致 |
| SwapRouter | `0x4B9f4d2435Ef65559567e5DbFC1BbB37abC43B57` | 与用户参数一致 |

Factory 已返回 WOKB/USDC、USDC/WETH、WOKB/WETH 三个 Algebra pool；该结果只用于确认 QuoteEngine 返回的 `protocolType=6` venue 身份。前端 Swap 继续只消费 RouteFi Route，不直接调用 Algebra Factory、Pool、Router 或 position 合约；流动性页面不得展示或管理 QuickSwap Algebra V3 池。

### 3.5 Oracle 与 Sequencer

- OKB/USD Proxy：`0x4Ff345b18a2bF894F8627F41501FBf30d5C5e7BE`；`description="OKB / USD"`、`decimals=8`、aggregator `0xA1173Df277e126567b5F67433c5cdc694E417B19`。两个官方 RPC 的 runtime hash 与最新轮次完全一致。
- Chainlink 官方 RDD 参数为 heartbeat `86,400s`、deviation `0.5%`、High Market Risk。因此 Handler 冻结 `MAX_ORACLE_STALE_SECONDS=86,400`；前端不得把该价格用于成交保护、借贷或清算。
- X Layer Sequencer Proxy：`0x45c2b8C204568A03Dc7A2E32B71D67Fe97F908A9`；`description="L2 Sequencer Uptime Status Feed"`、`decimals=0`、aggregator `0x95BcCbBBaCBB7ed224AC2EE38531f2467DF41Ea4`。双 RPC 返回 `answer=0`，表示采样时在线。
- Handler 沿用 `3,600s` 恢复宽限期，并严格验证 `answer`、`startedAt`、`updatedAt` 和 round。只读采样在线不代表永久可用；停机和恢复宽限边界必须由 Harness 覆盖。

### 3.6 RPC、区块时间与 Gas

- 两个用户 Ankr HTTP endpoint 均通过 `eth_chainId`、`eth_blockNumber`、HTTP Batch 和生产 Origin CORS 初检。
- `https://rpc.xlayer.tech` 与 `https://xlayerrpc.okx.com` 均通过 Chain ID、HTTP Batch、CORS 和相同 runtime 验证，冻结为两个官方 fallback endpoint。
- 当前 RPC Schema v2、测速、冷却和排序都以 endpoint 为单位；两个 Ankr endpoint 与两个官方 endpoint 均独立记录健康状态，不建立供应商分组或共享健康度。
- 最近 1,000 与 5,000 个块在两个官方 RPC 上均为平均 `1.000s`；候选 `expectedBlockTimeMs=1000`。
- 按统一公式 `floor(expectedBlockTimeMs / 0.3)`，候选活跃刷新周期为 `3,333ms`，报价缓存过期时间为 `6,666ms`。
- 最新块包含 `baseFeePerGas=0.02 gwei`，实时 `eth_gasPrice` 约 `0.020000001 gwei`。用户固定档 `0.03 / 0.1 / 0.5 gwei` 当前高于 base fee，但提交前仍须执行最新 base fee 门禁。

### 3.7 本地资产现状

| 资产 | 当前状态 |
| --- | --- |
| `public/assets/chains/xlayer.webp` | `72×72 / 1.90KiB` 无损 WebP，通过 |
| `public/assets/native/xlayer.png` | `144×144 / 653B`，通过 |
| `public/assets/tokens/196/usdc.webp` | `96×96 / 6.72KiB` 无损 WebP，通过 |
| `/assets/shared/weth.png` | X Layer WETH 与既有 WETH 原图字节完全相同，复用共享文件；Token 身份仍按 `196 + address` 隔离 |
| WOKB 图标 | 冻结复用 `public/assets/native/xlayer.png`，不新增远程首屏图片 |
| `public/assets/pools/dyorswap.webp` | `64×64 / 1.40KiB` WebP Q90，通过 |
| `public/assets/pools/okiev2.webp` | `106×105 / 2.36KiB` WebP Q90，通过 |
| `public/assets/pools/QuickSwap.avif` | `194×200 / 5.81KiB`，通过 AVIF 尺寸和字节检查 |
| `public/assets/pools/potatoswap.webp` | `256×256 / 8.23KiB` WebP Q90，通过 |
| `public/assets/pools/xls.webp` | `256×256 / 8.15KiB` WebP Q90，通过 |

当前 X Layer 自有图片已通过 `pnpm run check:static-assets` 的 PNG/JPEG/WebP/AVIF 字节与尺寸检查；后续不得恢复原始大图或复制共享 WETH。

## 4. 已冻结参数与剩余发布门禁

已冻结：

1. 默认输出币为 USDC `0x74b7F16337b8972027F6196A17a631aC6dE26d22`；默认 OKB → USDC 已通过真实链上报价。
2. SwapExecutor `0xADf8b491D43E0Fce4596927427c51d263D4B61cb` 同时为 approve spender。
3. 默认滑点为 `100 bps`；交易 deadline 复用共享 `EVM_SWAP_TRANSACTION_POLICY`，当前为 `1200 秒`（20 分钟）。
4. WOKB 复用 `/assets/native/xlayer.png`；Explorer 复用 `/assets/chains/xlayer.webp`。
5. V2 费率以链上结果为准：Uniswap `30`、Potato `25`、Dyor `30`、XLS `25`、OKIE `25 bps`。
6. Handler 使用 Chainlink OKB/USD `0x4Ff345b18a2bF894F8627F41501FBf30d5C5e7BE`、`8` decimals、`86,400s` stale 上限；Sequencer Feed 为 `0x45c2b8C204568A03Dc7A2E32B71D67Fe97F908A9`，恢复宽限 `3,600s`。
7. `taxSampleWei=1_000_000_000_000_000`（`0.001 OKB`）。该样本已通过 QuoteEngine 小额报价，按核验时 OKB/USD 约为 `0.08 USD`；部署后的精确充值额仍以 Handler 安全脚本计算结果为准。
8. Route venue 只按 X Layer QuoteEngine 实际返回值配置：当前冻结 PotatoSwap V2、DYORSwap V2 与 QuickSwap Algebra V3 三项；未知 venue 中性降级。
9. X Layer 流动性只配置 Uniswap、PotatoSwap、DYORSwap、XLS 和 OKIE 五个 V2；QuickSwap Algebra V3 不进入流动性配置。
10. Manifest 按 BSC 的 `tokenLists/tokenRankings` schema 注册 Chain ID `196`。资源或单项可选字段缺失时只隐藏对应字段/模块，不能阻塞 Swap、余额、Banner、其他榜单或其他链 UI。
11. venue key、协议类型、名称、图标与 explorer URL template 直接存入 X Layer `EvmRouteFiProfile`；不新增独立 `route-venues.ts` 或全局 venue metadata loader。
12. 接入期间不创建隐藏链状态。最终入口开放时一次性加入 descriptor、链地址、RPC、Registration 和 Registry，避免出现“已注册但不可选”的第二套链生命周期。

发布门禁进度：

1. 链上样本、固定 block、五个 V2 的正式来源与 ABI 证据已写入可重复
   运行的脚本和 fixture。
2. 五个 V2 的前端生命周期与交易构造已通过自动化；用户小额主网写入
   验收按用户要求留待后续逐笔执行。
3. X Layer Handler 已生成、测试、部署并精确充值；双 RPC 真实余额
   三阶段测税已完成。
4. 全量自动化、Chrome、性能和既有链回归已执行并通过；接入后的四项
   加载优化也已完成：资产清单、EVM deferred 文案、Liquidity 写入 runtime、
   Footer/Tooltip 均按实际使用阶段拆分。

X Layer 链图、专属 USDC 和四个新增 V2 池图已优化并通过静态资源预算；WETH 使用共享图片，OKB/WOKB 继续复用 653B PNG，QuickSwap 保持 AVIF。Manifest 内容生成、注册和发布由后端负责；前端只负责按约定 schema 消费、失败隔离和字段级降级，Manifest 缺失不得让 X Layer 或其他 UI 整体不可用。

发布门禁结论：前端与只读链上门禁全部通过，X Layer 网络入口已开放；
真实钱包写入验收由用户后续按人工清单补充。

接入后性能复核：`mobile-xlayer-authorized-fast4g` 在 Fast 4G + 4× CPU
下执行 3 次，Core Ready/LCP 中位数为 `1995/2864ms`，Core JS 为
`81.69KiB`，Core→LCP JS 为 `4.58KiB`，CLS 三次均为 `0.0007`；
forbidden resource、应用 console error、横向溢出、LCP 前 viem/crypto
和 Core 后大 runtime 同窗启动均为零。Control Chrome 已额外确认 X Layer
Swap、Liquidity、延迟 Footer 与首次意图 Tooltip。

## 5. 计划候选参数

以下 YAML 仅用于评审；尖括号项不得写入运行时代码：

```yaml
chain:
  chainId: 196
  key: xlayer
  name: X Layer
  iconFile: /assets/chains/xlayer.webp
  nativeCurrency:
    name: OKB
    symbol: OKB
    decimals: 18
  wrappedNative:
    address: 0xe538905cf8410324e03A5A23C1c177a474D59b2b
    symbol: WOKB
    decimals: 18
    weth9Compatible: true
  explorer:
    url: https://www.oklink.com/zh-hans/x-layer/evm
    iconFile: /assets/chains/xlayer.webp
  expectedBlockTimeMs: 1000
  refreshIntervalMs: 3333
  quoteFreshnessMs: 6666
  geckoNetwork: x-layer
  multicall3: 0xcA11bde05977b3631167028862bE2a173976CA11
  feeConfigVersion: "1"

commonTokens:
  defaultTokenOut: 0x74b7F16337b8972027F6196A17a631aC6dE26d22
  items:
    - { kind: native, symbol: OKB, name: OKB, decimals: 18, iconFile: /assets/native/xlayer.png }
    - { address: 0xe538905cf8410324e03A5A23C1c177a474D59b2b, symbol: WOKB, decimals: 18, iconFile: /assets/native/xlayer.png }
    - { address: 0x74b7F16337b8972027F6196A17a631aC6dE26d22, symbol: USDC, decimals: 6, iconFile: /assets/tokens/196/usdc.webp }
    - { address: 0x5A77f1443D16ee5761d310e38b62f77f726bC71c, symbol: WETH, decimals: 18, iconFile: /assets/shared/weth.png }

routeFi:
  quoteEngine: 0x63b97Dd0166818ca02105D61700D006d6dA64279
  swapExecutor: 0xADf8b491D43E0Fce4596927427c51d263D4B61cb
  approvalSpenderIsSwapExecutor: true
  defaultSlippageBps: 100
  defaultDeadlineSeconds: EVM_SWAP_TRANSACTION_POLICY.defaultDeadlineSeconds
  # 以下 metadata 是 EvmRouteFiProfile 的组成部分，与 RouteFi 地址同 chunk 加载。
  venueMetadata:
    "0xe1fff7275702fb7bdb38dec4d3e55fae9e8bcc7a7f1da9e828819f75bee600cb":
      { protocolType: 0, label: PotatoSwap V2, iconFile: /assets/pools/potatoswap.webp }
    "0x4d54bdd82a67337865f543b126a788ce9b0fdfc11131e8a56134692fda52f854":
      { protocolType: 0, label: DYORSwap V2, iconFile: /assets/pools/dyorswap.webp }
    "0xad0169d2ea53723b98b9d3998b523211cae89c519e3f0fc844f90e906f457b99":
      { protocolType: 6, label: QuickSwap Algebra V3, iconFile: /assets/pools/QuickSwap.avif }
  unknownVenueLabel: 交易路径

liquidity:
  estimateContractGasBeforeSubmit: true
  dexes:
    - { key: uniswap-v2, label: Uniswap V2, enabled: true, compatibility: v2, factory: 0xDf38F24fE153761634Be942F9d859f3DBA857E95, router: 0x182a927119D56008d921126764bF884221b10f59, wrappedNative: 0xe538905cf8410324e03A5A23C1c177a474D59b2b, swapFeeBps: 30, sourceUrl: <Phase 0 verified source URL>, verifiedAt: <evidence date> }
    - { key: potatoswap-v2, label: PotatoSwap V2, enabled: true, compatibility: v2, factory: 0x630DB8E822805c82Ca40a54daE02dd5aC31f7fcF, router: 0xEFeeC38B53895D8228e2D63AE6e467C0AD6cd629, wrappedNative: 0xe538905cf8410324e03A5A23C1c177a474D59b2b, swapFeeBps: 25, sourceUrl: <Phase 0 verified source URL>, verifiedAt: <evidence date> }
    - { key: dyorswap-v2, label: DYORSwap V2, enabled: true, compatibility: v2, factory: 0x2CcaDb1e437AA9cDc741574bDa154686B1F04C09, router: 0x7cCc1e278aCA552a1280af2fd44920C645caad35, wrappedNative: 0xe538905cf8410324e03A5A23C1c177a474D59b2b, swapFeeBps: 30, sourceUrl: <Phase 0 verified source URL>, verifiedAt: <evidence date> }
    - { key: xls-v2, label: XLS V2, enabled: true, compatibility: v2, factory: 0x717Ab5dE152bcB2F42BA10a6a087373db1A79F84, router: 0x8c3ceaBeBc63294704Eca5E6Db025C7495A3Fac1, wrappedNative: 0xe538905cf8410324e03A5A23C1c177a474D59b2b, wrappedNativeGetter: WOKB, swapFeeBps: 25, sourceUrl: <Phase 0 verified source URL>, verifiedAt: <evidence date> }
    - { key: okie-v2, label: OKIE V2, enabled: true, compatibility: v2, factory: 0xF1cBfB1b12408dEDbA6Dcd7BB57730bAef6584fB, router: 0x5B378bF43f63D6Bd1623D28d984549240EB7422e, wrappedNative: 0xe538905cf8410324e03A5A23C1c177a474D59b2b, swapFeeBps: 25, sourceUrl: <Phase 0 verified source URL>, verifiedAt: <evidence date> }

gas:
  mode: legacy-gas-price
  fixedPriceMinimum: latest-block-base-fee
  presets:
    - { key: standard, gwei: "0.03" }
    - { key: fast, gwei: "0.1" }
    - { key: instant, gwei: "0.5" }

rpc:
  probeIntervalMs: 1000
  httpNodes:
    - { id: <generated by pnpm rpc:add>, url: <user Ankr RPC 1>, verifiedChainId: 196, batchSupported: true, disabled: false }
    - { id: h196-rpc, url: https://rpc.xlayer.tech, verifiedChainId: 196, batchSupported: true, disabled: false }
    - { id: <generated by pnpm rpc:add>, url: <user Ankr RPC 2>, verifiedChainId: 196, batchSupported: true, disabled: false }
    - { id: h196-xlayerrpc, url: https://xlayerrpc.okx.com, verifiedChainId: 196, batchSupported: true, disabled: false }
  wssNodes: []

handler:
  nativeUsdOracle: 0x4Ff345b18a2bF894F8627F41501FBf30d5C5e7BE
  nativeUsdOracleDecimals: 8
  maxOracleStaleSeconds: 86400
  sequencerFeed: 0x45c2b8C204568A03Dc7A2E32B71D67Fe97F908A9
  sequencerGracePeriodSeconds: 3600
  taxSampleWei: 1000000000000000

staticData:
  manifestChainId: "196"
  schemaReference: bsc
  optionalResources: [tokenLists, tokenRankings]
  failurePolicy: hide-failed-resource-only
```

## 6. 分阶段开发计划

### Phase 0：参数冻结与安全门禁

已完成的只读冻结项：

1. 为 Token、报价/交易合约、DEX、Oracle、Sequencer、Multicall 地址记录 Chain ID、EIP-55、双供应商 runtime hash、标准 Proxy 槽和核验日期。
2. 完成 WOKB `deposit/withdraw(0)`、三种 ERC-20 授权、QuoteEngine exact input/output、`hashRoute`、SwapExecutor 原生 OKB 模拟和 spender 验证。
3. 完成五个 V2 的 Factory/Pair/Router ABI 和实际费率验证；Dyor 已按链上结果从用户参数 `25 bps` 修正为 `30 bps`。
4. 完成 Algebra Factory/Pool 的路径身份只读验证，并确认 QuoteEngine 实际返回 `protocolType=6`；该事实只用于 Swap venue metadata。
5. 完成 Chainlink OKB/USD 与 X Layer Sequencer Feed 地址、ABI、最新轮次、heartbeat/stale/grace 参数冻结。
6. 完成通用 Multicall3、OKLink `/evm/tx`/`/evm/address` 路径、Gecko slug、区块时间、Gas 与四 RPC 基础能力验证。

Phase 0 证据文件：

1. [x] 本节链上样本已固化为可重复运行的只读验证脚本及 fixture，文档不再是唯一证据。
2. [x] 五个 V2 已保存 OKLink Explorer 地址来源，并由固定区块 runtime、Router/Factory/Pair ABI 与 `getAmountOut` 行为共同验证；链上行为与网页标签冲突时继续以 runtime 和行为测试为准。
3. X Layer 链图、专属 USDC 与 PotatoSwap/DYORSwap/XLS/OKIE 已生成最终 WebP，WETH 使用共享资源，WOKB 复用本地 X Layer 原生币 PNG；后续资产改动继续要求 `pnpm run check:static-assets` 通过。

门禁结果：`pnpm run validate:xlayer:candidate` 已分别在一个 Ankr endpoint
和一个 X Layer 官方 endpoint 上得到一致结果；这是证据来源要求，不改变
endpoint 级健康模型。脚本要求通过 `XLAYER_ANKR_RPC_URL` 注入用户 endpoint，
不会把凭证复制进候选代码或验证报告。

### Phase 1：共享 V2 流动性能力扩展

- [x] 扩展 `LiquidityDexType`，增加 `potatoswap-v2`、`dyorswap-v2`、`xls-v2`、`okie-v2`。
- [x] 四个新类型只映射到现有 `V2LiquidityAdapter`，未复制 Adapter。
- [x] 复用已有可选 `swapFeeBps`，仅用于展示和明确协议事实；不改变 add/remove 数学或影响既有链。
- [x] XLS 的 `WOKB()` 差异只进入固定区块验证；运行时继续使用候选 Profile 明确的 `wrappedNative`。
- [x] V2 流动性授权 spender 分别为各自 Router，未复用 SwapExecutor。
- [x] QuickSwap Algebra V3 未进入 `LiquidityDexType`、Liquidity Profile、Adapter、动态费率 UI 或 position 状态。

回归门禁：

- BSC Pancake/FST/Uniswap、Base/Ethereum/Arbitrum Uniswap V2/V3 行为和类型断言不变。
- X Layer 流动性 DEX 列表只出现五个 V2，不出现 QuickSwap Algebra V3。
- 不允许 QuickSwap Router、Factory 或其他 Algebra 地址进入流动性 Profile。
- Phase 1 已完成且未产生可见网络入口；五个 V2 仍必须共同通过 Phase 6/7
  后才允许上线。候选配置位于
  `src/ecosystems/evm/config/profiles/xlayer/liquidity.ts`，只由针对性测试
  直接安装，生产 descriptor、RPC、Registration 与 Registry 保持不变。

### Phase 2：X Layer Handler 候选

状态：已完成。`ca/xlayer/` 候选、部署空记录、提款保护、安全 Harness、
双 RPC internal-anchor 与安全脚本均已落地。Ankr 与官方 RPC 验证通过，
creation/runtime 为 `15,399 / 15,321` bytes；固定区块的 QuickSwap
Algebra 直连 `adapterData` 已冻结，并通过协议类型 `6` 的严格反向路径
三阶段测税。候选现已部署、充值并通过双 RPC 真实余额链上只读验收，
生产入口保持关闭。

创建：

```text
ca/xlayer/
  Handler.sol
  README.md
  .env.example
  remix.config.json
  deployments/x-layer-mainnet.json
  scripts/handler-deployment-config.mjs
  scripts/validate-internal-anchor-price.mjs
  scripts/validate-handler-security.mjs
  scripts/withdraw-handler-assets.mjs
  scripts/withdraw-handler-assets.test.mjs
  test/HandlerValidationHarness.sol
```

以 Arbitrum 当前已验收 Handler 为代码基线，并逐项修改：

- 构造函数 Chain ID 改为 `196`，Wrapped Native 改为 WOKB。
- 使用已冻结的 OKB/USD `0x4Ff345b18a2bF894F8627F41501FBf30d5C5e7BE`、`86,400s` stale、Sequencer `0x45c2b8C204568A03Dc7A2E32B71D67Fe97F908A9`、`3,600s` grace 和 `0.001 OKB` 测税样本。
- 现价入口保持 `getTokenPrices(address quoteEngine, address[] tokens)`；QuoteEngine 必须由前端当前链 RouteFi Profile 传入。
- Handler runtime 不保存 QuoteEngine、SwapExecutor、spender 或任何 RouteFi 地址。所有涉及报价或执行合约的方法都由调用方传入本次 X Layer Profile 的完整合约地址；Handler 只固定链级 WOKB、Oracle、Sequencer 与安全阈值。
- OKB/WOKB 直接使用 OKB/USD Oracle；其他代币使用约 10 美元等值 WOKB 独立询价，与用户当前交易路径、方向和金额解耦。
- V2/已支持 spot reader 的全部 leg 可读时返回 `POOL_SPOT`；Algebra、未知 venue 或 pool 读取失败时，只要小额询价合法正值就返回 `QUOTE_ESTIMATE`。
- `POOL_SPOT` 和 `QUOTE_ESTIMATE` 都是可展示成功；均不得参与交易 `minOut`、授权、借贷或清算。
- 单个 token 失败不得整批 revert；Handler 当前价失败不得阻断 RouteFi 报价、授权或交易。
- 当前价使用独立 direct `eth_call`、`batch:false`，不进入 Multicall3/JSON-RPC Batch。
- 测税继续严格执行买入、反向卖出、转账三阶段。对 QuoteEngine 已返回的 Potato V2 与 QuickSwap Algebra V3，必须实现并验证同池反向 route；无法安全反转的未知协议返回 `unavailable`，不能猜 adapterData，也不能阻断普通报价与交易。
- 生成 source/creation/runtime hash，检查 EIP-170、owner immutable、编译配置和命名无其他链残留。

本阶段只产出候选、脚本、测试和部署前审查，不部署、不充值。

### Phase 3：用户部署、充值与链上验收

状态：已完成。2026-07-25 已验证用户部署并充值的 Handler：

- 地址：`0xF8E8bbb159D552Af62A1085Ae18F90d70F7c8D17`
- [部署交易 `0xd5e850da…e1d3e40`](https://web3.okx.com/zh-hans/explorer/x-layer/evm/tx/0xd5e850da1a909197a577f2fac528f73fcb5cfddb5f6f54077e87fa0e8e1d3e40)
- X Layer Chain ID `196`，receipt 成功，交易为直接合约创建。
- 本地 creation 与部署输入一致；runtime 为 `15,321` bytes，hash 为
  `0x43e5005d51f868fccaa8f2dee052a0d428a66f08bb08455bc60c6b50abc4d9b6`。
- deployer 与 immutable owner 均为
  `0xAD9ed10Fac1926001FEc9F84bf39625f671bd4d1`，EIP-1967
  implementation/admin/beacon 三槽均为零。
- 充值交易：
  [`0xb646bdc…799b05f`](https://web3.okx.com/zh-hans/explorer/x-layer/evm/tx/0xb646bdc216700921d1b49adab133090a96f84cb96b1cfba1da633e541799b05f)。
- 用户 Ankr endpoint、X Layer 官方 RPC 与 OKX Explorer 结果一致：
  发送方为已验证 owner，接收方为上述 Handler，value 精确为
  `1,000,000,000,000,000 wei`（`0.001 OKB`），input 为 `0x`，
  receipt 成功，当前余额精确为 `0.001 OKB`。
- 两个 RPC 使用真实余额完成买入、反向卖出、转账三阶段 `eth_call`，
  均返回 `statusBits=7`、`failedStage=0`，调用前后余额不变。

下列第 1–8 步已全部完成；未签名或广播任何项目侧交易。

1. 候选通过后通知用户用与既有 Handler 相同的钱包手动部署，构造参数为空。
2. 用户提供 Handler 地址与完整部署交易 hash。
3. 双供应商核对 receipt、Chain ID、creation/runtime、source hash、immutable owner 和 EIP-1967 非代理槽。
4. 先用未充值部署地址验证 Oracle、Sequencer、internal-anchor、`POOL_SPOT`、`QUOTE_ESTIMATE`、单 token 隔离和提款权限。
5. 根据 Phase 0 冻结值通知用户精确充值；本项目不代为转账。
6. 用户提供充值 hash，验证目标、value、calldata、receipt 和真实余额。
7. 用真实余额完成买入/卖出/转账三阶段 `eth_call`，要求状态全通过且调用前后余额不变。
8. 更新 `deployments/x-layer-mainnet.json`，前端 Profile 仅使用同一已验收地址。

### Phase 4：候选 Profile 与最终链级启用

状态：候选与最终启用均已完成。Gas、Token、RouteFi、Handler、
五个 V2 Liquidity Profile 与 Potato/DYOR/QuickSwap 链级 venue metadata
已建立；生产测试明确断言 Chain ID `196` 同时存在于 descriptor、
`SUPPORTED_CHAINS`、四个生产 RPC、Registration 与 Registry。

候选 Profile：

```text
src/ecosystems/evm/config/profiles/xlayer/gas.ts
src/ecosystems/evm/config/profiles/xlayer/tokens.ts
src/ecosystems/evm/config/profiles/xlayer/routefi.ts
src/ecosystems/evm/config/profiles/xlayer/liquidity.ts
src/ecosystems/evm/config/profiles/xlayer/handler.ts
```

要求：

- 候选阶段 Profile 只由针对性测试直接导入；最终启用已按原子提交要求同步修改 `EVM_CHAIN_DESCRIPTORS`、`SUPPORTED_CHAINS`、`src/ecosystems/evm/config/chains.ts`、生产 RPC JSON 与生产 Chain Registry。
- 扩展 `EvmRouteFiProfile`，让 `venueMetadata` 与 `unknownVenueLabel` 成为 RouteFi Profile 字段；X Layer 的三个已验证 venue key 直接写入 `profiles/xlayer/routefi.ts`，不得创建独立 `route-venues.ts` 或新的 metadata loader。
- 协议名称与图标解析接收当前链的 RouteFi Profile：BSC 继续使用既有结果，X Layer 支持 `protocolType=6`；不得把 `protocol-label.ts` 的 BSC 映射直接扩成全链真相。未知 key 使用 Profile 的中性回退。
- Selection 复用 `routefi-only-selection-capability`，保持 `poolDetection=false`。
- Handler 复用共享 internal-anchor ABI，价格调用只传 QuoteEngine 与 token 列表。
- 风险检测只请求经验证支持 X Layer 的 GoPlus；不加载 Honeypot 客户端、不展示 Honeypot 来源。
- 所有面向用户的错误必须使用“当前交易路径暂不支持”“暂未找到可用报价”等业务语言，不暴露 RouteFi、Multicall item、内部函数名或合约实现细节。
- 补齐中英文网络、DEX、静态数据不可用和用户错误文案，并通过 `check:i18n`。

最终启用提交必须原子包含：

- `src/config/evm-chains.ts` 增加 `196 / xlayer / X Layer / xlayer.webp`；`src/config/networks.ts` 继续从 descriptor 派生，不复制列表。
- `src/ecosystems/evm/config/chain-addresses.ts` 与 `src/ecosystems/evm/config/chains.ts` 增加 Chain ID `196`。
- `src/ecosystems/evm/config/registrations/xlayer.ts` 顶层只包含 descriptor、轻量地址与 Profile loader，Token/Gas/RouteFi/Handler/Liquidity 合并为独立 `evm-profile-xlayer` chunk。
- `src/ecosystems/evm/assets/asset-manifest.ts` 增加 X Layer chain/native/token 与 PotatoSwap、DYORSwap、XLS、OKIE、QuickSwap 本地图标映射；缺图时保留名称，不发起远程首屏图片请求。
- `src/config/rpc-nodes.json` 按 Schema v2 加入四个 endpoint；`src/ecosystems/evm/config/chain-registry.ts` 注册 X Layer。
- Phase 1–7、Handler 部署/充值和完整回归已通过。提交落地后 X Layer 立即成为正常可选网络，不存在隐藏链、禁用 Registration 或中间 Registry 状态。

Manifest 前端契约：

- 后端负责按 BSC Manifest 的 `tokenLists/tokenRankings` 结构生成、注册和发布 Chain ID `196` 资源；前端不新增生成或发布流程。common token 仍来自本地动态 Profile，不能等待 Manifest 才可用。
- Manifest、token list 或榜单整体 404/超时/校验失败时，沿用 last-known-good；冷缓存失败只把对应功能标记为 `unavailable` 并隐藏，不阻塞 Swap、钱包、余额、Banner、流动性或其他链。
- 单项缺少图片、价格、涨跌幅、成交量、流动性、排名扩展字段时只隐藏该字段；保留能通过地址与基础 metadata 校验的项目。
- 前端只需在网络入口开放前通过成功、缺失、缺字段和失败注入测试；不等待或执行后端发布任务。

### Phase 5：Gas、RPC 与加载优化

Gas：

- 默认档实时读取 `eth_gasPrice`；设置弹层最多显示小数点后 3 位，原始 Wei 不截断。
- 用户选择默认 Gas 且存在活动金额时，GasPrice 加入 Handler 现价 `3,333ms` tick；固定档不轮询。
- approve/swap、普通发送、Native MAX、EIP-5792 和 V2 流动性共用同一最终 Gas 解析。
- 每笔流动性估算前即时刷新默认 Gas；新区块 base fee 抢先时仅在确认未广播后刷新并重试一次。
- 固定档低于最新 base fee 时阻止提交并提示用户切换档位，禁止静默抬价。
- 验证 X Layer OP Stack L1 data/operator fee 是否已包含在 `eth_estimateGas` 或额外 fee API 中；Native MAX 必须预留完整 L2 执行费和 L1 数据费。

RPC/加载：

- 切到 X Layer 时 quick probe 与 EvmShell/Profile 并行；现有 quick 逻辑仍只探测配置顺序中的前两个 endpoint，因此顺序固定为“Ankr 1、X Layer 官方 1、Ankr 2、X Layer 官方 2”。
- 健康度、冷却、排序与回退都按 endpoint ID 独立维护；不新增供应商字段或共享健康度。来源多样性只通过 endpoint 配置顺序和 Phase 0 证据矩阵表达。
- full probe 继续在主内容/Banner 后 delayed idle，后台页暂停；不得因新链增加首屏并发。
- 默认 Gas 与 Handler 价格复用调度 tick，但保持独立 direct call 和失败隔离。
- 把 X Layer RPC 域名、WOKB、常用代币、RouteFi、Handler、DEX 地址加入首屏 forbidden symbols。
- 验证其他链冷启动不会加载 `evm-profile-xlayer` 或 X Layer RPC；项目不得生成 Algebra 流动性 Adapter chunk。

### Phase 6：自动化与回归矩阵

静态/单元：

- 候选阶段测试直接导入 X Layer Profile，并断言生产 `SelectableEvmChainId`、descriptor、RPC JSON 与 Registry 中均不存在 Chain ID `196`；最终启用提交再断言四者原子出现且 legacy chain 一致。
- X Layer Profile 地址、metadata、默认币、Gas、刷新参数、RouteFi、Handler 与五个 V2；断言流动性配置中不存在 Algebra。
- `EvmRouteFiProfile` 内嵌 venue metadata：BSC 既有映射不变；X Layer Potato/DYOR/QuickSwap 名称和图标命中，`protocolType=6` 可显示，未知 key 使用中性回退；Bundle 中不得产生独立 `route-venues` chunk。
- Handler ABI 精确解码，只允许 `getTokenPrices(address,address[])`。
- 任意非主币输入和与当前交易无关的 token 仍可独立定价。
- V2 spot 返回 `POOL_SPOT`；Algebra/未知 spot reader 返回 `QUOTE_ESTIMATE`。
- Honeypot Chain ID `196` 保持 unsupported，GoPlus 失败仅作为候补源失败。
- X Layer 与 BSC/Base/Ethereum/Arbitrum Profile、缓存、RPC、Gas、allowance、position 两两隔离。
- RPC Schema v2、四个 endpoint 的稳定 ID/链号/Batch 能力及 endpoint 级健康状态隔离；同来源 URL 之间也不得共享冷却。
- Profile 完整性断言按各链实际启用的 DEX 类型校验；X Layer 只要求五个 V2，不得沿用“每条生产 EVM 链必须有 V3”的假设。
- Potato/XLS 图片预算、首屏 forbidden、Bundle chunk 归属。
- Manifest 覆盖 BSC 同结构成功、Chain ID `196` 缺 entry、404、超时、缺单项字段、单项非法和 last-known-good；任何失败都不得阻塞其他 UI。
- 入口门禁测试：缺 Handler、未充值、任一已配置 V2 或核心回归失败时，X Layer 均不可选；Manifest 缺失只隐藏对应远程内容，不影响网络、Swap 和流动性入口；QuickSwap Algebra V3 不出现在流动性入口。

命令：

```bash
pnpm run lint
pnpm run test:unit
pnpm run check:rpc-config
pnpm run check:i18n
pnpm run check:static-assets
pnpm run build
pnpm run report:bundle
pnpm run check:full
pnpm run validate:handler:xlayer
pnpm run test:handler:xlayer-withdraw
```

性能矩阵：

- X Layer 未授权/已授权冷启动。
- BSC、Base、Ethereum、Arbitrum、Solana 分别与 X Layer 双向热切链。
- X Layer 五个 V2 页面及其按需 Profile chunk。
- Fast 4G + 4× CPU 每个场景至少 3 次取中位数。

不得造成既有链 Core JS、Core Ready、横向溢出、控制台错误或 Core 后大 runtime burst 回退；X Layer 入口开放前必须证明五个 V2 流动性与 RouteFi Swap 路径同版本可用。

### Phase 7：Chrome 与人工主网验收

只读：

- 网络列表、链图、添加/切链、OKLink 跳转。
- OKB → USDC 默认报价、常用代币 metadata/余额/图片。
- RouteFi exact input/output、错误映射、Handler 候补和风险检测。
- 默认 Gas 动态刷新、固定 Gas/base fee 门禁、完整费用估算。
- 五个 V2 pair/position；流动性 DEX 列表不出现 QuickSwap Algebra V3。
- Manifest token list/榜单正常、缺字段和完全不可用三种状态；不可用时其他 UI 正常。
- 既有链往返后的 quote、allowance、Gas、pool、position、pending action 和缓存隔离。
- 旧移动设备样式、横向溢出和控制台。

人工写入清单已创建于
`docs/manual-verification/x-layer-mainnet.md`，由用户逐笔确认：

- 小额 OKB ↔ USDC。
- ERC-20 approve 目标严格等于已冻结 spender。
- Exact Input/Exact Output 与支持钱包的 EIP-5792。
- 各 V2 添加/移除流动性。
- 用户拒签、余额不足、固定 Gas 不可用、RPC fallback、全部节点不可用和确定性 revert。

只有本节只读与人工写入清单全部完成后，才执行生产 Registry 的最终开放改动。

## 7. 提交拆分

建议保持可回滚：

1. `docs: add X Layer integration plan`
2. `feat: add X Layer V2 liquidity types`
3. `feat: add X Layer Handler deployment candidate`
4. `test: add X Layer Handler validation gates`
5. `feat: add X Layer candidate profiles and manifest fallback`
6. `test: add X Layer runtime, manifest and first-screen gates`
7. `docs: add X Layer manual verification`
8. `feat: enable X Layer production entry`（仅在五个 V2、Handler、Manifest 前端容错与全部回归同时通过后；原子加入 descriptor、链地址、RPC、Registration 与 Registry）

不得把 V2 流动性能力、Handler 候选、用户部署地址、生产 Registry 和真实交易混成一个提交。

## 8. 完成定义

X Layer 接入完成必须同时满足：

- 第 4 节全部参数已冻结，Dyor 费率使用链上实测 `30 bps`；
- 所有地址具备 checksum、正式来源、双供应商 runtime、身份和 Proxy 证据；
- RouteFi ABI、spender、报价、模拟执行和用户友好错误映射通过；
- 五个 V2 的实际 fee 与 Router/Factory/Pair 行为通过；
- QuickSwap Algebra V3 仅作为 RouteFi Swap venue 可识别并可执行，不出现在流动性配置、池列表或 position 生命周期中；
- OKB/USD Oracle 与 Sequencer 策略通过安全审查；
- Handler 由用户部署、充值并通过 owner/runtime/非代理、任意 token internal-anchor、双成功来源和真实余额三阶段测税；
- 前端只在 Handler、五个 V2 流动性生命周期、RouteFi Swap、Manifest 前端容错与完整回归全部验收后原子启用 Chain ID `196`，不引入隐藏链或禁用 Registration；Manifest 内容生成与发布由后端独立负责；
- 默认 Gas、base fee、L1 数据费和 Native MAX 通过；
- RPC 按 endpoint ID 独立测速、冷却、排序和 fallback，公开凭证策略已确认；同供应商 endpoint 不共享健康度；
- X Layer 使用动态 Profile/chunk，其他链不加载其地址和 runtime；
- 链级 venue metadata 内嵌于 `EvmRouteFiProfile`，不产生独立 loader 或 chunk；
- Manifest 使用 BSC 同结构，缺资源或缺字段只降级对应功能，不阻塞其他 UI；
- 静态资源、单元测试、构建、Bundle、首屏和 Chrome 全部通过；人工主网
  写入清单按用户明确安排保留为后续验收记录；
- BSC、Base、Ethereum、Arbitrum One、Solana 无功能和性能回退。
