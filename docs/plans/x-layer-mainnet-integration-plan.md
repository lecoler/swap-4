# X Layer 主网接入开发计划

更新时间：2026-07-24

状态：计划草案已完成初步只读核验，尚未开始代码接入。当前可以执行 Phase 0 参数冻结和兼容性验证；在 OKB/USD Oracle、L2 Sequencer 保护、RouteFi spender、默认输出币、V2 费率归属及 RPC 暴露策略确认前，不创建生产 Handler、不注册 Chain ID `196` 为可选网络。

依据：

- [`../evm-chain-integration-standard.md`](../evm-chain-integration-standard.md)
- [`../ecosystem-runtime-boundary.md`](../ecosystem-runtime-boundary.md)
- [`../frontend-reuse-guide.md`](../frontend-reuse-guide.md)
- [`../rpc-node-management.md`](../rpc-node-management.md)
- [`../performance-budget.md`](../performance-budget.md)

## 1. 接入结论

X Layer 的 Swap、钱包、交易记录、Gas、Handler 调度和共享 UI 可以沿用现有 EVM 架构；链级差异只进入最小 descriptor、动态 Registration/Profile、RPC JSON、本地资产和 `ca/xlayer/`。

流动性管理不能全部按“只改配置”处理：

1. Uniswap、PotatoSwap、DYORSwap、XLS 和 OKIE 五个 V2 Router 初步具备通用 Router02 的添加/移除流动性方法，可复用共享 V2 Adapter；XLS 使用 `WOKB()` 而不是 `WETH()` 暴露 Wrapped Native，但当前 Adapter 使用 Profile 中显式 `wrappedNative`，无需复制一套 XLS 页面或业务状态机。
2. QuickSwap Algebra V3 不能映射到当前 Uniswap V3 Adapter。当前实现依赖 `factory.getPool(tokenA, tokenB, fee)`、固定 fee tier、tickSpacing 和 Uniswap V3 PositionManager ABI；Algebra 是“一对代币一个池 + 动态费率”，必须新增独立、延迟加载的 Algebra Adapter 和最小 UI 能力分支。
3. 用户仅提供 Algebra Swap Router，不足以完成流动性管理。QuickSwap 官方部署资料补充了 Factory、PoolDeployer、Quoter 和 NonfungiblePositionManager，仍须在 Phase 0 对 ABI、runtime、池读取和 position 生命周期进行完整验证。
4. Handler 继续使用 Base/Ethereum/Arbitrum 已验收的 internal-anchor 方案：QuoteEngine 地址由前端每次传入，Handler 不保存任何 RouteFi 地址；无法读取 Algebra pool spot 时，只要小额 QuoteEngine 询价有效，就返回 `QUOTE_ESTIMATE`，不得直接把代币标记为现价不可用。

硬性边界：

1. 不复制现有 EVM 页面、Swap hook、提交器、Handler 客户端或 V2 Adapter。
2. 不把 Algebra 伪装成 Uniswap V3，不伪造固定费率档位。
3. Handler 未由用户部署、充值并通过双 RPC 只读验收前，不注册生产网络，不写零地址或临时地址。
4. X Layer Profile 必须动态加载；RPC、Token、RouteFi、Handler、DEX 地址不得进入 App/entry 首屏静态闭包。
5. BSC、Base、Ethereum、Arbitrum One、Solana 的默认网络、配置、缓存、风险源、流动性能力和加载性能不得改变。
6. 本计划不授权部署、充值、授权、签名或广播交易；所有真实主网写入必须由用户逐笔确认。

## 2. 用户原始参数

下表原样保存用户提供值。所有地址已通过本地 `viem getAddress()` 精确校验，不在本表自动改写。

