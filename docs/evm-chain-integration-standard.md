# EVM 主网接入准则

更新时间：2026-08-17

本文档以 Base Mainnet 的已落地架构为基准，规定后续 EVM 主网从参数收集、地址验证、Handler 候选、前端配置、加载边界到发布验收的统一流程。目标是让标准 EVM 链继续复用现有 Swap、RouteFi、Handler、Liquidity、钱包、交易记录和共享 UI，只增加当前链配置与无法抽象的真实差异。

本文档不授权部署合约、充值 Handler、授权代币或广播交易。所有链上写入仍必须等待用户明确确认。

## 1. 适用范围与默认结论

满足下列条件的链按“标准 EVM 链”接入：

- 钱包使用 EIP-1193，链 ID 为正整数；
- 原生币包装合约兼容 WETH9 `deposit()` / `withdraw(uint256)`；
- RouteFi QuoteEngine 和 SwapExecutor 与当前 Onchain V1 ABI 兼容；
- 流动性管理池兼容当前 V2 Factory/Router02 或 V3 Factory/NonfungiblePositionManager 接口；
- Handler 可沿用 Base/Ethereum 的 internal-anchor 价格和 V2/V3 同池反向测税模型；
- RPC 至少支持 `eth_chainId`、`eth_blockNumber`、`eth_call`、`eth_estimateGas`、`eth_getCode`、日志读取和交易回执读取。

标准链继续共用一套 EVM 页面和业务运行时。链级差异只放在：

- 最小链描述；
- Typed Registry Registration；
- Gas、Token、RouteFi、Handler、Liquidity Feature Profile；
- RPC JSON；
- 链、代币和池图标；
- Handler 的链级 Solidity 常量与验证脚本。

出现以下任一情况时，不得伪装成“只改配置”，必须先提出独立开发方案：

- RouteFi ABI 不兼容，或者授权 spender 与 SwapExecutor 不是同一地址；
- DEX 虽自称 V2/V3，但 Factory、Router、PositionManager 或 NFT position 接口不兼容；
- 包装原生币不兼容 WETH9；
- Handler 没有可靠的原生币/USD Oracle，或 L2 没有可验证的 Sequencer Uptime Feed
  且未获得用户针对该链的显式禁用决定与独立风险方案；
- 需要 BSC 内盘、池类型探测、未获链级批准的 independent-route tax、V4/Infinity 或
  自定义 Router 流动性管理；Robinhood V4 测税的窄例外见第 5 节；
- Gas 必须使用当前实现不支持的特殊 fee 字段或链级交易 envelope；
- 原生币 decimals 不是 18，导致 Base Handler 样本和前端金额假设需要调整。

## 2. 用户参数交付格式

### 2.1 用户提供的核心参数

| 分类 | 必填内容 | 规则 |
| --- | --- | --- |
| 链身份 | Chain ID、链名、链图标 | Chain ID 使用十进制；图标提交本地源文件，不使用远程热链 |
| 常用代币 | 合约地址、symbol、name、decimals、头像 | 地址必须为完整 EIP-55；同时指定默认输出币 |
| RouteFi | QuoteEngine、SwapExecutor | 必须说明 SwapExecutor 是否同时是 ApprovalSpender |
| Liquidity | 每个池类型、Factory、Router 或 PositionManager | 必须说明是 V2 兼容还是 V3 兼容；同类多个 DEX 分项提供 |
| V3 fee | fee、显示百分比、tickSpacing、默认项 | 仅支持 V3 时提供；顺序即 UI 顺序 |
| Gas | 固定档位 key、显示名、gwei | 可选；不提供时只保留钱包 `eth_gasPrice` 默认档 |
| RPC | HTTP/WSS 完整 URL 列表 | 标明生产/内部、启用状态；HTTP 说明是否允许浏览器 Origin |

### 2.2 接入前必须补齐或核验的链级事实

以下信息即使用户未主动提供，也必须从链官方文档、协议官方部署页和区块浏览器核验，并在改代码前交给用户确认；不得猜测：

