# PGP Chain 接入开发计划

更新时间：2026-07-24

状态：参数已冻结、待执行。用户已于 2026-07-24 确认展示名、Native 精度、默认币对、ApprovalSpender、RouteFi 默认值、Multicall3、tax-only Handler、固定 `10 PGA` 测税样本、图标复用、0.3% 费用展示边界，以及风险检测/K 线/现价的隐藏规则；已完成 EIP-55、三 RPC Chain ID/runtime、Multicall3、RouteFi Onchain V1、PGP V2 Factory/Router/Pair 和远程图片的初步只读核验。尚未修改生产网络、前端配置、RPC JSON、Handler 候选或静态资产。

本文依据 [`../evm-chain-integration-standard.md`](../evm-chain-integration-standard.md)、当前 Base/Ethereum/Arbitrum 接入实现和 PGP Chain 的只读链上结果制定。本文只授权开发计划、只读核验、代码、测试和文档工作，不授权部署合约、充值、Approve、Swap、添加/移除流动性、签名或广播交易。

## 1. 接入结论

PGP（RPC 返回 Chain ID `860621`）的 RouteFi 报价/交易合约与当前 Onchain V1 ABI 初步兼容，WPGA 兼容 WETH9，PGP V2 Router/Factory/Pair 的流动性管理接口可复用共享 V2 Adapter。首期功能按以下目标冻结：

- 普通 Swap：复用 RouteFi-only selection、Exact Input/Exact Output、allowance、提交门禁和交易记录；
- Native Wrap：复用 WETH9 `deposit()` / `withdraw(uint256)`；
- Liquidity：只开放 PGPSwap V2，复用 `V2LiquidityAdapter`；
- Gas：使用 legacy `gasPrice`，默认档实时读取 `eth_gasPrice`；
- Handler：只提供严格固定 Route 的买/卖/转三阶段模拟测税，不提供 token USD 现价；
- 产品能力：风险来源均不支持时隐藏风险检测，GeckoTerminal 不支持时隐藏 K 线，现价不支持时隐藏整个现价区域；
- 页面、状态机、钱包、缓存、错误解析、RPC 选择和共享 UI 均不复制。

PGP 的两个原始架构门禁已经解除：

1. PGP 使用链上已部署并经三 RPC 验证的 Multicall3 `0xEFeeC38B53895D8228e2D63AE6e467C0AD6cd629`，不需要 direct-read fallback。
2. 因缺少可靠 PGA/USD Oracle，用户明确选择 tax-only Handler；前端必须把“是否有 Handler”与“是否支持 Handler 价格”解耦。

PGP 仍不是纯配置接入：当前 `EvmHandlerMode` 和 `EvmHandlerProfile.priceMode` 把 Handler 与价格能力绑定，实施时需增加 tax-only 能力模型，并保证 Swap/Liquidity 不调度 Handler 现价请求。tax-only Handler 尚未创建、部署和 funded 验收，生产 Registry 仍需等待对应门禁；不得写入临时 Handler 地址，也不得把远程图片直接用于运行时。

## 2. 用户原始参数

以下地址保持用户提供的完整字符串，不做缩写或改写：

| 分类 | 用户提供值 | 初步状态 |
| --- | --- | --- |
| 链名 | `PGP链` | 用户确认 UI/钱包展示名为 `PGP`，工程 key 为 `pgp` |
| Native | `PGA` | 用户确认 `PGA / 18` |
| WPGA | `0x1369a5f999618607bB0bb92892Ef69e2233F88f8` | EIP-55、runtime、metadata、WETH9 ABI 已通过 |
| FIST | `0x800E5c441b84a3E809E2ec922BeEE9f32f954B11` | EIP-55、runtime、metadata 已通过 |
| 报价合约 | `0x432A4BA28D7330317423A7F6f908557b6cFFDF1b` | 用户自研且确认安全；EIP-55、runtime、Exact Input/Output、`hashRoute` 已通过，源码不公开 |
| 交易合约 / ApprovalSpender | `0xa08a53d67AD7e5Ede12EE0De8c583D567dF4779e` | 用户确认同时为 SwapExecutor 与 ApprovalSpender；EIP-55、runtime、只读执行模拟与 Gas 估算已通过，源码不公开 |
| Multicall3 | `0xEFeeC38B53895D8228e2D63AE6e467C0AD6cd629` | EIP-55、三 RPC runtime、浏览器验证源码、`aggregate3`、`getChainId`、`getEthBalance` 和失败隔离已通过 |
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

