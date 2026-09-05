# BSC Unified Single Plan V7 升级执行与验收基线

更新时间：2026-08-31
计划版本：`BSC_SINGLE_PLAN_V7_20260828_R10`
当前状态：前端、三个辅助合约、部署与本地验证均已完成。BSC Unified 已使用独立的链级 Profile、`unified` 交易模式、`unified-v7` 报价身份、Route/Rate 缓存、提交入口和 pending 跟踪命名空间；旧 RouteFi 运行时仅服务尚未迁移的其他 EVM 链及测试兼容夹具。当前部署 ABI 保持不变，继续使用 V7 方法名和 tuple schema，因此沿用 `single-plan-v7` 领域与 ABI 适配器命名。内盘详情、静默周期刷新、Cheese 新税率模板，以及普通币/子母币“总税率”折叠明细均已实现；当前产品规则锁定四类内盘接收框，只允许 Exact Input，既有 Exact Output 合约能力仅保留在适配器和历史验证中。子母币当前只读结论以第 9 节为准。

本文是本次开发与验收的唯一计划基线。规则优先级为：用户确认 > 当前项目既有业务规则 > 本文。正式代码、测试和构建不依赖临时参考资料。

## 1. 范围与发布边界

### 1.1 本轮范围

- 仅升级 BSC Mainnet（Chain ID `56`）。
- Unified V7 接管普通币交易、子母币交易，以及 FourMeme、OpenFour、Flap、Cheese 内盘交易。
- 其他 EVM 链继续使用现有交易、Handler、缓存和授权体系；仅共享“Gas 预估失败不重试”提交规则，不切换其报价或交易实现。
- BSC 稳定后，其他 EVM 链按链级 Profile 逐步迁入同一个 Unified 领域目录；全部迁移完成前不删除旧体系。

### 1.2 不做事项

- 不为任何 V7 交易配置旧合约、平台官方交易或其他协议的失败回退；失败直接解析并提示原因。
- 不让 `UnifiedTaxSimulatorV1` 处理内盘税率；内盘继续使用平台官方税率。
- 不广播用户真实 swap、approve 或撤销授权交易；交易验收止于最终 `eth_estimateGas`。
- 不公开验证三个辅助合约源码。
- 不修改其他 EVM 链的报价、交易路由或缓存数据；全 EVM 共用的 Gas 预估单次执行规则除外。

## 2. 已冻结的业务规则

| 主题 | 执行规则 |
| --- | --- |
| 未连接钱包 | 仍支持 BSC V7 报价和结果展示；不读取 allowance、不构建可提交交易，CTA 提示连接钱包 |
| 普通币 Exact Input | 首次寻路 `quoteBestExactInputV7`；固定路线刷新 `quoteCachedExactInputV7`；执行 `swapExactInputV7` |
| 普通币 Exact Output | 首次寻路 `quoteBestExactOutputV7`；固定路线刷新 `quoteCachedExactOutputV7`；执行 `swapExactOutputV7` |
| 子母币 Exact Input | 首次寻路 `quoteChildExactInputV7`；固定路线刷新 `quoteCachedExactInputV7`；执行 `swapExactInputV7` |
| 子母币 Exact Output | 首次寻路 `quoteChildExactOutputV7`；固定路线刷新 `quoteCachedExactOutputV7`；执行 `swapExactOutputV7` |
| 内盘 Exact Input | 显式路线 `quoteInternalExactInputV7`；固定路线刷新 `quoteCachedInternalExactInputV7`；执行 `swapExactInputV7` |
| 内盘 Exact Output | 合约 ABI/适配器保留 `quoteInternalExactOutputV7`、`quoteCachedExactOutputV7` 与 `swapExactOutputV7`；当前产品不开放，FourMeme/OpenFour/Flap/Cheese 接收输入框全部只读 |
| 预估接收数量 | Exact Input 使用 `plan.expectedUserAmountOut`，不使用带滑点保护的 `userAmountOutMin` 充当预估值 |
| 最小接收数量 | 使用 `plan.userAmountOutMin`；UI-only 偏移不得进入保护值或 calldata |
| Exact Output | 展示 request 目标到账；预估支付 `requiredAmountIn`；授权、原生 value 和保护使用 `maxAmountIn` |
| UI 预估偏移 | 保留当前非常用币被动输入框千分之八上浮，仅影响 UI |
| 子母币额外 1% | 删除，不迁移到 V7 |
| FST_SWAP | `executionPlan.mainRoute` 命中时，实际报价/执行滑点下限为 1000 BPS；不回写 UI |
| Spender | BSC Unified 交易 target 始终为当前 V7 Executor，新授权默认也使用该 Executor；仅 FourMeme 受限代币卖出使用路线对应的官方 TokenManager |
| 历史 Spender | 继续展示且只用于撤销旧授权，不用于新授权或交易 |
| 动态滑点 | 普通币和子母币优先级：足额授权后才执行 Unified 专用真实账户动态模拟 > Simulator 残差 > 第三方 > 手动滑点；ERC-20 未授权或授权不足时跳过账户模拟，直接采用后续来源；内盘始终不进入该模拟 |
| 自动滑点状态 | 检测期间保持 `xxx%（自动）`，滑点行不显示加载动画；只有自动来源全部失败后才显示 `xxx%（自动失败）`，其中“（自动失败）”标红，并回退已保存的手动滑点且不阻塞交易 |
| 总税率 | 仅用于普通币和子母币；外层始终从当前税率证据计算 `max(0, evidenceSlippageBps - AUTO_SLIPPAGE_EXTRA_BPS)`，优先使用 `account-simulation`，否则使用 Simulator/第三方形成的 `legacy-auto`，与自动滑点开关无关。不得把用户手动滑点解释为税率；没有任何有效证据时才显示 `--`。数值使用胶囊标识来源：真实账户动态模拟成功为绿色、动态模拟失败而 Simulator 成功为蓝色、第三方兜底为橙色、全部自动来源失败为红色，手动模式统一为中性灰；后台刷新保留当前有效来源，不闪烁。业务含义为上币→下币路径所需税率，tooltip 使用实际币符号组成“`上币符号 → 下币符号 此路径交易所需税率`” |
| 税率展开明细 | “总税率”最右侧使用展开按钮；展开框不显示分组子标题，先显示实际币符号组成的路径和`代币交易附加税`，再按可用数据展示上币、下币的买/卖/转。路径标签右侧复用 Tooltip，内容为“`上币符号 → 下币符号 此路径的基础交易税。由模拟交易获得，仅作参考。`”。买卖税来自 GoPlus，转账税来自 `UnifiedTaxSimulatorV1.simulateTransferTax`；某币无任何买/卖/转展示项时不渲染该币行；内盘不得进入该折叠明细 |
| 附加税明细 | `代币交易附加税` 表示真实账户动态模拟相对 Simulator/第三方基础自动税源额外发现的动态税，继续使用 `max(0, accountAutoSlippageBps - simulatedTaxSlippageBps)`；基础自动税源不可用时只扣同一 `AUTO_SLIPPAGE_EXTRA_BPS`。ERC-20 授权不足时固定显示 `--`，同一交易对后台重测时保留上次有效值，禁止移除整行造成布局抖动 |
| 内盘税率 | 保留买/卖两项官方税率；不展示转账税，不调用 Simulator |
| 常用/热门代币 | 使用按代币简称自适应宽度的紧凑胶囊并随容器自然换行，不写死四等分；头像固定 `28×28px`，胶囊高度、间距与 `12px` 字号以头像尺寸协调；保持独立 Tab、热门清单和现有选择规则 |
| 最终预执行 | 所有 EVM 链点击交易只对最终 calldata 执行一次 `eth_estimateGas`；不新增同 calldata 的额外 `eth_call`。授权或 Swap 的预估失败后均不切换公共 RPC、不替换 calldata、不刷新报价、不等待税率并重试，直接解析并展示该次失败 |
| 授权不足 | 沿用当前项目精准/无限授权、必要时 `approve(0)`、EIP-7702/钱包原子调用能力与 receipt 后续流程 |
| 失败处理 | 不执行任何交易回退，直接展示解析后的失败原因 |