| 分类 | 必需事实 | 用途 |
| --- | --- | --- |
| 链 key | 小写短标识，例如目录名和 chunk 名使用的 key | 文件夹、Registry、测试和文档命名 |
| 原生币 | name、symbol、decimals | 钱包加链、金额、Gas 和默认币 |
| Wrapped Native | 完整地址、symbol、decimals、WETH9 兼容性 | Swap、Liquidity、Handler |
| 区块浏览器 | 根 URL、可选 favicon | 交易记录和通知跳转 |
| 正式区块时间 | `expectedBlockTimeMs` | RPC 新鲜度和容差；业务刷新按 `max(1_000, floor(expectedBlockTimeMs / 0.3))`（单位 ms）计算 |
| GeckoTerminal network | network slug 或明确不支持 | K 线及市场候补 |
| Multicall3 | 当前链地址及非空 runtime | 批量余额和 metadata 读取 |
| RouteFi 默认值 | 默认滑点、deadline | 未另行指定时沿用当前 100 bps，并复用 `EVM_SWAP_TRANSACTION_POLICY` 的 1200 秒（20 分钟）交易 deadline；不得复用询价 freshness |
| Handler Oracle | Native/USD feed、decimals、heartbeat | internal-anchor USD X18 价格 |
| L2 Sequencer | 检查模式、feed、grace period、显式禁用依据 | L2 停机和恢复宽限保护或经批准的风险例外 |
| Handler 样本 | `taxSampleWei` 和实际预充值数量 | 三阶段固定路线测税 |

### 2.3 可复制的参数表

接入新链时使用下面的结构交付。尖括号是待填写项，不是地址占位值，不得直接写入代码：

```yaml
chain:
  chainId: <十进制>
  key: <小写短标识>
  name: <钱包和UI名称>
  iconFile: <本地图片文件>
  nativeCurrency:
    name: <名称>
    symbol: <符号>
    decimals: <精度>
  wrappedNative:
    address: <完整EIP-55地址>
    symbol: <符号>
    decimals: <精度>
    weth9Compatible: <true/false>
  explorer:
    url: <HTTPS根地址>
    iconFile: <可选本地图标>
  expectedBlockTimeMs: <正式区块毫秒数>
  geckoNetwork: <slug或null>
  multicall3: <完整EIP-55地址>
  feeConfigVersion: <版本字符串>

commonTokens:
  defaultTokenOut: <完整EIP-55地址>
  items:
    - address: <完整EIP-55地址；原生币使用项目ZERO_ADDRESS>
      symbol: <符号>
      name: <名称>
      decimals: <精度>
      iconFile: <本地图片文件>

routeFi:
  quoteEngine: <完整EIP-55地址>
  swapExecutor: <完整EIP-55地址>
  approvalSpenderIsSwapExecutor: <true/false>
  defaultSlippageBps: <整数>
  defaultDeadlineSeconds: <默认复用 EVM_SWAP_TRANSACTION_POLICY；仅有明确链级需求时覆盖>
  venueMetadata:
    <venue key>:
      protocolType: <整数>
      label: <UI名称>
      iconFile: <可选本地图标>
      explorerUrlTemplate: <可选且已验证的HTTPS模板>
  unknownVenueLabel: <中性回退文案>

liquidity:
  estimateContractGasBeforeSubmit: true
  dexes:
    - key: <唯一DEX key>
      label: <UI名称>
      enabled: <true/false>
      compatibility: <v2或v3>
      factory: <完整EIP-55地址>
      router: <V2必填完整EIP-55地址>
      positionManager: <V3必填完整EIP-55地址>
      wrappedNative: <完整EIP-55地址>
      sourceUrl: <官方部署页>
      verifiedAt: <YYYY-MM-DD>
      feeTiers:
        - fee: <整数>
          label: <百分比>
          tickSpacing: <整数>

gas:
  presets:
    - key: <lowest/standard/fast/instant>
      labelKey: <现有国际化key>
      gwei: <十进制字符串>

rpc:
  probeIntervalMs: <通常与正式区块时间一致>
  httpNodes:
    - id: <由pnpm rpc:add生成的稳定ID>
      url: <完整HTTPS URL>
      verifiedChainId: <Chain ID>
      batchSupported: <true/false>
      disabled: <true/false>
  wssNodes:
    - id: <由pnpm rpc:add生成的稳定ID>
      url: <完整WSS URL>
      verifiedChainId: <Chain ID>
      disabled: <true/false>

handler:
  nativeUsdOracle: <完整EIP-55地址>
  nativeUsdOracleDecimals: <整数>
  maxOracleStaleSeconds: <整数>
  sequencerCheckMode: <required|disabled-l1|disabled-explicit-l2>
  sequencerFeed: <完整EIP-55地址或null>
  sequencerGracePeriodSeconds: <整数或null>
  taxSampleWei: <整数>
```

`required` 必须同时提供非空 `sequencerFeed` 和正整数 grace period；`disabled-l1` 与
`disabled-explicit-l2` 必须把二者设为 `null`，并由源码分支决定行为，不能让运行时
零地址调用承担禁用语义。

## 3. 地址与配置安全门禁

### 3.1 地址录入

