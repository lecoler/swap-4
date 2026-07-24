# Arbitrum One 主网接入开发计划

更新时间：2026-07-24

状态：Phase 0～5 的代码与只读门禁已完成。Handler 已部署、精确充值 `0.0001 ETH` 并通过 funded 验收；前端 Profile、RPC、Chain Registry、自动化和构建门禁已启用。剩余范围仅为真实钱包 Swap/Liquidity 等写入的人工验收，本计划不授权自动授权代币、签名或广播交易。

依据：

- [`../evm-chain-integration-standard.md`](../evm-chain-integration-standard.md)
- [`../ecosystem-runtime-boundary.md`](../ecosystem-runtime-boundary.md)
- [`../frontend-reuse-guide.md`](../frontend-reuse-guide.md)
- [`../rpc-node-management.md`](../rpc-node-management.md)
- [`../performance-budget.md`](../performance-budget.md)

## 1. 接入结论

Arbitrum One 可按“标准 EVM 链”接入，继续复用现有 EVM Swap、RouteFi-only selection capability、Handler internal-anchor 定价、通用 Uniswap V2/V3 Liquidity Adapter、钱包、Gas、交易记录和共享 UI。链级差异只进入 descriptor、Registration、Feature Profile、RPC JSON、静态资产与 `ca/arbitrum/` Handler 候选。

硬性边界：

1. 不复制 Base 或 Ethereum 页面、hook、RouteFi 执行器、V2/V3 Adapter。
2. Handler 未部署并通过部署后只读验收前，不把 Chain ID `42161` 注册为生产可选网络，不向前端 Handler Profile 写零地址、临时地址或环境变量占位。
3. 新链 Profile 必须动态加载；Arbitrum RPC、Token、RouteFi、Handler、Liquidity 地址不得进入 App/entry 首屏静态闭包。
4. BSC、Base、Ethereum、Solana 的默认网络、默认币对、Gas 配置、缓存、Handler、Liquidity 和加载性能不得改变。
5. 所有真实主网写入由用户逐笔确认并操作；自动化阶段只执行本地测试与链上只读调用。

### 1.1 Handler 复审结论

Arbitrum Handler 必须以当前已部署并完成 funded 验收的 Base/Ethereum internal-anchor 版本为基线，不得从旧 route-aware 原型或早期候选复制。为避免重复出现 Base/Ethereum 接入阶段的问题，冻结以下规则：

1. 当前价与用户交易完全解耦。前端只调用 `getTokenPrices(quoteEngine, tokens)`；不得把当前用户报价、交易方向、输入金额、Route 或 routeHash 作为调用前提。即使用户正在执行 `token -> USDC`、`token -> ETH` 或其他非主币输入交易，也必须能对任意待展示 token 独立计算当前价。
2. WETH 只是 Handler 内部价格探针的 USD 锚点，不要求用户交易路径经过 WETH。Handler 自行执行约 10 美元等值的 `WETH -> token` 路径发现，并按完整多腿 Route 累积 spot；用户交易 Route 与该探针 Route 不得混用。
3. V2/V3 全部 leg 可读时返回 `status=OK/source=POOL_SPOT`；V4、Infinity、Custom Router、Native Bridge、未知协议或池读取失败时，只要 QuoteEngine 返回合法正结果，就返回 `status=OK/source=QUOTE_ESTIMATE`。前端必须把两种 source 都当作可展示成功结果，不能只接受 `POOL_SPOT`。
4. QuoteEngine 地址由当前链 RouteFi Profile 在每次当前价调用中传入；Handler runtime 不保存 QuoteEngine、SwapExecutor 或其他 RouteFi 地址。测税入口继续由调用方传入完整 `RouteFiContracts`。
5. Arbitrum 前端直接复用共享 `handler-internal-anchor-price-abi.ts`、`handlerSupportsInternalAnchorPrice()` 和 Handler 价格客户端，不新增链专属价格 ABI、route-aware 分支或 BSC legacy 回退。
6. 当前价使用独立 direct `eth_call`，显式 `batch:false`，不得进入 Multicall3/JSON-RPC Batch；它与用户 RouteFi quote 分开调度、分开失败、共享 RPC failover 能力。当前价失败只能保留候补价格，不能阻断报价、授权或交易。
7. Handler Profile 激活必须原子更新地址、`priceMode=internal-anchor`、schema/cache key 与调用参数。价格缓存上下文只绑定 Handler schema 和 token 集合，不绑定用户 routeHash；测税缓存同样由新 schema 隔离旧证据。
8. 部署后门禁必须同时核对部署交易、充值交易、creation/runtime、immutable owner、EIP-1967 非代理槽和真实余额。只有 deployed + funded + live internal-anchor price + 真实余额三阶段测税全部通过后，才允许注册 Chain ID `42161`。

### 1.2 当前执行记录