## 3. 当前部署 / V7 ABI 生产 Profile

| 角色 | 地址 |
| --- | --- |
| V26 QuoteFacade | `0x65D38161De6FE7377297EF3A845C0c9Ffa312AB7` |
| V26 Executor / Spender | `0x131d9aBF313Ca1239F37649284a005c37BEd41C5` |
| WBNB | `0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c` |
| 子母币 Router | `0xc0e6EEF914d7BB0D4e6F72bc64ed69383fDb06E4` |
| 内盘 Adapter | `0x720C2f2bB38844081B08DCFBCE70DBB3DC777323` |
| 历史 Spender | `0x713034FBfB494Fd0fFd1acf3AD79388431971417`、`0x649924bC268F4fDbc75BAC26E6a5BA3e69c1afCC`、`0x6bb474e4BCBCE51cC10B0be2F1D37B40AF43331b`、`0xA6383c2da8AA2B7ab00e3B95ba01Efe0E68B9EE1`、`0xF8B41A0Bdede24B4F40c91b57D092C9D45F18899`、`0x19F94f5636e308278fAf9CD4dB92D2030C2C16cf`、`0xf1Ab4B7AD1580e6A4E6ae25d20bBA2b294186755`、`0xbe28D06699150C25Ed2d40A4d4bA8db00824BDC4` |
| FourMeme TokenManager2 | `0x5c952063c7fc8610FFDB798152D69F0B9550762b` |

Profile 身份同时包含：`chainId`、协议版本、Profile revision、ABI adapter revision、QuoteFacade、Executor 和 runtime hash。普通交易、子母币及内盘的 Exact Input / Exact Output 统一使用当前 V26 QuoteFacade 与 Executor `0x131d9aBF313Ca1239F37649284a005c37BEd41C5`，该 Executor 也是默认 spender；仅 FourMeme 受限代币卖出使用当前路线对应的官方 TokenManager，当前支持的 V2 路线为 `0x5c952063c7fc8610FFDB798152D69F0B9550762b`。direct QuoteFacade `eth_call` 上限为 `55_000_000`，plan 内部 `attemptGasLimit` 为 `30_000_000`；地址或 ABI 变更必须原子切换完整 Profile，不得在失败后切换旧部署或拼接旧 plan。V26 的自适应工厂 clone 预期税率、输入税 V2 兼容筛选、候选比较和 fixed-input requote 都发生在合约内部，不构成前端旧 Profile 回退；前端只消费 plan 金额与路线，不重复扣除 fee 或预期税率。

### 3.1 路线能力

| `protocolType` | 类型 | BSC V7 |
| ---: | --- | --- |
| 0 | V2_LIKE | 支持 |
| 1 | V3_LIKE | 支持 |
| 2 | INFINITY | 支持 |
| 3 | CUSTOM_ROUTER | 当前 BSC 不启用；共享类型保留给其他链 |
| 4 | UNISWAP_V4 | 支持 |
| 5 | NATIVE_BRIDGE | 由 Executor 处理原生边界，不作为普通 route leg |
| 6 | ALGEBRA_V3 | 当前 BSC 不启用；共享类型保留给其他链 |
| 7 | INTERNAL_MARKET | 合约支持内盘显式路线 Exact Input / Exact Output；当前前端只启用 Exact Input |

每次报价只接受并保存一个 plan。普通币和子母币必须原样执行合约返回的 plan；只有内盘允许前端按 BSC Profile 构建显式路线。

`quoteChildExactInputV7` / `quoteChildExactOutputV7` 的 `hints[].baseTokens` 只允许传 Token List `v2Routing.additionalBaseAddresses` 中配置的母币候选，不得混入 WBNB、USDT 等常用桥接币。过滤时只移除零地址和子币自身；配置母币即使正好是本次交易的另一端也必须保留，否则会错误触发 `BAD_CHILD_HINT`。固定路线刷新若返回 `PLAN_STALE`、`FIXED_LEG_FAILED` 或 `CHILD_PAIR_MISSING`，前端只删除当前 Profile/币对的缓存并立即回到对应的完整子母币询价，不回退其他协议。

## 4. 多链隔离与扩展设计

### 4.1 目录

```text
src/ecosystems/evm/domains/unified/
  core/                    # 链无关模型、缓存身份、证据缓存、Unified 独立 RPC client
  versions/single-plan-v7/ # V7 ABI、tuple、报价、FinalQuote 与动态滑点模拟
  chains/bsc/              # BSC Profile、辅助合约、热门币与链级规则
```

- BSC 的 Unified 入口由 chain engine 单点启用。
- 其他链仍进入 legacy 入口；未来迁移通过新增 `chains/<chain>/profile` 和能力配置完成。
- 共享协议枚举保留所有链所需类型，BSC Profile 只声明自身启用集合。
- Swap 路由 bootstrap 按链加载 Feature Profile：BSC 只加载 `tokens + gas + unified + handlerProfile`，其他链继续加载 `tokens + gas + routeFi + handlerProfile`。BSC 生产入口不得为满足共享页面类型而加载旧 RouteFi 配置。
- 报价与交易身份不复用旧名称：BSC 普通币模式为 `unified`、报价 source 为 `unified-v7`；最终报价、spender、提交运行时和 pending 交易跟踪按该身份精确分发。共享页面只允许复用协议无关的余额、授权决策、单次 `eth_estimateGas` 和钱包批量调用基础设施。

### 4.2 Route/Rate 缓存