- 只接受带 `0x` 的完整 42 字符地址，不接受缩写、截图、ENS 或“和某链一样”等模糊描述。
- 用户原文地址先原样记录为“用户提供、未验证”，不得自动改写。
- 使用 viem `getAddress()` 计算 EIP-55；用户提供值与规范 checksum 不一致时暂停接入并要求确认。
- 每个地址必须绑定 Chain ID，禁止跨链复用同 symbol 代币地址。
- 所有合约地址通过至少两个独立 RPC 执行 `eth_getCode`，runtime 必须非空且结果一致。
- RouteFi、DEX、Oracle、Wrapped Native 和 Multicall3 必须同时对照协议官方部署资料与当前链浏览器。
- Proxy 必须标明 proxy 与 implementation；验证当前 implementation runtime 和升级风险。
- 代币额外读取 `symbol/name/decimals`，与用户提供值不一致时不得继续。
- Token 需区分原生、canonical、bridged 和第三方包装版本，不能仅凭 symbol 判断。

Robinhood chain ID `4663` 采用用户批准的链级例外：WETH/USDG、用户提供的
QuoteEngine/SwapExecutor、只读 Oracle、官方 Uniswap 基础设施和本项目新建 Handler
均不读取 EIP-1967 implementation/admin/beacon 槽。外部依赖只门禁配置地址、双 RPC
非空 runtime、metadata/ABI 行为和适用的官方来源；Handler 只核对部署 receipt、
creation/runtime 候选指纹与 immutable owner。该例外不得扩展到其他链。

### 3.2 密钥与 RPC

- 不在聊天、文档、提交、截图或日志中保存私钥、助记词、签名或一次性验证码。
- `VITE_*`、生产 RPC JSON 和浏览器网络请求都不是秘密存储；需要保密的 RPC key 不得放入静态前端。
- 内部 RPC 只写 `rpc-nodes.internal.local.json`，并通过生产泄漏扫描。
- RPC Schema v2 与运行时健康模型均以 endpoint ID 为单位；不得增加 supplier/provider group 字段，也不得让同供应商的多个 URL 共享健康度。需要 quick 首次探测覆盖不同来源时，通过配置顺序安排前两个 endpoint。
- `ca/<chain>/.env` 只允许本机 RPC 和 `PRIVATE_KEY`，必须被 Git 忽略；Handler、token 和业务合约地址不得从 `.env` 读取。

## 4. 前端实现映射

### 4.1 最小 App 层

修改 `src/config/evm-chains.ts`：

- 添加 `chainId/key/name/iconSrc`；
- 只允许最小展示信息进入 App；
- 不得引入 RPC、RouteFi、Handler、Token、Liquidity 地址或 viem。

`src/config/networks.ts` 自动从 descriptor 生成网络列表，不为新链复制第二份列表。

`EVM_CHAIN_DESCRIPTORS` 中的链会直接进入网络选择器并生成 `SelectableEvmChainId`；`SUPPORTED_CHAINS` 是必须与之保持一致的 EVM 兼容投影。因此不得用 descriptor 或 Registration 模拟“已接入但不可选”的隐藏链。需要分阶段开发时，候选 Profile 由测试直接导入；descriptor、兼容链表、生产 RPC、Registration 与 Registry 必须在最终启用提交中原子加入。

### 4.2 链与地址基础配置

| 文件 | 新链改动 |
| --- | --- |
| `src/ecosystems/evm/config/chain-addresses.ts` | 添加 Wrapped Native、常用代币等有明确复用价值的 checksum 常量 |
| `src/ecosystems/evm/config/chains.ts` | 添加兼容层 `AppChain`：原生币、区块时间、explorer、Multicall3、Wrapped Native、Gecko network |
| `src/ecosystems/evm/assets/asset-manifest.ts` | 添加链图、原生币图和常用代币图映射 |
| `src/ecosystems/evm/domains/wallet/wallet-network.ts` | 仅在钱包无法提供名称时需要补充已知 Chain ID 名称 |

`chains.ts` 与 Typed Registration 当前仍是两个受测试保护的事实投影，新增链时必须保持字段一致；不得让业务模块直接读取地址常量代替 Profile。

### 4.3 Registration 与 Feature Profile

新增：

```text
src/ecosystems/evm/config/registrations/<chain>.ts
src/ecosystems/evm/config/profiles/<chain>/gas.ts
src/ecosystems/evm/config/profiles/<chain>/tokens.ts
src/ecosystems/evm/config/profiles/<chain>/routefi.ts
src/ecosystems/evm/config/profiles/<chain>/handler.ts
src/ecosystems/evm/config/profiles/<chain>/liquidity.ts
```

并在 `chain-registry.ts` 添加按 Chain ID 的动态 import。要求：