| 分类 | 用户提供值 | 初步状态 |
| --- | --- | --- |
| 网络 | X Layer，Chain ID `196` | 官方文档及四个 RPC 均返回 `196 / 0xc4` |
| 原生币 | OKB | 官方文档确认为 Gas Token；候选为 `OKB / OKB / 18` |
| WOKB | `0xe538905cf8410324e03A5A23C1c177a474D59b2b` | checksum、双供应商 runtime、metadata 通过 |
| USDC | `0x74b7F16337b8972027F6196A17a631aC6dE26d22` | checksum、双供应商 runtime、metadata 通过；正式资产来源待补 |
| WETH | `0x5A77f1443D16ee5761d310e38b62f77f726bC71c` | checksum、双供应商 runtime、metadata 通过；正式资产来源待补 |
| QuoteEngine | `0x63b97Dd0166818ca02105D61700D006d6dA64279` | checksum、双供应商 runtime 通过；ABI/真实 route 待验证 |
| SwapExecutor | `0xADf8b491D43E0Fce4596927427c51d263D4B61cb` | checksum、双供应商 runtime 通过；是否同时为 approve spender 待用户确认和链上验证 |
| Uniswap V2 Router | `0x182a927119D56008d921126764bF884221b10f59` | checksum、runtime、Factory/WOKB 和 Router02 方法初检通过 |
| Potato V2 Router | `0xEFeeC38B53895D8228e2D63AE6e467C0AD6cd629` | checksum、runtime、Factory/WOKB 和 Router02 方法初检通过 |
| Dyor V2 Router | `0x7cCc1e278aCA552a1280af2fd44920C645caad35` | checksum、runtime、Factory/WOKB 和 Router02 方法初检通过 |
| XLS V2 Router | `0x8c3ceaBeBc63294704Eca5E6Db025C7495A3Fac1` | checksum、runtime、Factory 和 Router02 方法初检通过；Wrapped Native getter 为 `WOKB()` |
| OKIE V2 Router | `0x5B378bF43f63D6Bd1623D28d984549240EB7422e` | checksum、runtime、Factory/WOKB 和 Router02 方法初检通过 |
| 四个新增 V2 费率 | `0.25%` | 暂按 Potato/Dyor/XLS/OKIE 为 `25 bps` 理解；需用户确认不包含 Uniswap V2 |
| QuickSwap Algebra V3 Router | `0x4B9f4d2435Ef65559567e5DbFC1BbB37abC43B57` | checksum、QuickSwap 官方部署页、双供应商 runtime 通过 |
| Algebra fee | 动态费率，无固定档位 | 必须新增动态费率能力，禁止写 `feeTiers` 占位 |
| GasPrice | 默认 / 中 `0.03` / 快 `0.1` / 即时 `0.5` gwei | 默认档实时读取；中映射现有 `standard` |
| RPC 1 | `https://rpc.ankr.com/xlayer/452888c29fef1821ce8a1f5934abaa0c16ac7fcab2e12549ba1af67a6491eb6b` | Chain ID、生产 Origin POST、HTTP Batch、CORS 初检通过 |
| RPC 2 | `https://rpc.ankr.com/xlayer/05487370960dbc399fd75508de1b8570f06f67b461919f655cf6bb36aefd1c4c` | Chain ID、生产 Origin POST、HTTP Batch、CORS 初检通过；与 RPC 1 同属 Ankr |
| Explorer | `https://www.oklink.com/zh-hans/x-layer/evm` | 页面可访问；交易/地址 URL 拼接规则待验证 |
| 链图与 Explorer 图标 | `public/assets/chains/xlayer.png` | 已存在，`72×72 / 5,283 bytes`，通过链图预算 |

RPC URL 中的路径凭证会出现在静态前端和 Git 历史中。进入生产配置前必须由用户确认它们允许浏览器公开、已设置 Origin/额度限制；否则只保留在被 Git 忽略的内部 RPC 配置。

## 3. 初步只读核验

核验日期：2026-07-24。

### 3.1 官方链级事实

- X Layer 官方网络文档确认主网 Chain ID `196`、原生 Gas Token `OKB`，并列出官方 RPC `https://rpc.xlayer.tech` 与 `https://xlayerrpc.okx.com`。
- X Layer 官方当前架构文档将其描述为具有 Sequencer 的 OP Stack L2，因此 Handler 不能在未评估 Sequencer 风险时直接按 L1 模式禁用保护。
- 官方资料与最近 5,000 个区块的双 RPC 样本均显示约 `1,000ms` 出块时间。
- QuickSwap 官方部署页确认 X Layer Algebra 的 Factory、PoolDeployer、Quoter、SwapRouter 和 NonfungiblePositionManager。
- Chainlink 官方目录存在 X Layer OKB/USD Feed，但标注为 High Market Risk；完整地址、decimals、heartbeat、Proxy、最新轮次与 stale 行为仍须在 Phase 0 冻结。
- GeckoTerminal 的 X Layer network slug 为 `x-layer`。

来源：

