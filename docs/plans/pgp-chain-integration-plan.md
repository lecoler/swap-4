# PGP Chain 接入开发计划

更新时间：2026-07-24

状态：待执行。已完成用户参数的原样记录、EIP-55、三 RPC Chain ID/runtime、RouteFi Onchain V1 只读调用、PGP V2 Factory/Router/Pair 关系和远程图片可用性的初步核验；尚未修改生产网络、前端配置、RPC JSON 或静态资产。

本文依据 [`../evm-chain-integration-standard.md`](../evm-chain-integration-standard.md)、当前 Base/Ethereum/Arbitrum 接入实现和 PGP Chain 的只读链上结果制定。本文只授权开发计划、只读核验、代码、测试和文档工作，不授权部署合约、充值、Approve、Swap、添加/移除流动性、签名或广播交易。

## 1. 接入结论

PGP Chain（RPC 返回 Chain ID `860621`）的 RouteFi 报价/交易合约与当前 Onchain V1 ABI 初步兼容，WPGA 兼容 WETH9，PGP V2 Router/Factory/Pair 的流动性管理接口可复用共享 V2 Adapter。首期功能可按以下目标规划：

- 普通 Swap：复用 RouteFi-only selection、Exact Input/Exact Output、allowance、提交门禁和交易记录；
- Native Wrap：复用 WETH9 `deposit()` / `withdraw(uint256)`；
- Liquidity：只开放 PGPSwap V2，复用 `V2LiquidityAdapter`；
- Gas：使用 legacy `gasPrice`，默认档实时读取 `eth_gasPrice`；
- 页面、状态机、钱包、缓存、错误解析、RPC 选择和共享 UI 均不复制。

但该链目前不能按“只增加配置”的标准链直接进入生产 Registry，存在两个架构门禁：

1. 当前项目固定使用的 Multicall3 `0xcA11bde05977b3631167028862bE2a173976CA11` 在 Chain ID `860621` 上没有 runtime；余额、metadata 和多项池读取不能直接沿用现状。
2. 用户未提供 Handler、PGA/USD Oracle 或明确的 `handler=none` 产品决策。现有 EVM 接入准则要求新链在生产开放前完成 Handler 路线或显式批准例外。

因此本计划把 PGP 定义为“RouteFi 与 V2 兼容、基础运行时存在缺口的 EVM 链”。Phase 0 门禁未解除前，不添加可选择网络，不写入临时 Handler/Multicall 地址，也不把远程图片直接用于运行时。

## 2. 用户原始参数

以下地址保持用户提供的完整字符串，不做缩写或改写：

| 分类 | 用户提供值 | 初步状态 |
| --- | --- | --- |
| 链名 | `PGP链` | 工程候选名 `PGP Chain`、key `pgp`，待用户确认展示名 |
| Native | `PGA` | RPC 与浏览器均以 PGA 作为原生币候选；decimals 待官方资料最终确认，链上交易模型初步按 18 |
| WPGA | `0x1369a5f999618607bB0bb92892Ef69e2233F88f8` | EIP-55、runtime、metadata、WETH9 ABI 已通过 |
| FIST | `0x800E5c441b84a3E809E2ec922BeEE9f32f954B11` | EIP-55、runtime、metadata 已通过 |
| 报价合约 | `0x432A4BA28D7330317423A7F6f908557b6cFFDF1b` | 按 RouteFi QuoteEngine 候选核验；EIP-55、runtime、Exact Input/Output、`hashRoute` 已通过，浏览器源码未验证 |
| 交易合约 | `0xa08a53d67AD7e5Ede12EE0De8c583D567dF4779e` | 按 RouteFi SwapExecutor 候选核验；EIP-55、runtime、只读执行模拟与 Gas 估算已通过，浏览器源码未验证 |
| PGP V2 Router | `0x3F67bDFB5003723e70bf18C7F6239814a2437bA8` | EIP-55、runtime、浏览器源码和 Router 关系已通过 |
| PGP V2 Factory | `0x0f7A4EBDA3E4b70493Bc7b10E77299E4A0eF8681` | EIP-55、runtime、浏览器源码和 `getPair` 已通过 |
| 首期 WPGA/FIST Pair | `0x9e30E95C73df41d26a21609bbfD387A7b84759Cc` | EIP-55、runtime、token0/token1/factory/reserves 已通过 |
| V2 池手续费 | `0.3%` | Router 与 Pair 源码使用 `30 / 10000`；费用归属语义见第 3.4 节 |
| RPC 1 | `https://pgpnode.pgachain.org` | Chain ID、CORS、JSON-RPC Batch、runtime 已通过 |
| RPC 2 | `https://api.elastos.io/pg` | Chain ID、CORS、JSON-RPC Batch、runtime 已通过 |
| RPC 3 | `https://newpgp.battlechicken.cn` | Chain ID、CORS、JSON-RPC Batch、runtime 已通过 |
| 区块浏览器 | `https://pgp.elastos.io/` | 可用；工程配置使用去尾斜杠根地址 |
| 浏览器/链图标 | `https://pgp.elastos.io/assets/configs/network_icon_dark.svg` | 只作为下载来源，不运行时热链 |
| PGPSWAP 图标 | `https://www.iconaves.com/swap/pgpswap.jpeg` | 只作为下载来源；原图超出项目池图预算，必须压缩 |
| FIST 图标 | `https://www.iconaves.com/token_icon/pgpchain/0x800e5c441b84a3e809e2ec922beee9f32f954b11.png` | 只作为下载来源，不运行时热链 |