- Registration 顶层只静态依赖 descriptor、轻量地址常量和 TypeScript 类型；
- 每个 Profile 只描述当前链，禁止 import 另一条链的 Profile；
- Profile 不得静态 import viem、ABI、client、RPC JSON 或页面组件；
- Gas/Token/RouteFi/Handler/Liquidity 继续由 loader 动态加载；
- Handler 默认使用 `internal-anchor`、`poolDetection=false`、`routedTax=true`、
  `independentTax=false`；Robinhood 按已批准计划仅为 Uniswap V4 设置
  `independentTax=true`。部署前既有生产链仍保持原 schema，只有新地址验收后才原子切换；
- RouteFi-only 链不得复制 BSC pool detection 或内盘能力；
- 首个新增标准链应把当前 Base-only selection capability 收敛为语义化的共享 RouteFi-only capability，再由 Base 和新链共同复用，避免复制同一实现。
- 若生产入口尚未满足门禁，不得先添加禁用 Registration、候选 Registry 或额外隐藏链开关；候选 Profile 的定向测试不依赖生产 Registry。

### 4.4 常用代币

Token Profile 必须包含：

- 原生币，地址使用项目 `ZERO_ADDRESS`；
- Wrapped Native；
- 用户提供的常用代币；
- `defaultTokenOutAddress`，且该地址必须存在于 common tokens。

图标路径建议：

```text
public/assets/chains/<chain>.<ext>
public/assets/native/<chain>.<ext>
public/assets/tokens/<chainId>/<symbol-lowercase>.<ext>
```

链图最大 25KiB、最大边 256px；Token 图片最大 30KiB、最大边 320px。新增或替换图片必须通过 `pnpm run check:static-assets`。

完整远程 token list 和榜单仍走静态 JSON 数据源，不得塞入首屏 Profile。新增链如需远程列表，后端 Manifest 以 Chain ID 新增 token list/ranking entry，前端继续延迟加载 `token-resource`。

Robinhood chain ID `4663` 只要求前端使用可选 chain entry 接入；后端 entry 尚未发布时
不得阻断 common token 和交易，也不得把后端发布时间设为前端上线门禁。

### 4.5 RouteFi

RouteFi Profile 只写当前链：

- QuoteEngine；
- SwapExecutor；
- 默认滑点；
- 默认 deadline；
- 该链 QuoteEngine 实际返回的 venue metadata 与未知 venue 中性回退。

venue key、协议类型、展示名、图标和可选 explorer URL template 直接属于 `EvmRouteFiProfile`，与 RouteFi 地址同 chunk 加载。不得为单链新增独立 `route-venues.ts`、全局 metadata loader，或把某条链的协议映射扩成全链真相；resolver 必须使用当前链 Profile，未知 key 不猜测 DEX。

当前执行、allowance 和 EIP-5792 batch 均把 SwapExecutor 当作 spender。若新链 ApprovalSpender 不同，必须先扩展 `EvmRouteFiProfile` 和所有 readiness/submit key，不能把错误地址写成 SwapExecutor。

标准链必须直接复用共享 RouteFi Exact Output 税币兼容执行，不得新增链级开关或复制实现：只有当前方向所需 BUY/SELL 完成位均具备 fresh `trusted-exact` Handler 正税率时可触发，整体模拟在无关阶段失败不影响已完成方向证据；观测税率按 bps 向上取整。目标输出按税率向上 gross-up，QuoteEngine 的滑点参数只包含市场波动缓冲，quote 的 `maxAmountIn` 冻结为 Exact Input，用户原始目标作为硬 `amountOutMin`。税率不可用、当前方向不完整或为零时保持原生 Exact Output；Handler 价格、第三方税率、bootstrap/display-only/stale evidence 不得进入 calldata。

只读启用门禁：

- QuoteEngine 和 SwapExecutor bytecode 在至少两个 RPC 一致；
- Exact Input、Exact Output、`hashRoute` 可解码且可重复；
- SwapExecutor `eth_call` 与 `eth_estimateGas` 使用小额样本通过；
- 未签名、未广播；
- Liquidity DEX 列表不得裁剪 RouteFi 返回的协议或 venue。

Robinhood 的 Exact Output 是产品 quote-side 门禁，不是逐协议门禁：QuoteEngine 最终
返回 `ok=true`、零 reason、正金额和合法 Route 即视为成功，允许最优 Route 为 V2、V3
或混合路线；部分候选失败只记录诊断。V4 固定 Route 强制验证 Exact Input decode、hash、
simulation 和 `eth_estimateGas`，不要求 V4 Exact Output。

### 4.6 Liquidity

当前共享 Adapter 支持标准 V2 与 V3：

| 兼容类型 | 必填配置 |
| --- | --- |
| V2 | Factory、Router02、Wrapped Native |
| V3 | Factory、NonfungiblePositionManager、Wrapped Native、至少一个 fee tier |

品牌名只是 `label`；行为类型必须对应兼容 ABI。现有 `LiquidityDexType` 使用已知 DEX key：

