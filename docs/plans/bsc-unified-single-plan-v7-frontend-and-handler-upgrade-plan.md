# BSC Unified Single Plan V7 升级执行与验收基线

更新时间：2026-08-24
计划版本：`BSC_SINGLE_PLAN_V7_20260824_R5`
当前状态：前端、三个辅助合约、部署与本地验证均已完成。BSC Unified 已使用独立的链级 Profile、`unified` 交易模式、`unified-v7` 报价身份、Route/Rate 缓存、提交入口和 pending 跟踪命名空间；旧 RouteFi 运行时仅服务尚未迁移的其他 EVM 链及测试兼容夹具。内盘详情、静默周期刷新与 Cheese 新税率模板已补齐。子母币交易入口保持开放，但合约侧仍有报价/执行兼容性阻断，详见第 9 节。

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
| 内盘 Exact Output | 禁止；接收输入框不可编辑 |
| 预估接收数量 | Exact Input 使用 `plan.expectedUserAmountOut`，不使用带滑点保护的 `userAmountOutMin` 充当预估值 |
| 最小接收数量 | 使用 `plan.userAmountOutMin`；UI-only 偏移不得进入保护值或 calldata |
| Exact Output | 展示 request 目标到账；预估支付 `requiredAmountIn`；授权、原生 value 和保护使用 `maxAmountIn` |
| UI 预估偏移 | 保留当前非常用币被动输入框千分之八上浮，仅影响 UI |
| 子母币额外 1% | 删除，不迁移到 V7 |
| FST_SWAP | `executionPlan.mainRoute` 命中时，实际报价/执行滑点下限为 1000 BPS；不回写 UI |
| Spender | BSC Unified 所有普通币、子母币和内盘的新授权均使用当前 V7 Executor；交易 target 同样始终为当前 V7 Executor |
| 历史 Spender | 继续展示且只用于撤销旧授权，不用于新授权或交易 |
| 动态滑点 | 普通币和子母币优先级：足额授权后才执行 Unified 专用真实账户动态模拟 > Simulator 残差 > 第三方 > 手动滑点；ERC-20 未授权或授权不足时跳过账户模拟，直接采用后续来源；内盘始终不进入该模拟 |
| 自动滑点状态 | 检测期间保持 `xxx%（自动）`，滑点行不显示加载动画；只有自动来源全部失败后才显示 `xxx%（自动失败）`，其中“（自动失败）”标红，并回退已保存的手动滑点且不阻塞交易 |
| 附加税明细 | `代币交易附加税` 仅在真实账户模拟实际执行时显示行内加载；ERC-20 授权不足时固定显示 `--`，同一交易对后台重测时保留上次有效值，禁止移除整行造成布局抖动 |
| 内盘税率 | 保留买/卖两项官方税率；不展示转账税，不调用 Simulator |
| 普通/子母币税率 | 只展示 V7 未覆盖的额外残差百分比，不再重复展示 `A→B` 文案 |
| 常用/热门代币 | 使用按代币简称自适应宽度的紧凑胶囊并随容器自然换行，不写死四等分；头像固定 `28×28px`，胶囊高度、间距与 `12px` 字号以头像尺寸协调；保持独立 Tab、热门清单和现有选择规则 |
| 最终预执行 | 所有 EVM 链点击交易只对最终 calldata 执行一次 `eth_estimateGas`；不新增同 calldata 的额外 `eth_call`。授权或 Swap 的预估失败后均不切换公共 RPC、不替换 calldata、不刷新报价、不等待税率并重试，直接解析并展示该次失败 |
| 授权不足 | 沿用当前项目精准/无限授权、必要时 `approve(0)`、EIP-7702/钱包原子调用能力与 receipt 后续流程 |
| 失败处理 | 不执行任何交易回退，直接展示解析后的失败原因 |

## 3. V7 生产 Profile