- 新建 Unified IndexedDB stores，不复用旧 EVM Route/Rate 表。
- 缓存 key 至少包含：`chainId`、协议版本、Profile revision、ABI adapter revision、QuoteFacade、Executor、交易模式、Exact Input/Output、tokenIn、tokenOut。
- 各链独立配额、淘汰、single-flight、pending 合并和写入调度。
- 固定路线失败采用方案 B：仅删除当前 Unified 身份下的对应 Route，随后重新执行 V7 best discovery；不得清除其他链或旧体系缓存。
- 保留现有 100ms 金额稳定触发、30 秒同金额 best 重发现、cached route 高频刷新和 latest-wins。用户改动金额并稳定 100ms 后立即按新金额执行完整 V7 discovery；存在缓存 Route 时并行按新金额固定路线重报价并先保持为同 request key 的可执行过渡结果，完整寻路结束后立即采用通过 plan 校验的最新结果覆盖展示、执行快照和 Route 缓存。相同金额在 30 秒窗口内只做 cached quote；完整寻路失败但 cached quote 有效时保留缓存结果并节流下一次完整尝试。两条路线不做前端经济性比较，快速连续输入的旧金额结果不得覆盖新金额。
- Unified Route 缓存只按 `chainId + protocol/profile/adapter revision + QuoteFacade + Executor + mode + quoteSide + tokenIn + tokenOut` 精确命中，不进行 A→B 到 B→A 的反推，也不跨币对借用路线；金额不属于 Route 身份，当前金额始终通过固定路线重新询价。
- Unified 持久化缓存按链执行 TTL + LRU 维护：Route 最多 48 条并保留 30 天，展示 Rate 最多 96 条并保留 7 天，Simulator 路径税与转账税证据共用的 store 最多 128 条并保留 15 秒。首次访问 Unified 缓存及上述 store 写入后只在 idle 阶段合并清理，避免阻塞报价且不让 legacy 链承担 Unified 维护任务；读取到过期记录时立即删除，内存热层使用相同的按链配额与过期规则。任何清理或 IndexedDB 失败只降级为当前会话内存，不得阻断报价、测税和交易。
- 同一 Route key 的交易报价使用单调 generation、AbortSignal 复核和串行 writer；RPC 返回、缓存删除与写入均执行 latest-wins，迟到请求不得改写或删除新请求的 Route。`quoteCachedExact*` 返回的有效 plan 经完整校验后可更新当前 Route，不因 routeHash 变化追加 best discovery。
- BSC Unified 的轮询刷新必须通过 V7 quote source；禁止复用旧 RouteFi `buildRouteFiAmountRefreshPlan`。本条已通过浏览器实测修复。

### 4.3 报价与价格请求

- Swap 报价、TokenPriceLens 和 Gas Price 继续是互不阻断的独立 RPC 任务。
- 显式 `batch:false`，不改成 Multicall 或 JSON-RPC batch。
- Unified 报价、辅助合约和真实账户模拟统一使用 `domains/unified/core/rpc-client.ts`，拥有独立 client、能力冷却和调用入口；不得 import、读写或复用旧 RouteFi quote/simulation client 的状态。
- TokenPriceLens 返回的可复用 V7 route/plan 可写入同一 Unified、链隔离的 Route 缓存；写入前必须经过同一 Profile、端点和路线校验，且只允许填充空缓存或更新 `price-lens` 来源，不能覆盖 `trade` 来源。交易采用 PriceLens 路线时先按当前金额执行固定路线重询价，成功后再写为 `trade`。

## 5. 辅助合约最终设计与部署

三个辅助合约均位于 `ca/unified/bsc/`，Solidity `0.8.34`、optimizer 200、viaIR、无 metadata CBOR。部署私钥只由 `node --env-file=ca/.env` 注入；任何脚本、日志和提交均不得读取或输出 `.env` 内容。

### 5.1 PoolClassifierV1

职责：批量判断 FourMeme、OpenFour、Flap、Cheese 或普通币，并返回 quote token、状态和 diagnostics。

- 任一关键调用异常、返回未知或检测冲突时回落 `STANDARD`。
- OpenFour 分类必须同时核验代币自身 `tokenPhase()`；阶段 `>= 3` 表示已迁移到外盘，必须返回或在前端收敛为 `STANDARD`。当前已部署 PoolClassifier 只读取 Core 注册状态，因此前端 selection 在同批读取中补充阶段门禁；阶段调用失败同样回落 `STANDARD`，后续重新部署 PoolClassifier 时再把该规则下沉到合约且保留前端防御。
- 仅做分类，不进行交易、不持币、不授权。
- 前端依然以 V7 报价结果作为最终可交易性兜底。

部署：

- 地址：`0x0A42Dad2730072027E416fB744Acec54dDF969Aa`
- 交易：`0xe6d55953d955215bd7453b0eb80d567d41e57fa03270184acf290fa88b71bdaa`
- 区块：`117639055`
- runtime hash：`0x686e2a97f67014b1256fd3f116fe41a91cadb64e6e21ec6671515fa9693fbb68`

### 5.2 TokenPriceLensV1

用途只限 UI 价格展示和高价格影响判断，不用于结算或安全资产定价。

兼容批量入口与当前币对入口：

```text
getTokenPrices(address quoteFacade, PriceRequest[] requests)
getPairTokenPrices(address quoteFacade, PriceRequest[] requests, Route pairRoute)
```

- 每批 1～2 个代币，满足当前页面同时展示两侧价格的需要。
- `quoteFacade` 由前端传入，ABI 未发生不兼容变化时可仅更新 Profile 地址，无需重部署 Lens。
- 优先校验并使用前端 Unified 缓存 route，通过 V2、V3、Infinity、Uniswap V4 或内盘池状态计算 spot。
- 缓存 route 缺失、失效或不满足校验时，合约内部调用 `quoteBestExactInputV7` 寻找 WBNB→Token 路线，并同时返回发现的 plan，供前端按 Profile 身份缓存。
- Pancake V3 `slot0().feeProtocol` 按实际 `uint32` 返回结构解码；当路线池状态无法直接读取 spot 时，先沿已发现的固定路线用 0.01 美元样本重报价，并按 0.1/1 美元逐级扩大，全部失败才保留 10 美元发现样本，降低浅池价格冲击。
- 使用 Chainlink BNB/USD 预言机锚定美元价格；拒绝负值、零值、超时或 round 不完整数据。
- 支持非常用 decimals，以 mantissa + exponent 返回价格，避免直接定点放大溢出或精度丢失。
- OpenFour 流动性快照严格按 Helper 的 8 字段 ABI 解码，并使用末尾真实 `lastPrice`，不得以缩短 tuple 接口读取。
- 每个 request 独立 try/catch；单个失败不影响同批另一个结果。
- 最多 4 个 pool hops；校验 token 连续性、route hash、pool hop、adapter data 大小和池状态。
- 普通币/热门币 A→B 页面报价存在时，`getPairTokenPrices` 只读取当前已验证 Route 的池 spot：先按来源、独立价格路线跳数和报价/spot 偏差选择 USD 锚点，再按 A/B spot 推导另一侧。pair Route 只用于本轮两侧估值一致性，不进入 WBNB→Token 价格缓存，更不改写交易 Route、报价保护或 calldata。
- 当前 Route 不匹配请求两侧、池状态不可读、含不支持协议或任一端不是 `STANDARD` 时，保留原 `getTokenPrices` 独立估值行为。