用户已确认默认币对为 `PGA -> FIST`；WPGA 允许复用下载到本地后的 PGP 图标；RouteFi 默认滑点为 `100 bps`、deadline 为 `300s`；PGPSwap `0.3%` 只在流动性管理中展示，Swap 主界面不新增池费展示。

## 3. 初步只读核验结果

核验日期为 2026-07-24。所有结果在实施 Phase 0 时必须重新执行，不能把本节作为永久链上状态。

### 3.1 链、RPC 与 Gas

三个 RPC 均返回：

- Chain ID：`860621`（十六进制 `0xd21cd`）；
- legacy 区块：最新区块没有 `baseFeePerGas`；
- `eth_gasPrice` 初次观测为 `25 gwei`，只用于确认 fee 模式，不作为固定 Gas 档；
- 三个 HTTP endpoint 均支持携带生产 Origin `https://app.muskswap.club` 的 OPTIONS/POST CORS；
- 三个 endpoint 均返回合法 JSON-RPC Batch 数组；
- 连续 1/10 个区块样本为约 3 秒节拍，100/1000 个区块窗口平均约 3.27 秒；三 RPC 对同一 5,000 区块窗口复核结果一致，平均为 `3.2922 秒`。

工程冻结使用 `expectedBlockTimeMs=3_000`、`probeIntervalMs=3_000`，由共享公式派生活跃刷新 `10_000ms` 和 freshness `20_000ms`。5,000 区块平均值包含未稳定出块间隔，不替代链的约 3 秒目标节拍。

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
| Multicall3 | `0xEFeeC38B53895D8228e2D63AE6e467C0AD6cd629` | 3,286 | `0x975dc775c07a089bee6496cfff8e7d49cb43c8c946744354320fc78134e74be6` | 已验证 |