- 若新 DEX 与现有行为完全兼容，可新增轻量 dexType 并映射到通用 V2/V3 Adapter；
- 不得复制 `v2-adapter-base.ts` 或 `v3-adapter-base.ts`；
- 如果 ABI 或 position 语义不兼容，必须单独开发 Adapter 并评估 bundle；
- V2-only 链允许 `feeTiers` 缺省；
- 每个 V2 DEX Profile 必须显式声明 `supportsFeeOnTransferNativeRemoval`。只有读取目标链 Router
  的非空 runtime bytecode 并确认包含 `removeLiquidityETHSupportingFeeOnTransferTokens` 选择器
  `0xaf2979eb` 后才能设为 `true`，否则必须设为 `false`；不得根据 Router02 名称或 `-v2` dexType
  自动推断。该能力只改变原生币/代币池撤出，ERC-20/ERC-20 仍使用 `removeLiquidity`。当前七条
  EVM 链的 13 个已启用 V2 Router 已于 2026-08-17 完成核验并全部设为 `true`；
- V3 链必须按用户给定顺序展示 fee，默认项明确记录；
- 完整性测试当前对 BSC/Base 同时存在 V2/V3 的断言，在引入 V2-only 链时要改为按该链实际 Profile 校验，不能强迫新链伪造 V3 配置。
- `estimateContractGasBeforeSubmit` 固定为 `true`，类型层禁止单链关闭。授权、添加、追加、移除、领取和销毁等非原子批量 calldata 写入在钱包请求前统一预估并给 GasLimit 增加 20%；钱包 Provider 的基础设施故障使用共享公共 RPC 回退，确定性 revert 不换节点。EIP-5792 原子批次由钱包整批模拟，不对尚未生效 allowance 所依赖的单个 call 独立预估。

每个 DEX 配置必须保存 `sourceUrl` 和 `verifiedAt`。授权目标只能是当前 DEX Router 或 PositionManager。

### 4.7 Gas

- 钱包实时 `eth_gasPrice` 的“默认”档始终存在；
- 用户未提供固定档时，Gas Profile 使用空 `presets`；
- 固定档只接受非负、最多 9 位小数的 gwei 字符串；
- 不复用其他链的固定档和用户缓存；
- `feeConfigVersion` 变化时必须使旧链级 Gas 配置失效；
- 若该链要求 EIP-1559 `maxFeePerGas/maxPriorityFeePerGas` 而非当前固定 `gasPrice` 模式，先扩展交易模型，不得把两个 fee 值压成 gwei preset。

### 4.8 RPC

生产节点写入 `rpc-nodes.json`，内部节点通过 `pnpm rpc:add` 写入本地忽略文件。每个新链至少：

- 一个已验证且启用的 HTTPS RPC；
- 建议至少两个不同来源的 endpoint，保证 failover；所有健康状态仍按 endpoint ID 独立维护；
- `verifiedChainId` 等于目标链；
- HTTP 明确记录 Batch 能力；
- WSS 只在验证通过且确有需要时启用；
- `probeIntervalMs` 通常跟随正式区块时间，若不同必须写明原因；业务刷新周期的 1000ms 下限不改变 RPC 探测间隔；
- 运行时继续 quick 最多 2 节点、完整测速延后到主内容和 Banner 后；
- 业务模块不得自行添加 URL 或另建节点测速。

推荐命令：

```powershell
pnpm rpc:add --scope public --chain-id <CHAIN_ID> --transport http --url <完整URL> --origin <生产Origin> --yes
pnpm rpc:verify --write
pnpm run check:rpc-config
```

## 5. Handler 复用与等待部署流程

### 5.1 目录规范

每条新链创建：

```text
ca/<chain>/
  Handler.sol
  README.md
  .env.example
  remix.config.json
  deployments/<chain>-mainnet.json
  scripts/handler-deployment-config.mjs
  scripts/validate-internal-anchor-price.mjs
  scripts/validate-handler-security.mjs
  scripts/withdraw-handler-assets.mjs
  scripts/withdraw-handler-assets.test.mjs
  test/HandlerValidationHarness.sol
```

不复制 Base 的历史 prototype。`deployments/<chain>-mainnet.json` 在等待用户部署时允许：

```text
{
  "schemaVersion": 1,
  "chainId": <CHAIN_ID>,
  "handlerAddress": null
}
```

实际建目录时必须把 `<CHAIN_ID>` 替换为目标链 ID。Handler 未部署和验收前，新链不得进入可选择的生产 Registry，也不得在前端 Handler Profile 使用零地址或临时地址。

### 5.2 Base Handler 必改项

“复用 Base Handler”不等于只替换 Chain ID。至少逐项核验和修改：