用户未明确指定默认输出币。本计划暂以 `PGA -> FIST` 作为默认币对候选，只有用户确认后才写入 Token Profile。

## 3. 初步只读核验结果

核验日期为 2026-07-24。所有结果在实施 Phase 0 时必须重新执行，不能把本节作为永久链上状态。

### 3.1 链、RPC 与 Gas

三个 RPC 均返回：

- Chain ID：`860621`（十六进制 `0xd21cd`）；
- legacy 区块：最新区块没有 `baseFeePerGas`；
- `eth_gasPrice` 初次观测为 `25 gwei`，只用于确认 fee 模式，不作为固定 Gas 档；
- 三个 HTTP endpoint 均支持携带生产 Origin `https://app.muskswap.club` 的 OPTIONS/POST CORS；
- 三个 endpoint 均返回合法 JSON-RPC Batch 数组；
- 连续 1/10 个区块样本为约 3 秒节拍，100/1000 个区块窗口平均约 3.27 秒，浏览器统计平均约 3.36 秒。

工程候选使用 `expectedBlockTimeMs=3_000`、`probeIntervalMs=3_000`，由共享公式派生活跃刷新 `10_000ms` 和 freshness `20_000ms`。该值必须在 Phase 0 用更长区块样本和链方资料确认，不以单次 RTT 或浏览器平均值替代正式区块节拍。

Gas Profile 首版使用空 `presets`，只显示实时“默认”档。不得把观测到的 `25 gwei` 硬编码为固定档，也不得为没有 EIP-1559 的链生成 `maxFeePerGas` / `maxPriorityFeePerGas`。

### 3.2 地址、runtime 与 Proxy

全部用户提供地址均为合法 EIP-55。三个 RPC 返回相同 runtime：

| 合约 | 地址 | runtime bytes | runtime keccak256 | 浏览器源码 |
| --- | --- | ---: | --- | --- |
| WPGA | `0x1369a5f999618607bB0bb92892Ef69e2233F88f8` | 1,920 | `0x4d9d7b943857ebe84e4314e07d65e515231b67e96bcd8875c2746f4b7a226774` | 已验证 |
| FIST | `0x800E5c441b84a3E809E2ec922BeEE9f32f954B11` | 2,802 | `0xfcb1a15ed8a9e0a5b70b84850f4b8aadbed3305a5b49acc1c5e0ba2568739633` | 已验证 |
| QuoteEngine 候选 | `0x432A4BA28D7330317423A7F6f908557b6cFFDF1b` | 14,655 | `0xca25e7615a64fcc402f45f12a3dcaef68835a86746fc6c88c26015297ec6a675` | 未验证 |
| SwapExecutor 候选 | `0xa08a53d67AD7e5Ede12EE0De8c583D567dF4779e` | 22,092 | `0xad65c88f2f4d3655d38aaa278453c015bba1eb2d8d58bc0af4747a06dce04303` | 未验证 |
| PGP V2 Router | `0x3F67bDFB5003723e70bf18C7F6239814a2437bA8` | 21,373 | `0xded549da87e13245cd050d3ee8038dc27f475b30eff700859787aaaa38897f49` | 已验证 |
| PGP V2 Factory | `0x0f7A4EBDA3E4b70493Bc7b10E77299E4A0eF8681` | 10,673 | `0x792d12f6b0dea14e408c4bc3678819d7c1474e41784a2d37cbae0ee9ba1fa258` | 已验证 |
| WPGA/FIST Pair | `0x9e30E95C73df41d26a21609bbfD387A7b84759Cc` | 8,153 | `0x722082bcdf230426595d7ffea31381219fa76648cb61d0e02b8bb9b58bbee6af` | 已验证 |