| 角色 | 地址 |
| --- | --- |
| QuoteFacade | `0xA662F14536FAA0Ae87BBAD9e3697c8E74E055825` |
| Executor / 默认 Spender | `0x19F94f5636e308278fAf9CD4dB92D2030C2C16cf` |
| WBNB | `0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c` |
| 子母币 Router | `0xc0e6EEF914d7BB0D4e6F72bc64ed69383fDb06E4` |
| 内盘 Adapter | `0x720C2f2bB38844081B08DCFBCE70DBB3DC777323` |
| 历史 Spender | `0xf1Ab4B7AD1580e6A4E6ae25d20bBA2b294186755`、`0xbe28D06699150C25Ed2d40A4d4bA8db00824BDC4` |
| FourMeme TokenManager2 | `0x5c952063c7fc8610FFDB798152D69F0B9550762b` |

Profile 身份同时包含：`chainId`、协议版本、Profile revision、ABI adapter revision、QuoteFacade、Executor 和 runtime hash。地址或 ABI 变更必须切换完整 Profile，不能把新旧 plan、calldata、allowance 或缓存混用。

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
| 7 | INTERNAL_MARKET | 仅内盘显式路线 Exact Input |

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
- 保留现有 100ms 金额触发、30 秒 best 重发现、cached route 高频刷新、latest-wins 和 Seed 优先级。用户改动金额后会静默触发新金额报价：30 秒窗口内使用当前缓存路线重算预估数量，达到窗口边界后按当前金额并行执行缓存路线固定询价与完整 best discovery；两者均有效时，Exact Input 只采用 `expectedUserAmountOut` 更高者，Exact Output 只采用 `requiredAmountIn` 更低者，相同则保留缓存路线。缓存路线失效才直接切换新发现路线，不允许 V7 较差的 `best` 无条件覆盖仍可执行的优质路线；不会因每次按键都重新枚举路径。
- Unified Route 缓存只按 `chainId + protocol/profile/adapter revision + QuoteFacade + Executor + mode + quoteSide + tokenIn + tokenOut` 精确命中，不进行 A→B 到 B→A 的反推，也不跨币对借用路线；金额不属于 Route 身份，当前金额始终通过固定路线重新询价。
- BSC Unified 的轮询刷新必须通过 V7 quote source；禁止复用旧 RouteFi `buildRouteFiAmountRefreshPlan`。本条已通过浏览器实测修复。

### 4.3 报价与价格请求

- Swap 报价、TokenPriceLens 和 Gas Price 继续是互不阻断的独立 RPC 任务。
- 显式 `batch:false`，不改成 Multicall 或 JSON-RPC batch。
- Unified 报价、辅助合约和真实账户模拟统一使用 `domains/unified/core/rpc-client.ts`，拥有独立 client、能力冷却和调用入口；不得 import、读写或复用旧 RouteFi quote/simulation client 的状态。
- TokenPriceLens 返回的可复用 V7 route/plan 可写入同一 Unified、链隔离的 Route 缓存；写入前必须经过同一 Profile 和路线校验。

## 5. 辅助合约最终设计与部署

三个辅助合约均位于 `ca/unified/bsc/`，Solidity `0.8.34`、optimizer 200、viaIR、无 metadata CBOR。部署私钥只由 `node --env-file=ca/.env` 注入；任何脚本、日志和提交均不得读取或输出 `.env` 内容。

### 5.1 PoolClassifierV1

职责：批量判断 FourMeme、OpenFour、Flap、Cheese 或普通币，并返回 quote token、状态和 diagnostics。

- 任一关键调用异常、返回未知或检测冲突时回落 `STANDARD`。
- 仅做分类，不进行交易、不持币、不授权。
- 前端依然以 V7 报价结果作为最终可交易性兜底。

部署：