- 构造函数链 ID 门禁；
- Wrapped Native 地址；
- Native/USD Oracle 地址；
- Oracle decimals；
- Oracle heartbeat / 最大 stale 时间；
- Sequencer 检查模式；
- 启用检查时的 L2 Sequencer Uptime Feed 与恢复 grace period；
- 常量、错误名、README、脚本和测试中的 Base 命名；
- 验证脚本的 RPC、chainId、官方来源和真实样本；
- `taxSampleWei` 与需要预充值的原生币数量。

如果目标 L1 不需要 Sequencer Feed，必须在源码中做显式、可测试的禁用分支，不能填零地址后继续执行 Base 检查。

当目标 L2 尚无官方、可验证的 Sequencer Uptime Feed 时，默认暂停 Handler 接入；只有
用户针对该链明确批准并在链级计划中记录残余风险后，才允许使用
`disabled-explicit-l2`。该模式必须同时满足：

- Handler 仍使用有官方来源、非空 runtime、可双 RPC 验证的 Native/USD Oracle；
- 源码采用显式、可测试的禁用分支，不定义零地址、模拟 Feed 或固定返回正常的外部
  Router，不把 WSS、RPC 或状态页当作合约 Feed；
- Oracle 的正答案、round、时间、decimals 和 heartbeat/stale 门禁保持启用；
- `POOL_SPOT`、`QUOTE_ESTIMATE` 和测税结果只用于现有前端展示/风险流程，不得参与
  `minOut`、授权、交易构造、借贷、清算或其他安全关键结算；
- 验证脚本必须证明不存在 Uptime Feed 外部调用，并覆盖 Oracle stale 与 RPC 失败；
- 链级文档必须明确说明：Handler 无法识别 Sequencer 停机和恢复宽限期。

Robinhood chain ID `4663` 经用户于 2026-08-07 明确批准不接入 Sequencer Uptime Feed。
Uptime Feed 只提供 L2 排序器可用性状态，不提供主币价格，也不参与 Native/USD 与池状态
换算公式。Robinhood Handler 仅用于非安全关键 UI 展示，以官方目录、双 RPC 和历史 round
本地验证作为 Oracle 准入，并保留其余 `disabled-explicit-l2` 条件；该覆盖不适用于其他 L2。

如果目标链没有满足要求的 Native/USD Oracle，仍须暂停 Handler 接入；不得用 RouteFi
单次报价替代安全 Oracle。

现价 ABI 固定遵循以下边界：

- `getTokenPrices(address quoteEngine, address[] tokens)` 的 QuoteEngine 必须由调用方按当前链 Profile 传入；Handler runtime 不保存 QuoteEngine、SwapExecutor 或其他 RouteFi 地址；
- 方法通过普通 `call` 执行 QuoteEngine，因此 Solidity ABI 为 nonpayable；前端仍只能使用 direct `eth_call`、`batch:false`，不得广播交易；
- 每个非锚定代币使用约 10 美元等值 Wrapped Native 调用 `quoteBestExactInput(Wrapped Native -> token)` 独立发现价格路线，现价覆盖不依赖当前用户交易是否经过 Wrapped Native；
- Native/Wrapped Native 直接使用 Native/USD Oracle；其他代币优先逐 leg 读取 V2/V3 pool spot，再按 `Native/USD ÷ tokenPerNative` 计算 `POOL_SPOT`；
- 路线存在当前 Handler 尚无 spot reader 的协议 leg（例如默认实现中的 V4/Infinity/Custom Router/Native Bridge），或已识别池状态读取失败，但 QuoteEngine 已返回合法正 `amountOut` 时，按探测 `amountIn/amountOut` 计算 `QUOTE_ESTIMATE`，不得直接返回不可用；链级计划已增加并验证专用 reader 时可优先返回 `POOL_SPOT`；
- `QUOTE_ESTIMATE` 只代表小额询价的近似执行价格，可能包含协议费、RouteFi fee 和价格冲击；它与 `POOL_SPOT` 都只能用于前端展示，禁止参与 `minOut`、授权、交易构造、借贷或清算；
- Quote 失败、返回 `amountIn` 与探测输入不一致、输出为零、路线结构/hash 非法、token decimals 不可读、Oracle 失效或已启用的 L2 Sequencer 门禁失败时按单 token 返回不可用，不得让单项失败回滚整批；
- Quote/spot 偏差只保留为 `POOL_SPOT` 的诊断字段，不再作为拒绝价格的质量阈值。

Robinhood Handler 在上述 internal-anchor 价格功能之外，增加 BSC ABI 兼容的窄范围
V4 现价与测税能力：