独立复核入口：[WPGA](https://pgp.elastos.io/address/0x1369a5f999618607bB0bb92892Ef69e2233F88f8)、[FIST](https://pgp.elastos.io/address/0x800E5c441b84a3E809E2ec922BeEE9f32f954B11)、[QuoteEngine 候选](https://pgp.elastos.io/address/0x432A4BA28D7330317423A7F6f908557b6cFFDF1b)、[SwapExecutor 候选](https://pgp.elastos.io/address/0xa08a53d67AD7e5Ede12EE0De8c583D567dF4779e)、[PGP V2 Router](https://pgp.elastos.io/address/0x3F67bDFB5003723e70bf18C7F6239814a2437bA8)、[PGP V2 Factory](https://pgp.elastos.io/address/0x0f7A4EBDA3E4b70493Bc7b10E77299E4A0eF8681)、[WPGA/FIST Pair](https://pgp.elastos.io/address/0x9e30E95C73df41d26a21609bbfD387A7b84759Cc)。

上述七个合约的 EIP-1967 implementation/admin/beacon 槽均为零，没有标准 EIP-1967 Proxy 证据。QuoteEngine 与 SwapExecutor 仍因浏览器源码未验证而保持“用户提供、ABI 只读验证通过、官方身份待确认”，不能在文档或代码注释中标为官方已验证。

### 3.3 Token、WPGA 与 RouteFi

- WPGA 链上 metadata 为 `Wrapped PGA / WPGA / 18`，存在 `deposit()`、`withdraw(uint256)`、ERC-20 balance/allowance/transfer 接口；
- FIST 链上 metadata 为 `FIST / FIST / 18`；
- 当前 Onchain V1 ABI 对 `PGA -> FIST`、`WPGA -> FIST` 和 `FIST -> PGA` 的 Exact Input 均返回可解码 Route；
- `PGA -> FIST` Exact Output 返回可解码 Route，`hashRoute` 重算值与返回的 routeHash 一致；
- 三个 RPC 对同一小额 Native Exact Input 的 SwapExecutor `eth_call` 与 `eth_estimateGas` 返回一致结果；
- 全程只执行只读 RPC，没有签名或广播交易。

未解除的 RouteFi 门禁：

- SwapExecutor 是否就是 ERC-20 ApprovalSpender 仍需链方文档或 ERC-20 输入 state override 样本证明；
- QuoteEngine 与 SwapExecutor 源码/构建信息未在浏览器验证；
- 需补齐协议部署来源、owner/管理权限、EIP-1967 之外的自定义升级入口和危险提款入口检查；
- 需使用多个金额档位验证 Exact Input/Output、固定 Route 更新、错误码、feeMode 和确定性 revert。

### 3.4 PGP V2 特殊规则

只读结果确认：

- Router `factory()` 返回 `0x0f7A4EBDA3E4b70493Bc7b10E77299E4A0eF8681`；
- Router `WETH()` 返回 `0x1369a5f999618607bB0bb92892Ef69e2233F88f8`；
- Factory `getPair(WPGA,FIST)` 返回 `0x9e30E95C73df41d26a21609bbfD387A7b84759Cc`；
- Pair `factory()`、`token0()`、`token1()` 分别返回用户提供的 Factory、WPGA、FIST；
- Router 具备当前共享 Liquidity Adapter 使用的 `addLiquidity`、`addLiquidityETH`、`removeLiquidity`、`removeLiquidityETH`；
- Pair 具备共享 Adapter 读取的 reserves、LP balance/allowance/totalSupply 和 ERC-20 接口。

必须冻结的实现规则：

1. PGP V2 Pair 地址只能调用 Factory `getPair(tokenA, tokenB)` 获取；禁止使用 CREATE2、`pairFor`、init code hash 或本地地址推导。
2. 当前共享 `V2LiquidityAdapter.readPairAddress()` 已使用 Factory `getPair`，因此继续复用该 Adapter；新增回归测试固定该行为，不能为 PGP 复制 Adapter。
3. PGP Pair 源码把输入额的 `30 / 10000` 转给 Factory `feeTo`，而不是像 canonical Uniswap V2 那样把全部交易费留在池中形成 LP fee growth。UI 和文档只能称“池交易费 0.3%”，在链方确认前不得宣称该 0.3% 全部归 LP。
4. Factory 还存在 `createPairWithStartTime`，Pair 也有开始交易时间门禁；添加流动性可复用标准入口，但 Swap/Liquidity 的错误映射要覆盖 `PGA:Notstarted` 等链级错误。

### 3.5 Multicall、行情与风险数据

- canonical Multicall3 `0xcA11bde05977b3631167028862bE2a173976CA11` 在 Chain ID `860621` 返回空 runtime；
- 当前 `chains.ts`、余额、metadata、`readMulticall`、`valueMulticall` 和测试默认每条生产链都有 Multicall3，不能为 PGP 填入无代码地址；
- GeckoTerminal 当前网络列表未发现 PGP/PGA 对应 network slug，候选值为 `geckoNetwork: null`；
- GoPlus/Honeypot 等第三方是否支持 Chain ID `860621` 需要单独验证；不支持时 UI 必须明确显示数据不可用，不能借用其他链同地址或同 symbol 的结果。

### 3.6 图片资源

远程资源只用于下载源：

| 资源 | 初测 | 本地目标 | 处理要求 |
| --- | --- | --- | --- |
| PGP 链/浏览器 SVG | 1,949 bytes，源 viewBox `1425×1000` | `public/assets/chains/pgp.svg`；Native/ WPGA 是否复用该文件待确认 | 保存本地、清理无关 metadata、保持矢量 |
| PGPSWAP JPEG | 1134×1134，115,952 bytes | `public/assets/pools/pgpswap.jpeg` | 缩放至最大边 256px，并压缩到 30KiB 以内 |
| FIST PNG | 64×64，10,499 bytes | `public/assets/tokens/860621/fist.png` | 原格式可用，保存本地后校验 |

所有配置和 asset manifest 只能引用 `/assets/**` 本地路径。下载后必须验证 MIME、图片能否解码、最终尺寸/字节预算和许可证/使用授权，并运行 `pnpm run check:static-assets`。不新增运行时外域图片请求。

## 4. 参数冻结候选

以下 YAML 是开发候选，不是已批准生产配置。`null` 表示必须解决的缺失项，不得直接替换为零地址：

```yaml
chain:
  chainId: 860621
  key: pgp
  name: PGP Chain
  iconFile: /assets/chains/pgp.svg
  nativeCurrency:
    name: PGA
    symbol: PGA
    decimals: 18
  wrappedNative:
    address: 0x1369a5f999618607bB0bb92892Ef69e2233F88f8
    symbol: WPGA
    decimals: 18
    weth9Compatible: true
  explorer:
    url: https://pgp.elastos.io
    iconFile: /assets/chains/pgp.svg
  expectedBlockTimeMs: 3000
  geckoNetwork: null
  multicall3: null
  feeConfigVersion: "1"

commonTokens:
  defaultTokenOut: 0x800E5c441b84a3E809E2ec922BeEE9f32f954B11
  defaultTokenOutConfirmed: false
  items:
    - address: 0x0000000000000000000000000000000000000000
      symbol: PGA
      name: PGA
      decimals: 18
      iconFile: /assets/native/pgp.svg
    - address: 0x1369a5f999618607bB0bb92892Ef69e2233F88f8
      symbol: WPGA
      name: Wrapped PGA
      decimals: 18
      iconFile: /assets/tokens/860621/wpga.svg
    - address: 0x800E5c441b84a3E809E2ec922BeEE9f32f954B11
      symbol: FIST
      name: FIST
      decimals: 18
      iconFile: /assets/tokens/860621/fist.png

routeFi:
  quoteEngine: 0x432A4BA28D7330317423A7F6f908557b6cFFDF1b
  swapExecutor: 0xa08a53d67AD7e5Ede12EE0De8c583D567dF4779e
  approvalSpenderIsSwapExecutor: null
  defaultSlippageBps: 100
  defaultDeadlineSeconds: 300

liquidity:
  estimateContractGasBeforeSubmit: true
  dexes:
    - key: pgpswap-v2
      label: PGPSwap V2
      compatibility: v2
      pairLookup: factory-getPair-only
      factory: 0x0f7A4EBDA3E4b70493Bc7b10E77299E4A0eF8681
      router: 0x3F67bDFB5003723e70bf18C7F6239814a2437bA8
      wrappedNative: 0x1369a5f999618607bB0bb92892Ef69e2233F88f8
      swapFeeBps: 30
      firstPair: 0x9e30E95C73df41d26a21609bbfD387A7b84759Cc
      sourceUrl: https://pgp.elastos.io

gas:
  mode: legacy-gas-price
  presets: []

rpc:
  probeIntervalMs: 3000
  httpNodes:
    - url: https://pgpnode.pgachain.org
      scope: public
      disabled: false
      batchSupported: true
    - url: https://api.elastos.io/pg
      scope: public
      disabled: false
      batchSupported: true
    - url: https://newpgp.battlechicken.cn
      scope: public
      disabled: false
      batchSupported: true
  wssNodes: []

handler:
  mode: null
  address: null
  nativeUsdOracle: null
  nativeUsdOracleDecimals: null
  maxOracleStaleSeconds: null
  sequencerFeed: null
  sequencerGracePeriodSeconds: null
  taxSampleWei: null
```

## 5. Phase 0：参数确认与生产门禁

在修改生产代码前完成：

1. 用户确认 Chain ID `860621`、展示名 `PGP Chain`、key `pgp`、Native `PGA / 18` 和默认币对 `PGA -> FIST`。
2. 链方提供 Multicall3 的完整 EIP-55 地址、部署交易和验证源码；若链上没有可信部署，则批准 Phase 1 的 direct-read fallback 方案。
3. 用户选择 Handler 路线：
   - 标准路线：提供可信 PGA/USD Oracle、heartbeat 和 L1/L2 属性，创建 `ca/pgp/` internal-anchor Handler；
   - 例外路线：明确批准 `handler=none`，同时接受 Handler 当前价/测税不可用并由现有第三方候补或“暂无数据”承接。该路线属于对现行接入准则的显式例外，必须同步更新准则/项目规则。
4. 链方确认 `0xa08a53d67AD7e5Ede12EE0De8c583D567dF4779e` 是否同时为 ApprovalSpender；若不同，必须提供真实 spender，并先扩展 `EvmRouteFiProfile`、allowance/readiness/submit/cache key。
5. QuoteEngine 与 SwapExecutor 在浏览器完成源码验证，或提供可复核的官方源码、编译配置、部署交易、ABI 和代码 hash。
6. 确认 RouteFi 默认滑点 `100 bps`、deadline `300s`，以及 PGPSwap Pair 的 0.3% 费用最终归属和 UI 表述。
7. 确认 PGP/PGPSwap/WPGA 图标使用授权；WPGA 独立图标缺失时，明确是否允许复用本地 PGP 图标。
8. 确认 GeckoTerminal、GoPlus、Honeypot API 的支持状态和产品降级文案。
9. 用至少 5,000 个区块重新采样正式区块节拍，冻结 `expectedBlockTimeMs` 及派生刷新周期。
10. 对三个 RPC 重新验证生产 Origin、Chain ID、Batch、`eth_call`、`eth_estimateGas`、`eth_getLogs`、receipt、限流和跨供应商 failover。

门禁：Multicall 路线、Handler 路线、ApprovalSpender、默认币对任一未确认时，不进入生产 Registry。

## 6. Phase 1：Multicall 与基础运行时兼容

### 6.1 首选：使用链方已部署 Multicall3

如果链方提供可信 Multicall3：

- 用三个 RPC 核对非空且一致的 runtime；
- 验证 `aggregate3`、`getEthBalance`、部分失败隔离和 payable value 聚合；
- 在 PGP `AppChain` / Registration 中写入该链独立地址，不修改其他链地址；
- 将现有“每条链都等于全局 `MULTICALL3_ADDRESS`”测试改为按链配置验证；
- 不代用户或链方部署 Multicall3。

### 6.2 备选：实现 per-chain direct-read fallback

若没有可信 Multicall3，需先做共享架构改造：

- 给 Core Profile 增加显式的 read aggregation capability，例如 `multicall3` 或 `direct-json-rpc-batch`；
- 余额读取按 Native `eth_getBalance`、ERC-20 `eth_call(balanceOf)` 分流；
- token metadata、allowance、V2 pool/position 等读取在没有 Multicall3 时使用单项 direct `eth_call` 或 endpoint 级 JSON-RPC Batch；
- 保留每个子调用的独立成功/失败语义，不把一个 token 的 revert 扩散成整页失败；
- `valueMulticall` 依赖真实同一交易上下文的功能若无法等价 fallback，则对 PGP 禁用对应批量能力并使用既有串行提交，不伪造原子性；
- 其他四条 EVM 链继续使用 Multicall3，行为和首屏依赖不得变化；
- 为无 Multicall3、RPC Batch 运行时降级、Batch 失败切单项、跨节点 fallback 增加单元测试。

该备选预计是本次接入最大的共享改造，不得把空地址或 EOA 当作 Multicall3 绕过。

## 7. Phase 2：链级配置与本地资产

### 7.1 最小 App 层

修改：

- `src/config/evm-chains.ts`：只增加 `860621 / pgp / PGP Chain / /assets/chains/pgp.svg`；
- `src/config/networks.ts`：继续从 descriptor 派生，不复制网络列表；
- `src/ecosystems/evm/domains/wallet/wallet-network.ts`：仅在现有兜底表不认识 `860621` 时增加名称。

### 7.2 EVM 配置层

修改：

- `src/ecosystems/evm/config/chain-addresses.ts`：增加 WPGA、FIST 等有跨 Profile 复用价值的 checksum 常量；
- `src/ecosystems/evm/config/chains.ts`：增加 Native、区块时间、Explorer、Wrapped Native、Gecko `null` 和最终 read aggregation 配置；
- `src/ecosystems/evm/assets/asset-manifest.ts`：增加 PGP、PGA、WPGA、FIST 与 PGPSwap 本地资源映射；
- `src/ecosystems/evm/config/chain-registry.ts`：仅在 Phase 0/1 门禁解除后增加 Chain ID `860621` 动态 import；
- `src/ecosystems/evm/config/rpc-nodes.json`：先添加 Chain ID 空容器，再通过 `pnpm rpc:add` 依次录入三个 HTTP endpoint。

新增：

```text
src/ecosystems/evm/config/registrations/pgp.ts
src/ecosystems/evm/config/profiles/pgp/addresses.ts
src/ecosystems/evm/config/profiles/pgp/gas.ts
src/ecosystems/evm/config/profiles/pgp/tokens.ts
src/ecosystems/evm/config/profiles/pgp/routefi.ts
src/ecosystems/evm/config/profiles/pgp/liquidity.ts
src/ecosystems/evm/config/profiles/pgp/handler.ts   # 仅标准 Handler 路线
```

Registration 要求：

- 顶层只依赖 descriptor、轻量地址和类型；
- `capabilities.routeFi=true`、`poolDetection=false`、`internalPools=[]`；
- Handler 由 Phase 0 决策为 `internal-anchor` 或 `none`，不得用零地址假装已启用；
- `geckoNetwork=null` 时使用严格不可用降级，不跨链猜测市场；
- Profile 继续动态加载并形成独立 `evm-profile-pgp` chunk；
- 复用 `routefi-only-selection-capability.ts`，不加载 BSC 内盘、legacy Handler 或其他链 DEX。

### 7.3 资产处理

实施时下载、压缩并保存：

```text
public/assets/chains/pgp.svg
public/assets/native/pgp.svg
public/assets/tokens/860621/wpga.svg
public/assets/tokens/860621/fist.png
public/assets/pools/pgpswap.jpeg
```

若 Native 与 WPGA 复用同一源 SVG，也要通过明确的本地路径表达用途；不得保留远程 URL。PGPSwap 原图必须从 1134×1134、约 113KiB 处理到项目 `pools/` 的 256px/30KiB 门禁以内。

## 8. Phase 3：RouteFi Swap 接入

1. 新增 PGP RouteFi Profile，写入已确认的 QuoteEngine、SwapExecutor、ApprovalSpender 关系、滑点和 deadline。
2. Native PGA 在 RouteFi 参数中使用项目 `ZERO_ADDRESS`；WPGA 继续作为真实 ERC-20。
3. `PGA <-> WPGA` 直接使用 WETH9，不进入 RouteFi。
4. 复用当前 Exact Input/Output、Route 刷新、executable snapshot、allowance、EIP-5792、Gas 预估和错误解析。
5. 将 PGP 的 `PGA:Notstarted`、`PGA: K`、无 Route、feeMode 和合约 custom error 映射成脱敏本地化消息。
6. 使用 PGA/WPGA/FIST 覆盖 Exact Input、Exact Output、固定 Route 更新、切向、金额竞态、拒签和 RPC fallback。
7. 对 ERC-20 输入使用 state override 或无签名样本证明 approve 目标与 SwapExecutor/ApprovalSpender 一致；授权地址不允许从 Router 或 Pair 推断。
8. Handler 为 `none` 时，RouteFi 报价与交易仍可用，但价格/税率候补必须显示真实能力，不得把缺失 Handler 伪装成 0% 税。

## 9. Phase 4：PGPSwap V2 流动性

### 9.1 轻量 dexType

在 `LiquidityDexType` 和 adapter registry 中增加 `pgpswap-v2`，把它映射到共享 `V2LiquidityAdapter`。不得复用错误品牌的 `fstswap-v2`，也不得复制 `v2-adapter-base.ts`。

PGP Liquidity Profile：

- 只注册 `PGPSwap V2`；
- Factory、Router、WPGA 使用第 2 节完整地址；
- `estimateContractGasBeforeSubmit=true`；
- `sourceUrl` 指向浏览器已验证 Router/Factory；
- 不伪造 V3、PositionManager 或 fee tier。

### 9.2 getPair-only 门禁

新增精确回归：

- `getPool()`、`getUserPosition()` 和 Remove 前置查询必须调用 Factory `getPair`；
- Native PGA 先规范化为 WPGA，再调用 `getPair(WPGA, token)`；
- 禁止 `CREATE2`、`pairFor`、init code hash 或 salt 推导进入 PGP 路径；
- 首期 WPGA/FIST 返回 `0x9e30E95C73df41d26a21609bbfD387A7b84759Cc`；
- Factory 返回零地址时显示池不存在；
- Pair 存在时读取 token0/token1/reserves/totalSupply/LP balance；
- approve 目标仅为 PGP V2 Router，移除流动性的 LP approve 也仅为 Router。

### 9.3 交易构造

复用并验证：

- `addLiquidityETH` / `removeLiquidityETH`；
- `addLiquidity` / `removeLiquidity`；
- token 顺序、Native/WPGA 规范化、slippage min、deadline；
- Pair 开盘时间、余额不足、allowance、Gas 和确定性 revert；
- 0.3% 仅作为池交易费说明，不在流动性仓位中虚构 LP 收益率。

## 10. Phase 5：Handler 路线

### 10.1 标准 internal-anchor 路线

只有提供可信 PGA/USD Oracle 后才创建：

```text
ca/pgp/
  Handler.sol
  README.md
  .env.example
  remix.config.json
  deployments/pgp-mainnet.json
  scripts/handler-deployment-config.mjs
  scripts/validate-internal-anchor-price.mjs
  scripts/validate-handler-security.mjs
  scripts/withdraw-handler-assets.mjs
  scripts/withdraw-handler-assets.test.mjs
  test/HandlerValidationHarness.sol
```

基于当前 Base/Ethereum/Arbitrum internal-anchor 版本逐项修改 Chain ID、WPGA、Oracle、L1/L2 分支、样本金额和验证脚本。QuoteEngine 继续由调用方传入，Handler runtime 不固化 QuoteEngine/SwapExecutor。PGP V2 spot reader 必须消费 Route 返回的 pool 或 Factory `getPair`，禁止本地计算 Pair。

候选只做编译、state override、runtime/hash、安全向量和只读测税；由用户自行部署和充值。Handler 部署、真实地址、充值样本和 funded 三阶段验收完成前，不启用 Handler Profile。

### 10.2 `handler=none` 例外路线

若用户批准不接 Handler：

- Registration 明确写 `handler: 'none'`；
- 不创建空 Handler Profile，不注册 `handlerStrategy` loader；
- Handler 当前价与 routed tax UI 按能力关闭；
- 第三方风险服务不支持 PGP 时显示“暂无数据”，不得显示 0 税或安全；
- 更新 `evm-chain-integration-standard.md` 与 `project-rules.md`，记录 PGP 是经批准的无 Handler 例外；
- 测试确保 BSC/Base/Ethereum/Arbitrum 的 Handler 能力不变。

## 11. Phase 6：自动化、首屏与性能门禁

### 11.1 单元与集成测试

- `SelectableEvmChainId`、descriptor、legacy `AppChain`、Typed Registry 穷尽一致；
- PGP Core/Token/Gas/RouteFi/Liquidity/Handler 决策与 Chain ID 一致；
- 地址 EIP-55、非零、Profile 不跨链；
- 默认币对必须存在于 common tokens；
- 三 RPC 的结构、Chain ID、Batch 和启用状态；
- 无 Multicall3 路线或 PGP 专属 Multicall 地址的行为；
- RouteFi Exact Input/Output、hashRoute、固定 Route、Swap 模拟和 ApprovalSpender；
- PGPSwap V2 Factory `getPair`-only、首期 Pair、Native→WPGA 规范化和 LP 读取；
- PGPSwap dexType 映射通用 V2 Adapter，不复制 Adapter；
- PGP 无 V3 时完整性测试按 Profile 实际能力验证；
- Gecko/GoPlus/Honeypot 不支持时的可控降级；
- BSC/Base/Ethereum/Arbitrum/Solana 的默认值、Gas、Handler、Liquidity 和缓存 key 回归。

### 11.2 首屏与分包

- PGP 只在 App 层增加最小 descriptor 和链图；
- PGP RPC 域名、WPGA、FIST、RouteFi、DEX 和 Handler 地址加入首屏 forbidden symbols；
- `evm-profile-pgp` 只在 PGP 真实路径加载；
- PGP 不把 BSC pool detection、内盘、其他链 Profile 或 V3 runtime 带入首屏；
- 增加 PGP 未授权/已授权冷启动，以及 BSC/Base/Ethereum/Arbitrum/Solana 与 PGP 往返热切链场景；
- 每个 Fast 4G + 4× CPU 场景至少三次取中位数，预算以 [`../performance-budget.md`](../performance-budget.md) 最新值为准；
- 检查 Core JS、Core Ready、LCP、横向溢出、控制台错误和 Core 后大 runtime burst。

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
```

标准 Handler 路线另增加：

```bash
pnpm run validate:handler:pgp
pnpm run test:handler:pgp-withdraw
```

## 12. Phase 7：Chrome 与人工主网验收

使用 Control Chrome 和 pnpm 本地服务完成只读验收：

- 网络列表、PGP 本地图标、钱包添加/切链参数、Explorer 跳转；
- 默认 PGA → FIST、PGA/WPGA/FIST metadata、头像和余额；
- PGA ↔ WPGA wrap/unwrap 交易构造；
- RouteFi Exact Input/Output、路径、fee、错误映射和 RPC fallback；
- PGPSwap V2 池、LP position、Factory `getPair` 查询；
- 默认 Gas、Gas 预估、Native MAX 和 legacy 交易字段；
- PGP 与既有五个网络往返后的 quote、allowance、Gas、pool、pending action、交易记录和缓存隔离；
- 风险/行情服务不可用时无假数据；
- 控制台、网络请求、首屏 forbidden、旧移动设备样式和横向溢出。

代码与只读门禁通过后，新建 `docs/manual-verification/pgp-chain-mainnet.md`，由用户逐笔确认真实写入：

- 小额 PGA ↔ FIST Exact Input；
- 小额 PGA ↔ FIST Exact Output；
- FIST approve 目标严格等于最终 ApprovalSpender；
- PGA ↔ WPGA wrap/unwrap；
- 支持钱包的 EIP-5792 batch；
- PGPSwap V2 添加/移除流动性；
- LP approve 目标严格等于 `0x3F67bDFB5003723e70bf18C7F6239814a2437bA8`；
- 用户拒签、余额不足、Gas 不足、Pair 未开始交易、RPC 单节点/跨供应商 fallback、全部节点不可用和确定性 revert；
- receipt、余额、交易历史和 `https://pgp.elastos.io` 链接一致。

每次真实写入前必须再次展示 Chain ID、完整目标地址、资产、数量、slippage、Gas 上限并取得用户明确确认。

## 13. 建议提交拆分

保持每个提交可独立审查和回滚：

1. `docs: add PGP Chain integration plan`
2. `feat: add per-chain read aggregation support`（仅无 Multicall3 时）
3. `feat: add PGP local assets and chain profiles`
4. `feat: add PGPSwap V2 liquidity profile`
5. `test: add PGP runtime and getPair-only gates`
6. `feat: add PGP Handler candidate`（仅标准 Handler 路线）
7. `docs: add PGP Chain manual verification`

不得把共享 Multicall 改造、PGP 配置、Handler 候选、用户部署地址和真实钱包写入混成一个提交。

## 14. 工期与依赖

在链方及时补齐参数的前提下：

| 阶段 | 估算 | 外部依赖 |
| --- | ---: | --- |
| Phase 0 参数冻结与复核 | 0.5–1 天 | Multicall、Handler、spender、默认币对确认 |
| 使用现成 Multicall3 | 0.5–1 天 | 可信部署地址与源码 |
| direct-read fallback 备选 | 1.5–3 天 | 无；但共享回归范围较大 |
| 链配置、资产、RouteFi | 1–1.5 天 | 图片授权、RouteFi 源码/ABI |
| PGPSwap V2 | 1–1.5 天 | 费用语义确认 |
| 自动化、Bundle、Chrome | 1.5–2 天 | 稳定 RPC |
| 人工主网写入 | 0.5–1 天 | 用户钱包、小额 PGA/FIST |

不含 Handler 时总计约 5–8 个开发日；若需要创建、部署并 funded 验收 internal-anchor Handler，另计约 3–5 个开发日及用户部署/充值等待时间。

## 15. 完成定义

PGP Chain 接入完成必须同时满足：

- 用户确认 Chain ID、链名、Native、默认币对、RouteFi 默认值和全部地址；
- 所有生产地址具备 EIP-55、三 RPC runtime、浏览器/官方来源、ABI 与 Proxy/权限证据；
- Multicall3 已验证，或 per-chain direct-read fallback 的全部共享门禁已通过；
- RouteFi Exact Input/Output、hashRoute、ApprovalSpender、固定 Route、Swap `eth_call`/`eth_estimateGas` 通过；
- PGP V2 始终通过 Factory `getPair` 取 Pair，不存在本地计算路径；
- PGPSwap 0.3% 的费用归属和用户文案已确认；
- Handler 已完成标准部署/funded 验收，或 `handler=none` 例外已被用户批准并写入长期规则；
- 所有远程图标已下载、优化并通过静态资源门禁，生产运行时不访问这些图片 URL；
- PGP Profile 独立动态加载，其他链首屏、功能、缓存和性能无回退；
- 自动化、构建、Bundle、Chrome 与只读主网检查通过；
- 用户完成独立小额真实写入清单后，才把 PGP 标记为生产可用。