部署：

- 地址：`0xfF276Fb1452197Bc32c5C7bCe62bd5368cD8C67d`
- 交易：`0x7049cc0b005ea7bec7a14a07ab9a8768b1db62c4a591d673ad7f779b7a438f4f`
- 区块：`118440699`
- runtime hash：`0xaed7cb7275e6a8937ab6ddbdca524ee139206440c3247a3fa806c0687f70ba70`

### 5.3 UnifiedTaxSimulatorV1

职责：合约只执行普通币/子母币 A→B Exact Input 综合路径并计算 V7 未覆盖的额外税率残差；前端处于 Exact Output 时，先把当前同一路线规范化为 Exact Input probe 后再调用本合约。另保留单币转账税方法供后续功能使用。内盘不调用本合约。

路径税流程：

1. BSC 固定样本资金为 `0.001 BNB`。
2. A 为 WBNB 时直接 `deposit()` 包装；A 为其他代币时内部执行 BNB→A V7 报价和交易。
3. Exact Input 直接使用当前 A→B execution plan；Exact Output 则以前端报价的 `requiredAmountIn` 和 execution plan 调用 QuoteFacade `quoteCachedExactInputV7`，只接受 route hash 不变且输出有效的 Exact Input probe。该 probe 失败时本轮 Simulator 结果不可用，不得把 Exact Output plan 伪装成 Exact Input。
4. Simulator 使用上述 Exact Input seed plan 在合约内部再次调用 `quoteCachedExactInputV7`，只要求路线 hash 一致，不复用用户原始 amountIn。
5. 以 Simulator 自身为 payer/recipient 执行 A→B。
6. 对比 `expectedUserAmountOut` 与实际余额增量，计算综合路径未覆盖残差。
7. 整个调用通过自定义 error 回滚并携带结果，链上资金和授权状态不发生变化。

转账税流程：内部获得 A 后，取 10% 样本转给当前连接钱包 recipient，按余额差计算税率，随后同样回滚。该结果本轮 UI 不使用。

安全边界：

- QuoteFacade、Executor、seed plan 和 child hints 均由调用参数传入并进行基本校验。
- 仅 owner 可调用 `rescueNative` 和 `rescueToken`；owner 为部署钱包。
- `rescueNative` 拒绝零地址，并按指定金额提取主币。
- 所有测税使用 `eth_call`，预期以自定义 error 返回结果；不得广播模拟交易。

当前部署：

- 地址：`0x9a0Fa028a708923E08727f50936F6831C823F1C4`
- 部署交易：`0x9bddcbae84b7c5ff11ee702ab21e2c6128628dc7deee37ef4efc3d80e45be80a`
- 区块：`117645757`
- runtime hash：`0x61684abbf65737a1e140adb92500fd3884f5e74d1f32f36e58a9a62298e65144`
- 余额：`0.001 BNB`
- 充值迁移交易：`0x07e836749dcd0cb91bd5f35ba361a3f7537a7a06786a93005124147763685c79`

旧 Simulator `0x549a9a8d8BAbcFf54966206A7DEeE220c5914D3c` 的余额已归零。它因不能正确处理 BNB→WBNB 样本资金而被替换，不再进入任何前端 Profile。

## 6. 前端 UI 与交互

### 6.1 代币选择

- “常用代币”和“热门代币”使用同级 Tab；保留“全部代币”和“自定义”现有职责。
- BSC Unified 单侧门禁：任意一侧至少属于常用代币、热门代币或有效子母币配置；不满足时保留用户新选侧，并将另一侧恢复为链默认主币。其他 EVM 链继续沿用各自既有门禁。
- FIST 从 BSC Unified 常用代币移至热门代币，不影响其他链。
- 20 个热门代币同时进入“热门代币”快捷区和“全部代币”列表，并在余额读取的 token 集合中一并加载；余额读失败显示现有不可用状态，不得永久显示 loading。
- 热门代币头像只通过 `token-asset-manifest.ts` 按 `chainId=56 + address` 映射到 `public/assets/tokens/56/` 下的永久资源；未命中或加载失败才使用默认头像。不得在运行时依赖临时目录。

| # | Symbol | Address | 永久头像 |
| ---: | --- | --- | --- |
| 1 | 1Piece | `0xF263cC32caED261A819713f3Dcc494A96c3e5111` | `/assets/tokens/56/1piece.webp` |
| 2 | FIST | `0xC9882dEF23bc42D53895b8361D0b1EDC7570Bc6A` | `/assets/tokens/56/fist.webp` |
| 3 | SPCXB | `0xbe9D156892E55e7154BcD3cB0FEA677F9D3103E1` | `/assets/tokens/56/spcxb.webp` |
| 4 | SPYB | `0x7138b48df7D98D7e3cc221BfE7192D0a178182D8` | `/assets/tokens/56/spyb.webp` |
| 5 | SKHYB | `0xCA750eF65f295BBECd685Abf54e82CAf297BDB61` | `/assets/tokens/56/skhyb.webp` |
| 6 | XAUt | `0x21cAef8A43163Eea865baeE23b9C2E327696A3bf` | `/assets/tokens/56/xaut.webp` |
| 7 | QQQB | `0x205812CdBed920aFf76C6580abD681a46D11efc7` | `/assets/tokens/56/qqqb.webp` |
| 8 | NVDAB | `0x02Fca66C1D1aFB4E2A7884261eB00F63598a7436` | `/assets/tokens/56/nvdab.webp` |
| 9 | AAPLB | `0x431a3BEE82E2ca41e49895CbECE5bB0F76A89b7A` | `/assets/tokens/56/aaplb.webp` |
| 10 | TSLAB | `0x5b1910eAaD6450E50f816082Aa078C41F10C292f` | `/assets/tokens/56/tslab.webp` |
| 11 | UUSD | `0x61a10E8556BEd032eA176330e7F17D6a12a10000` | `/assets/tokens/56/uusd.png` |
| 12 | MSFTB | `0x80106cb3EAD06659A5ad19DF39D9b4733863B9b0` | `/assets/tokens/56/msftb.webp` |
| 13 | HOODB | `0xA394dCEa3fd3847fD793afBFd163E2e3858B7c65` | `/assets/tokens/56/hoodb.webp` |
| 14 | BABAB | `0x4eF9d3062c7F6ebA4AAE4990c5036598C6eff4ec` | `/assets/tokens/56/babab.webp` |
| 15 | GMEB | `0x46cEeFDa28Dd7207059ed19B0acdc026955bb15C` | `/assets/tokens/56/gmeb.webp` |
| 16 | BTCB | `0x7130d2A12B9BCbFAe4f2634d864A1Ee1Ce3Ead9c` | `/assets/tokens/56/btcb.webp` |
| 17 | DJTB | `0xF2ec508422174Ee564de98187db9359D318AFB6b` | `/assets/tokens/56/djtb.webp` |
| 18 | MSTRB | `0xE87afb3076AeB0f9B14E368DE8145ae6a2826A14` | `/assets/tokens/56/mstrb.webp` |
| 19 | GOOGLB | `0x3F53De71c126BdaBAe20f9cD64848d317f6C3238` | `/assets/tokens/56/googlb.webp` |
| 20 | NFLXB | `0xD6829Ea836b6FA224d099D40E54B31262f874631` | `/assets/tokens/56/nflxb.webp` |