- [X Layer network information](https://web3.okx.com/onchainos/dev-docs/xlayer/developer/build-on-xlayer/network-information)
- [X Layer architecture](https://web3.okx.com/zh-hans/onchainos/dev-docs/xlayer/developer/build-on-xlayer/about-xlayer)
- [QuickSwap contracts and addresses](https://docs.quickswap.exchange/overview/contracts-and-addresses)
- [Chainlink X Layer OKB/USD feed](https://data.chain.link/feeds/xlayer/xlayer/okb-usd)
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

Token metadata：

| 地址 | 链上 name | 链上 symbol | decimals |
| --- | --- | --- | ---: |
| `0xe538905cf8410324e03A5A23C1c177a474D59b2b` | Wrapped OKB | WOKB | 18 |
| `0x74b7F16337b8972027F6196A17a631aC6dE26d22` | USD Coin | USDC | 6 |
| `0x5A77f1443D16ee5761d310e38b62f77f726bC71c` | Wrapped Ether | WETH | 18 |

不得仅凭 symbol 把该 USDC/WETH 当作其他链资产；Phase 0 仍需补充官方发行/桥接来源并验证授权行为。

### 3.3 V2 与 Algebra 初检

Router 返回的 Factory：

| DEX | Factory | Wrapped Native getter |
| --- | --- | --- |
| Uniswap V2 | `0xDf38F24fE153761634Be942F9d859f3DBA857E95` | `WETH() = WOKB` |
| PotatoSwap V2 | `0x630DB8E822805c82Ca40a54daE02dd5aC31f7fcF` | `WETH() = WOKB` |
| DYORSwap V2 | `0x2CcaDb1e437AA9cDc741574bDa154686B1F04C09` | `WETH() = WOKB` |
| XLS V2 | `0x717Ab5dE152bcB2F42BA10a6a087373db1A79F84` | `WOKB()`；`WETH()` 会 revert |
| OKIE V2 | `0xF1cBfB1b12408dEDbA6Dcd7BB57730bAef6584fB` | `WETH() = WOKB` |

五个 Router runtime 都包含通用 V2 的 `addLiquidity`、`addLiquidityETH`、`removeLiquidity`、`removeLiquidityETH` 和 supporting-fee-on-transfer 方法 selector。该结果只能作为兼容候选；启用前仍要对 Factory `getPair`、Pair ABI、LP token、原生币 add/remove 模拟和 deadline/slippage 语义进行只读验证。

QuickSwap 官方补充地址：

| 合约 | 地址 | 初步结果 |
| --- | --- | --- |
| Algebra Factory | `0xd2480162Aa7F02Ead7BF4C127465446150D58452` | 双官方 RPC runtime 一致 |
| PoolDeployer | `0x56c2162254b0E4417288786eE402c2B41d4e181e` | 双官方 RPC runtime 一致 |
| Quoter | `0x0d500B1d8E8eF31E21C99d1Db9A6444d3ADf1270` | 待补 runtime/ABI/quote 验证 |
| SwapRouter | `0x4B9f4d2435Ef65559567e5DbFC1BbB37abC43B57` | 与用户参数一致 |
| NonfungiblePositionManager | `0xF6Ad3CcF71Abb3E12beCf6b3D2a74C963859ADCd` | runtime、Factory、PoolDeployer、WOKB 初检一致 |
| QuickSwap Multicall | `0xc7efb32470dEE601959B15f1f923e017C6A918cA` | 仅协议参考；不能替代应用通用 Multicall3 |

### 3.4 RPC、区块时间与 Gas

- 两个用户 Ankr HTTP endpoint 均通过 `eth_chainId`、`eth_blockNumber`、HTTP Batch 和生产 Origin CORS 初检。
- `https://rpc.xlayer.tech` 与 `https://xlayerrpc.okx.com` 均通过 Chain ID、HTTP Batch、CORS 和相同 runtime 验证，可作为待用户确认的独立供应商 fallback。
- 两个用户 endpoint 属于同一供应商，不能单独构成供应商级容灾。
- 最近 1,000 与 5,000 个块在两个官方 RPC 上均为平均 `1.000s`；候选 `expectedBlockTimeMs=1000`。
- 按统一公式 `floor(expectedBlockTimeMs / 0.3)`，候选活跃刷新周期为 `3,333ms`，报价缓存过期时间为 `6,666ms`。
- 最新块包含 `baseFeePerGas=0.02 gwei`，实时 `eth_gasPrice` 约 `0.020000001 gwei`。用户固定档 `0.03 / 0.1 / 0.5 gwei` 当前高于 base fee，但提交前仍须执行最新 base fee 门禁。

### 3.5 本地资产现状

| 资产 | 当前状态 |
| --- | --- |
| `public/assets/chains/xlayer.png` | `72×72 / 5.2KiB`，通过 |
| `public/assets/native/xlayer.png` | `144×144 / 653B`，通过 |
| `public/assets/tokens/196/usdc.png` | `250×250 / 22.0KiB`，通过 |
| `public/assets/tokens/196/weth.png` | `112×112 / 1.6KiB`，通过 |
| WOKB 图标 | 尚无独立文件；可在用户确认后复用 X Layer/OKB 图标，或补官方 WOKB 图片 |
| `public/assets/pools/dyorswap.jpeg` | 通过当前预算 |
| `public/assets/pools/okiev2.jpeg` | 通过当前预算 |
| `public/assets/pools/QuickSwap.avif` | 当前检查未报预算错误 |
| `public/assets/pools/potatoswap.jpeg` | `400×400`，超过 Pool 最大边 `256px` |
| `public/assets/pools/XLS.jpg` | `640×640 / 46.2KiB`，同时超过 `256px / 30KiB` |

当前 `pnpm run check:static-assets` 因 PotatoSwap 与 XLS 图片失败。实现阶段必须优化这两个文件后再提交，不得绕过预算脚本。

## 4. 待用户确认与阻断项

开始生产代码前需确认：

1. 默认输出币是否使用 USDC `0x74b7F16337b8972027F6196A17a631aC6dE26d22`。
2. SwapExecutor `0xADf8...61cb` 是否同时为 approve spender。
3. RouteFi 默认滑点/有效期是否沿用 `100 bps / 300 秒`。
4. `0.25%` 是否只适用于 PotatoSwap、DYORSwap、XLS、OKIE 四个新增 V2；Uniswap V2 是否按其链上实际费率单独记录。
5. 两个 Ankr URL 是否允许写入公开前端与 Git；是否同意补充至少一个 X Layer 官方 HTTP RPC 形成供应商级 fallback。
6. OKB、WOKB 是否统一复用 `public/assets/native/xlayer.png`。
7. Handler 固定测税样本 `taxSampleWei` 与实际充值数量。不得直接照搬 `0.0001 ETH`，应结合 OKB 价格、RouteFi 最小样本和链上模拟后冻结。

硬阻断项：

1. Chainlink OKB/USD Feed 的完整地址、decimals、heartbeat、Proxy、High Market Risk 说明和 stale 策略未冻结。
2. X Layer 是带 Sequencer 的 L2，但暂未取得官方可验证的 Sequencer Uptime Feed。必须找到可用 Feed，或由用户在理解风险后明确批准一个可测试的禁用方案；在此之前不得部署生产 Handler。
3. RouteFi ABI、spender、真实 exact-input/exact-output route 和 SwapExecutor `eth_estimateGas` 尚未验证。
4. Potato/DYOR/XLS/OKIE 缺少正式协议部署来源；只能在 OKLink verified source/ABI 和链上行为都通过后启用。
5. Algebra Adapter 尚不存在，不能用当前 Uniswap V3 Adapter 替代。

## 5. 计划候选参数

以下 YAML 仅用于评审；尖括号项不得写入运行时代码：

```yaml
chain:
  chainId: 196
  key: xlayer
  name: X Layer
  iconFile: public/assets/chains/xlayer.png
  nativeCurrency:
    name: OKB
    symbol: OKB
    decimals: 18
  wrappedNative:
    address: 0xe538905cf8410324e03A5A23C1c177a474D59b2b
    symbol: WOKB
    decimals: 18
    weth9Compatible: <pending deposit/withdraw verification>
  explorer:
    url: https://www.oklink.com/zh-hans/x-layer/evm
    iconFile: public/assets/chains/xlayer.png
  expectedBlockTimeMs: 1000
  refreshIntervalMs: 3333
  quoteFreshnessMs: 6666
  geckoNetwork: x-layer
  multicall3: 0xcA11bde05977b3631167028862bE2a173976CA11
  feeConfigVersion: "1"

commonTokens:
  defaultTokenOut: <pending user confirmation>
  items:
    - { kind: native, symbol: OKB, name: OKB, decimals: 18, iconFile: public/assets/native/xlayer.png }
    - { address: 0xe538905cf8410324e03A5A23C1c177a474D59b2b, symbol: WOKB, decimals: 18, iconFile: <pending> }
    - { address: 0x74b7F16337b8972027F6196A17a631aC6dE26d22, symbol: USDC, decimals: 6, iconFile: public/assets/tokens/196/usdc.png }
    - { address: 0x5A77f1443D16ee5761d310e38b62f77f726bC71c, symbol: WETH, decimals: 18, iconFile: public/assets/tokens/196/weth.png }

routeFi:
  quoteEngine: 0x63b97Dd0166818ca02105D61700D006d6dA64279
  swapExecutor: 0xADf8b491D43E0Fce4596927427c51d263D4B61cb
  approvalSpenderIsSwapExecutor: <pending>
  defaultSlippageBps: <pending, suggested 100>
  defaultDeadlineSeconds: <pending, suggested 300>

liquidity:
  estimateContractGasBeforeSubmit: true
  dexes:
    - { key: uniswap-v2, compatibility: v2, factory: 0xDf38F24fE153761634Be942F9d859f3DBA857E95, router: 0x182a927119D56008d921126764bF884221b10f59, wrappedNative: 0xe538905cf8410324e03A5A23C1c177a474D59b2b, swapFeeBps: <pending> }
    - { key: potatoswap-v2, compatibility: v2, factory: 0x630DB8E822805c82Ca40a54daE02dd5aC31f7fcF, router: 0xEFeeC38B53895D8228e2D63AE6e467C0AD6cd629, wrappedNative: 0xe538905cf8410324e03A5A23C1c177a474D59b2b, swapFeeBps: 25 }
    - { key: dyorswap-v2, compatibility: v2, factory: 0x2CcaDb1e437AA9cDc741574bDa154686B1F04C09, router: 0x7cCc1e278aCA552a1280af2fd44920C645caad35, wrappedNative: 0xe538905cf8410324e03A5A23C1c177a474D59b2b, swapFeeBps: 25 }
    - { key: xls-v2, compatibility: v2, factory: 0x717Ab5dE152bcB2F42BA10a6a087373db1A79F84, router: 0x8c3ceaBeBc63294704Eca5E6Db025C7495A3Fac1, wrappedNative: 0xe538905cf8410324e03A5A23C1c177a474D59b2b, wrappedNativeGetter: WOKB, swapFeeBps: 25 }
    - { key: okie-v2, compatibility: v2, factory: 0xF1cBfB1b12408dEDbA6Dcd7BB57730bAef6584fB, router: 0x5B378bF43f63D6Bd1623D28d984549240EB7422e, wrappedNative: 0xe538905cf8410324e03A5A23C1c177a474D59b2b, swapFeeBps: 25 }
    - key: quickswap-algebra-v3
      compatibility: algebra-v3-dynamic-fee
      factory: 0xd2480162Aa7F02Ead7BF4C127465446150D58452
      poolDeployer: 0x56c2162254b0E4417288786eE402c2B41d4e181e
      swapRouter: 0x4B9f4d2435Ef65559567e5DbFC1BbB37abC43B57
      positionManager: 0xF6Ad3CcF71Abb3E12beCf6b3D2a74C963859ADCd
      wrappedNative: 0xe538905cf8410324e03A5A23C1c177a474D59b2b
      feeModel: dynamic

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
    - { url: <user Ankr RPC 1>, supplier: ankr, batchSupported: true, exposure: pending }
    - { url: <user Ankr RPC 2>, supplier: ankr, batchSupported: true, exposure: pending }
    - { url: https://rpc.xlayer.tech, supplier: xlayer-official, batchSupported: true, enableAfterUserConfirmation: true }
    - { url: https://xlayerrpc.okx.com, supplier: xlayer-official, batchSupported: true, enableAfterUserConfirmation: true }

handler:
  nativeUsdOracle: <pending Chainlink OKB/USD full address>
  nativeUsdOracleDecimals: <pending>
  maxOracleStaleSeconds: <pending heartbeat-based value>
  sequencerFeed: <blocking pending>
  sequencerGracePeriodSeconds: <pending>
  taxSampleWei: <pending>
```

## 6. 分阶段开发计划

### Phase 0：参数冻结与安全门禁

1. 由用户确认第 4 节七项产品参数和 RPC 暴露策略。
2. 为全部 Token、RouteFi、DEX、Oracle、Multicall 地址记录 Chain ID、用户原始值、EIP-55、正式来源、runtime hash、Proxy/implementation 与核验日期。
3. 验证 WOKB `deposit()` / `withdraw(uint256)`、USDC/WETH 资产身份、授权兼容性和 canonical/bridged 属性。
4. 验证 RouteFi `hashRoute`、exact input/output 解码、OKB/WOKB/USDC/WETH 小额报价、SwapExecutor 模拟与 approve spender。
5. 对五个 V2 验证 Factory、Pair、LP token、add/remove、原生 OKB 路径、fee-on-transfer 路径和实际 swap fee；正式确认四个 `25 bps` 的归属。
6. 对 Algebra 验证 Factory `poolByPair`、Pool `globalState` 动态费率、PositionManager positions/mint/increase/decrease/collect/burn、原生币处理与 Quoter。
7. 冻结 Chainlink OKB/USD 完整配置；寻找并验证 X Layer Sequencer Uptime Feed。任一安全门禁无法满足时，Handler 阶段保持阻断。
8. 验证通用 Multicall3、OKLink `/tx`/`/address` 跳转、Gecko slug、GoPlus Chain ID `196`。Honeypot 当前支持集合不包含 `196`，继续不请求、不展示该来源。
9. 使用生产 Origin 对所有候选 RPC 做 OPTIONS/POST、Batch、GasCap、日志、回执和故障切换测试；两个 Ankr 只算一个供应商。
10. 保留 `expectedBlockTimeMs=1000 / refresh=3333 / freshness=6666` 的 5,000 块证据；若链升级改变出块时间，按统一公式重新派生，不写任意常量。
11. 优化 PotatoSwap/XLS 图片并补 WOKB 图片，确保 `pnpm run check:static-assets` 通过。

门禁：任一地址身份、RouteFi ABI/spender、Oracle/Sequencer、DEX ABI 或 RPC 暴露策略未冻结，不进入后续生产阶段。

### Phase 1：共享流动性能力扩展

V2：

- 扩展 `LiquidityDexType`，增加 `potatoswap-v2`、`dyorswap-v2`、`xls-v2`、`okie-v2`。
- 四个新类型只映射到现有 `V2LiquidityAdapter`，不复制 Adapter。
- `LiquidityDexConfig` 增加可选 `swapFeeBps` 仅用于展示和明确协议事实；不能改变 add/remove 数学或影响既有链。
- XLS 的 `WOKB()` 差异只进入验证事实或可选 getter 字段，运行时仍使用 Profile 明确的 `wrappedNative`。

Algebra：

- 增加 `quickswap-algebra-v3` 和独立动态 import，例如 `adapters/algebra-v3/`。
- 新增 `feeModel: fixed-tier | dynamic` 能力；动态费率不渲染固定 fee chips，只显示当前池 `globalState` 读到的费率。
- Pool lookup 使用 Algebra 的单池模型，不调用 Uniswap V3 `getPool(tokenA, tokenB, fee)`。
- Position 读取和交易构造严格使用 X Layer 该版 Algebra 官方 ABI，不复用 Uniswap V3 MintParams 或 position 解码。
- 共享页面继续复用 pair、金额、授权、Gas、pending action 和交易提交状态；只有 pool/position/tx-plan 进入 Algebra Adapter。
- Algebra runtime 仅在用户选择 QuickSwap Algebra V3 时加载，不进入 Swap 首屏或其他链 Liquidity。

回归门禁：

- BSC Pancake/FST/Uniswap、Base/Ethereum/Arbitrum Uniswap V2/V3 行为和类型断言不变。
- 固定 fee tier UI 与 Algebra dynamic fee UI 相互隔离。
- 不允许 QuickSwap Router 地址误当 Factory 或 PositionManager。

### Phase 2：X Layer Handler 候选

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
- 使用 Phase 0 冻结的 OKB/USD Oracle、heartbeat、Sequencer 策略和测税样本。
- 现价入口保持 `getTokenPrices(address quoteEngine, address[] tokens)`；QuoteEngine 必须由前端当前链 RouteFi Profile 传入。
- Handler runtime 不保存 QuoteEngine、SwapExecutor、spender 或任何 RouteFi 地址；测税同样由调用方传入完整合约组。
- OKB/WOKB 直接使用 OKB/USD Oracle；其他代币使用约 10 美元等值 WOKB 独立询价，与用户当前交易路径、方向和金额解耦。
- V2/已支持 spot reader 的全部 leg 可读时返回 `POOL_SPOT`；Algebra、未知 venue 或 pool 读取失败时，只要小额询价合法正值就返回 `QUOTE_ESTIMATE`。
- `POOL_SPOT` 和 `QUOTE_ESTIMATE` 都是可展示成功；均不得参与交易 `minOut`、授权、借贷或清算。
- 单个 token 失败不得整批 revert；Handler 当前价失败不得阻断 RouteFi 报价、授权或交易。
- 当前价使用独立 direct `eth_call`、`batch:false`，不进入 Multicall3/JSON-RPC Batch。
- 测税继续严格执行买入、反向卖出、转账三阶段，并覆盖 V2 与 RouteFi 可返回的 Algebra/未知 route。
- 生成 source/creation/runtime hash，检查 EIP-170、owner immutable、编译配置和命名无其他链残留。

本阶段只产出候选、脚本、测试和部署前审查，不部署、不充值。

### Phase 3：用户部署、充值与链上验收

1. 候选通过后通知用户用与既有 Handler 相同的钱包手动部署，构造参数为空。
2. 用户提供 Handler 地址与完整部署交易 hash。
3. 双供应商核对 receipt、Chain ID、creation/runtime、source hash、immutable owner 和 EIP-1967 非代理槽。
4. 先用未充值部署地址验证 Oracle、Sequencer、internal-anchor、`POOL_SPOT`、`QUOTE_ESTIMATE`、单 token 隔离和提款权限。
5. 根据 Phase 0 冻结值通知用户精确充值；本项目不代为转账。
6. 用户提供充值 hash，验证目标、value、calldata、receipt 和真实余额。
7. 用真实余额完成买入/卖出/转账三阶段 `eth_call`，要求状态全通过且调用前后余额不变。
8. 更新 `deployments/x-layer-mainnet.json`，前端 Profile 仅使用同一已验收地址。

### Phase 4：链级前端接入

最小 App 层：

- `src/config/evm-chains.ts` 只增加 `196 / xlayer / X Layer / xlayer.png`。
- `src/config/networks.ts` 继续从 descriptor 派生，不复制列表。

EVM 配置层：

```text
src/ecosystems/evm/config/registrations/xlayer.ts
src/ecosystems/evm/config/profiles/xlayer/gas.ts
src/ecosystems/evm/config/profiles/xlayer/tokens.ts
src/ecosystems/evm/config/profiles/xlayer/routefi.ts
src/ecosystems/evm/config/profiles/xlayer/handler.ts
src/ecosystems/evm/config/profiles/xlayer/liquidity.ts
```

要求：

- Registration 顶层只包含 descriptor、轻量地址与 loader。
- Token/Gas/RouteFi/Handler/Liquidity 合并为独立 `evm-profile-xlayer` chunk。
- Selection 复用 `routefi-only-selection-capability`，保持 `poolDetection=false`。
- Handler 复用共享 internal-anchor ABI，价格调用只传 QuoteEngine 与 token 列表。
- Chain Registry 仅在 Phase 3 全部通过后增加 Chain ID `196` 动态 import。
- 风险检测只请求经验证支持 X Layer 的 GoPlus；不加载 Honeypot 客户端、不展示 Honeypot 来源。
- 所有面向用户的错误必须使用“当前交易路径暂不支持”“暂未找到可用报价”等业务语言，不暴露 RouteFi、Multicall item、内部函数名或合约实现细节。

### Phase 5：Gas、RPC 与加载优化

Gas：

- 默认档实时读取 `eth_gasPrice`；设置弹层最多显示小数点后 3 位，原始 Wei 不截断。
- 用户选择默认 Gas 且存在活动金额时，GasPrice 加入 Handler 现价 `3,333ms` tick；固定档不轮询。
- approve/swap、普通发送、Native MAX、EIP-5792、V2/Algebra 流动性共用同一最终 Gas 解析。
- 每笔流动性估算前即时刷新默认 Gas；新区块 base fee 抢先时仅在确认未广播后刷新并重试一次。
- 固定档低于最新 base fee 时阻止提交并提示用户切换档位，禁止静默抬价。
- 验证 X Layer OP Stack L1 data/operator fee 是否已包含在 `eth_estimateGas` 或额外 fee API 中；Native MAX 必须预留完整 L2 执行费和 L1 数据费。

RPC/加载：

- 切到 X Layer 时 quick probe 与 EvmShell/Profile 并行；quick 最多探测两个不同供应商 endpoint。
- 两个 Ankr endpoint 共享供应商健康度，不得伪装成两个独立容灾供应商。
- full probe 继续在主内容/Banner 后 delayed idle，后台页暂停；不得因新链增加首屏并发。
- 默认 Gas 与 Handler 价格复用调度 tick，但保持独立 direct call 和失败隔离。
- 把 X Layer RPC 域名、WOKB、常用代币、RouteFi、Handler、DEX 地址加入首屏 forbidden symbols。
- 验证其他链冷启动不会加载 `evm-profile-xlayer`、Algebra Adapter 或 X Layer RPC。

### Phase 6：自动化与回归矩阵

静态/单元：

- `SelectableEvmChainId`、Registry、descriptor、legacy chain 一致性。
- X Layer Profile 地址、metadata、默认币、Gas、刷新参数、RouteFi、Handler、五个 V2 与 Algebra 动态费率。
- Handler ABI 精确解码，只允许 `getTokenPrices(address,address[])`。
- 任意非主币输入和与当前交易无关的 token 仍可独立定价。
- V2 spot 返回 `POOL_SPOT`；Algebra/未知 spot reader 返回 `QUOTE_ESTIMATE`。
- Honeypot Chain ID `196` 保持 unsupported，GoPlus 失败仅作为候补源失败。
- X Layer 与 BSC/Base/Ethereum/Arbitrum Profile、缓存、RPC、Gas、allowance、position 两两隔离。
- Potato/XLS 图片预算、首屏 forbidden、Bundle chunk 归属。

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
- X Layer V2 页面与首次选择 Algebra 的按需 chunk。
- Fast 4G + 4× CPU 每个场景至少 3 次取中位数。

不得造成既有链 Core JS、Core Ready、横向溢出、控制台错误或 Core 后大 runtime burst 回退。

### Phase 7：Chrome 与人工主网验收

只读：

- 网络列表、链图、添加/切链、OKLink 跳转。
- OKB → USDC 默认报价、常用代币 metadata/余额/图片。
- RouteFi exact input/output、错误映射、Handler 候补和风险检测。
- 默认 Gas 动态刷新、固定 Gas/base fee 门禁、完整费用估算。
- 五个 V2 pair/position；Algebra pool、动态 fee 与 position。
- 既有链往返后的 quote、allowance、Gas、pool、position、pending action 和缓存隔离。
- 旧移动设备样式、横向溢出和控制台。

人工写入清单在 Handler 验收后单独创建 `docs/manual-verification/x-layer-mainnet.md`，由用户逐笔确认：

- 小额 OKB ↔ USDC。
- ERC-20 approve 目标严格等于已冻结 spender。
- Exact Input/Exact Output 与支持钱包的 EIP-5792。
- 各 V2 添加/移除流动性。
- Algebra mint/increase/decrease/collect/burn。
- 用户拒签、余额不足、固定 Gas 不可用、RPC fallback、全部节点不可用和确定性 revert。

## 7. 提交拆分

建议保持可回滚：

1. `docs: add X Layer integration plan`
2. `feat: add X Layer-compatible liquidity types and Algebra adapter`
3. `feat: add X Layer Handler deployment candidate`
4. `test: add X Layer Handler validation gates`
5. `feat: register X Layer profiles`（仅在 Handler 部署与充值验收后）
6. `test: add X Layer runtime and first-screen gates`
7. `docs: add X Layer manual verification`

不得把 Algebra 基础能力、Handler 候选、用户部署地址、生产 Registry 和真实交易混成一个提交。

## 8. 完成定义

X Layer 接入完成必须同时满足：

- 第 4 节全部参数已冻结；
- 所有地址具备 checksum、正式来源、双供应商 runtime、身份和 Proxy 证据；
- RouteFi ABI、spender、报价、模拟执行和用户友好错误映射通过；
- 五个 V2 的实际 fee 与 Router/Factory/Pair 行为通过；
- Algebra 使用独立动态费率 Adapter，完整 position 生命周期通过，未伪装成 Uniswap V3；
- OKB/USD Oracle 与 Sequencer 策略通过安全审查；
- Handler 由用户部署、充值并通过 owner/runtime/非代理、任意 token internal-anchor、双成功来源和真实余额三阶段测税；
- 前端只在 Handler 验收后启用 Chain ID `196`；
- 默认 Gas、base fee、L1 数据费和 Native MAX 通过；
- RPC 具备供应商级 fallback，公开凭证策略已确认；
- X Layer 使用动态 Profile/chunk，其他链不加载其地址和 runtime；
- 静态资源、单元测试、构建、Bundle、首屏、Chrome 和人工主网写入清单全部通过；
- BSC、Base、Ethereum、Arbitrum One、Solana 无功能和性能回退。