独立复核入口：[WPGA](https://pgp.elastos.io/address/0x1369a5f999618607bB0bb92892Ef69e2233F88f8)、[FIST](https://pgp.elastos.io/address/0x800E5c441b84a3E809E2ec922BeEE9f32f954B11)、[QuoteEngine 候选](https://pgp.elastos.io/address/0x432A4BA28D7330317423A7F6f908557b6cFFDF1b)、[SwapExecutor 候选](https://pgp.elastos.io/address/0xa08a53d67AD7e5Ede12EE0De8c583D567dF4779e)、[PGP V2 Router](https://pgp.elastos.io/address/0x3F67bDFB5003723e70bf18C7F6239814a2437bA8)、[PGP V2 Factory](https://pgp.elastos.io/address/0x0f7A4EBDA3E4b70493Bc7b10E77299E4A0eF8681)、[WPGA/FIST Pair](https://pgp.elastos.io/address/0x9e30E95C73df41d26a21609bbfD387A7b84759Cc)、[Multicall3](https://pgp.elastos.io/address/0xEFeeC38B53895D8228e2D63AE6e467C0AD6cd629)。

原七个业务合约的 EIP-1967 implementation/admin/beacon 槽均为零，没有标准 EIP-1967 Proxy 证据。Multicall3 浏览器源码为 Solidity `0.8.12`、optimizer 200 runs、非 Proxy，三 RPC runtime 一致；`aggregate3` 已读取 FIST symbol/decimals，并通过单项失败隔离。

QuoteEngine 与 SwapExecutor 的源码仍未公开。用户作为合约开发者已明确确认两者安全，并确认 SwapExecutor 同时是 ApprovalSpender；项目把这项确认记录为用户承担的信任边界，不再把“源码未验证”作为接入阻塞，但代码注释仍只能标记为“用户提供并确认”，不得标为浏览器源码已验证。

### 3.3 Token、WPGA 与 RouteFi

- WPGA 链上 metadata 为 `Wrapped PGA / WPGA / 18`，存在 `deposit()`、`withdraw(uint256)`、ERC-20 balance/allowance/transfer 接口；
- FIST 链上 metadata 为 `FIST / FIST / 18`；
- 当前 Onchain V1 ABI 对 `PGA -> FIST`、`WPGA -> FIST` 和 `FIST -> PGA` 的 Exact Input 均返回可解码 Route；
- `PGA -> FIST` Exact Output 返回可解码 Route，`hashRoute` 重算值与返回的 routeHash 一致；
- 三个 RPC 对同一小额 Native Exact Input 的 SwapExecutor `eth_call` 与 `eth_estimateGas` 返回一致结果；
- 全程只执行只读 RPC，没有签名或广播交易。

用户已确认 SwapExecutor 就是 ERC-20 ApprovalSpender，并接受自研闭源 QuoteEngine/SwapExecutor 作为项目外部信任边界。实施阶段仍需完成以下兼容性验证，但不再把浏览器源码验证作为接入门禁：

- 使用多个金额档位验证 Exact Input/Output、固定 Route 更新、错误码、feeMode 和确定性 revert；
- 对 ERC-20 输入通过 state override 或无签名 `eth_call` 验证 allowance 目标严格等于 SwapExecutor；
- 固定 ABI、runtime hash 和用户确认记录，防止后续配置误指向其他合约；
- 若地址 runtime 发生变化，立即停止报价/交易并重新走人工确认。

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

- PGP Multicall3 `0xEFeeC38B53895D8228e2D63AE6e467C0AD6cd629` 已通过浏览器源码、三 RPC runtime/hash、`aggregate3`、`getChainId`、`getEthBalance` 和单项失败隔离验证；
- canonical 地址 `0xcA11bde05977b3631167028862bE2a173976CA11` 在 Chain ID `860621` 返回空 runtime，因此 PGP 必须使用上述链专属地址；
- 当前 `chains.ts`、余额、metadata、`readMulticall`、`valueMulticall` 和测试默认每条生产链都使用同一个全局 Multicall3 地址，实施时要改为按链读取地址，同时保持既有链地址不变；
- GeckoTerminal 当前网络列表未发现 PGP/PGA 对应 network slug，配置为 `geckoNetwork: null`，PGP 不展示 K 线入口、弹窗或空状态，也不发起 GeckoTerminal 请求；
- GoPlus 与 Honeypot 已确认不支持 Chain ID `860621`。PGP 完全隐藏风险检测入口和弹窗，不发起任何风险来源请求，也不加载风险功能 chunk；
- Handler 和市场来源都不能提供可信现价。PGP 隐藏整个现价行/区域，不显示 `--`、加载态或“暂无数据”，也不调度现价请求；
- 上述隐藏只针对 PGP 的明确能力缺失，不得借用其他链同地址或同 symbol 的行情/风险结果。

### 3.6 图片资源

远程资源只用于下载源：

| 资源 | 初测 | 本地目标 | 处理要求 |
| --- | --- | --- | --- |
| PGP 链/浏览器 SVG | 1,949 bytes，源 viewBox `1425×1000` | `public/assets/chains/pgp.svg`；Native PGA 与 WPGA 复用该文件 | 保存本地、清理无关 metadata、保持矢量 |
| PGPSWAP JPEG | 1134×1134，115,952 bytes | `public/assets/pools/pgpswap.jpeg` | 缩放至最大边 256px，并压缩到 30KiB 以内 |
| FIST PNG | 64×64，10,499 bytes | `public/assets/tokens/860621/fist.png` | 原格式可用，保存本地后校验 |

所有配置和 asset manifest 只能引用 `/assets/**` 本地路径。下载后必须验证 MIME、图片能否解码、最终尺寸/字节预算和许可证/使用授权，并运行 `pnpm run check:static-assets`。不新增运行时外域图片请求。

## 4. 参数冻结候选

以下 YAML 是开发候选，不是已批准生产配置。`geckoNetwork` 和 `nativeUsdOracle` 的 `null` 表示经确认不支持；`handler.address` 的 `null` 表示只能在用户部署后补入，任何场景都不得替换为零地址：

```yaml
chain:
  chainId: 860621
  key: pgp
  name: PGP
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
  geckoNetwork: null # confirmed unsupported
  multicall3: 0xEFeeC38B53895D8228e2D63AE6e467C0AD6cd629
  feeConfigVersion: "1"
  uiCapabilities:
    riskDetection: false
    kline: false
    currentPrice: false

commonTokens:
  defaultTokenOut: 0x800E5c441b84a3E809E2ec922BeEE9f32f954B11
  defaultTokenOutConfirmed: true
  items:
    - address: 0x0000000000000000000000000000000000000000
      symbol: PGA
      name: PGA
      decimals: 18
      iconFile: /assets/chains/pgp.svg
    - address: 0x1369a5f999618607bB0bb92892Ef69e2233F88f8
      symbol: WPGA
      name: Wrapped PGA
      decimals: 18
      iconFile: /assets/chains/pgp.svg
    - address: 0x800E5c441b84a3E809E2ec922BeEE9f32f954B11
      symbol: FIST
      name: FIST
      decimals: 18
      iconFile: /assets/tokens/860621/fist.png

routeFi:
  quoteEngine: 0x432A4BA28D7330317423A7F6f908557b6cFFDF1b
  swapExecutor: 0xa08a53d67AD7e5Ede12EE0De8c583D567dF4779e
  approvalSpenderIsSwapExecutor: true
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
  mode: tax-only
  address: null # fill only after user deployment and funded verification
  priceMode: none
  poolDetection: false
  routedTax: true
  independentTax: false
  nativeUsdOracle: null # confirmed unsupported
  taxSamplePga: "10"
  taxSampleWei: 10000000000000000000
```

## 5. Phase 0：参数确认与生产门禁

已冻结的决策：

1. Chain ID `860621`、展示名 `PGP`、key `pgp`、Native `PGA / 18` 和默认币对 `PGA -> FIST`。
2. PGP 使用链专属 Multicall3 `0xEFeeC38B53895D8228e2D63AE6e467C0AD6cd629`。
3. Handler 只提供 RouteFi 模拟测税，不提供 PGA/USD 当前价。
4. SwapExecutor `0xa08a53d67AD7e5Ede12EE0De8c583D567dF4779e` 同时是 ApprovalSpender。
5. QuoteEngine 与 SwapExecutor 为用户自研闭源合约，按用户确认的信任边界接入。
6. RouteFi 默认滑点 `100 bps`、deadline `300s`。
7. Native PGA 与 WPGA 复用下载到本地的 PGP 图标。
8. PGPSwap `0.3%` 只在流动性管理中表述，Swap 主界面不展示。
9. 风险检测、K 线和现价在 PGP 全部隐藏；不显示入口、弹窗、`--` 或不可用占位，也不发起对应请求。
10. Handler 固定使用 `10 PGA` 测税，即 `taxSampleWei=10000000000000000000`。

生产接入前仍需完成：

1. 创建 tax-only Handler 候选，完成编译、state override、安全向量和只读测税；由用户自行部署并精确充值 `10 PGA` 后，记录部署地址、部署交易和充值交易。
2. 按用户提供的来源下载 PGP/PGPSwap/FIST 图片，完成本地化、优化和静态资源校验。
3. 对三个 RPC 重新验证生产 Origin、Chain ID、Batch、`eth_call`、`eth_estimateGas`、`eth_getLogs`、receipt、限流和跨供应商 failover。
4. 完成 RouteFi 多金额档位、ApprovalSpender allowance、feeMode 和确定性 revert 兼容性测试。

门禁：tax-only Handler 候选及部署/精确 `10 PGA` funded 验收、RPC 与自动化回归任一未完成时，不把 PGP 标记为生产可用。

## 6. Phase 1：Multicall 与基础运行时兼容

### 6.1 已完成的链上验证

- 三个 RPC 均返回 Chain ID `860621`、3,286-byte 非空且一致的 runtime，keccak256 为 `0x975dc775c07a089bee6496cfff8e7d49cb43c8c946744354320fc78134e74be6`；
- 浏览器源码为 canonical Multicall3，Solidity `0.8.12`、optimizer 200 runs、非 Proxy；
- `aggregate3` 已批量读取 FIST `symbol()`/`decimals()`，并验证 `allowFailure=true` 的单项失败隔离；
- `getChainId()` 返回 `860621`，`getEthBalance()` 返回可解码余额；
- canonical Multicall3 地址在 PGP 无 runtime，不能继续使用全局地址假设。

### 6.2 按链配置 Multicall3

- 在 PGP `AppChain` / Registration 写入 `0xEFeeC38B53895D8228e2D63AE6e467C0AD6cd629`；
- 将 Core Profile 或链描述中的 Multicall3 从单一全局常量改为按链可配置地址；
- `readMulticall`、`valueMulticall`、余额与 metadata 调用统一读取当前链配置，禁止在业务层散落 PGP 特判；
- 既有生产链继续使用原地址，调用行为与首屏依赖不变；
- 将“每条链都等于全局 `MULTICALL3_ADDRESS`”测试改为校验每条链的配置地址、runtime 能力和跨链缓存隔离；
- 不实现 direct-read fallback，也不代用户或链方部署 Multicall3。

## 7. Phase 2：链级配置与本地资产

### 7.1 最小 App 层

修改：

- `src/config/evm-chains.ts`：只增加 `860621 / pgp / PGP / /assets/chains/pgp.svg`；
- `src/config/networks.ts`：继续从 descriptor 派生，不复制网络列表；
- `src/ecosystems/evm/domains/wallet/wallet-network.ts`：仅在现有兜底表不认识 `860621` 时增加名称。

### 7.2 EVM 配置层

修改：

- `src/ecosystems/evm/config/chain-addresses.ts`：增加 WPGA、FIST 等有跨 Profile 复用价值的 checksum 常量；
- `src/ecosystems/evm/config/chains.ts`：增加 Native、区块时间、Explorer、Wrapped Native、Gecko `null` 和链专属 Multicall3；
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
src/ecosystems/evm/config/profiles/pgp/handler.ts   # tax-only Handler 部署后启用
```

Registration 要求：

- 顶层只依赖 descriptor、轻量地址和类型；
- `capabilities.routeFi=true`、`capabilities.handler='tax-only'`、`poolDetection=false`、`internalPools=[]`；
- Core capability 明确配置 `riskDetection=false`、`kline=false`、`currentPrice=false`，供首屏同步决定 UI 和异步 runtime 是否启用；
- Handler Profile 使用 `priceMode='none'`、`routedTax=true`、`independentTax=false`；部署/funded 验收前不得用零地址假装已启用；
- `geckoNetwork=null` 时不注册 K 线能力，不跨链猜测市场；
- Profile 继续动态加载并形成独立 `evm-profile-pgp` chunk；
- 复用 `routefi-only-selection-capability.ts`，不加载 BSC 内盘、legacy Handler 或其他链 DEX。

### 7.3 资产处理

实施时下载、压缩并保存：

```text
public/assets/chains/pgp.svg
public/assets/tokens/860621/fist.png
public/assets/pools/pgpswap.jpeg
```

Native PGA 与 WPGA 的 manifest 均引用 `/assets/chains/pgp.svg`，不复制相同文件，也不得保留远程 URL。PGPSwap 原图必须从 1134×1134、约 113KiB 处理到项目 `pools/` 的 256px/30KiB 门禁以内。

## 8. Phase 3：RouteFi Swap 接入

1. 新增 PGP RouteFi Profile，写入已确认的 QuoteEngine、SwapExecutor、ApprovalSpender 关系、滑点和 deadline。
2. Native PGA 在 RouteFi 参数中使用项目 `ZERO_ADDRESS`；WPGA 继续作为真实 ERC-20。
3. `PGA <-> WPGA` 直接使用 WETH9，不进入 RouteFi。
4. 复用当前 Exact Input/Output、Route 刷新、executable snapshot、allowance、EIP-5792、Gas 预估和错误解析。
5. 将 PGP 的 `PGA:Notstarted`、`PGA: K`、无 Route、feeMode 和合约 custom error 映射成脱敏本地化消息。
6. 使用 PGA/WPGA/FIST 覆盖 Exact Input、Exact Output、固定 Route 更新、切向、金额竞态、拒签和 RPC fallback。
7. 对 ERC-20 输入使用 state override 或无签名样本验证已确认的 approve 目标严格等于 SwapExecutor；授权地址不允许从 Router 或 Pair 推断。
8. Handler 只启用 routed tax；不得调度 Handler 当前价读取。
9. 风险、K 线和现价必须由 Core capability 控制，不能在组件内散落 `chainId === 860621` 特判：
   - `useTokenRisk` 增加显式 `enabled` 门禁；禁用时不创建客户端、不加载 runtime、不读写缓存、不发请求；
   - `SwapPanel` 不传 `onOpenRisk`/risk 状态和 `onOpenChart`，从而隐藏风险与 K 线入口；
   - `SwapPage` 不打开或懒加载 `TokenRiskDialog`、`SwapChartDialog`；
   - `QuoteDetails` 支持完全省略现价行和刷新进度，不以 `--`、loading 或 RouteFi 汇率 fallback 占位；
   - tax-only Handler 的测税行继续正常展示，不受现价隐藏影响。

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
- 在流动性 DEX 选项或池详情中展示“池交易费 0.3%”，不在流动性仓位中虚构 LP 收益率；
- Swap 主界面、RouteFi 路径和报价明细不新增 PGPSwap `0.3%` 展示。

## 10. Phase 5：tax-only Handler

PGP 缺少可靠的 PGA/USD Oracle，因此 Handler 只保留 RouteFi 模拟测税能力，不实现当前价、池发现或独立买卖测税。创建：

```text
ca/pgp/
  Handler.sol
  README.md
  .env.example
  remix.config.json
  deployments/pgp-mainnet.json
  scripts/handler-deployment-config.mjs
  scripts/validate-handler-tax.mjs
  scripts/validate-handler-security.mjs
  scripts/withdraw-handler-assets.mjs
  scripts/withdraw-handler-assets.test.mjs
  test/HandlerValidationHarness.sol
```

Solidity 候选基于现有 Handler 的安全骨架裁剪：

- 固定 Chain ID `860621` 和 WPGA 地址，保留 owner、资产提取、调用方传入 QuoteEngine、RouteFi 合约/runtime 校验和严格 routeHash 校验；
- 保留同一笔模拟内的买入、反向卖出、转账三阶段 routed tax 计算；
- 移除 Oracle、Sequencer、Native USD、token 当前价、池发现和 spot reader，避免无可靠数据时输出伪价格；
- Route 依赖 PGP V2 Pair 时，只消费 QuoteEngine 返回的 Route 并用 Factory `getPair` 交叉校验，禁止本地推导 Pair；
- 固定 `PREFUNDED_TAX_SIMULATION_AMOUNT=10 ether`，即 `taxSampleWei=10000000000000000000`；部署配置、前端 Profile、验证脚本和文档必须保持一致；
- funded 验证要求 Handler 余额精确等于 `10 PGA`，拒绝不足或意外超额余额；提款脚本继续保留并覆盖测试，任何脚本不得自动充值。

前端能力模型需解除“存在 Handler 就必须存在 priceMode”的耦合。影响最小的方案是增加 `tax-only` Handler capability，并允许 `EvmHandlerProfile.priceMode='none'`：

- Handler 价格客户端在 `priceMode='none'` 时直接返回空结果，不加载价格 runtime、不发起 Handler 价格调用；
- routed tax 仍通过 `valueMulticall` 调用 tax-only Handler；
- `poolDetection=false`、`routedTax=true`、`independentTax=false`；
- GoPlus/Honeypot 不支持 PGP 时完全关闭风险能力，不展示“暂无数据”、0 税或“安全”；
- 增加跨链回归，确保 BSC/Base/Ethereum/Arbitrum 的现有 Handler 能力与动态分包不变。

候选只做编译、state override、runtime/hash、安全向量和只读测税；由用户自行部署和充值。Handler 部署地址、部署交易、充值交易与 funded 三阶段验收完成前，不启用生产 Handler Profile。

## 11. Phase 6：自动化、首屏与性能门禁

### 11.1 单元与集成测试

- `SelectableEvmChainId`、descriptor、legacy `AppChain`、Typed Registry 穷尽一致；
- PGP Core/Token/Gas/RouteFi/Liquidity/Handler 决策与 Chain ID 一致；
- 地址 EIP-55、非零、Profile 不跨链；
- 默认币对必须存在于 common tokens；
- 三 RPC 的结构、Chain ID、Batch 和启用状态；
- PGP 专属 Multicall3 地址、`aggregate3`/`valueMulticall` 和既有链地址回归；
- RouteFi Exact Input/Output、hashRoute、固定 Route、Swap 模拟和 ApprovalSpender；
- PGPSwap V2 Factory `getPair`-only、首期 Pair、Native→WPGA 规范化和 LP 读取；
- PGPSwap dexType 映射通用 V2 Adapter，不复制 Adapter；
- PGP 无 V3 时完整性测试按 Profile 实际能力验证；
- PGP 风险/K 线/现价 capability 为 false 时无入口、无占位、无请求、无相关懒加载 chunk；
- tax-only Handler 不读取价格、可执行 routed tax、部署前保持禁用；
- BSC/Base/Ethereum/Arbitrum/Solana 的默认值、Gas、Handler、Liquidity 和缓存 key 回归。

### 11.2 首屏与分包

- PGP 只在 App 层增加最小 descriptor 和链图；
- PGP RPC 域名、WPGA、FIST、RouteFi、DEX 和 Handler 地址加入首屏 forbidden symbols；
- `evm-profile-pgp` 只在 PGP 真实路径加载；
- PGP 不把 BSC pool detection、内盘、其他链 Profile 或 V3 runtime 带入首屏；
- PGP 不加载 GoPlus、Honeypot、K 线和 Handler 价格 runtime；切回支持链后这些能力仍可按需加载；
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

tax-only Handler 另增加：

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
- 流动性管理展示“池交易费 0.3%”，Swap 主界面不显示该费用；
- tax-only Handler 只返回 routed tax；风险检测、K 线和现价入口/区域完全不存在，页面无对应 `--` 或不可用占位；
- 默认 Gas、Gas 预估、Native MAX 和 legacy 交易字段；
- PGP 与既有五个网络往返后的 quote、allowance、Gas、pool、pending action、交易记录和缓存隔离；
- Network 面板确认不发起 GoPlus、Honeypot、GeckoTerminal 或 Handler 现价请求；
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

1. `docs: freeze PGP integration plan`
2. `refactor: support per-chain Multicall3 addresses`
3. `feat: add PGP local assets and chain profiles`
4. `feat: add PGPSwap V2 liquidity profile`
5. `test: add PGP runtime and getPair-only gates`
6. `feat: add PGP tax-only Handler candidate`
7. `docs: add PGP manual verification`

不得把共享 Multicall 改造、PGP 配置、Handler 候选、用户部署地址和真实钱包写入混成一个提交。

## 14. 工期与依赖

在链方及时补齐参数的前提下：

| 阶段 | 估算 | 外部依赖 |
| --- | ---: | --- |
| Phase 0 剩余复核 | 0.5–1 天 | RPC 运行时与 failover |
| per-chain Multicall3 配置 | 0.5–1 天 | 已验证 PGP Multicall3 |
| 链配置、资产、RouteFi | 1–1.5 天 | 固定 ABI/runtime hash |
| PGPSwap V2 | 1–1.5 天 | 无新增外部参数 |
| tax-only Handler 候选 | 2–3 天 | 无新增外部参数 |
| 自动化、Bundle、Chrome | 1.5–2 天 | 稳定 RPC |
| 人工主网写入 | 0.5–1 天 | 用户钱包、小额 PGA/FIST |

开发、只读验证和自动化预计约 7–10 个开发日，另需等待用户部署并充值 tax-only Handler，以及用户逐笔确认小额主网写入。

## 15. 完成定义

PGP 接入完成必须同时满足：

- 用户确认 Chain ID、链名、Native、默认币对、RouteFi 默认值和全部地址；
- 所有生产地址具备 EIP-55 与三 RPC runtime 证据；开源合约记录浏览器源码/Proxy/权限信息，用户自研闭源 RouteFi 合约记录固定 ABI、runtime hash 和用户信任边界；
- PGP Multicall3 精确配置为 `0xEFeeC38B53895D8228e2D63AE6e467C0AD6cd629`，per-chain 地址改造及既有链回归通过；
- RouteFi Exact Input/Output、hashRoute、ApprovalSpender、固定 Route、Swap `eth_call`/`eth_estimateGas` 通过；
- PGP V2 始终通过 Factory `getPair` 取 Pair，不存在本地计算路径；
- PGPSwap “池交易费 0.3%”只显示在流动性管理，Swap 主界面不显示；
- tax-only Handler 已完成候选验证、用户部署、精确 `10 PGA` 充值与 funded 三阶段验收，且没有 Handler 当前价调用；
- PGP 风险检测、K 线和现价完全隐藏，无入口、弹窗、占位或后台请求；切回支持链后功能不受影响；
- 所有远程图标已下载、优化并通过静态资源门禁，生产运行时不访问这些图片 URL；
- PGP Profile 独立动态加载，其他链首屏、功能、缓存和性能无回退；
- 自动化、构建、Bundle、Chrome 与只读主网检查通过；
- 用户完成独立小额真实写入清单后，才把 PGP 标记为生产可用。