### 6.2 报价、税率与错误

- 普通/子母币不再把 Simulator 残差直接作为外层税率行；外层统一显示“总税率”和展开按钮。总税率无论自动或手动模式都从当前有效账户模拟、Simulator 或第三方证据派生，数值扣除共享 `AUTO_SLIPPAGE_EXTRA_BPS` 市场缓冲；手动模式仅把胶囊显示为中性灰，tooltip 使用实际上币、下币符号组成“`上币符号 → 下币符号 此路径交易所需税率`”。
- 展开框直接复用交易详情项的一行一项布局，不显示“本次路径”“转账测试”“GoPlus 参考”等子标题；先显示实际币符号路径、`代币交易附加税`，再按可用数据展示上币、下币税率胶囊；某币没有任何买/卖/转展示项时不渲染该币行。
- `A → B` 只显示 `UnifiedTaxSimulatorV1` 的 `uncoveredPathTaxBps`，不得替换成 GoPlus 或真实账户动态模拟结果；`代币交易附加税` 继续表示真实账户动态模拟相对基础自动税源新增的动态部分，二者不得合并或重复计算。
- A/B 的“买/卖”只消费各自 GoPlus 结果，“转”只消费各自 `UnifiedTaxSimulatorV1.simulateTransferTax` 结果；买卖转胶囊复用内盘现有 `TaxPill` 视觉，不改变内盘税率数据和展示逻辑。GoPlus 无数据时隐藏对应买/卖胶囊，明确的 `0%` 必须显示；原生币的转账税不适用，因此不挂载该币行。
- 用户编辑接收框进入 Exact Output 时，税率调度身份必须包含 quote side，禁止保留同币对、同路线先前 Exact Input 的旧显示；后台按当前 `requiredAmountIn` 对相同 route 调用 `quoteCachedExactInputV7` 生成 Exact Input probe，再交给 Simulator。probe 或 Simulator 不可用时才显示不可用状态，不得因 Exact Output 本身跳过测税而留下空值或旧值。
- 内盘只显示买/卖官方税率；Flap 的链上 `buyTaxRate` / `sellTaxRate` 是原始方向税，详情按 BSC 官方“总税收”口径对已知方向应用 100 bps 下限，自动滑点和价格影响仍使用原始方向税避免重复计入曲线基础费；Cheese `tokenType` 3、4 均读取官方 `BUY_TAX_BPS` / `SELL_TAX_BPS`，其他无该 ABI 的模板按既有规则处理。
- 用户可见预估数量始终来自 V7 的 expected 值；保护值单独展示。
- V7 税率模拟仅用于自动滑点来源，进行中、超时或失败均不得阻塞点击交易；当前可执行报价有效时直接进入最终 Gas 预估。
- BSC Unified 真实账户动态滑点处理普通币/子母币 Exact Input 与 Exact Output。足额授权后，Exact Input 直接使用当前 `amountIn` 与 V7 plan；Exact Output 使用当前 plan 的 `requiredAmountIn`，先对同一 route 调用 `quoteCachedExactInputV7` 生成 Exact Input 诊断 plan。诊断 `slippageBps` 固定为 8000 BPS，route hash 必须保持不变，再以真实账户、实际 recipient、显式 gas 和 `userMinOut=1` 对该诊断 plan 调用 `swapExactInputV7` 的只读 `eth_call`。设诊断 plan 的 `expectedUserAmountOut=Q`、Executor 返回实际到账 `A`，自动值为 `ceil(max(0,Q-A)×10000/Q)+100 BPS`；`A=0` 或总值超过 80% 才阻断。内盘仍不进入该模拟。
- 诊断 plan 只存在内存，不写 UI、IndexedDB 或 Unified Route 缓存。得到有效滑点后，仅以同一 route 调用 `quoteCachedExactInputV7` 生成最终可执行 plan，不因滑点变化重新执行 best discovery。动态模拟 identity 绑定链/Profile/ABI/Facade/Executor/账户/币对/金额/route/recipient/allowance context+revision，但不绑定周期报价的 request key、`Q` 或 seed slippage；因此同 route 的后台预估数量刷新不会反复重启模拟或形成报价循环。
- V7 报价的 1500ms 活跃刷新、3000ms 软刷新边界和 12000ms 硬过期边界均由 BSC `expectedBlockTimeMs` 派生；其他 EVM 链复用同一链级公式，不写死 BSC 毫秒值。软边界后保留报价并继续后台刷新，运输层失败在硬边界前静默保留当前 executable quote，只有硬过期才阻止旧报价提交。
- BSC 内盘在 Unified runtime 中统一通过 V26 QuoteFacade 与当前 Executor `0x131d9aBF313Ca1239F37649284a005c37BEd41C5` 执行；该 Executor 是默认 spender，仅 FourMeme 卖出 allowance 使用官方 TokenManager。当前产品四类内盘只从支付框进入 Exact Input，对应 `quoteInternalExactInputV7` / cached 方法和 `swapExactInputV7`。Exact Output 方法继续保留在 ABI/适配器中，但接收框只读且不得创建该 quote side。初始化阶段复用旧内盘模块的 venue/capability 描述时，必须原子绑定同一 V26 QuoteFacade、plan、内部 Gas 上限和 Adapter，同时保留 FourMeme 卖出路线的官方 spender；兑换路径中 `protocolType=7` 必须投影为 FourMeme/OpenFour/Flap/Cheese 名称和相应图标。旧内盘聚合报价/执行 runtime 仅保留给未启用 Unified 的 legacy/test 环境，不能在 BSC production 竞争同一报价 lane。
- V7 周期刷新短暂替换 quote 对象时，市价、税率和兑换路径必须保留同一交易上下文的最近有效快照，直到下一份相同上下文的 V7 报价写入；只有链、账户或币对变更才清空，禁止形成“税率变更 → 滑点变更 → 重报价”的循环。
- 相同 quote identity 的预览仍在硬有效期内时，正常后台周期刷新保持静默，不显示“报价确认中”；首次询价、identity 变化或硬过期才显示加载态。价格最右侧进度环持续循环，不得在首个周期结束后停止。
- V7 合约 error、RPC error 和最终 gas estimate error 使用现有错误解析。全 EVM 最终 `eth_estimateGas` 均不执行节点 fallback、替换 calldata 或自动报价/税率重试，也不切换交易协议。`PlanExecutionFailed(bytes4,bytes32)` 必须展示错误名、内部 selector 与 failure hash。后台报价过期刷新成功只清除报价自身的瞬时错误，不得清除交易按钮下方已经展示的提交错误。

## 7. 授权与提交