- 从 V4 adapterData 解码 poolId/currency/fee/PoolManager，核对 Robinhood 官方
  PoolManager，并通过官方 StateView
  `0xF3334192D15450CdD385c8B70e03f9A6bD9E673b` 的 `getSlot0/getLiquidity`
  计算 V4 `POOL_SPOT`；读取失败但 RouteFi 报价有效时回退 `QUOTE_ESTIMATE`；
- V2/V3 继续使用 `simulateTokenTaxesWithRoutes` paired-route，严格反转逐腿单池 Route；
- 用户 Route 含 `protocolType=4 / UNISWAP_V4` 时使用 `simulateTokenTaxes`；
- `simulateTokenTaxes` 对买入和卖出分别调用当前 Robinhood QuoteEngine 的
  `quoteBestExactInput`，再由当前 SwapExecutor 在 `eth_call` 临时状态中执行；
- 固定样本为 `0.0001 ETH`，测量实际买入、转账接收和卖出到账，并通过
  `TaxSimulationResult` revert 回滚全部状态；
- 该能力只测代币税，不复现用户 V4 池的协议费或价格冲击，不用于交易重新选路；
- Robinhood 不为 Infinity、Custom Router、Native Bridge 或未知协议开放 independent-route，
  其他链 capability 和行为保持不变。

### 5.3 编译与部署边界

- Solidity、optimizer、viaIR 和 metadata 设置默认与 Base 保持一致；
- 构造参数仍为空；
- immutable owner 仍由部署交易发送者决定；
- 部署钱包与 Base 相同，但私钥只保留在操作者本机；
- 部署前生成 source SHA-256、creation bytecode 长度/hash、预期 owner runtime 长度/hash；
- runtime 必须低于 EIP-170 上限；
- 部署动作由用户执行，本项目接入工作停在候选和只读验证阶段；
- 不自动充值 Handler。

### 5.4 部署后验收

用户提供完整部署地址和交易哈希后：

1. 原样回显并标记“用户提供、待验证”；
2. 核对部署 receipt success、目标 Chain ID 和直接合约创建；
3. 比较 creation input、链上 runtime 与本地候选指纹；
4. 核对 immutable owner 与约定部署钱包；
5. 检查 EIP-1967 implementation/admin/beacon 槽，确认是否为 Proxy；
6. 使用至少两个独立 RPC 核对 bytecode；
7. 更新独立 deployment JSON；
8. 用户明确确认后才充值固定测税样本；
9. 用真实预充值余额完成 V2/V3 买入、严格反向卖出、转账三阶段只读模拟；Robinhood
   还必须完成 V4 independent-route 买入、转账和卖出只读模拟；
10. 验证 internal-anchor 寻路、`POOL_SPOT` 优先、`QUOTE_ESTIMATE` 回退、Oracle stale、当前链 Sequencer 检查模式、非法 Route、调用方 QuoteEngine 门禁和 owner/非 owner 提款门禁；
11. 最后把同一已验收地址独立写入前端 Handler Profile。

Robinhood 按第 3.1 节链级例外跳过第 5 项 EIP-1967 槽读取；其直接部署事实由 receipt、
creation input、runtime 候选指纹和 immutable owner 共同验收。

deployment JSON 与前端 Profile 是两个独立、版本化事实源，运行时不得互相读取。

## 6. 首屏与分包准则

新增链必须满足：

- App/entry 只增加最小 descriptor 和小图标，不出现 RPC、常用代币、RouteFi、Handler 或 DEX 地址；
- Registry 使用动态 import，不把新链 Profile 静态并入 `App`、`EvmShell` 或其他链；
- 当前链的轻量 Gas/Token/RouteFi/Handler/Liquidity Profile 可合成一个链级配置 chunk，但 Registration 和 selection capability 保持独立；
- ABI、viem client、Handler runtime、RouteFi submit、余额、allowance 和 Liquidity Adapter 继续按真实路径加载；
- 不通过 shared barrel 把新链地址或业务 runtime 带入首屏；
- RPC quick selection 与 EvmShell 并行，full probe 保持 Banner 后延迟；
- token list、榜单、公告、余额预取和 full RPC 继续分散在既有 delayed-idle 窗口；
- 新链图标和默认币对图片受静态资源预算保护；
- 不为了减少请求数手工创建跨链 shared 大 chunk。

需要同步更新：

- `assert-first-screen-runtime-boundary.mjs`：加入新链 RPC 域名、Wrapped Native、常用代币、RouteFi 和 Handler 地址的首屏禁止标记；
- `report-bundle-budget.mjs`：如存在新链专属策略，加入专属模块归属检查；
- `measure-first-screen.mjs`：新增未授权/已授权冷启动场景；至少增加 BSC→新链、新链→BSC 热切链场景，并禁止 BSC/Base/其他链专属 runtime 回流；
- `evm-chain-registry.test.ts`：Registration、Profile 列表和跨链静态图检查；
- `evm-chain-feature-profiles.test.ts`：descriptor、legacy `AppChain`、RPC、地址、默认币对、Liquidity 能力完整性。