- 分支：`feature/arbitrum-one-integration`
- 候选源码：`ca/arbitrum/Handler.sol`
- 已核验 Handler：`0xF8E8bbb159D552Af62A1085Ae18F90d70F7c8D17`
- 部署交易：`0x6d5802443df992189588b89d58bc5b9d2f6eb7602647badfefefd8208bc32f98`
- 部署记录：`ca/arbitrum/deployments/arbitrum-one-mainnet.json`
- 部署前审查：[`../audits/arbitrum-handler-predeploy-audit.md`](../audits/arbitrum-handler-predeploy-audit.md)
- source SHA-256：`ee7c7d256293107ed7f6e0c9f3dbc9f8918243bc940b9b42e7f152fad5738d7f`
- creation：15,298 bytes，hash `0x41d12c2d969548a6c451ededd7c654efd669af8b452f8885a964f1a0a69b465a`
- 注入预期 owner 后 runtime：15,219 bytes，hash `0xa451250b21ab88d1e0fa2e6547bc6301e740896d14495a2f0217cf8bfe660ff6`
- PublicNode 与 Arbitrum 官方 RPC 均通过 internal-anchor、`POOL_SPOT`、`QUOTE_ESTIMATE`、Oracle stale、Sequencer down/`startedAt=0`、25M GasCap 与单 token 隔离门禁。
- 部署交易在区块 `487200166` 成功直接创建合约；部署者与 immutable owner 均为 `0xAD9ed10Fac1926001FEc9F84bf39625f671bd4d1`，creation input 与本地候选一致，三个 EIP-1967 槽均为零。
- PublicNode 与 Arbitrum 官方 RPC 返回相同的 15,219-byte runtime 和 hash `0xa451250b21ab88d1e0fa2e6547bc6301e740896d14495a2f0217cf8bfe660ff6`。
- 充值交易 `0x29f2ff0d22a2d098b4da4504de9c39044eaa9e380064674a9704a684e5bf80a3` 在区块 `487201845` 成功；发送方为同一部署钱包、接收方为 Handler、value 为 `0.0001 ETH`、calldata 为空。
- 安全 Harness、真实 RouteFi funded 三阶段测税和提款脚本测试通过；`statusBits=7`、`failedStage=0` 且调用前后余额保持 `0.0001 ETH`。自动化没有签名、部署、充值或广播交易。
- 真实部署地址的 ETH/WETH 当前价为 `ORACLE`，USDC/USD₮0/DAI 为 `POOL_SPOT`；PublicNode 与 Arbitrum 官方 RPC 结果一致。
- 前端 Descriptor、Registration、Feature Profile、资产映射、RPC、首屏隔离门禁与生产构建已完成；剩余真实钱包写入移入 [`../manual-verification/arbitrum-one-mainnet.md`](../manual-verification/arbitrum-one-mainnet.md)。

## 2. 用户原始参数

下表原样保存用户提供内容。除已是正确 EIP-55 的值外，不在本表自动改写大小写。

| 分类 | 用户提供值 | 初步状态 |
| --- | --- | --- |
| 网络 | Arbitrum One，Chain ID `42161` | 已由官方链信息和两个 RPC 确认 |
| 区块浏览器 | `https://arbiscan.io/` | 已由官方链信息确认；工程配置将去除尾部 `/`，图标复用 `public/assets/chains/arbitrum.svg` |
| 原生币 | ETH | 工程冻结为 `Ether / ETH / 18` |
| WETH | `0x82aF49447D8a07e3bd95BD0d56f35241523fBab1` | checksum、官方部署资料、双 RPC runtime、metadata 已通过 |
| USDC | `0xaf88d065e77c8cC2239327C5EDb3A432268e5831` | checksum、Circle 官方资料、双 RPC runtime、metadata 已通过 |
| USD₮0（用户原始参数称 USDT） | `0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9` | 地址和 runtime 通过；用户已确认以链上 `USD₮0 / USD₮0 / 6` 为准，不保留 USDT 别名 |
| DAI | `0xDA10009cBd5D07dd0CeCc66161FC93D7c9000da1` | checksum、双 RPC runtime、metadata 已通过；协议身份仍需保存正式来源 |
| RouteFi QuoteEngine | `0x7Df448A6b2633F58c0F47EF54eF186A8ca184D9c` | 2026-07-24 用户替换；checksum、双 RPC runtime、ABI、非代理槽与真实 route 已通过 |
| RouteFi SwapExecutor / approve spender | `0x4fF8077C12DAF666555C5f7d0a2f2BbC13F88a36` | checksum、双 RPC runtime 已通过；spender/ABI/Proxy 仍需 Phase 0 验证 |
| Uniswap V2 Router02 | `0x4752ba5dbc23f44d87826276bf6fd6b1c372ad24` | 与 Uniswap 官方 Arbitrum 地址一致；用户已确认代码使用 EIP-55 候选 |
| Uniswap V3 SwapRouter02 | `0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45` | checksum、Uniswap 官方资料、双 RPC runtime 已通过 |
| V3 fee | `0.3% / 0.05% / 0.01% / 1%` | fee 值与 tick spacing 已知；用户已确认默认项为首项 `0.3%` |
| GasPrice | 默认 / 中 `0.03` / 快 `0.1` / 即时 `0.5` gwei | 默认档为实时 `eth_gasPrice`；中映射现有 `standard` 固定档 |
| RPC / NodeReal HTTP | `https://open-platform.nodereal.io/1511301e49674c9e80120aa432c15eca/arbitrum-nitro/` | 用户确认 key 已做白名单；Chain ID 与读取通过，HTTP Batch 未通过 |
| RPC / dRPC WSS | `wss://arbitrum.drpc.org` | 用户追加；Chain ID `42161` 与 WSS 握手通过 |
| RPC / Arbitrum 官方 HTTP | `https://arb1.arbitrum.io/rpc` | 用户追加；Chain ID `42161` 与 HTTP Batch 通过；官方无 SLA |
| RPC / PublicNode HTTP | `https://arbitrum-one-rpc.publicnode.com` | 用户追加；Chain ID `42161` 与 HTTP Batch 通过 |
| RPC / PublicNode WSS | `wss://arbitrum-one-rpc.publicnode.com` | 用户追加；Chain ID `42161` 与 WSS 握手通过 |

用户已明确允许 NodeReal URL 进入前端生产 RPC 配置。它仍只能出现在既有 RPC JSON 与必要文档中，不得复制到错误提示、分析日志或业务模块。

## 3. 初步只读核验结果

核验日期：2026-07-24。

### 3.1 官方事实