- BSC Unified allowance key 加入 chain、Profile、owner、token、spender，不能读取旧 spender 快照作为 V7 已授权依据。
- 授权不足时沿用当前项目逻辑：精准/无限授权、必要时 approve(0)、receipt 后刷新，再执行 swap。
- 钱包支持原子调用且满足当前门禁时，允许 `[approve(0)?, approve, swap]` 合并；需要真实账户动态滑点时先完成独立授权，再模拟和 swap。
- 点击交易前仅以最终 `from/to/data/value/gasPrice` 调用一次 `eth_estimateGas`；该规则覆盖 BSC V7、其他 EVM 链、授权与 Swap。失败直接提示，不切换节点、不替换 calldata、不触发报价或税率重试；成功只代表当前区块状态下交易可估算，不广播交易。
- 所有失败均停止当前交易并提示，不切换旧体系。

## 8. 已完成验证

本节记录 R5 升级基线；第 11 节税率折叠明细完成后必须重新执行相关 Unit、E2E、浏览器和构建门禁，旧截图或旧文案断言不能替代新增验收。

### 8.1 辅助合约

- compile bytecode 与部署记录一致。
- candidate、deployed、funded 三类验证均通过两个独立 BSC RPC。
- 部署地址、owner、runtime hash 和 Simulator 精确 `0.001 BNB` 余额已复核。
- owner-only 主币提取已由测试覆盖；非 owner 调用拒绝。
- PoolClassifier 覆盖四类内盘、普通币和 OpenFour 已迁移阶段样例；前端同时覆盖阶段读取成功、已迁移和读取失败的回落行为。
- TokenPriceLens 两币批量、内部寻路、缓存 route、非常用 decimals、V2/V3/Infinity/V4/内盘 spot 与失败隔离均有测试；另以 `0x8756A7214afe56c796653CBC996572319A7E6aEC` 覆盖 Pancake V3→V3→V2 混合路线，验证直接池 spot、报价偏差和可复用路线返回。
- TokenPriceLens 复杂路线内部寻路的 `eth_call` 已在两个 RPC 成功；节点返回的 gas 上限为 `16,777,216`。因此保持每批最多 2 币、优先使用前端缓存 route、仅在缓存缺失或失效时内部寻路，不把 Lens 调用放进用户交易。
- Simulator 覆盖非原生 A 与 WBNB 作为 A 的资金准备路径；`eth_call` 前后合约余额一致。

### 8.2 V7 报价与执行样例

固定区块附近的重复验证结论：

| 交易 | 次数/滑点 | expected 结论 | 报价耗时样本 | Final estimate |
| --- | --- | --- | --- | --- |
| `0.001 BNB→USDT` Exact Input | 3 次 × 0/100/3000 BPS | 同一区块 expected 完全一致，无 30% 暗扣 | 约 573～780ms | 成功，1,671,612 gas |
| `0.001 BNB→动态税样例` Exact Input | 3 次 × 0/100/3000 BPS | expected 不受 slippageBps 影响 | 约 189～851ms | 1% 保护失败；30% 成功，1,085,331 gas |
| `0.001 BNB→Marvin` Exact Input | 3 次 × 0/100/3000 BPS | expected 不受 slippageBps 影响 | 约 436～480ms | 1% 因代币税失败；Simulator 测得 300 BPS 残差 |
| `BNB→USDT` Exact Output | 小额样例 | V15 required/max 字段有效 | 同一 RPC 条件 | 成功，983,327 gas |
| `BNB→子币` Exact Output | 子币 `0xabe8…3a72` / 母币 `0x671E…4444` | V9 兼容通道返回有效 plan | 同一通道 Executor | 成功，2,070,038 gas |
| FourMeme 内盘 Exact Output | fixture `0x36a3…4444` | V9 `quoteInternalExactOutputV7` 返回有效 required/max 与 `protocolType=7` | 当时 V9 Executor | 成功，1,076,241 gas |
| OpenFour 内盘 Exact Output | fixture `0x8ac3…aFff`，含普通前缀段 | 返回有效混合显式路线 | 当时 V9 Executor | 成功，4,361,771 gas |
| Flap 内盘 Exact Output | fixture `0x324D…7777` | 返回有效 required/max 与 `protocolType=7` | 当时 V9 Executor | 成功，1,118,477 gas |
| Cheese 内盘 Exact Output | fixture `0xC1EC…6666` | 返回有效 required/max 与 `protocolType=7` | 当时 V9 Executor | 成功，892,119 gas |

结论：`slippageBps` 改变 `userAmountOutMin`/`maxAmountIn`，不改变 `expectedUserAmountOut`；此前 30% 问题不是 V7 expected 数量扣减。
内盘 Exact Output selector 为 `0x5eb4eebe`。上一版 QuoteFacade 曾由四类样例同时通过报价结构校验与当时
Executor 最终 `eth_estimateGas`；这些记录仅证明合约能力，不再作为开放接收框的产品依据。
2026-08-27 的 r8/r9～r15 双通道验证与 V24 主网估算仅作为历史记录；当前 V26 仍由同一 QuoteFacade 与 Executor 承载普通交易、子母币与四类内盘的合约能力，但前端只对普通交易/子母币开放 Exact Output，四类内盘锁定 Exact Input。旧 V9/V24 QuoteFacade 不再进入生产 Profile、报价缓存、授权或交易构造，也不执行失败回退。V26 ABI 与 V24 完全一致，双公共 RPC 已完成当前 runtime、绑定和普通 Exact Input / Exact Output 只读报价；合约方固定 fork 覆盖子母币、四类内盘与执行，但资料明确未执行 V26 主网交易 canary，真实钱包验收仍需单独记录。

### 8.3 浏览器验收

- BSC 普通币 V7 报价成功。
- 热门代币 Tab 和 20 个热门代币可见；热门代币同时进入“全部代币”列表，所有热门代币使用本地头像。
- `0.001 BNB→Marvin` 页面税率行仅展示 `3%`，动态滑点显示 4%，UI 与链上 Simulator 结果一致。
- BNB→Cheese 样例 `0x7bc86A5121921390549c72953A3391C0cC5d6666` 已在本地浏览器确认进入 `cheese` 模式，并展示官方买 1% / 卖 1%、募集进度和募集数量；不再退化成普通币详情。
- 无钱包只读浏览器对 BNB→USDT 和 GrokBot 内盘各连续采样 8 秒，硬有效报价期间均未出现“报价确认中”；
  GrokBot 兑换路径和官方买 1% / 卖 1% 保持稳定。价格进度环 80/80 次采样均为无限循环动画。
- 连接钱包后对普通币 `1 USDT→Marvin` 连续采样约 15 秒：状态持续为 `previewReady`，无 loading，自动滑点稳定为 4.01%、税率 3%、附加税 0.01%；周期预估数量变化未重启动态模拟。
- 对用户复现样例 `USDT→0xAEf807fa99E1ac35AbEb9974d74BaD93184c7777` 连续采样约 12 秒：始终为 `previewReady`、CTA 为“交易”、无 loading；仅保留按链出块时间派生的静默金额周期报价，不再出现账户模拟引发的紧密刷新循环。
- 内盘、普通币税率展示形态已分别验证。
- 浏览器未点击真实交易确认。