性能门禁以 [`performance-budget.md`](performance-budget.md) 的最新基线为准，不在本文复制易过期数值。新增链合并前必须保存前后 Bundle 和每场景至少 3 次 Fast 4G 中位数。

## 7. 测试与验收矩阵

### 7.1 自动化只读检查

- Chain ID、descriptor、Registry 和全部 Profile 一致；
- 全部地址 EIP-55、非零、链上 runtime 非空；
- 常用代币包含 Native、Wrapped Native 和 default output；
- RouteFi exact input/output、routeHash、SwapExecutor 模拟；
- 税币 Exact Output 的 gross-up 向上取整、税率/市场滑点缓存身份、固定 Exact Input calldata 与用户目标硬 `amountOutMin`；
- V2 pair 或 V3 pool/position 读取；
- RPC chainId、Batch、fallback 和 CORS；
- Handler 源码、bytecode、安全向量和部署兼容；
- 另一条链的 Profile、Handler、内盘和 DEX 不进入当前链静态图。

标准命令：

```bash
pnpm run lint
pnpm run test:unit
pnpm run check:rpc-config
pnpm run check:i18n
pnpm run build
pnpm run report:bundle
pnpm run check:full
```

Handler 需要为新链增加与 Base 对称的 `validate:handler:<chain>` 和 withdraw test 脚本；验证脚本默认只读，不部署、不签名、不广播。

### 7.2 Chrome 页面验收

- 网络列表、链图、钱包切链/加链参数正确；
- 默认币对、常用代币、头像和余额不串链；
- Header、Swap、Liquidity、交易记录、Footer 节点状态正常；
- Gas 档位只显示当前链配置；
- RouteFi 报价、协议路径、风险、K 线和 Handler 候补正常；
- Liquidity 只显示当前链明确启用的 DEX 和 fee；
- BSC/Base/新链往返后 quote、allowance、Gas、pool、position、pending action 和缓存全部隔离；
- 控制台无应用 error/warning，页面无横向溢出；
- 首屏没有提前加载其他链 Profile、viem、Handler 或 Liquidity 交易 runtime。

### 7.3 真实写入验收

真实写入必须另建 `docs/manual-verification/<chain>-mainnet.md`，至少覆盖：

- 小额 Native→稳定币和稳定币→Native；
- ERC-20 approve 目标严格等于当前链 spender；
- Exact Input/Output；
- 支持钱包的 EIP-5792 batch；
- V2 添加/移除流动性；
- 支持 V3 时 mint/increase/decrease/collect/burn；
- receipt、余额、交易历史和浏览器链接；
- 用户拒签、RPC fallback、Gas 不足和确定性 revert。

每次授权、Swap、Liquidity、Handler 部署、充值或提款前，必须向用户展示完整目标地址、链、资产、数量和最大费用并取得明确确认。

## 8. 实施顺序

1. 收到参数，生成“原始参数表”，不改写地址。
2. 完成 checksum、官方来源、跨 RPC bytecode 和链级事实核验。
3. 输出缺失项和不兼容项；关键项未齐时停止实施。
4. 创建 `ca/<chain>` Handler 候选、脚本、测试和部署前审查。
5. 等待用户部署；此时不开放生产网络入口。
6. 用户提供部署地址/交易后执行部署后只读验收。
7. 添加最小 descriptor、动态 Registry、当前链 Profile、RPC 和本地图片。
8. 补单元测试、首屏 forbidden、Bundle 归属与冷/热链测量场景。
9. 执行自动化、Chrome 和只读主网验收。
10. 提交 Git，并交付独立的真实写入人工清单。
11. 用户完成人工小额验证后，才把该链标记为生产可用。

## 9. 完成定义

只有同时满足下列条件才算接入完成：

- 用户参数和工程补充参数均已确认；
- 所有地址都有链、checksum、官方来源和非空 runtime 证据；
- Handler 已由用户部署并通过部署后验收，没有零地址或临时地址；
- 新链使用共享 EVM 页面、状态机和 V2/V3 Adapter，没有复制业务实现；
- 新链与 BSC/Base 的配置、缓存、RPC、Gas、quote、allowance、Liquidity 和交易记录互相隔离；
- 首屏和 Bundle 门禁通过，没有把其他链 runtime 带入当前链；
- 自动化、Chrome、只读主网验证通过；
- 真实钱包和链上写入仅保留在独立人工清单，未越权执行；
- 文档、状态、人工清单和 Git 提交同步完成。