- 地址：`0x0A42Dad2730072027E416fB744Acec54dDF969Aa`
- 交易：`0xe6d55953d955215bd7453b0eb80d567d41e57fa03270184acf290fa88b71bdaa`
- 区块：`117639055`
- runtime hash：`0x686e2a97f67014b1256fd3f116fe41a91cadb64e6e21ec6671515fa9693fbb68`

### 5.2 TokenPriceLensV1

用途只限 UI 价格展示和高价格影响判断，不用于结算或安全资产定价。

唯一批量入口：

```text
getTokenPrices(address quoteFacade, PriceRequest[] requests)
```

- 每批 1～2 个代币，满足当前页面同时展示两侧价格的需要。
- `quoteFacade` 由前端传入，ABI 未发生不兼容变化时可仅更新 Profile 地址，无需重部署 Lens。
- 优先校验并使用前端 Unified 缓存 route，通过 V2、V3、Infinity、Uniswap V4 或内盘池状态计算 spot。
- 缓存 route 缺失、失效或不满足校验时，合约内部调用 `quoteBestExactInputV7` 寻找 WBNB→Token 路线，并同时返回发现的 plan，供前端按 Profile 身份缓存。
- 使用 Chainlink BNB/USD 预言机锚定美元价格；拒绝负值、零值、超时或 round 不完整数据。
- 支持非常用 decimals，以 mantissa + exponent 返回价格，避免直接定点放大溢出或精度丢失。
- 每个 request 独立 try/catch；单个失败不影响同批另一个结果。
- 最多 4 个 pool hops；校验 token 连续性、route hash、pool hop、adapter data 大小和池状态。

部署：

- 地址：`0xcdEc12779B698983a20E3E2022e0DEa7c840772D`
- 交易：`0x2c5fcffee72fac7295cb42409506d5e8feb6e1400c62a1b206deba89387b7fd1`
- 区块：`117639060`
- runtime hash：`0xb11b19b0f23086596907dcea5f2d33404e90fc5b0457ac41a19bedcbaf7a4972`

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
- BSC Unified 单侧门禁：任意一侧至少属于常用代币、热门代币或子母币配置。
- FIST 从 BSC Unified 常用代币移至热门代币，不影响其他链。
- 16 个热门代币同时进入“热门代币”快捷区和“全部代币”列表，并在余额读取的 token 集合中一并加载；余额读失败显示现有不可用状态，不得永久显示 loading。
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

### 6.2 报价、税率与错误

- 普通/子母币税率行只显示残差百分比，不重复显示 `TokenIn→TokenOut`。
- 用户编辑接收框进入 Exact Output 时，税率调度身份必须包含 quote side，禁止保留同币对、同路线先前 Exact Input 的旧显示；后台按当前 `requiredAmountIn` 对相同 route 调用 `quoteCachedExactInputV7` 生成 Exact Input probe，再交给 Simulator。probe 或 Simulator 不可用时才显示不可用状态，不得因 Exact Output 本身跳过测税而留下空值或旧值。
- 内盘只显示买/卖官方税率；Cheese `tokenType` 3、4 均读取官方 `BUY_TAX_BPS` / `SELL_TAX_BPS`，其他无该 ABI 的模板按既有规则处理。
- 用户可见预估数量始终来自 V7 的 expected 值；保护值单独展示。
- V7 税率模拟仅用于自动滑点来源，进行中、超时或失败均不得阻塞点击交易；当前可执行报价有效时直接进入最终 Gas 预估。
- BSC Unified 真实账户动态滑点只处理普通币/子母币 Exact Input。它在足额授权后用当前 V7 plan 调用 `quoteCachedExactInputV7`，把诊断 `slippageBps` 固定为 8000 BPS，要求返回 route hash 不变，再以真实账户、实际 recipient、显式 gas 和 `userMinOut=1` 对该诊断 plan 调用 `swapExactInputV7` 的只读 `eth_call`。设诊断 plan 的 `expectedUserAmountOut=Q`、Executor 返回实际到账 `A`，自动值为 `ceil(max(0,Q-A)×10000/Q)+100 BPS`；`A=0` 或总值超过 80% 才阻断。
- 诊断 plan 只存在内存，不写 UI、IndexedDB 或 Unified Route 缓存。得到有效滑点后，仅以同一 route 调用 `quoteCachedExactInputV7` 生成最终可执行 plan，不因滑点变化重新执行 best discovery。动态模拟 identity 绑定链/Profile/ABI/Facade/Executor/账户/币对/金额/route/recipient/allowance context+revision，但不绑定周期报价的 request key、`Q` 或 seed slippage；因此同 route 的后台预估数量刷新不会反复重启模拟或形成报价循环。
- V7 报价的 1500ms 活跃刷新、3000ms 软刷新边界和 12000ms 硬过期边界均由 BSC `expectedBlockTimeMs` 派生；其他 EVM 链复用同一链级公式，不写死 BSC 毫秒值。软边界后保留报价并继续后台刷新，运输层失败在硬边界前静默保留当前 executable quote，只有硬过期才阻止旧报价提交。
- BSC 内盘在 Unified runtime 中只经 `quoteInternalExactInputV7` 首次报价、`quoteCachedInternalExactInputV7` 固定路线刷新和 `swapExactInputV7` 执行；初始化阶段复用旧内盘模块的 venue/capability 描述时，必须先把 QuoteFacade、Executor、Spender 和 Adapter 重新绑定当前 V7 Profile。旧内盘聚合报价/执行 runtime 仅保留给未启用 Unified 的 legacy/test 环境，不能在 BSC production 竞争同一报价 lane。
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