### 8.4 项目回归门禁

- Unit、TypeScript、ESLint、生产构建、静态资源、CSS、存储 schema、首屏运行边界和 E2E 必须全部通过后提交。
- E2E mode 与 production/development 一样启用 BSC Unified，用于覆盖真实生产分流；仅 Vitest 的 `MODE=test` 保留 legacy 夹具语义，且静态边界测试必须证明其他 EVM 链仍加载原 RouteFi Profile/运行时。
- 构建产物不得包含私钥、`.env`、临时资料引用或辅助合约源码验证动作。

## 9. 子母币合约侧发布阻断项

### 子母币 V7 当前上游阻断

2026-08-25 切换 r5 QuoteFacade / Executor 后重新运行 BNB→ZUZU 子母币只读样例，当前
`quoteChildExactInputV7` 直接返回 `CHILD_SPECIAL_OPERATOR_REQUIRED`，因此本轮无法取得 plan，也无法继续
构建最终 Executor `eth_estimateGas`。旧 r3 合约曾出现的 `PlanExecutionFailed` 与 `NO_CHILD_ROUTE` 仅保留为
历史诊断背景，不得继续作为当前 Profile 的验收结论。该阻断发生在 QuoteFacade，和前端滑点、最小接收值、
缓存 Route、授权 Spender 或 Executor 地址无关。

处理规则：

1. 保留当前 V7 子母币前端实现和自动验证样例。
2. 开放子母币报价和交易按钮，点击后照常执行最终 `eth_estimateGas`，将解析后的合约错误直接展示给体验者。
3. 不回退旧子母币 Router 或旧 Handler。
4. 合约方修复后重新运行 BNB→子币的 quote + Executor `eth_estimateGas` 门禁，以及直接子币↔母币双向 quote 门禁。
5. 三组样例至少各有一个方向通过后，才视为通过正式生产验收。

除上述同属 V7 子母币能力的合约侧阻断外，本计划没有其他待确认产品规则；其余工作均已进入实现和自动验收状态。

## 10. 提交与发布清单

1. 三个辅助合约地址、runtime hash、owner 和 Simulator 余额复核通过。
2. BSC Unified Profile 只在 Chain ID 56 启用，其他链运行路径不变。
3. Unified Route/Rate/Simulator stores 与旧表、其他链完全隔离。
4. 普通币 Exact Input/Output 和四类内盘 Exact Input 样例通过；四类内盘接收框保持只读。
5. 子母币上游阻断由合约方修复并通过第 9 节门禁。
6. 普通币/子母币“总税率”折叠明细通过第 11 节全部验收项，内盘和其他 EVM 链展示无回归。
7. 完整 unit、lint、tsc、build、E2E 和 bundle budget 通过。
8. `git diff --check` 通过；staged 文件中不存在 `.env`、私钥、临时资料或无关改动。
9. 只提交本计划相关代码、测试、正式 ABI/地址和部署记录。
10. 发布后观察 RPC 失败率、cached route 清除率、最终 estimate 失败率和不同交易模式占比；异常时只允许人工原子切换完整 BSC Profile。

## 11. 普通币/子母币税率折叠明细执行计划

### 11.1 展示模型与业务语义

新增只读税率明细 view model，组件不得临时拼装或伪造 `HandlerTaxResult`：

```ts
interface UnifiedTaxBreakdownView {
  totalTaxBps?: number;
  pathTaxBps?: number;
  additionalTokenTaxBps?: number;
  tokenIn: UnifiedTokenTaxPillsView;
  tokenOut: UnifiedTokenTaxPillsView;
}

interface UnifiedTokenTaxPillsView {
  buyTaxBps?: number;
  sellTaxBps?: number;
  transferTaxBps?: number;
  transferLoading?: boolean;
}
```

字段来源必须固定：

1. `totalTaxBps`：当前 `EffectiveSlippageResolution` 来源为 `account-simulation` 或 `legacy-auto` 时，计算 `max(0, slippageBps - AUTO_SLIPPAGE_EXTRA_BPS)`；来源为 `manual` 或 `manual-fallback` 时不可用。
2. `pathTaxBps`：只读取当前 quote identity 对应的 `UnifiedTaxSimulatorV1` `uncoveredPathTaxBps`，即现有 `handlerTaxDetails.buyTaxBps/trustedBuyTaxBps` 的 Unified 投影。
3. `additionalTokenTaxBps`：继续复用 `resolveAdditionalTokenTaxBps()`，不得改成 `pathTaxBps`、`dynamicDeductionBps` 或两者相加。
4. A/B 买卖税：直接消费 `useTokenRisk` 已得到的响应式 GoPlus source，并规范化为 buy/sell bps；不得由展示组件二次读取短期原始缓存。本功能不新增 Honeypot 展示，也不因为展开动作重复请求 GoPlus。
5. A/B 转账税：只读取 `UnifiedTaxSimulatorV1.simulateTransferTax`；recipient 使用当前连接钱包。原生币不调用辅助合约，其转账税不适用且整币种行不渲染。

“总税率”是当前税率证据计算出的路径所需税率，不是四行明细之和；自动模式可以按既有优先级消费该证据，手动模式只展示且使用中性灰胶囊。展开框中的数据来自不同检测方式，任何一项均不得反向修改手动滑点、报价、自动滑点优先级、最小接收值、calldata 或提交状态。

### 11.2 辅助合约转账税客户端

1. 在 BSC Unified helper 客户端内补齐 `simulateTransferTax` 只读调用和 `TransferTaxSimulationResult` 自定义错误解码，复用正式 ABI、当前 Profile 的 QuoteFacade、Executor、Simulator、attempt gas limit 和子母币 hints。
2. A、B 为 ERC-20 时最多并行两个独立请求，使用 `Promise.allSettled` 隔离失败；单币失败不能抹除另一个币或已有路径税结果。
3. 只在 BSC Unified 普通币/子母币、钱包已连接且用户首次展开明细后启动；内盘、其他链和原生币不得调用。关闭后重新展开优先复用新鲜 evidence，不重复请求。
4. evidence identity 至少包含 chain、Profile/ABI revision、Simulator、QuoteFacade、Executor、token、recipient、固定样本配置和 child hints revision；不得绑定每 1500ms 更新的 `QuoteResult` 对象或 request key。
5. 使用独立的 in-flight 去重和 latest-wins 门禁。同 identity 请求只执行一次；链、账户或 token pair 改变时忽略迟到结果，不得写回新交易对。
6. 新鲜缓存沿用 Simulator evidence 的短期策略；后台过期重验期间保留同 identity 上一次成功值。失败只把当前单币显示为不可用，不阻塞报价、自动滑点、授权或交易。
7. 所有请求继续使用 `eth_call`，不得广播交易、请求签名或从 `.env`/部署钱包读取任何信息。