- Arbitrum 官方链信息确认 Arbitrum One 使用 Chain ID `42161`、Nitro Rollup、官方公共 RPC `https://arb1.arbitrum.io/rpc` 和 Arbiscan；官方公共 RPC 无 SLA，生产依赖建议使用第三方节点。
- Arbitrum 官方资料确认最低 Gas Price 为 `0.02 gwei`。用户固定档 `0.03 / 0.1 / 0.5 gwei` 均高于当前官方最低值，但提交前仍需沿用实时可执行性门禁。
- Uniswap 官方部署页确认 V2 Factory、V2 Router02、V3 Factory、V3 NonfungiblePositionManager、V3 SwapRouter02 和 WETH 地址。
- Chainlink 官方资料确认 Arbitrum One Sequencer Uptime Feed。
- Circle 官方资料确认用户提供的是 Arbitrum 原生 USDC 地址。
- USDT0 官方资料说明 Arbitrum 上既有 USDT 已升级为 USDT0，并保留同一合约地址；本次链上 `symbol()` 与 `name()` 均返回 `USD₮0`。

来源：

- [Arbitrum chain information](https://docs.arbitrum.io/for-devs/dev-tools-and-resources/chain-info)
- [Uniswap V2 deployments](https://developers.uniswap.org/docs/protocols/v2/deployments)
- [Uniswap V3 Arbitrum deployments](https://developers.uniswap.org/docs/protocols/v3/deployments/v3-arbitrum-deployments)
- [Chainlink L2 Sequencer Uptime Feeds](https://docs.chain.link/data-feeds/l2-sequencer-feeds)
- [Chainlink Arbitrum ETH/USD feed](https://data.chain.link/feeds/arbitrum/mainnet/eth-usd)
- [Circle USDC contract addresses](https://developers.circle.com/stablecoins/usdc-contract-addresses)
- [USDT0 on Arbitrum](https://blog.usdt0.to/your-usdt0-now-on-arbitrum)
- [USDT0 developer guide](https://docs.usdt0.to/technical-documentation/developer/)

### 3.2 地址与 runtime

用户 NodeReal RPC 与 Arbitrum 官方 RPC 都返回 Chain ID `42161`，并对下列地址返回一致的非空 runtime：

| 合约 | 地址 | Runtime bytes |
| --- | --- | ---: |
| WETH | `0x82aF49447D8a07e3bd95BD0d56f35241523fBab1` | 2,092 |
| USDC | `0xaf88d065e77c8cC2239327C5EDb3A432268e5831` | 1,852 |
| USD₮0 | `0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9` | 2,141 |
| DAI | `0xDA10009cBd5D07dd0CeCc66161FC93D7c9000da1` | 4,926 |
| RouteFi QuoteEngine | `0x7Df448A6b2633F58c0F47EF54eF186A8ca184D9c` | 13,777 |
| RouteFi SwapExecutor | `0x4fF8077C12DAF666555C5f7d0a2f2BbC13F88a36` | 22,092 |
| Uniswap V2 Router02 | `0x4752ba5DBc23f44D87826276BF6Fd6b1C372aD24` | 17,891 |
| Uniswap V3 SwapRouter02 | `0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45` | 24,497 |

新 QuoteEngine 由 PublicNode 与 Arbitrum 官方 RPC 返回一致的 runtime hash `0x6ab8ac66ff030e8252867d79211e5bec5db0b473a4159f026c8155a4597fb41e`；三个 EIP-1967 槽均为零。Arbiscan 未提供可用于独立身份背书的已验证源码，因此文档继续明确标记该地址为用户提供，生产身份仍应由 RouteFi 官方渠道独立复核。

V2 Router02 的 EIP-55 代码值已由用户确认为 `0x4752ba5DBc23f44D87826276BF6Fd6b1C372aD24`。用户原始全小写值继续保留在第 2 节用于审计，不反向改写。

待作为工程补充项继续核验的地址：

| 合约 | 候选地址 | 初步证据 |
| --- | --- | --- |
| Uniswap V2 Factory | `0xf1D7CC64Fb4452F05c498126312eBE29f30Fbcf9` | Uniswap 官方部署页；双 RPC runtime 一致 |
| Uniswap V3 Factory | `0x1F98431c8aD98523631AE4a59f267346ea31F984` | Uniswap 官方部署页；双 RPC runtime 一致 |
| V3 NonfungiblePositionManager | `0xC36442b4a4522E871399CD717aBDD847Ab11FE88` | Uniswap 官方部署页；双 RPC runtime 一致 |
| Multicall3 | `0xcA11bde05977b3631167028862bE2a173976CA11` | 双 RPC runtime 一致；Phase 0 补正式来源 |
| Chainlink ETH/USD | `0x639Fe6ab55C921f74e7fac1ee960C0B6293ba612` | 双 RPC runtime 一致；Phase 0 补 feed decimals/heartbeat/Proxy 证据 |
| Chainlink Sequencer Uptime Feed | `0xFdB631F5EE196F0ed6FAa767959853A9F217697D` | Chainlink 官方资料；双 RPC runtime 一致 |

### 3.3 Token metadata

| 地址 | 链上 name | 链上 symbol | decimals |
| --- | --- | --- | ---: |
| `0x82aF49447D8a07e3bd95BD0d56f35241523fBab1` | Wrapped Ether | WETH | 18 |
| `0xaf88d065e77c8cC2239327C5EDb3A432268e5831` | USD Coin | USDC | 6 |
| `0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9` | USD₮0 | USD₮0 | 6 |
| `0xDA10009cBd5D07dd0CeCc66161FC93D7c9000da1` | Dai Stablecoin | DAI | 18 |

不得因为该地址曾使用 USDT 名称，就套用 Ethereum USDT 的 reset-to-zero 授权策略。Phase 0 必须按 Chain ID `42161` 和完整地址实测 allowance 非零且不足时的授权行为，再决定使用标准单笔授权还是链级地址策略。

### 3.4 RPC、区块时间和刷新参数

- NodeReal 单请求 `eth_chainId`、`eth_blockNumber`、`eth_getCode`、`eth_call`、`eth_gasPrice` 已通过；JSON-RPC HTTP Batch 当前返回非数组结果，因此工程字段记录 `batchSupported=false`。
- Arbitrum 官方 HTTP 与 PublicNode HTTP 均通过 Chain ID `42161` 和 Batch 探测，工程字段记录 `batchSupported=true`。
- dRPC WSS 与 PublicNode WSS 均通过 WSS 握手和 `eth_chainId=42161` 探测。
- 用户已将官方 RPC 加入节点清单；它可作为低优先级生产 fallback 候选，但仍保留官方无 SLA 风险说明。NodeReal、官方 RPC、dRPC 与 PublicNode 形成供应商级故障切换集合，PublicNode HTTP/WSS 只算同一供应商的两个 transport。
- 最近 1,000 个块的实测平均间隔约 `249ms`，最近 5,000 个块约 `250ms`。计划候选 `expectedBlockTimeMs=250`。
- 按当前统一公式 `floor(expectedBlockTimeMs / 0.3)`，活跃刷新周期为 `833ms`，报价缓存过期时间为 `1,666ms`。
- 快速刷新只在当前链、页面可见、存在有效金额与活动请求时运行；禁止请求重叠。默认 GasPrice 查询加入 Handler 现价同一调度 tick，固定 Gas 档不轮询。
- `833ms` 是高频配置，Phase 5 必须验证 NodeReal 限流、失败退避、后台页暂停和低端设备主线程开销。若需调整，不得静默改成任意常量，必须更新正式区块时间或统一调度策略并重新评审所有链。

## 4. 用户已确认的冻结项

用户于 2026-07-24 确认：

1. `0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9` 严格使用链上 `USD₮0` 名称和 symbol，不保留 USDT 别名。
2. V2 Router02 在代码中使用 EIP-55 值 `0x4752ba5DBc23f44D87826276BF6Fd6b1C372aD24`。
3. 默认输出币使用原生 USDC `0xaf88d065e77c8cC2239327C5EDb3A432268e5831`。
4. V3 默认 fee 按用户顺序取第一项 `0.3%`。
5. RouteFi 默认值沿用当前 `100 bps / 300 秒`。
6. `expectedBlockTimeMs=250`、活跃刷新 `833ms`、缓存过期 `1,666ms` 以链上样本冻结；实施前重新采样只用于发现链参数变化，不再重复请求相同产品决策。
7. Handler 使用 `taxSampleWei=100_000_000_000_000`（`0.0001 ETH`）、`maxOracleStaleSeconds=3600` 和 `sequencerGracePeriodSeconds=3600`。
8. 链图与区块浏览器图标统一使用 Arbitrum 官方 Brand Kit 的 `public/assets/chains/arbitrum.svg`；WETH、USDC、DAI 使用 `public/assets/tokens/42161/` 本地图片；USD₮0 使用官方资产整理得到的 `public/assets/tokens/42161/usdt0.svg`；原生 ETH 复用 `public/assets/native/ethereum.png`。
9. 生产 RPC 候选启用 NodeReal HTTP、Arbitrum 官方 HTTP、PublicNode HTTP、dRPC WSS 与 PublicNode WSS；NodeReal 记录 `batchSupported=false`，官方 HTTP 与 PublicNode HTTP 记录 `batchSupported=true`。所有节点仍须通过当前生产 Origin、完整测速与故障切换验收。

## 5. 计划冻结参数

下列 YAML 是实施候选，不是当前生产配置：

```yaml
chain:
  chainId: 42161
  key: arbitrum
  name: Arbitrum One
  iconFile: public/assets/chains/arbitrum.svg
  nativeCurrency:
    name: Ether
    symbol: ETH
    decimals: 18
  wrappedNative:
    address: 0x82aF49447D8a07e3bd95BD0d56f35241523fBab1
    symbol: WETH
    decimals: 18
    weth9Compatible: true
  explorer:
    url: https://arbiscan.io
    iconFile: public/assets/chains/arbitrum.svg
  expectedBlockTimeMs: 250
  refreshIntervalMs: 833
  quoteFreshnessMs: 1666
  geckoNetwork: arbitrum
  multicall3: 0xcA11bde05977b3631167028862bE2a173976CA11
  feeConfigVersion: "1"

commonTokens:
  defaultTokenOut: 0xaf88d065e77c8cC2239327C5EDb3A432268e5831
  items:
    - { kind: native, symbol: ETH, name: Ether, decimals: 18, iconFile: public/assets/native/ethereum.png }
    - { address: 0x82aF49447D8a07e3bd95BD0d56f35241523fBab1, symbol: WETH, decimals: 18, iconFile: public/assets/tokens/42161/weth.png }
    - { address: 0xaf88d065e77c8cC2239327C5EDb3A432268e5831, symbol: USDC, decimals: 6, iconFile: public/assets/tokens/42161/usdc.png }
    - { address: 0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9, symbol: USD₮0, decimals: 6, iconFile: public/assets/tokens/42161/usdt0.svg }
    - { address: 0xDA10009cBd5D07dd0CeCc66161FC93D7c9000da1, symbol: DAI, decimals: 18, iconFile: public/assets/tokens/42161/dai.png }

routeFi:
  quoteEngine: 0x7Df448A6b2633F58c0F47EF54eF186A8ca184D9c
  swapExecutor: 0x4fF8077C12DAF666555C5f7d0a2f2BbC13F88a36
  approvalSpenderIsSwapExecutor: true
  defaultSlippageBps: 100
  defaultDeadlineSeconds: 300

liquidity:
  estimateContractGasBeforeSubmit: true
  dexes:
    - key: uniswap-v2
      label: Uniswap V2
      compatibility: v2
      factory: 0xf1D7CC64Fb4452F05c498126312eBE29f30Fbcf9
      router: 0x4752ba5DBc23f44D87826276BF6Fd6b1C372aD24
      wrappedNative: 0x82aF49447D8a07e3bd95BD0d56f35241523fBab1
      sourceUrl: https://developers.uniswap.org/docs/protocols/v2/deployments
      verifiedAt: "2026-07-24"
    - key: uniswap-v3
      label: Uniswap V3
      compatibility: v3
      factory: 0x1F98431c8aD98523631AE4a59f267346ea31F984
      positionManager: 0xC36442b4a4522E871399CD717aBDD847Ab11FE88
      wrappedNative: 0x82aF49447D8a07e3bd95BD0d56f35241523fBab1
      sourceUrl: https://developers.uniswap.org/docs/protocols/v3/deployments/v3-arbitrum-deployments
      verifiedAt: "2026-07-24"
      feeTiers:
        - { fee: 3000, label: 0.3%, tickSpacing: 60 }
        - { fee: 500, label: 0.05%, tickSpacing: 10 }
        - { fee: 100, label: 0.01%, tickSpacing: 1 }
        - { fee: 10000, label: 1%, tickSpacing: 200 }

gas:
  mode: legacy-gas-price
  presets:
    - { key: standard, gwei: "0.03" }
    - { key: fast, gwei: "0.1" }
    - { key: instant, gwei: "0.5" }

rpc:
  probeIntervalMs: 250
  httpNodes:
    - url: https://open-platform.nodereal.io/1511301e49674c9e80120aa432c15eca/arbitrum-nitro/
      scope: public
      disabled: false
      batchSupported: false
    - url: https://arbitrum-one-rpc.publicnode.com
      scope: public
      disabled: false
      batchSupported: true
    - url: https://arb1.arbitrum.io/rpc
      scope: public
      disabled: false
      batchSupported: true
  wssNodes:
    - url: wss://arbitrum.drpc.org
      scope: public
      disabled: false
    - url: wss://arbitrum-one-rpc.publicnode.com
      scope: public
      disabled: false

handler:
  nativeUsdOracle: 0x639Fe6ab55C921f74e7fac1ee960C0B6293ba612
  nativeUsdOracleDecimals: 8
  maxOracleStaleSeconds: 3600
  sequencerFeed: 0xFdB631F5EE196F0ed6FAa767959853A9F217697D
  sequencerGracePeriodSeconds: 3600
  taxSampleWei: 100000000000000
```

Liquidity Profile 不写入当前 `LiquidityDexConfig` 不支持且共享 V3 Adapter 不需要的 `swapRouter02`、`defaultFee` 字段。SwapRouter02 `0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45` 继续作为已验证参考地址保存；V3 默认 fee 由 `feeTiers[0]` 确定，因此首项必须保持 `3000 / 0.3%`。

## 6. 分阶段开发计划

### Phase 0：参数冻结与安全门禁

1. 已完成：用户确认第 4 节九项冻结内容。
2. 对全部地址保存 Chain ID、用户原始值、EIP-55、官方来源、runtime 长度/hash、验证 RPC 与日期。
3. 检查 WETH、USDC、USD₮0、DAI、RouteFi、DEX、Oracle、Sequencer、Multicall3 的 EIP-1967 implementation/admin/beacon 槽；如为 Proxy，记录 implementation runtime 与升级风险。
4. 验证 WETH9 `deposit()` / `withdraw(uint256)`、Multicall3 aggregate、Token metadata 与 GeckoTerminal network slug。
5. 验证 RouteFi `hashRoute`、Exact Input/Exact Output 可重复解码，小额 ETH → USDC 及 ERC-20 路线可获得报价。
6. 使用 state override 或无签名样本验证 SwapExecutor `eth_call` / `eth_estimateGas`，确认 approve spender 等于 SwapExecutor。
7. 对 USD₮0 实测零 allowance、非零不足和已足够场景；只按 Chain ID 加完整地址决定授权策略。
8. 校验 Chainlink ETH/USD decimals、heartbeat、stale 行为；校验 Sequencer Feed 状态、启动时间和恢复 grace period。Arbitrum Sequencer Feed 的 `startedAt=0` 表示尚未初始化，必须返回 `SEQUENCER_UNAVAILABLE`，不得按“已恢复超过宽限期”处理。
9. 再采样至少 5,000 个区块，冻结 `expectedBlockTimeMs` 与派生刷新值。
10. 用至少两个独立 RPC 对调用方 QuoteEngine 执行 Handler 嵌套 `eth_call` GasCap 门禁，验证 `25M / 50M / 100M / 200M` 逐级预算与 endpoint failover；不得把节点 GasCap 误判为 token 当前价不可用。

门禁：Token 身份、RouteFi ABI/spender、Oracle/Sequencer 任一链上核验失败，不进入生产 Profile。默认币、V3 默认 fee 和刷新参数已由用户冻结。

### Phase 1：Arbitrum Handler 候选

创建：

```text
ca/arbitrum/
  Handler.sol
  README.md
  .env.example
  remix.config.json
  deployments/arbitrum-one-mainnet.json
  scripts/handler-deployment-config.mjs
  scripts/validate-internal-anchor-price.mjs
  scripts/validate-handler-security.mjs
  scripts/withdraw-handler-assets.mjs
  scripts/withdraw-handler-assets.test.mjs
  test/HandlerValidationHarness.sol
```

基于 Base/Ethereum 当前已部署、funded 且前端已切换的 internal-anchor Handler 修改并逐项测试：

- 构造函数 Chain ID 门禁改为 `42161`；
- Wrapped Native 改为 `0x82aF49447D8a07e3bd95BD0d56f35241523fBab1`；
- ETH/USD Oracle 候选改为 `0x639Fe6ab55C921f74e7fac1ee960C0B6293ba612`；
- Sequencer Uptime Feed 候选改为 `0xFdB631F5EE196F0ed6FAa767959853A9F217697D`，启用 L2 状态与恢复宽限保护；
- 现价入口使用 `getTokenPrices(address quoteEngine, address[] tokens)`；QuoteEngine 必须由前端从当前链 RouteFi Profile 传入，Handler runtime 不固化 QuoteEngine、SwapExecutor 或任何 RouteFi 地址；
- 对每个非 ETH/WETH 代币使用约 10 美元等值 WETH 独立调用 `quoteBestExactInput(WETH -> token)`；ETH/WETH 直接使用 ETH/USD Oracle；
- 合法 Route 的所有 leg 都具备 V2/V3 spot reader 时优先返回 `POOL_SPOT`；V4、Infinity、Custom Router、Native Bridge 或池读取失败时，只要 QuoteEngine 返回合法正 `amountOut`，按探测输入/输出返回 `QUOTE_ESTIMATE`，不得因缺少对应 spot reader 直接判定现价不可用；
- Quote/spot 偏差只作为诊断，不再拒绝正价格；Quote 失败、返回输入量与探测输入不一致、路线/hash 非法、decimals、Oracle 或 Sequencer 失败仍按单 token 隔离返回不可用；
- 固定返回 ABI 为 `PriceResult(status, source, priceUsdX18, quoteSpotDeviationBps)`；`POOL_SPOT` 与 `QUOTE_ESTIMATE` 都必须保持 `status=OK`，批次中单个 token 失败不得使其他 token 回退或整批 revert；
- 保留严格反向 V2/V3 route 与买/卖/转三阶段测税；测税继续由调用方传入同一 `RouteFiContracts(quoteEngine, swapExecutor)`，Handler 不维护 RouteFi 地址；
- 移除其他链名称、地址、RPC 和测试假设；
- 编译器、optimizer、viaIR、metadata、空构造参数和 immutable owner 语义与 Base/Ethereum 已验收版本一致；
- 增加 Arbitrum 独立验证、funded 验证和 withdraw test 命令。

交付前生成 source SHA-256、creation bytecode 长度/hash、注入预期 owner 后 runtime 长度/hash，并确认低于 EIP-170。

门禁：本阶段不部署、不充值；deployment JSON 的 `handlerAddress`、`deploymentTxHash`、`fundingTxHash` 均保持 `null`。

### Phase 2：用户部署与部署后验收

1. 通知用户使用与 Base/Ethereum 相同的部署钱包自行部署，构造参数为空。
2. 用户提供完整 Handler 地址与 Arbiscan 部署交易哈希。
3. 核对 receipt success、Chain ID `42161`、直接合约创建、creation input、runtime、immutable owner 与 EIP-1967 槽。
4. 使用 NodeReal 与第二独立 RPC 比较 runtime。
5. 用户另行确认后使用与部署相同的钱包向 Handler 充值精确 `0.0001 ETH`；本项目不代为充值。记录 `fundingTxHash`，验证 receipt success、目标为 Handler、value 精确、calldata 为空。
6. 对真实部署地址直接调用 `getTokenPrices`，至少覆盖 ETH、WETH、USDC、USD₮0、DAI：ETH/WETH 返回 `ORACLE`；常用 token 返回 `POOL_SPOT` 或合法 `QUOTE_ESTIMATE`。不得只用 state override 候选结果代替部署地址验收。
7. 依次验证调用方 QuoteEngine、任意非主币输入场景、独立多腿价格 Route、V2/V3 `POOL_SPOT`、V4/未知 spot 的 `QUOTE_ESTIMATE` 回退、Oracle stale、Sequencer down/`startedAt=0`/grace、单 token 失败隔离、三阶段测税和 owner/非 owner 提款门禁。
8. 使用真实预充值余额执行三阶段测税 `eth_call`，要求 `statusBits=7`、`failedStage=0` 且调用前后余额不变；funded 门禁不得继续使用余额 state override。
9. 更新 `deployments/arbitrum-one-mainnet.json`，同时记录 EIP-55 Handler 地址、`deploymentTxHash` 与 `fundingTxHash`；前端 Handler Profile 只使用同一已验收地址。

完成结果：部署与 funded 验收通过后，Chain ID `42161` 已进入生产可选 Registry；真实钱包写入仍不由本阶段自动执行。

### Phase 3：链级前端接入（已完成）

最小 App 层：

- `src/config/evm-chains.ts` 只增加 `42161 / arbitrum / Arbitrum One / iconSrc`。
- `src/config/networks.ts` 继续从 descriptor 派生，不复制网络列表。

EVM 配置层：

- `src/ecosystems/evm/config/chain-addresses.ts` 增加有跨 Profile 复用价值的 checksum 常量。
- `src/ecosystems/evm/config/chains.ts` 增加 Native、区块时间、Arbiscan、Multicall3、WETH、Gecko slug。
- `src/ecosystems/evm/assets/asset-manifest.ts` 增加链图、原生 ETH 与四种 ERC-20 映射。
- `wallet-network.ts` 已有 Chain ID `42161` 名称兜底；无行为差异时不重复修改。

新增：

```text
src/ecosystems/evm/config/registrations/arbitrum.ts
src/ecosystems/evm/config/profiles/arbitrum/gas.ts
src/ecosystems/evm/config/profiles/arbitrum/tokens.ts
src/ecosystems/evm/config/profiles/arbitrum/routefi.ts
src/ecosystems/evm/config/profiles/arbitrum/handler.ts
src/ecosystems/evm/config/profiles/arbitrum/liquidity.ts
```

配置要求：

- Registration 顶层只依赖 descriptor、轻量地址常量与类型。
- Token/Gas/RouteFi/Handler/Liquidity 继续按当前链动态加载，并由构建策略形成独立 `evm-profile-arbitrum` chunk。
- Selection 复用 `routefi-only-selection-capability.ts`，保持 `poolDetection=false`、无 BSC 内盘与池探测依赖。
- Handler 使用 `internal-anchor`、`routedTax=true`、`independentTax=false`；价格调用只传 QuoteEngine 与 token 列表，测税调用传完整 RouteFiContracts。
- Handler schema 固定为新的 Arbitrum 独立版本（建议 `arbitrum-handler-v1-internal-anchor`）；复用共享 internal-anchor ABI，价格 context 不读取 `quoteResult.raw`、routeHash、方向或金额。
- Handler 当前价通过 RouteFi RPC failover client 发往 Handler 地址，并显式 `batch:false`；不能因嵌套调用 QuoteEngine 而把目标地址错误改为 QuoteEngine，也不能把 SwapExecutor 加入价格 ABI。
- Liquidity 复用通用 V2/V3 Adapter，不复制 adapter base。
- `chain-registry.ts` 仅在 Handler 完整验收后增加 Chain ID `42161` 动态 import。

### Phase 4：Gas、刷新与 Arbitrum L2 费用（已完成）

- 默认档继续实时读取 `eth_gasPrice`，设置弹层最多显示小数点后 3 位；原始 wei 值不因展示截断而改变。
- 当用户选择默认 Gas 且存在活动金额时，GasPrice 查询加入 Handler 现价周期的同一 `833ms` tick；固定 `standard/fast/instant` 档不轮询。
- 同一 tick 复用请求生命周期与取消信号，禁止 timer/request 重叠；切链、隐藏页面、金额失效或组件卸载立即停止。
- 固定档映射为 `standard=0.03`、`fast=0.1`、`instant=0.5 gwei`，保持 Chain ID 与 `feeConfigVersion` 缓存隔离。
- 固定档低于链上当前最低可执行值时在广播前拦截，禁止静默抬价。
- RouteFi approve/swap、普通发送、Native MAX、EIP-5792 batch、V2/V3 Liquidity 使用同一最终 `gasPrice` override。
- 流动性授权与管理交易在每笔估算前即时刷新默认 `eth_gasPrice`，估算携带同一完整 Wei；新区块 baseFee 抢先时仅在确认交易未广播后刷新并重试一次。固定档不自动抬高，默认 EIP-5792 批次费用继续由钱包管理。
- 使用 Arbitrum `ArbGasInfo`/`NodeInterface` 与真实 `eth_estimateGas` 只读校验 L1 calldata 费用已体现在估算和 Native MAX 预算中；仅在证明共享公式不足时新增 Arbitrum 专属费用适配，不预先复制一套交易模型。

完成结果：默认 Gas 与 Handler 价格共用 `833ms` 刷新 tick，固定档及最新网络最低值门禁已配置；PublicNode 与 Arbitrum 官方 RPC 的 `eth_estimateGas` 和 NodeInterface `gasEstimateComponents` 返回一致总 gas，且可拆出 L1 component，因此继续使用共享估算/Native MAX 模型。

### Phase 5：RPC、自动化、首屏与性能门禁（代码与自动化已完成）

RPC：

- 先在公共 RPC JSON 中建立 Chain ID `42161` 空容器，仅包含 `probeIntervalMs=250`、空 `httpNodes` 与空 `wssNodes`；当前 `pnpm rpc:add` 会拒绝尚无链容器的 Chain ID，不得跳过该顺序。
- 按 NodeReal HTTP、PublicNode HTTP、Arbitrum 官方 HTTP、dRPC WSS、PublicNode WSS 的顺序分别通过 `pnpm rpc:add` 录入；HTTP 调用通过 `--origin https://app.muskswap.club` 验证携带生产 Origin 的 POST、Chain ID 与 Batch，NodeReal 额外验证白名单。
- `pnpm rpc:add` 不发送 OPTIONS；全部 HTTP endpoint 还必须使用当前生产 Origin 单独完成浏览器 OPTIONS/POST CORS 验收，且 Origin 只用于验证，不写入 RPC JSON。
- NodeReal 的 `batchSupported=false`，Arbitrum 官方 HTTP 与 PublicNode HTTP 的 `batchSupported=true`；节点能力按 endpoint 隔离，不得相互覆盖。
- HTTP 冷启动配置顺序保持 NodeReal、PublicNode、官方 RPC，使 quick probe 优先覆盖两个有生产服务定位的供应商；dRPC/PublicNode WSS 与官方 RPC 一并进入 delayed idle 完整测速，后续按现有健康度和 RTT 规则选点。
- 切换到 Arbitrum 时继续进行 quick probe；完整测速保持主内容和 Banner 后 delayed idle。
- NodeReal、官方 RPC、dRPC 与 PublicNode 的故障切换必须覆盖 HTTP/WSS 断连、超时、限流、冷却、恢复与 endpoint 切换；业务模块不得持有 URL。

自动化矩阵：

- 扩展 `SelectableEvmChainId`、Registry 穷尽类型、descriptor/legacy chain 一致性测试。
- 精确断言 `expectedBlockTimeMs=250`、刷新 `833ms`、缓存过期 `1,666ms`，并确认 BSC/Base/Ethereum 派生值不变。
- 校验 Arbitrum Token、Gas、RouteFi、Handler、V2/V3 Profile 地址和默认币。
- 增加 Handler 回归：无 `quoteResult` 仍发起当前价；用户交易为任意非主币输入仍发起当前价；当前 token 不在用户 Route 中仍可定价；多腿 V2/V3 返回 `POOL_SPOT`；未知/V4 route 返回 `QUOTE_ESTIMATE`；两种成功 source 都写入价格缓存；单 token 非 OK 不清空同批成功项。
- 精确解码 `getTokenPrices(address,address[])`，断言只传当前链 QuoteEngine 与 token 数组；拒绝旧 `getTokenPricesWithRoutes`、`RouteFiContracts` 价格参数和用户 routeHash 缓存上下文。
- 验证 Handler 地址、internal-anchor ABI、schema/cache key 和部署记录三者一致；用新 ABI 调旧地址或旧 ABI 调新地址必须由静态测试阻止。
- 校验 USD₮0 的链级授权策略不会影响 Ethereum USDT 或其他链同名 token。
- 对 BSC、Base、Ethereum、Arbitrum 四条 EVM 链执行静态依赖两两隔离检查。
- 固定 BSC、Base、Ethereum、Solana 的默认值、缓存 key、交易模型和功能列表回归断言。
- 将 Arbitrum RPC 域名、WETH、常用代币、RouteFi、Handler 地址加入首屏 forbidden symbols。
- 确认 `evm-profile-arbitrum` 只在 Arbitrum 真实路径加载，其他链冷启动与热切链不回流该 chunk。

首屏/热切链场景：

- Arbitrum 未授权、已授权冷启动；
- BSC ↔ Arbitrum；
- Base ↔ Arbitrum；
- Ethereum ↔ Arbitrum；
- Solana ↔ Arbitrum；
- 既有 BSC/Base/Ethereum/Solana 基线场景继续保留。

每个 Fast 4G + 4× CPU 场景至少执行 3 次并取中位数。新增链不得造成其他链 Core JS、Core Ready、横向溢出、控制台错误或 Core 后大 runtime 并发突发回退。

完成结果：

- HTTP 顺序为 NodeReal、PublicNode、Arbitrum 官方 RPC；WSS 为 dRPC、PublicNode。已移除不可用的 `https://arb-rpc.keccak.io`。
- 三个 HTTP endpoint 均通过 Chain ID、生产 Origin POST 和 OPTIONS CORS；NodeReal 为 `batchSupported=false`，PublicNode 与官方 RPC 为 `batchSupported=true`。
- Arbitrum Profile 已形成独立 `evm-profile-arbitrum` chunk；首屏 forbidden symbols、逐链 Profile 隔离、冷/热切链测量场景和既有链回归矩阵已加入门禁。
- 三轮完整 Fast 4G + 4× CPU 矩阵首次发现 Arbitrum 已授权冷启动在后台误载 BSC `handler-pool-types`；已把 legacy pool detection 改为仅在 legacy Handler 分支动态导入。修复后三轮定向复测为 Core Ready 中位数 `2,028ms`、Core JS `87.10KiB`，禁止资源、控制台错误、横向溢出和大 runtime burst 均为零。
- 单元测试、TypeScript、lint、RPC、静态资源、内部 RPC 泄漏、生产构建和严格首屏边界已通过；真实钱包写入验收不纳入自动化。

验证命令：

```bash
pnpm run lint
pnpm run test:unit
pnpm run check:rpc-config
pnpm run check:i18n
pnpm run check:static-assets
pnpm run build
pnpm run report:bundle
pnpm run check:full
pnpm run validate:handler:arbitrum
pnpm run test:handler:arbitrum-withdraw
```

### Phase 6：Chrome 与人工主网验收

Chrome 只读验收：

- 网络列表、链图、钱包添加/切链、Arbiscan 跳转；
- 默认 ETH → USDC、常用代币 metadata、头像和余额；
- RouteFi Exact Input/Output、路径、Handler 候补和错误映射；
- 默认 Gas 动态刷新、三档固定 Gas、估算与 L1 calldata 费用；
- Uniswap V2/V3 池、position 和四档 fee；
- 四条 EVM 链与 Solana 往返后的 quote、allowance、Gas、pool、position、缓存和 pending action 隔离；
- 旧移动设备样式门禁、控制台与横向溢出检查。

部署验收通过后新建 `docs/manual-verification/arbitrum-one-mainnet.md`，由用户逐笔确认真实写入：

- 小额 ETH ↔ USDC；
- ERC-20 approve 目标严格等于 `0x4fF8077C12DAF666555C5f7d0a2f2BbC13F88a36`；
- USD₮0 标准/兼容授权路径；
- Exact Input/Exact Output；
- 支持钱包的 EIP-5792 batch；
- Uniswap V2 添加/移除流动性；
- Uniswap V3 mint/increase/decrease/collect/burn；
- 用户拒签、余额不足、固定 Gas 不可用、RPC 跨供应商及 HTTP/WSS fallback、全部节点不可用和确定性 revert。

## 7. 提交拆分

建议保持可回滚提交：

1. `docs: add Arbitrum One integration plan`
2. `feat: add Arbitrum Handler deployment candidate`
3. `test: add Arbitrum Handler validation gates`
4. `feat: register Arbitrum One profiles`（仅在 Handler 部署并验收后）
5. `test: add Arbitrum runtime and first-screen gates`
6. `docs: add Arbitrum One manual verification`

不得把 Handler 候选、用户部署地址、生产 Registry 和人工真实交易混成一个提交。

## 8. 完成定义

Arbitrum One 接入完成必须同时满足：

- 第 4 节参数已由用户全部冻结；
- 所有地址具备 EIP-55、官方来源、双 RPC runtime、身份和 Proxy 证据；
- RouteFi Onchain V1、spender、报价与模拟执行通过；
- USD₮0 名称和授权策略按 Chain ID + 完整地址实现；
- `expectedBlockTimeMs=250` 派生刷新与缓存测试通过，默认 Gas 查询与 Handler tick 合并且无请求重叠；
- Arbitrum L1 calldata 费用、估算 Gas 和 Native MAX 预算通过；
- Handler 由用户部署并通过部署/充值交易证据、owner、runtime、非代理槽、Oracle、Sequencer `startedAt=0/down/grace`、任意非主币输入的独立 internal-anchor 价格、pool-spot/quote-estimate 双成功来源、固定测税 route 和真实余额 funded 三阶段验收；
- 前端只使用共享 internal-anchor ABI，价格请求不依赖用户 quote/routeHash，Handler 地址、ABI、schema/cache key 与调用参数已原子切换；
- Arbitrum 使用共享 RouteFi-only capability 与通用 V2/V3 Adapter；
- NodeReal 白名单以及所有启用节点的生产 Origin、Chain ID、endpoint 级 Batch 能力、HTTP/WSS 故障切换和全部节点不可用行为通过；
- 自动化、Bundle、首屏、Chrome 与只读主网检查通过；
- BSC、Base、Ethereum、Solana 的功能、默认值、缓存隔离和首屏性能无回退；
- 用户完成独立人工小额写入清单后，Arbitrum One 才标记为生产可用。