### 8.1 辅助合约

- compile bytecode 与部署记录一致。
- candidate、deployed、funded 三类验证均通过两个独立 BSC RPC。
- 部署地址、owner、runtime hash 和 Simulator 精确 `0.001 BNB` 余额已复核。
- owner-only 主币提取已由测试覆盖；非 owner 调用拒绝。
- PoolClassifier 覆盖四类内盘和普通币样例。
- TokenPriceLens 两币批量、内部寻路、缓存 route、非常用 decimals、V2/V3/Infinity/V4/内盘 spot 与失败隔离均有测试。
- TokenPriceLens 复杂路线内部寻路的 `eth_call` 已在两个 RPC 成功；节点返回的 gas 上限为 `16,777,216`。因此保持每批最多 2 币、优先使用前端缓存 route、仅在缓存缺失或失效时内部寻路，不把 Lens 调用放进用户交易。
- Simulator 覆盖非原生 A 与 WBNB 作为 A 的资金准备路径；`eth_call` 前后合约余额一致。

### 8.2 V7 报价与执行样例

固定区块附近的重复验证结论：

| 交易 | 次数/滑点 | expected 结论 | 报价耗时样本 | Final estimate |
| --- | --- | --- | --- | --- |
| `0.001 BNB→USDT` Exact Input | 3 次 × 0/100/3000 BPS | 同一区块 expected 完全一致，无 30% 暗扣 | 多轮约 235～562ms | 成功，多轮约 0.78M～1.26M gas |
| `0.001 BNB→动态税样例` Exact Input | 3 次 × 0/100/3000 BPS | expected 不受 slippageBps 影响 | 多轮约 185～626ms | 1% 保护失败；30% 成功，约 1.07M～1.09M gas |
| `0.001 BNB→Marvin` Exact Input | 3 次 × 0/100/3000 BPS | expected 不受 slippageBps 影响 | 多轮约 189～672ms | 1% 因代币税失败；Simulator 测得 300 BPS 残差 |
| `BNB→USDT` Exact Output | 小额样例 | required/max 字段有效 | 同一 RPC 条件 | 成功，多轮约 0.95M～1.59M gas |

结论：`slippageBps` 改变 `userAmountOutMin`/`maxAmountIn`，不改变 `expectedUserAmountOut`；此前 30% 问题不是 V7 expected 数量扣减。