### 11.3 UI 结构与复用边界

普通币/子母币交易详情目标结构：

```text
总税率  ⓘ                           8.00%  ⌄

展开框：
  上币符号 → 下币符号                 7.00%
  代币交易附加税                     0.00%
  上币符号              买 1.00%  卖 3.00%  转 0.00%
  下币符号              买 1.00%  卖 3.00%  转 0.00%
```

执行规则：

1. “总税率”复用外层交易详情行；标签右侧复用现有 `Tooltip + HelpCircleIcon`，内容必须使用当前实际币符号组成“`上币符号 → 下币符号 此路径交易所需税率`”。数值右侧新增独立 chevron 按钮，使用 `aria-expanded`、可访问名称和上下旋转状态。
2. 展开框复用现有 `.detail-row` 间距、字体和左右对齐，不增加分组标题；实际币符号路径右侧复用 `Tooltip + HelpCircleIcon`，说明该值是模拟交易取得、仅供参考的路径基础交易税；展开状态只属于当前组件，chain/token pair 变化时自动收起。
3. 将当前 `TaxPill`/`.tax-pill-row` 抽成纯展示复用入口，买、卖、转继续使用内盘现有绿色、红色、橙色视觉；内盘调用方式和 `HandlerTaxResult` 适配保持不变。
4. 上币/下币行左侧显示各自实际币符号；右侧按“买、卖、转”顺序显示胶囊。GoPlus 缺失的买/卖胶囊不挂载，GoPlus 明确返回 `0` 时显示 `0%`；转账请求中显示现有行内 loading，失败显示 `-`。原生币的转账税不适用时不显示“不适用”占位并整币种行不渲染；其他币没有任何可挂载的买/卖/转胶囊时同样整行不渲染。
5. 路径与`代币交易附加税`两行容器保持稳定；上币/下币行只在存在买/卖/转展示项时挂载。相同 identity 刷新时只替换已挂载行的值。百分比最多两位小数并使用稳定数字宽度，避免刷新抖动。
6. 默认收起；收起状态不启动转账税请求。展开、收起和辅助数据加载不得改变 `quoteCriticalWindowActive`、报价轮询任务、Simulator 路径税 effect 或动态滑点 identity。

### 11.4 实施顺序

1. 先为总税率派生、来源门禁和 A/B 税率 view model 编写纯函数单元测试，再实现模型。
2. 为 `simulateTransferTax` ABI 编码、自定义错误解码、原生币跳过、单币失败隔离、in-flight 去重和 stale response 门禁编写测试，再实现客户端和缓存。
3. 抽取纯展示 TaxPill 复用入口，确保内盘快照和现有买卖税断言不变。
4. 在 `QuoteDetails` 接入“总税率”外层行、tooltip、chevron 和四行展开框；移除普通币/子母币旧的独立“税率”“代币交易附加税”外层行，内盘原结构不变。
5. 将现有 GoPlus tokenIn/tokenOut 结果、Simulator 路径 evidence、真实账户动态附加税和转账税 evidence 投影到 view model，不建立第二套自动滑点状态机。
6. 完成 Unit、E2E、浏览器、类型、lint、构建和包体积门禁；全部通过后再提交。

### 11.5 测试与验收门禁

必须覆盖：

- 总税率在 `account-simulation`、Simulator `legacy-auto`、第三方 `legacy-auto` 三类证据下分别正确扣除 `AUTO_SLIPPAGE_EXTRA_BPS`；关闭自动滑点后仍显示相同证据值并使用中性灰胶囊，没有有效证据时显示 `--`。
- 实际“上币符号 → 下币符号”路径行只显示 Simulator 路径残差；“代币交易附加税”继续使用当前差值公式，两项为 `0%` 时均正常显示。
- tooltip 使用当前上币、下币实际符号，后缀逐字等于“此路径交易所需税率”；chevron 的展开状态、键盘操作和无障碍属性正确。
- 上币、下币行使用实际币符号；某币没有任何买/卖/转展示项时该币行不存在。
- A/B 买卖转胶囊复用内盘颜色和尺寸；GoPlus 缺失、部分缺失、明确 `0%`、转账加载、转账失败均符合规则；原生币转账不适用时整币种行不存在。
- 首次展开最多触发 A/B 两个转账税请求；同 identity 重复展开、1500ms 周期数量刷新和相同 Route 的 quote 对象替换不重复触发。
- 切换 chain、账户或交易对后迟到结果不会覆盖新界面；后台重验不移除四行容器，不产生税率或报价抖动。
- 普通币 Exact Input/Output、子母币 Exact Input/Output 的 mock 场景覆盖折叠明细；子母币合约侧已知失败仍按第 9 节展示原错误，不被税率请求覆盖。
- FourMeme、OpenFour、Flap、Cheese 继续只显示原有官方内盘税率，不出现“总税率”展开框，不新增 Simulator 调用。
- Base、Ethereum、Arbitrum 等未迁移链不加载 BSC transfer-tax 客户端，不改变旧 RouteFi 税率 UI、缓存或请求次数。
- `pnpm` Unit、E2E、TypeScript、ESLint、生产构建、bundle budget 和 `git diff --check` 全部通过。

### 11.6 实施与验收结果（2026-08-24）

1. 已新增独立税率 view model、共享 `TaxPill` 展示组件，以及普通币/子母币专用的“总税率”折叠明细；路径、tooltip 与币种行使用当前实际上币/下币符号，没有任何买/卖/转展示项或转账税不适用的原生币行不渲染；内盘继续使用原有官方税率结构，其他 EVM 链继续使用旧运行时结构。
2. 已补齐 `UnifiedTaxSimulatorV1.simulateTransferTax` ABI、BSC Unified 客户端、in-flight 去重和独立 evidence key。首次展开最多并行探测 A/B 两币；缓存 identity 不绑定周期报价对象，过期重验期间保留旧值，并使用 latest-wins 防止跨账户、跨交易对回写。
3. GoPlus 买卖税直接复用现有风险监测的响应式 GoPlus source，不在 `QuoteDetails` 二次读取原始缓存，也不因展开重复请求；转账税只在 BSC Unified、已连接钱包、普通币/子母币并首次展开后通过 `eth_call` 加载，原生币不发请求。
4. 已覆盖普通币和子母币 Exact Input/Output、内盘排除、其他链排除、GoPlus 缺失/零值、转账税失败隔离、最多两个请求、同 identity 复用、过期静默重验和迟到结果丢弃。
5. 自动门禁全部通过：307 个 Unit 文件、2297 个 Unit 用例、58 个 Chromium E2E 用例、ESLint、TypeScript、生产构建、静态资源/CSS/storage/RPC/首屏边界检查和 `git diff --check` 均通过。
6. 包体积门禁通过：EVM Swap core gzip 25,587 B（24.99 KiB，阈值 25 KiB），首屏 CSS gzip 11.43 KiB（阈值 11.5 KiB）；转账税客户端保持动态加载，不进入首屏静态依赖。