QQQB `0x205812CdBed920aFf76C6580abD681a46D11efc7` → `0xd9D3dAd2EfeD7eE99F1363FAC549f5E476F19A5a`
的固定区块探针确认：前端缓存没有反推或跨币对复用；较小金额时 V7 返回 QQQB→USDT→目标币，
`1000 QQQB` 时 V7 fresh best 返回 QQQB→WBNB→USDT→目标币，且原二段缓存路线在该金额已不可执行，
因此该三段路线属于合约真实寻路结果。另有金额区间同时出现“缓存二段仍有效、fresh best 三段产出更低”，
现已由同金额竞争选择保留产出更高的缓存路线。

### 8.3 浏览器验收

- BSC 普通币 V7 报价成功。
- 热门代币 Tab 和 16 个热门代币可见；热门代币同时进入“全部代币”列表，FIST 使用本地头像。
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

### 子母币 V7 Executor 上游失败

当前生产子母币样例在新版 Executor 上复核仍表现为：

- `quoteChildExactInputV7` 报价成功；
- 使用返回 plan 调用 V7 Executor 最终 `eth_estimateGas` 失败；
- 外层错误为 `PlanExecutionFailed`；
- 内层为 `Error(string)`；2026-08-24 在区块 `117739581` 复核 BNB→酷马样例得到 failure hash
  `0xa058e8a5bbffc4f5e3d78094e16fae5f40fddca8aba96c98e508f2049847faee`；
- 将滑点提高到 30% 或把 user min output 降为 1 仍相同，因此不是前端滑点或最小接收值造成。

另一个直接子母币样例：子币 `0xabe8f9D58a1A84a11b7E8B2c61f08458586b3a72` 与母币
`0x671ECbCb89EE3F85E2199294E723D309d98C4444` 双向交易。前端修复后发送的 hint 已保留配置母币，
`BAD_CHILD_HINT` 不再出现；在固定区块 `117767792` 使用前端实际 child hints 对多档数量复测，两个方向
均由当前 QuoteFacade 返回 `NO_CHILD_ROUTE`。同一 Router 的 `getAmountsOut` 可读取到双向直接池流动性，
因此该剩余问题是 V7 QuoteFacade 未把合法直接子母池组装为可执行 plan，不是前端地址、母币提示、方向、
Token List 或缓存造成。

处理规则：

1. 保留当前 V7 子母币前端实现和自动验证样例。
2. 开放子母币报价和交易按钮，点击后照常执行最终 `eth_estimateGas`，将解析后的合约错误直接展示给体验者。
3. 不回退旧子母币 Router 或旧 Handler。
4. 合约方修复后重新运行 BNB→子币的 quote + Executor `eth_estimateGas` 门禁，以及直接子币↔母币双向 quote 门禁。
5. 三组样例至少各有一个方向通过后，才视为通过正式生产验收。

除上述同属 V7 子母币能力的合约侧阻断外，本计划没有其他待确认产品规则；其余工作均已进入实现和自动验收状态。

## 10. 提交与发布清单

1. 三个辅助合约地址、runtime hash、owner 和 Simulator 余额复核通过。
2. BSC V7 Profile 只在 Chain ID 56 启用，其他链运行路径不变。
3. Unified Route/Rate/Simulator stores 与旧表、其他链完全隔离。
4. 普通币 Exact Input/Output 和四类内盘样例通过。
5. 子母币上游阻断由合约方修复并通过第 9 节门禁。
6. 完整 unit、lint、tsc、build、E2E 和 bundle budget 通过。
7. `git diff --check` 通过；staged 文件中不存在 `.env`、私钥、临时资料或无关改动。
8. 只提交本计划相关代码、测试、正式 ABI/地址和部署记录。
9. 发布后观察 RPC 失败率、cached route 清除率、最终 estimate 失败率和不同交易模式占比；异常时只允许人工原子切换完整 BSC Profile。
