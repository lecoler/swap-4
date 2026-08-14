# BSC 内盘聚合询价与交易前端接入开发计划

更新时间：2026-08-15

状态：开发阶段一至五已在分支 `feat/bsc-internal-market-aggregator` 完成，BSC Profile 已启用；配置、
最小 ABI、四平台 intent/Route、固定 Route 报价、独立缓存与后台 seed、官方受限回退、本地滑点保护、
allowance/FinalQuote/提交、授权管理、详情、单元测试、mock E2E 和双 RPC 只读 smoke 均已接入。
2026-08-15 的 15 组只读矩阵在共同区块 `115917468` 全部通过且写入数为 0；
`pnpm run check:full` 的 292 个测试文件、2113 项测试和 55 项 Chromium E2E 全部通过。Control Chrome
已完成桌面/移动布局和 USDT → Cheesepad 选币保持复核，但当次会话的 BSC 公共节点不可用，未把浏览器
实时询价记为通过。真实 approve、签名、广播、receipt 和生产发布均未执行；不得把本分支表述为已上线。

首版范围：在 BSC Mainnet（Chain ID `56`）只接入“四个官方内盘的 Exact Input 聚合买入”，
支持当前 BSC 常用代币和目标内盘链上实际募集币作为支付币。现有 FourMeme、OpenFour、Flap、
Cheese 官方直连卖出保持不变；Exact Output 只保留各平台当前已经支持的官方路径，Flap、Cheese
继续明确不支持，任何平台都不得进入聚合 Exact Output。

关联资料：

- [`../project-rules.md`](../project-rules.md)
- [`../project-status.md`](../project-status.md)
- [`../frontend-reuse-guide.md`](../frontend-reuse-guide.md)
- [`../references/bsc-internal-market-aggregator/README.md`](../references/bsc-internal-market-aggregator/README.md)
- [`../references/bsc-internal-market-aggregator/quote-engine-v1.abi.json`](../references/bsc-internal-market-aggregator/quote-engine-v1.abi.json)
- [`../references/bsc-internal-market-aggregator/swap-executor-v1.abi.json`](../references/bsc-internal-market-aggregator/swap-executor-v1.abi.json)

## 0. 结论与领域边界

本功能是一个独立的 **BSC 内盘聚合询价与交易模块**，不是当前项目 RouteFi 功能的一部分。
交接 ABI、函数名和原始说明中存在 `RouteFiOnchain`、`route`、`protocolType` 等历史命名，
这些只代表合约的 ABI 形状和内部路线编码，不改变本项目的业务归属。

实施时必须遵守以下边界：

1. 不替换、不修改当前 BSC RouteFi QuoteEngine、SwapExecutor、Profile、缓存或提交逻辑。
2. 不把聚合器注册为新的 RouteFi venue，也不让普通 RouteFi quote source 发现内盘。
3. 不新增新的顶层 `SwapMode`；继续使用 `fourmeme`、`openfour`、`flap`、`cheese` 识别目标平台。
4. 在现有内盘 mode 内增加独立的 `bsc-internal-aggregator-v1` 执行提供方。
5. 现有官方内盘合约继续负责代币归属、实际募集币、迁移状态、暂停状态、税率和详情识别。
6. 聚合合约只负责首版买入方向的路线询价和交易执行。
7. 聚合 Profile 已在本实现分支启用，交易合约已以独立“内盘聚合交易”角色加入授权管理；QuoteEngine
   与 Adapter 仍不得加入。
8. 合约是否开源、源码验证和合约安全审计不属于本计划的前端发布门禁。

当前规则与新需求存在一处明确冲突：现有规则要求内盘中选择其他常用币时归一化为 BNB 或
实际募集币；新功能要求保留用户选择的常用币并直接完成聚合买入。实施时只对“BSC、买入、
Exact Input、聚合 Profile 在初始化时已启用且输入币受支持”的组合增加例外。Profile 未启用、
已关闭后重新初始化、卖出或 Exact Output 继续执行现有归一化规则；已经按启用状态保留的 common
token 遇到临时无路线/RPC 不可用时只显示当前币对无可用路线，不得在同一会话中静默改币。
稳定验收后再把该例外写入长期规则。

`w.swapCache.v2` 已以非破坏升级从 schema v1 升到 v2，保留 `routefi`、`v2-child` 并新增独立
`bsc-internal-aggregator` store；数据库升级、blocked/versionchange 内存降级和既有 record 保留已有
自动化覆盖。长期规则已经同步更新，三个 store 仍各自维护 schema、revision、writer queue 与配额。

## 1. 首版目标与非目标

### 1.1 首版目标

1. 支持 BSC 当前四种内盘：FourMeme、OpenFour、Flap、Cheese。
2. 支持当前 BSC common token：BNB、WBNB、ETH、USDT、USDC、USD1、FIST。
3. 支持每个内盘链上解析出的实际募集币，即使该币不在 common token 列表中。
4. 输入的 Route 边界与实际募集币规范化后的结算边界相等时构造单内盘 leg。
5. 输入为其他常用币时构造“常用币到实际募集币的普通兑换 legs + 内盘 leg”。
6. 只使用 Exact Input，用户固定支付数量，最终交易使用完整固定路线。
7. 原生 BNB 支付不授权；ERC-20 支付统一授权给聚合交易合约。
8. 继续复用现有内盘详情、税率、自动滑点、余额、allowance、Gas、CTA 和 receipt 状态机。
9. 聚合询价失败不得污染现有报价、切换到其他平台或进入普通 RouteFi。
10. 保留官方直连交易作为现有能力和受限回退路径，确保功能关闭后能完整恢复当前行为。
11. Route 采用独立缓存和 stale-while-revalidate：优先用已验证固定 Route 快速询价，后台静默发现并
    刷新更合适的 Route；不缓存最终成交金额或交易 calldata。
12. 合约返回的 `amountOutMin` 是合约内部固定 10% 容差，不作为前端用户保护；预览和提交统一复用
    项目现有 `computeExactInputAmountOutMin()` 按本地有效滑点计算。

### 1.2 首版非目标

- 不接入聚合卖出；卖出继续走当前官方内盘合约。
- 不支持聚合 Exact Output，也不调用任何 `quoteRouteExactOutput` 或 `swapExactOutput*`。
- 不调用 `swapBestExactInput`；交易必须复用前端已经询价确认的固定 Route。
- 不支持两个内盘代币之间的聚合交易。
- 不开放内盘自定义 recipient；首版 recipient 固定为当前连接账户。
- 不引入后端报价、签名、Relayer、服务端数据库或新依赖；只扩展项目现有浏览器 IndexedDB。
- 不改造官方内盘合约、Handler 或链上聚合合约。
- 不把 common token 地址复制成第二份静态名单。
- 不复用或写入现有 RouteFi cache/store/key；聚合 Route 使用独立缓存命名空间和 schema。
- 不在本计划阶段发送授权、交易、部署或其他链上写入。

## 2. 合约与 ABI 事实

用户明确提供并已按 BSC Mainnet（Chain ID `56`）校验 checksum 和非空 runtime code 的入口合约：

| 角色 | 地址 | 前端用途 |
| --- | --- | --- |
| 内盘聚合询价合约 | `0xD50E39f91DBEB9C0b017DB359F3497A23E841BE2` | 路线发现、固定路线询价、Route hash |
| 内盘聚合交易合约 | `0xfAD2FA47f00398223e47c8c3c3b9737bAea34C8F` | 提交固定路线交易；普通 ERC-20 approval spender |

另有一个 Route 编码依赖需要单独说明：

| 角色 | 地址 | 来源与采用依据 |
| --- | --- | --- |
| 内盘 Adapter | `0x720C2f2bB38844081B08DCFBCE70DBB3DC777323` | **不是用户提供地址**；最初来自已清理临时资料的候选值，现已通过五个用户样本、四个平台、双 RPC 的固定 Route 询价及 Executor 只读模拟验证 |

该验证只证明当前 QuoteEngine/Executor 接受并使用此 Adapter，不扩展解释其所有权、源码来源或
“官方”身份。旧临时资料中的其他内部组件地址没有用户确认，也未进入本轮验证，不作为前端配置。

前端首版只需要以下 ABI：

```text
QuoteEngine
├─ hashRoute(route) -> bytes32
├─ quoteBestExactInput(params, slippageBps) -> QuoteResult
└─ quoteRouteExactInput(params, route, slippageBps) -> QuoteResult

SwapExecutor
├─ feeBps() -> uint16                         # 只读诊断，可选
├─ feeRecipient() -> address                  # 只读诊断，可选
└─ swapExactInputWithRoute(
     params,
     route,
     userMinOut,
     recipient,
     deadline
   ) -> amountOut
```

`quoteDiagnosticsExactInput` 只允许进入开发诊断脚本，不进入正常用户报价链路。Exact Output 和
`swapBest*` 方法不加入首版生产 ABI，避免误用和增加动态 chunk。

`QuoteResult.amountOutMin` 仍需按 ABI 解码，但用户已确认它是聚合合约内部固定 10% 容差；当前五个
样本的固定路线只读结果均精确等于 `floor(amountOut * 9000 / 10000)`。该字段不是用户在 UI 选择的滑点保护，生产
逻辑不得校验、展示、缓存或提交它，统一使用第 9.2 节的本地 helper 结果。

稳定参考目录中的原始 JSON 只作为交接查询、最小 ABI 提取和 selector 测试输入。生产代码应提取
最小 `as const` ABI，并采用与功能一致的文件名，例如
`bsc-internal-aggregator-quote-abi.ts`，不能从 `docs/` 运行时导入 JSON。

### 2.1 已完成的主网只读可行性基线

2026-08-14 使用用户提供的五个真实代币做了 RPC 读取、固定路线询价和 Executor `eth_call`；没有读取
钱包、签名、授权、广播或持久化链上状态。完整记录见
[`../references/bsc-internal-market-aggregator/README.md`](../references/bsc-internal-market-aggregator/README.md#9-2026-08-14-bsc-主网只读验证)。

| 平台/样本 | 用户提供地址 | 当时官方 runtime 读取到的募集边界 | 已通过的 common-token 路线 |
| --- | --- | --- | --- |
| FourMeme 样本一 | `0x21eE0d0262C1255F23D3138aA7Dec6551948fFFF` | NVDAB | BNB → 普通段 → NVDAB → 内盘代币 |
| Cheese | `0xC1ECb71022d432f2DAdF40851784769491df6666` | Native BNB / Route 内 WBNB | USDT → 普通段 → WBNB → 内盘代币 |
| FourMeme 样本二 | `0xaa9a88884b7C743DBe8BD6337d230bd89aCF4444` | USDT | BNB → 普通段 → USDT → 内盘代币 |
| Flap | `0x324DCF77801ACe7a3449417946398F0D33a97777` | Native BNB / Route 内 WBNB | USDT → 普通段 → WBNB → 内盘代币 |
| OpenFour | `0x8ac3cb3497731272dfbd5ca7b7f8cfde8eeaffff` | NVDAB | BNB → 普通段 → NVDAB → 内盘代币 |

固定区块 `115908078` 上，两个 BNB Chain 公共 RPC 对五条完整 Route 返回逐字节一致结果：均
`ok = true`、`amountOut > 0`，最后一段均为对应 venue 的 `protocolType = 7` 和本节 Adapter。两个节点
最新状态上的五组 Native BNB `swapExactInputWithRoute` 只读模拟也全部成功，并接受项目本地 1% 滑点
生成的 99% `userMinOut`。

该基线解除方案层面的询价和只读执行可行性阻塞，但不是前端实现、ERC-20 授权、proof-required
OpenFour 或真实交易验收。样本募集币只是当时链上状态，生产代码仍必须通过现有官方 runtime 动态读取。

实现后的 `pnpm run validate:bsc:internal-aggregator` 已在 2026-08-15 扩展为 15 组矩阵，并在两个兼容
BSC RPC 的共同区块 `115917468`、哈希
`0xd8de1ef7af3d8ae9649d021aad84f32f527c3726868b9e2512cdce9baa8b1431` 上全部通过：七个 common token
分别买入 Cheese、USDT 分别买入四个平台、五个样本分别使用实际募集币直买。两个节点的完整返回一致，
写方法计数为 0。历史区块 `115908078` 已被当前公共端点裁剪为 `missing trie node`，脚本仅在双端点都
明确缺失历史状态时记录 `recent-common-fallback` 并退到共同最新区块；完整证据和限制见稳定参考资料。

## 3. 平台映射与路线常量

四个平台共用 `protocolType = 7` 和同一个内盘 Adapter，但使用不同 `venueKey`：

| 内盘 | `venueKey` | `adapterData` |
| --- | --- | --- |
| FourMeme | `0x1194109d37095eec9216da62c7ee832726559c50d371c709efddaba80a1cb0a8` | `0x` |
| OpenFour | `0x73400a1b8d142e50760f0154ae7cf6d3738ba0e0f7449d6f1a1e520d19c36b5b` | `abi.encode(uint256 options, bytes proof)` |
| Flap | `0x201cecf05815d0e6dddbb4ce6128a3b982527e622bf5b026a7e1a5db3ec5e71a` | `0x` |
| Cheese | `0x631cbfeb5774c37aa168cdcdbc162bff73e1e58d79286f9b669f7802316afa77` | `0x` |

内盘 leg 固定满足：

```ts
{
  protocolType: 7,
  venueKey,
  adapter: INTERNAL_MARKET_ADAPTER,
  tokenIn: normalizedSettlementToken,
  tokenOut: mainToken,
  pool: mainToken,
  fee: 0,
  adapterData,
  poolHops: 1,
}
```

其中 `pool` 是内盘主代币地址，不是 DEX pair。Native BNB 只在 UI、钱包 `value` 和资产身份中
保持 Native；进入 Route 边界时使用当前 BSC Profile 的 canonical WBNB。

OpenFour 首版继续复用现有 `options/proof` 语义。只有现有 OpenFour runtime 明确不需要
anti-sniper proof 时才编码 `abi.encode(0, bytes(""))`；需要 proof 但当前前端拿不到合法 proof
时必须返回不可执行，不允许发送空 proof 碰运气。

## 4. 当前项目结构与主要缺口

### 4.1 可直接复用的现有能力

| 能力 | 当前入口 | 复用方式 |
| --- | --- | --- |
| 内盘平台识别 | `features/swap/orchestration/local-selection.ts` | 保留四种 `SwapMode` 和优先级 |
| 实际募集币解析 | `domains/quotes/internal/**`、四个平台 init mode | 继续作为链上事实源 |
| 内盘状态与税率 | 四个平台 quote model/mode | 只复用详情，不把官方金额当聚合金额 |
| common token | `domains/tokens/common-tokens.ts` | 动态派生支持输入，不复制地址 |
| Native/Wrapped | `domains/tokens/wrapped-native.ts` | 统一 Route 边界与 `value` |
| Quote 调度 | `swap-refresh-runtime.ts`、共享 scheduler | 保留 latest-wins、可见性和暂停规则 |
| 提交前重报价 | `swap-submit-runtime.ts` | 保留内盘 sourceId 与 mode 一致门禁 |
| allowance | `swap-allowance-snapshot.ts`、`swap-approval-mode.ts` | 使用聚合 Executor 作为 spender |
| calldata | `approval-transaction.ts`、`FinalQuote` | 复用精准/无限授权和 batch 计划 |
| Gas 与提交 | `swap-standard-submit-runtime.ts` | 复用钱包预估、20% buffer 与 receipt |
| 交易详情 | `QuoteDetails`、`RoutePath` 公共 view model | 只复用展示，不复用 RouteFi 业务逻辑 |
| 授权管理 | `approval-spender-registry.ts` | 功能启用时新增独立聚合角色 |

### 4.2 必须修改的缺口

1. 当前内盘初始化会把其他 common token 自动替换成 BNB 或实际募集币，无法保留用户输入。
2. 当前四个平台 quote source 只认识官方直连报价，没有聚合执行提供方。
3. 当前 `InternalQuoteIntent` 只能描述 `raised-direct/native-direct/native-bridge`。
4. 当前 init allowance 读取固定指向官方平台 spender，聚合买入需要改为新 Executor。
5. 当前 `buildInternalFinalQuote()` 只能构造官方平台 calldata。
6. 当前内盘 Route 详情没有普通 DEX legs + 内盘 leg 的独立投影。
7. 当前错误处理不能区分聚合 `reason`、Route 边界错误和 Executor 错误。
8. 当前授权管理只包含官方内盘 spender；聚合器启用后需要单独显示，不能伪装成官方合约。

## 5. 产品与交互规格

### 5.1 支持判断

聚合买入必须同时满足：

```text
chainId == 56
AND aggregator profile enabled
AND active mode in [fourmeme, openfour, flap, cheese]
AND direction == buy
AND quote side == exactIn
AND output token == detected internal main token
AND input token is current BSC common token OR actual raised token
AND internal token is active / unpaused / not migrated
AND OpenFour proof requirement is satisfiable
```

任一条件不满足时不得尝试聚合。卖出继续使用官方直连；Exact Output 仅在当前平台本就支持时进入
既有官方路径，Flap、Cheese 返回现有“不支持 Exact Output”状态，且都不得发起聚合 RPC。

### 5.2 选币行为

- 用户选择 BNB、WBNB、ETH、USDT、USDC、USD1、FIST 买入内盘代币时保留原选择。
- 用户选择链上实际募集币时保留该募集币，不要求它进入全局 common token。
- 用户选择其他非常用代币时沿用当前 pair policy，退出聚合买入候选，不开放任意代币路由。
- 切换为卖出时立即失效聚合 intent、Route、allowance 和 executable snapshot。
- 切换到接收侧主动编辑时，若当前是 common-token 聚合买入，显示“内盘聚合买入仅支持固定支付数量”，
  不静默改币、不调用 Exact Output。
- Profile 在初始化前未启用，或关闭后触发新一轮初始化时，不进入聚合选币例外，继续执行当前
  BNB/实际募集币归一化规则。
- Profile 已启用且 common token 已按聚合条件保留后，临时无路线、RPC 故障或后台刷新失败不得静默
  替换资产；当前请求保留可见币对并显示无可用路线或最近一次仍新鲜的报价。

### 5.3 报价与详情

- 页面仍显示具体平台名称，例如 Cheese 或 FourMeme。
- 报价来源可显示“内盘聚合”，不得显示 RouteFi。
- Route 详情展示实际边界，例如 `USDT → WBNB → Cheese Token`。
- 聚合合约返回的 `amountOut` 是唯一金额事实；官方直连报价不得覆盖聚合金额。
- 平台进度、募集总额、买卖税和自动滑点继续来自现有平台能力。
- 聚合费用使用返回的 `feeAmount/feeToken` 展示为“聚合交易费”。
- 平台曲线费仍包含在平台报价中，不与聚合费用合并成一项。
- 不应用现有 RouteFi UI-only 0.8% 展示偏移，也不在前端写死每笔必收 0.8%。

### 5.4 回退行为

| 场景 | 行为 |
| --- | --- |
| 输入为实际募集币或现有官方 Native 路线，聚合暂时不可用 | 可回退当前官方直连报价，保持同一可见币对 |
| 输入为其他 common token，聚合无路线 | 显示无可用路线，不切币、不进入 RouteFi |
| Profile 在初始化前未启用，或关闭后重新初始化 | 不进入聚合选币例外，沿用当前 BNB/实际募集币归一化 |
| 卖出 | 始终使用当前官方直连 |
| Exact Output | 聚合器一律不处理；只保留平台现有官方能力，Flap/Cheese 明确不支持 |
| OpenFour 需要 proof 但 proof 不可用 | fail closed，不使用空 proof |
| 内盘已迁移 | 退出内盘模式，沿用当前公开池处理规则 |

回退只能处理明确分类的 `unsupported/no-route/temporarily-unavailable`。Route 身份错误、边界错误、
参数错误或确定性合约 revert 不允许静默回退，以免掩盖前端构造缺陷。

## 6. 架构方案

### 6.1 不新增顶层 SwapMode

`SwapMode` 继续保持：

```text
fourmeme | openfour | flap | cheese | native-wrap | evm-v2-child | routefi
```

聚合器是四种内盘 mode 的执行提供方，不是第五个内盘平台。这样可以保留：

- 当前 Handler pool kind 与平台检测；
- 平台专属详情、图标、税率和迁移规则；
- `quoteResult.sourceId === activeSwapMode` 的提交前重报价门禁；
- 当前内盘 UI、CTA、拒签恢复和 receipt 流程；
- 卖出继续走官方合约。

### 6.2 新增执行提供方判别

聚合 raw quote 使用明确判别字段：

```ts
interface BscInternalAggregatorRawQuote {
  executionProvider: 'bsc-internal-aggregator-v1';
  kind: 'fourmeme' | 'openfour' | 'flap' | 'cheese';
  match: InternalPoolMatch;
  selectedInputToken: Address;
  nativeIn: boolean;
  quoteParamTokenIn: Address;
  routeInputToken: Address;
  mainToken: Address;
  actualRaisedToken: Address;
  settlementRouteToken: Address;
  params: BscInternalAggregatorQuoteParams;
  route: BscInternalAggregatorRoute;
  quote: BscInternalAggregatorQuoteResult;
  effectiveSlippageBps: number;
  previewAmountOutMin: bigint;
  quoteEngine: Address;
  swapExecutor: Address;
  approvalSpender: Address;
  configVersion: string;
  routeCacheIdentity: string;
  executableIdentity: string;
  quotedAt: number;
}
```

现有官方 raw quote 不必一次性重构。`buildInternalFinalQuote()` 首先判断
`executionProvider`：聚合 raw quote 动态加载独立 final quote builder；其余继续走现有官方逻辑。

### 6.3 目录规划

```text
src/ecosystems/evm/config/profiles/bsc/
└─ internal-market-aggregator.ts

src/ecosystems/evm/domains/quotes/internal/aggregator/
├─ bsc-internal-aggregator-quote-abi.ts
├─ bsc-internal-aggregator-executor-abi.ts
├─ bsc-internal-aggregator-types.ts
├─ bsc-internal-aggregator-config.ts
├─ bsc-internal-aggregator-intent.ts
├─ bsc-internal-aggregator-route.ts
├─ bsc-internal-aggregator-client.ts
├─ bsc-internal-aggregator-quote.ts
├─ bsc-internal-aggregator-final-quote.ts
├─ bsc-internal-aggregator-details.ts
└─ bsc-internal-aggregator-errors.ts

src/ecosystems/evm/features/swap/quote/
└─ bsc-internal-aggregator-route-cache.ts

src/ecosystems/evm/features/swap/page/
└─ bsc-internal-aggregator-route-refresh-runtime.ts
```

文件可在实施时按实际依赖合并，但必须保持聚合合约 ABI、Route builder、quote client 和 final quote
不进入 `domains/routefi/onchain/**`。项目历史上的通用 `Token`、`QuoteResult`、`FinalQuote` 类型当前仍位于
`domains/routefi/types.ts`，首版允许 type-only 复用，不为本功能做无关类型搬迁。Route 纯校验留在
domain；IndexedDB、single-flight 和页面调度留在 feature/runtime 层，避免给纯领域模块引入浏览器副作用。

### 6.4 链级 Profile

增加可按需加载的 BSC 聚合 Profile：

```ts
interface EvmInternalMarketAggregatorProfile<TChainId extends number = number> {
  chainId: TChainId;
  enabled: boolean;
  abiVersion: 'bsc-internal-market-v1';
  configVersion: string;
  contracts: {
    quoteEngine: Address;
    swapExecutor: Address;
    approvalSpender: Address;
    internalMarketAdapter: Address;
  };
  protocolType: 7;
  venues: Record<InternalPoolKind, {
    venueKey: Hex;
    adapterDataMode: 'empty' | 'openfour-options-proof';
  }>;
}
```

- Profile 只在 BSC internal mode 初始化或报价时动态加载。
- 其他链没有 loader，能力明确为关闭。
- `approvalSpender` 首版必须与 `swapExecutor` 相同，但保留独立字段并在测试中断言，避免未来
  交易 target 与 spender 分离时错误复用。
- common token 只调用 `isCommonToken()` / `getCommonTokens()` 判断，不写入 Profile。
- deadline 不进入聚合 Profile，统一读取 `EVM_SWAP_TRANSACTION_POLICY.defaultDeadlineSeconds`，避免
  与项目级 EVM 交易策略形成第二份配置。
- 支持开关先以 `enabled: false` 合入，再在只读联调通过的启用提交中切为 `true`。

## 7. 聚合 Intent 与身份

新增聚合买入 intent，不复用现有只描述官方直连的 `InternalQuoteIntent`：

```ts
interface BscInternalAggregatorIntent {
  provider: 'bsc-internal-aggregator-v1';
  chainId: 56;
  kind: InternalPoolKind;
  direction: 'buy';
  quoteSide: 'exactIn';
  selectedInputTokenAddress: Address;
  nativeIn: boolean;
  quoteParamTokenInAddress: Address;
  routeInputTokenAddress: Address;
  mainTokenAddress: Address;
  actualRaisedTokenAddress: Address;
  settlementRouteTokenAddress: Address;
  venueKey: Hex;
  adapterAddress: Address;
  adapterDataHash: Hex;
  quoteEngineAddress: Address;
  swapExecutorAddress: Address;
  capabilityRevision: string;
  configVersion: string;
}
```

必须拆分两类身份，避免 UI 滑点变化错误触发 Route 重发现：

1. **Route cache identity**：描述 Route 的结构上下文，不包含 `amountIn` 和 `slippageBps`；详见 9.5。
2. **Executable quote identity**：描述当前可展示、可提交的金额与保护参数，至少包含：

```text
chainId
+ account（存在时）
+ platform kind
+ selected input / nativeIn
+ QuoteParams input / Route input
+ main token
+ actual raised token
+ settlement Route token
+ amountIn
+ slippageBps
+ venueKey
+ adapter
+ adapterData hash / proof revision
+ QuoteEngine
+ SwapExecutor
+ platform capability revision
+ config version
+ routeHash（路线生成后）
```

币种、金额、方向、账户、链、平台能力、合约地址、滑点或 Route hash 任一变化都必须让旧 executable
quote、allowance decision、FinalQuote 和 calldata 失效；但只改变滑点时保留当前 Route，并基于最新
`amountOut` 立即重算本地 `amountOutMin`，不重新执行 `quoteBestExactInput()`。Native BNB 与 WBNB
即使 Route 内部边界相同，也必须通过 `nativeIn` 或原始输入地址保持不同执行身份。

## 8. 路线构造

### 8.1 总流程

```text
现有内盘检测与初始化
        │
        ▼
取得 platform / main token / actual raised token
        │
        ▼
派生三种地址语义：QuoteParams / Route 边界 / 资产身份
        │
        ▼
判断 routeInputToken 是否等于 settlementRouteToken
        │
        ├─ 相等 ─────────────────────► 构造单个内盘 leg
        │
        └─ 不相等且输入为 BSC common token
                    │
                    ▼
        quoteBestExactInput(route input → settlement route token)
                    │
                    ▼
        校验普通 legs 并追加内盘 leg
                    │
                    ▼
             hashRoute(full route)
                    │
                    ▼
      quoteRouteExactInput(full fixed route)
                    │
                    ▼
        QuoteResult + preview + executable snapshot
```

只读实测已排除“让 `quoteBestExactInput(common token → main token)` 自动发现完整内盘路线”的方案：
BNB、WBNB、USDT 直接询价到五个样本主代币时返回 `ok = false`、`reason = NO_ROUTE` 和空 Route。
因此图中的 `quoteBestExactInput` 终点必须是官方 runtime 读取并规范化后的
`settlementRouteToken`，内盘 leg 必须由前端显式追加。

实现时不能用一个 `normalizedInput` 同时表示三个含义，必须显式派生：

```ts
const nativeIn = isNativeAsset(selectedInput);
const quoteParamTokenIn = nativeIn ? ZERO_ADDRESS : selectedInput.address;
const routeInputToken = nativeIn ? canonicalWrappedNative : selectedInput.address;
const settlementRouteToken = isZeroAddress(actualRaisedToken)
  ? canonicalWrappedNative
  : actualRaisedToken;
```

- `selectedInput` / `nativeIn`：决定 UI 资产身份、`value` 和 allowance；
- `quoteParamTokenIn`：进入完整 QuoteParams，Native BNB 必须传零地址；
- `routeInputToken`：进入 Route 第一段，Native BNB 必须使用 canonical WBNB；
- `actualRaisedToken`：保留官方内盘返回的链上原始募集币语义，可能是零地址；
- `settlementRouteToken`：进入普通路线末端和内盘 leg 起点，零地址募集币映射为 canonical WBNB。

### 8.2 直接募集币路线

只有 `routeInputToken === settlementRouteToken` 时才是直接募集币路线：

1. 构造一个内盘 leg。
2. `poolHopCount` 按 leg 的 `poolHops` 求和，当前为 `1`。
3. 以零 `routeHash` 构造 hash 输入，通过合约 `hashRoute()` 取得最终 hash。
4. 使用完整 hash 后的 Route 调用 `quoteRouteExactInput()`。

BNB 与 WBNB 的资产身份不同，但仅当 `settlementRouteToken` 是 canonical WBNB 时都可以形成
单内盘 leg：

- BNB：Route token 使用 WBNB，交易携带 `value = amountIn`；
- WBNB：Route token 使用 WBNB，交易不携带 value，需要 ERC-20 allowance。

如果目标内盘的实际募集币是 USDT 等 ERC-20，BNB/WBNB 都不属于直接路线，必须先经过普通
兑换 legs 到该 ERC-20，再追加内盘 leg。不能因为输入是 BNB/WBNB 就跳过募集币边界。

### 8.3 common token 聚合路线

当输入是 common token 且 `routeInputToken !== settlementRouteToken` 时：

1. 按 8.1 分别生成 `quoteParamTokenIn`、`routeInputToken` 和 `settlementRouteToken`。
2. 使用 `{ tokenIn: quoteParamTokenIn, tokenOut: settlementRouteToken, amountIn, amountOut: 0n,
   feeMode: 0 }` 调用 `quoteBestExactInput(route input → settlement route token)` 发现前半段普通路线；
   Native BNB 的发现请求仍以零地址表达外部输入，返回 Route 的第一段必须是 WBNB。
   不得把 `tokenOut` 换成内盘主代币；当前五样本实测该调用会返回 `NO_ROUTE`，不能作为降级分支。
3. 只消费返回的 Route；发现阶段和完整报价返回的合约 `amountOutMin` 都不作为用户保护。
4. 校验发现 Route：
   - `ok == true`；
   - legs 非空；
   - 第一段 `tokenIn` 等于 `routeInputToken`；
   - 最后一段 `tokenOut` 等于 `settlementRouteToken`；
   - 不包含 `protocolType = 7`；
   - 每段地址、`poolHops`、`adapterData` 和数量范围合法；
   - Route 中不存在主代币或第二个内盘边界。
5. 追加当前平台的内盘 leg。
6. `poolHopCount = sum(legs.poolHops)`，使用 bigint/number 边界检查后写入 `uint8`。
7. 调用 `hashRoute()` 生成完整 Route hash。
8. 使用原始用户 `amountIn` 对完整固定 Route 调用 `quoteRouteExactInput()`。
9. 最终只消费完整 Route 的 `amountOut/feeAmount/feeToken/reason`；合约 `amountOutMin` 解码后忽略。

首版选择调用链上 `hashRoute()`，不猜测或复制缺失的本地 hash 实现。后续如果要减少一次 RPC，
必须先获得准确 hash 规则，并用四平台真实 Route 做“本地 hash == 链上 hash”逐项测试后再替换。

### 8.4 Route 最终校验

完整 Route 进入 UI 或 FinalQuote 前必须再次断言：

- QuoteParams 的 `tokenIn` 与 `quoteParamTokenIn` 一致，Route 第一个 token 与 `routeInputToken` 一致；
- 最后一个 token 是当前 main token；
- 相邻 leg 的 `tokenOut == next.tokenIn`；
- 恰好存在一个 `protocolType = 7`，并且位于最后一段；
- 内盘 leg 的 venue、adapter、pool、main token 和 `settlementRouteToken` 与 intent 完全一致；
- `routeHash` 等于本次 `hashRoute()` 返回值；
- `quote.ok == true` 且 `quote.route.routeHash` 与请求 Route 一致；
- `quote.amountIn` 与本次 Exact Input 金额一致；
- `amountOut > 0`；合约 `amountOutMin` 无论为固定 90%、零或大于 `amountOut` 都不参与有效性判断；
- `feeToken` 为零地址或 Route 上合法的输入/结算资产；
- 不接受超过 ABI `uint8/uint16/uint24` 边界的值。

任何断言失败都按前端配置或 ABI 不一致处理，不尝试其他交易入口。若只有单个 RPC 返回无 revert data
的通用 `execution reverted`，先归类为节点兼容性候选错误；只读 smoke 应在同一固定区块使用第二个
兼容 RPC 交叉复核，产品请求仍遵守有限重试与失败隔离，不能无限切换节点。

## 9. 报价运行时

### 9.1 Quote source 接线

四个平台的 lazy quote source 保持原 `sourceId`。每个 source 在官方直连报价前调用共享 helper：

```ts
const aggregated = await tryQuoteBscInternalAggregator({
  kind,
  context,
  requestKey,
  match,
  actualRaisedToken,
  platformDetails,
});
if (aggregated) return aggregated;
```

helper 只在聚合 intent 完整且满足 eligibility 时返回结果；其他情况返回 `undefined`，让 source
继续当前官方逻辑。四个平台不得各复制一份 Route 构造、Executor 地址或错误解析。

### 9.2 请求参数

Exact Input 请求固定为：

```ts
{
  tokenIn: nativeIn ? ZERO_ADDRESS : selectedInput.address,
  tokenOut: mainToken,
  amountIn,
  amountOut: 0n,
  feeMode: 0, // 聚合合约的 FROM_INPUT 数值；使用独立 enum，不导入 RouteFi FeeMode
}
```

Native BNB 的 QuoteParams `tokenIn` 必须是零地址，而 Route 第一段 `tokenIn` 必须是 canonical
WBNB；ERC-20（包括 WBNB）两处都使用该 ERC-20 地址。不得把 Route 规范化地址回填给 Native
QuoteParams，否则会与随交易发送的 `msg.value` 冲突。

`slippageBps` 使用当前 UI 已解析的有效滑点。税率仍由现有内盘自动滑点管线计算，不能在聚合
client 中再次叠加。ABI 要求的 `slippageBps` 仍传给合约以保持调用兼容，但合约返回的
`amountOutMin` 是内部固定 10% 容差，必须完全忽略，不能进入 preview、cache、有效性判断或
`userMinOut`。

前端统一复用现有中性 helper：

```ts
const amountOutMin = computeExactInputAmountOutMin(
  quote.amountOut,
  effectiveSlippageBps,
);
// floor(amountOut * (10_000 - effectiveSlippageBps) / 10_000)
```

必须直接导入 `domains/quotes/exact-input-min-receive.ts`，不能在聚合模块复制公式。自动/手动滑点
最终都先汇入现有 `effectiveSlippageBps`；聚合模块只计算一次，不额外叠加合约内部 10%。
`amountOut > 0`、`effectiveSlippageBps` 为 `0..9999` 的安全整数且计算结果大于零，继续由该 helper
统一校验；失败按无效本地保护参数处理，不回退到合约原始值。

### 9.3 平台详情合并

聚合询价只替换金额与交易路线，不替换当前平台事实：

- FourMeme：模板、迁移状态、募集币、买卖税；
- OpenFour：token 状态、quote asset、Vault、proof 能力；
- Flap：状态、版本、募集币、进度和方向税率；
- Cheese：PoolManager runtime、fund manager、token type、进度和可选税率。

实施时应把“平台详情读取”与“官方金额报价”解耦。聚合路径只运行必要的详情 items，避免为了
显示进度再次执行一笔不会用于交易的官方金额报价。与路线发现无依赖的详情读取可以并行，
最后在当前 request identity 下合并为同一个 `QuoteResult.internalDetails`。

OpenFour 的 `estimateBuyByBudget()` 必须使用进入末尾内盘 leg 的募集币数量，而不是 common token
的原始 `amountIn`。cache miss 使用普通段发现结果；cache hit 只可按最近一次发现的输入/募集币基线
比例投影该诊断数量，并由后台 seed 更新基线。该数量仅用于恢复 OpenFour 费用率/自动滑点详情，不能
替代当前金额的完整固定 Route 报价，也不能进入 calldata。

### 9.4 调度与 latest-wins

- `use-swap-refresh-effect.ts` 继续作为唯一的 Swap 报价调度入口，只使用现有
  `globalRefreshScheduler` 的 `swap-refresh:*` 注册，不新增第二个 React effect、scheduler task、
  `setInterval` 或领域层 timer。
- `swap-refresh-runtime.ts` 的现有 `refreshInternalAggregate()` 按 provider 动态加载聚合 refresh helper；
  前台 cache Route 重报价和低优先级 Route seed 都从这条 lane 发起，不另建页面状态机。
- 每个阶段开始和结束都检查 `AbortSignal` 与 request identity。
- 旧 RPC 无法真正取消时，只丢弃迟到结果，不允许覆盖新金额、新币种或新账户。
- 页面隐藏、提交阶段、切链和切 mode 继续沿用现有暂停规则。
- 相同请求进行中只允许一条聚合 promise；新请求只保留最新 queued identity。
- 用户报价与后台 Route 发现分成 `user` / `seed` 优先级；用户请求可 supersede 尚未开始的 seed，
  seed 不得阻塞用户请求。
- 首次用户报价已经经过现有输入 debounce。cache hit 成功应用报价后，由同一次 runtime 登记 seed；
  聚合 helper 只维护每个 context 的 pending/debounce/cooldown 时间戳和 user/seed single-flight，连续
  identity 变化合并为最后一次，不能再创建一个 100ms 定时器。未到可运行条件的 seed 留给下一次
  现有 `swap-refresh` tick 或用户触发的同 lane refresh。
- 报价 freshness 沿用当前内盘刷新节奏，不用 transaction deadline 充当 freshness。

### 9.5 独立 Route 缓存

可以参考 RouteFi 已有“内存 + IndexedDB、单飞、latest-wins、后台发现”的实现方式，但只复用
中性的数据库 helper 和调度思想，不能复用 RouteFi 的 entry 类型、cache key、对象仓库、品牌或
业务函数。持久化约定固定为：

```text
database: w.swapCache.v2
database version: 2
object store: bsc-internal-aggregator
record id: routes
aggregator entry schema version: 1
```

`swap-cache-database.ts` 必须继续作为唯一数据库 opener，把版本从 `1` 升到 `2`；升级只补建
`bsc-internal-aggregator` store，不删除、重写或搬迁现有 `routefi/routes`、`v2-child/routes`。聚合
cache 不得自行竞争 `indexedDB.open()` 或 schema 升级。

共享数据库连接成功后继续执行一次 BigInt structured-clone probe；聚合 `routes` 单记录的 mutation
必须携带单调 revision，并通过单 writer promise queue 串行提交，较旧 revision 不能覆盖较新内存状态。
多标签页收到 `versionchange` 时关闭旧连接；`blocked`、open、probe、transaction 或持久化失败时降级为
当前会话内存，不阻塞有效询价，不调用 `deleteDatabase()`，也不清空/重建现有 store。失败后只在后续
安全 hydration 或新页面会话重试，不能在报价热路径循环 reopen。

Route cache key 至少包含：

```text
schema version
+ chainId(56)
+ platform kind
+ selected input identity / nativeIn
+ quoteParamTokenIn
+ routeInputToken
+ main token
+ actual raised token
+ settlementRouteToken
+ venueKey / adapter / adapterDataHash
+ QuoteEngine / SwapExecutor
+ protocol type / fee mode / exactIn
+ platform capability revision
+ aggregator config version
+ OpenFour proof revision or account（仅 proof 与账户绑定时）
```

key **不包含** `amountIn`、`slippageBps`、recipient、allowance、deadline 或 `routeHash`。金额可能影响
最优 Route，因此 cache hit 只能提供候选固定 Route，仍必须用当前金额执行
`quoteRouteExactInput()`；滑点只影响本地 `amountOutMin`，不应触发 Route 失效或重发现。

每条 entry 只保存：entry schema version、已完成最终校验的完整 Route（含 hash）、基线
`amountIn/amountOut/settlementAmountIn`、上下文、`updatedAt/lastUsedAt` 和刷新退避状态。其中
`settlementAmountIn` 只用于 cache hit 时恢复 OpenFour 平台费用率详情。禁止保存或复用最终
`amountOutMin`、最终报价、recipient、账户 allowance、calldata、deadline 或可提交交易。首版最多
保留 64 条，30 天未使用即清理；无效 schema/config/Route/BigInt 的清理只能修改聚合 store 的
`routes` 记录，不得触碰其他 store。IndexedDB 不可用时自动降级为当前会话内存缓存。OpenFour proof
若是一次性、短时或不可证明可复用，则对应 Route 只能使用内存缓存或直接禁用缓存，不得把 proof
Route 持久化。

读取缓存后仍需执行 8.4 的 Route/context/hash 边界校验。以下情况删除 entry 并重新发现：schema、
Profile/config/capability、合约地址、venue/adapter、proof revision、main token、募集币或 Route 边界变化，
以及固定 Route 出现确定性无效/revert。timeout、限流或临时 RPC 故障不删除已验证 Route。

### 9.6 stale-while-revalidate 与静默刷新

报价链路按以下顺序执行：

1. **cache hit**：校验缓存 Route，立即用当前 `amountIn` 做一次固定 Route 报价，按本地滑点计算
   `amountOutMin` 并恢复可交互 UI；不能直接展示基线金额。OpenFour 可按基线比例投影进入内盘 leg
   的募集币数量，仅用于调用官方 helper 恢复费用率详情。
2. **cache miss（直接路线）**：构造单内盘 leg、链上 hash、固定 Route 报价并写入独立 cache；直接
   Route 是确定性的，无需周期性 `quoteBestExactInput()`。
3. **cache miss（common-token 路线）**：发现普通段、追加内盘 leg、hash、完整固定 Route 报价并缓存。
4. **后台刷新**：common-token cache hit 展示成功后，在同一次 `refreshInternalAggregate()` runtime 中
   登记低优先级 seed；复用已经完成的输入 debounce，不新增 timer。seed 仅在页面可见、当前币对/金额
   仍有效且未提交时运行，同一 context 最多每 30 秒发现一次。
5. seed 执行 `quoteBestExactInput()`，随后完成普通段校验、追加内盘 leg、`hashRoute()` 和当前金额的
   `quoteRouteExactInput()`。只有所有步骤成功且 request identity 仍为最新时，才原子替换 cache 和
   当前 raw quote；替换过程中不切回 loading、不闪烁 CTA。
6. seed 失败时保留当前仍在 freshness 内的固定 Route 报价，不向用户弹出后台错误；没有可用报价或
   当前报价过期时，才按正常错误链路展示失败。

同一个 context 的用户报价和 seed 都必须 single-flight；新用户请求优先并 supersede 旧 seed。
`bsc-internal-aggregator-route-refresh-runtime.ts` 只能作为 `swap-refresh-runtime.ts` 调用的无 UI helper，
不得注册自己的 effect 或 scheduler。cache 更新不能修改已经 claim 的提交 raw quote；进入提交前重报价
后冻结当次 Route snapshot，直到该次提交完成或退出，后台发现的新 Route 只供下一次 snapshot 使用，
避免构造 calldata 期间换路。

## 10. FinalQuote、授权与交易

### 10.1 FinalQuote 构造

新增 `buildBscInternalAggregatorFinalQuote()`，并由 `buildInternalFinalQuote()` 按 raw quote 判别动态加载。

构造前重新验证：

1. BSC Chain ID、账户、输入币和输出币没有变化；
2. sourceId 仍等于当前平台 mode；
3. raw provider、config version、平台 capability revision 和 Route hash 都匹配；
4. QuoteEngine、Executor、spender、adapter 和 venue 与当前 Profile 一致；
5. 报价是 Exact Input 且没有过期；
6. recipient 等于当前连接账户；
7. `quoteParamTokenIn`、`routeInputToken`、Native/Wrapped 身份与 `value` 一致；
8. raw quote 的 `effectiveSlippageBps` 与当前提交保护身份一致。

提交前重报价必须用冻结的最新固定 Route 重新取得 `amountOut`，随后再次调用
`computeExactInputAmountOutMin(latestAmountOut, effectiveSlippageBps)`。不能复用 UI 格式化字符串、
旧 preview 值或合约返回的 `amountOutMin`。

### 10.2 allowance

| 输入 | spender | required allowance |
| --- | --- | --- |
| Native BNB | 无 | 无 |
| WBNB | 聚合交易合约 | `amountIn` |
| common ERC-20 | 聚合交易合约 | `amountIn` |
| 实际募集 ERC-20 | 聚合交易合约 | `amountIn` |

交易/授权 spender 固定为：

`0xfAD2FA47f00398223e47c8c3c3b9737bAea34C8F`

聚合 raw quote 必须显式携带 `approvalSpender`，使现有 `quoteAllowanceSpender()`、readiness key、
精准/无限授权模式、receipt 刷新和 pending 恢复自动使用正确地址。不能从 `swapTx.to` 猜 spender。

当前四个平台 init plan 会提前读取官方 spender allowance。聚合买入启用后应为 init plan 增加明确的
spender override，或在聚合候选时跳过错误的官方 allowance item，再由共享 quote allowance lifecycle
读取聚合 Executor。不得同时把两个 spender 的 readiness 混成一个状态。

### 10.3 授权管理

聚合功能正式启用的同一提交中，再将 Executor 加入授权管理：

- 新 role kind：`internal-aggregator-swap-executor`；
- label：`内盘聚合交易`；
- scope：`swap`；
- 地址：`0xfAD2FA47f00398223e47c8c3c3b9737bAea34C8F`；
- QuoteEngine 和 Adapter 不承担用户 ERC-20 spender，不得加入；
- FourMeme V1/V2、OpenFour、Flap、Cheese 官方 spender 继续保留并单独显示；
- 地址相同的多角色仍由现有 registry 去重并合并角色。

### 10.4 swap calldata

最终交易固定调用：

```ts
swapExactInputWithRoute(
  params,
  route,
  computeExactInputAmountOutMin(
    quote.amountOut,
    effectiveSlippageBps,
  ),
  connectedAccount,
  nowSeconds + EVM_SWAP_TRANSACTION_POLICY.defaultDeadlineSeconds,
)
```

- Native BNB：`value = amountIn`；
- ERC-20：不携带 value；
- `params`、Route 和 `userMinOut` 必须来自同一次提交前重报价；
- deadline 复用当前 EVM 默认 1200 秒策略，不增加聚合器私有设置；
- 不调用 `swapBestExactInput`，避免交易时链上重新选择与 UI 不同的路线；
- 不在按钮点击后新增余额、allowance、Gas Price 或独立模拟读取；
- 非 batch 路径继续使用钱包 Provider 做最终 `eth_estimateGas` 并应用现有 20% GasLimit buffer；
- Gas Saving 开启且存在授权步骤时复用现有 EIP-5792 `[reset?, approve, swap]` 流程；
- 获得 hash 后才记录 pending，receipt success 后刷新 allowance 和余额，不自动发起下一笔交易。

## 11. 错误、失败隔离与恢复

聚合器新增独立错误映射，不调用 `resolveRouteFiContractError()` 解释业务错误。允许复用共享的
RPC、网络、限流、用户拒签和 Gas 分类纯函数。

错误分类：

| 分类 | 示例 | UI/恢复动作 |
| --- | --- | --- |
| 不支持 | 非 BSC、卖出、Exact Output、输入币不支持 | 显示明确能力边界，不重试 |
| 无路线 | `ok=false`、`NO_ROUTE`、普通路线为空 | 保留币对，可刷新或换支付币 |
| 平台不可交易 | 迁移、暂停、proof 缺失、池状态异常 | 沿用平台现有提示 |
| Route 无效 | 边界不连续、重复内盘 leg、hash 不一致 | fail closed，报告配置问题 |
| 报价过期 | identity、capability、合约版本变化 | 后台重报价，不复用旧 calldata |
| allowance 未就绪 | snapshot stale/unknown | 触发既有后台刷新，不在点击路径读取 |
| 确定性 revert | Executor/Adapter 明确回滚 | 立即停止，不换节点掩盖问题 |
| RPC 故障 | timeout、rate limit、network | 按现有 endpoint 策略有限切换 |
| 用户拒签 | 钱包广播前取消 | 保留 executable quote，释放 CTA |

`reason: bytes32` 优先按已知常量表和安全 ASCII 解码；未知值展示短 reason/selector，不展示完整 calldata、
RPC URL 或钱包请求。`quoteDiagnosticsExactInput` 仅在开发工具或显式诊断命令中调用，正常 UI 失败时
不能自动增加一轮重 RPC。

## 12. UI 与交易详情

首版不新增页面、弹层或聚合设置项，只调整现有内盘交易卡中的报价数据：

- 平台标题、图标、募集进度和税率维持当前四个平台表现；
- `routeLabel` 使用“内盘聚合 · 平台名”；
- `routeTokens` 根据完整 legs 投影并去除相邻重复地址；
- 已知 token 使用当前 Registry symbol，未知中间资产使用省略地址且完整地址进入 `title`；
- RoutePath 可以复用公共展示组件，但不得让中性协议值变成 RouteFi 品牌；
- 聚合 raw quote 的 `sourceId` 仍是 `fourmeme/openfour/flap/cheese`，不能依赖 `QuoteDetails` 当前仅对
  RouteFi 的特殊分支重算最小接收；聚合 details/preview mapper 必须显式调用
  `computeExactInputAmountOutMin(quote.amountOut, effectiveSlippageBps)`；
- 最小接收显示本地 `previewAmountOutMin`，不显示或回退到合约原始 `amountOutMin`；
- 聚合费用只在 `feeAmount > 0` 时显示，并按 `feeToken` decimals 格式化；
- 平台税与聚合费用分行展示；
- common-token 聚合买入时只允许支付侧主动编辑；
- 加载、无路线、过期和错误继续使用现有固定高度区域，避免报价切换造成布局跳动。

新增纯函数 `reprojectBscInternalAggregatorProtection()`（最终命名可按 domain 现有模式调整），输入最近
一次有效 raw `amountOut`、已校验 Route snapshot、quote freshness、当前
`effectiveSlippageBps` 和 executable identity 上下文，输出新的 preview 与 protection identity，不读取
RPC、不访问 UI state。`QuoteDetails` 只渲染 mapper 结果，不能成为 source-specific 重算的事实源。

用户切换手动/自动滑点时按以下状态路径处理：

1. 当前 Route/raw quote 仍在 freshness 内时，同步调用该纯函数更新 `previewAmountOutMin` 和 executable
   quote identity，并让旧 `FinalQuote` 失效；保留 raw `amountOut`、Route、现有状态和 CTA。
2. 不显示 loading、不清空 Route，也不因滑点变化调用 `quoteBestExactInput()`；通过现有
   `swap-refresh` lane 安排一次普通固定 Route 重报价，确认新 protection identity 下的金额。
3. raw quote 已过期时不做本地伪续期，进入现有固定 Route 刷新状态；仍不触发仅由滑点导致的最优
   Route 重发现。
4. `swap-final-quote-runtime.ts` 必须把当前 `effectiveSlippageBps` 显式传给聚合 builder；
   `swap-standard-submit-runtime.ts` 在提交会话中校验同一 protection identity，并使用冻结 Route 的提交前
   最新重报价重新计算 `userMinOut`。UI preview 不能直接成为 calldata 来源。

## 13. 加载与性能边界

1. 聚合 Profile、ABI、client、Route builder 和 error map 只在 BSC 内盘买入候选出现后动态加载。
2. 不进入 `App`、`EvmShell`、普通 RouteFi、Liquidity、Solana 或其他链首屏静态闭包。
3. 选币但金额为空时只完成现有内盘初始化，不发聚合 QuoteEngine 请求。
4. common-token cache miss 的前台冷路径最多三阶段：发现 Route → hash Route → 完整 Route 报价。
5. common-token cache hit 的前台热路径只做一次完整固定 Route 报价；后台 seed 的“发现 → hash → 固定
   Route 报价”不阻塞 UI，也不与同 context 用户请求并发争抢。
6. 直接路线 cache miss 最多两阶段：hash Route → 完整 Route 报价；cache hit 只做一次固定 Route 报价。
7. 平台详情读取与前台 Route 工作可并行，但单条 Route 的 hash 和完整报价必须等待前一步结果。
8. cache 只复用 Route，不复用基线金额；每次展示和提交都必须按当前 `amountIn` 固定 Route 重报价。
9. IndexedDB hydration、持久化失败和后台 seed 不阻塞有效报价；不可用时回退会话内存。
10. 不因为 Profile 预取提前请求 QuoteEngine、RPC、token metadata、cache hydration 或 allowance。
11. 实施前后使用 `report:bundle` 和首屏门禁确认聚合、cache 与 DB upgrade 代码没有进入初始闭包。

## 14. 预计修改位置

| 位置 | 计划变化 |
| --- | --- |
| `config/chain-registration.ts` | 增加聚合 Profile/能力类型，不改 RouteFi Profile |
| `config/registrations/bsc.ts` | BSC-only lazy loader 与能力开关 |
| `config/profiles/bsc/internal-market-aggregator.ts` | 地址、版本、adapter 和 venue；deadline 读取全局 EVM 策略 |
| `domains/quotes/internal/aggregator/**` | 最小 ABI、类型、intent、Route、quote、final quote、详情和错误 |
| `features/swap/quote/bsc-internal-aggregator-route-cache.ts` | 独立 Route 内存/IndexedDB cache 与 user/seed single-flight |
| `features/swap/page/bsc-internal-aggregator-route-refresh-runtime.ts` | 供现有 refresh runtime 调用的低优先级 seed helper；不得自建 effect/scheduler |
| `features/swap/quote/swap-cache-database.ts` | DB 版本向前升级并新增独立 `bsc-internal-aggregator` store；保留现有 store |
| `features/swap/page/use-swap-refresh-effect.ts` | 保持唯一 `swap-refresh:*` scheduler 注册，补充聚合 context/dependency 接线 |
| `features/swap/page/swap-refresh-runtime.ts` | 在现有 `refreshInternalAggregate()` 中接入前台固定 Route 重报价和后台 seed |
| `features/swap/page/swap-final-quote-runtime.ts` | 向聚合 builder 传递当前有效滑点并校验 protection identity |
| `features/swap/page/swap-standard-submit-runtime.ts` | 提交会话复核聚合 protection/Route snapshot，不新增点击阶段读取 |
| `features/swap/page/SwapPage.tsx`（仅现有 props/identity 接线确有需要时） | 传递聚合状态；不得新增第二套报价状态机或 timer |
| `domains/quotes/internal/internal-pool-types.ts` | 新增独立 aggregator intent 类型与 key |
| `domains/quotes/quote-source.ts` | QuoteRequestContext 可选聚合 intent；sourceId 不新增 |
| 四个平台 quote source/mode | 聚合 helper 接线；详情读取与官方金额报价解耦 |
| `use-internal-mode-init-effect.ts` | 生成聚合 intent，允许受支持 common token 保持选择 |
| `internal-token-selection-policy.ts` | 买入 Exact Input 聚合例外；卖出规则不变 |
| `swap-page-types.ts` | InternalModeInitState 增加聚合状态 |
| `swap-internal-allowance.ts` | spender override 或跳过错误官方 allowance 预读 |
| `internal-trade-plan.ts` | 按 provider 委派聚合 final quote builder |
| `swap-allowance-readiness.ts` | 验证 raw quote 显式聚合 spender；尽量不新增分支 |
| `domains/quotes/exact-input-min-receive.ts` | 直接复用，不复制或修改统一 `amountOutMin` 公式 |
| `components/QuoteDetails.tsx` | 只渲染聚合 mapper 提供的本地最小接收、路线与费用，不在组件内重算 |
| `approval-spender-registry.ts` | 启用时新增独立聚合 Executor role |
| i18n | 聚合来源、Exact Input 限制、Route/配置错误文案 |
| tests / e2e | 稳定 ABI fixture、地址语义、路线、缓存/静默刷新、本地重投影、授权、提交、回退和回归矩阵 |

## 15. 分阶段实施

### 阶段一：配置、最小 ABI 与纯类型

1. 建立 BSC-only Profile，初始 `enabled: false`。
2. 从 `docs/references/bsc-internal-market-aggregator/` 的两份稳定交接 JSON 提取首版最小 ABI。
3. 定义独立 params、leg、route、quote result、raw quote 和 intent 类型。
4. 定义四个平台 venue 常量和 OpenFour adapterData encoder。
5. 增加 checksum、地址完整性、ABI selector 和 Profile lazy-load 测试。

完成标准：不接页面即可稳定编码/解码 ABI，其他链不会加载该 Profile。

### 阶段二：Route builder 与 quote client

1. 实现 `selectedInput/quoteParamTokenIn/routeInputToken/settlementRouteToken` 分离和直接内盘 leg。
2. 实现普通路线校验、内盘 leg 追加和 hop 汇总。
3. 实现链上 `hashRoute()`。
4. 实现 `quoteBestExactInput()` 发现前半段路线。
5. 实现 `quoteRouteExactInput()` 完整报价和最终断言。
6. 接入 `computeExactInputAmountOutMin()`，明确丢弃合约 `amountOutMin`。
7. 把共享 `w.swapCache.v2` 从版本 1 非破坏升级到 2，增加独立
   `bsc-internal-aggregator/routes`、entry schema v1、revision + 单 writer queue、LRU/定向清理、
   BigInt probe、`versionchange/blocked` 内存降级和迁移测试。
8. 实现 reason/error 分类、AbortSignal 和 user/seed latest-wins 单飞。

完成标准：固定 fixture 可为四个平台和全部 common token 生成确定的完整 Route，错误 Route 全部被拒绝；
既有 RouteFi/V2 Child cache 数据在数据库升级后仍可读取。

### 阶段三：内盘初始化、选币与报价接线

1. 扩展 `InternalModeInitState` 和 quote context，加入聚合 intent。
2. 只在 Profile 初始化时已启用的买入 Exact Input 保留 common-token 选择；关闭后新初始化恢复当前
   归一化，启用后的临时报价故障只保留币对并显示无路线。
3. 四个平台 source 共用同一聚合 helper。
4. 解耦平台详情与官方金额，聚合金额成为唯一事实。
5. 保留 sourceId/platform mode identity 和现有自动滑点。
6. 实现受限官方直连回退。
7. 在现有 `use-swap-refresh-effect.ts` / `swap-refresh-runtime.ts` lane 接入 cache hit 固定 Route 报价、
   复用输入 debounce 的低优先级 seed、30s context cooldown 与无闪烁原子替换，不新增 effect/poller。

完成标准：Profile 启用的聚合买入输入常用币时不再被自动替换；卖出保持官方直连，Exact Output
不进入聚合器，Flap/Cheese 继续明确不支持。

### 阶段四：FinalQuote、allowance 与提交

1. 实现聚合 final quote builder。
2. raw quote 显式绑定 Executor spender。
3. 修正 init allowance 预读，避免读取官方 spender 后误判已就绪。
4. 实现滑点变化的纯本地 protection 重投影、FinalQuote 失效与固定 Route 后台确认；提交前按最新
   `amountOut + effectiveSlippageBps` 重算 `userMinOut`，构造
   `swapExactInputWithRoute` calldata 和 Native value。
5. 接入精准/无限授权、EIP-5792、Gas 和 receipt。
6. 在功能启用提交中把 Executor 以独立角色加入授权管理。

完成标准：BNB 无授权；ERC-20 只对聚合 Executor 授权；提交始终使用同一次重报价 Route。

### 阶段五：详情、错误、E2E 与启用

1. 投影 RoutePath、本地计算的最小接收、聚合费用和平台详情。
2. 补齐简中、繁中、英文、日文、韩文文案。
3. 完成单元、组件和 mock E2E。
4. 在两个公共 BSC RPC 上执行只读 smoke matrix。
5. 记录 bundle 与首屏结果，确认没有静态泄漏。
6. 将 Profile 切换为 `enabled: true`，再完整执行发布门禁。
7. 真实小额交易只在用户针对金额、账户和交易明确确认后执行。

完成标准：自动化、只读主网和人工页面验收全部通过后才启用。

## 16. 测试计划

### 16.1 单元测试

- 两个用户提供入口合约和一个经只读验证的 Adapter 地址分别保持完整 checksum，并用测试固定其来源
  分类，禁止再把 Adapter 标记成用户提供地址。
- 两份稳定参考 ABI JSON 可解析；QuoteEngine/Executor 最小 ABI selector 与参考文件或固定 selector
  snapshot 一致，生产 runtime 不导入 `docs/`。
- 四个平台 venueKey、protocol type、adapter、pool、fee、poolHops 正确。
- FourMeme/Flap/Cheese `adapterData = 0x`。
- OpenFour 空 proof 与需要 proof 的 fail-closed 分支。
- Native BNB 的 QuoteParams `tokenIn = ZERO_ADDRESS`、Route 首段为 WBNB、`value = amountIn` 且无
  allowance；WBNB 的 params/Route 都为 WBNB、`value = 0` 且需要 allowance。
- Native BNB 若错误使用 WBNB QuoteParams 并携带 value，fixture 必须被前端一致性校验拒绝。
- 输入与 `settlementRouteToken` 相同才生成单 leg；BNB/WBNB 买入 ERC-20 募集币必须生成普通 legs
  + 最后内盘 leg，不能误走直接分支。
- 官方募集币为零地址时，保留 `actualRaisedToken = ZERO_ADDRESS`，但 Route 结算边界统一为 WBNB。
- 路线首尾、相邻边界、hopCount、唯一内盘 leg 和 hash 校验。
- 拒绝双内盘、内盘 leg 不在末尾、main token 错误、venue 错误和 hash 错误。
- `quoteBestExactInput` 只用于发现普通段，最终金额只取 `quoteRouteExactInput`。
- BNB/WBNB/USDT 直接 `quoteBestExactInput` 到内盘主代币返回 `NO_ROUTE` 时，不得把空 Route 当成
  Adapter 不可用，也不得绕过“普通段 → 显式内盘 leg → 完整 Route 重报价”流程。
- 合约 raw `amountOutMin` 固定为 `amountOut` 的 90% 时，UI/FinalQuote 在 `S = 100bps` 下都得到
  `floor(amountOut * 9900 / 10000)`；不得显示或提交 90% 值。
- 合约 raw `amountOutMin = 0` 或 `> amountOut` 时，只要 `ok=true` 且 `amountOut>0` 仍可按本地公式
  生成有效结果；`ok=false`、零输出和未知 reason 仍正确失败。
- 自动与手动滑点都只应用一次本地公式，不额外叠加合约固定 10% 容差。
- Route cache identity 不含金额/滑点；executable identity 覆盖链、账户、币、金额、滑点、平台、
  募集币、capability、合约和 Route hash。
- 只改滑点通过纯函数同步重投影本地最小接收和 executable identity，旧 FinalQuote 失效但不进入
  loading、不清 Route、不执行 Route 重发现；现有 refresh lane 只做固定 Route 确认，提交前重报价使用
  最新 raw `amountOut` 和最新有效滑点重新计算 `userMinOut`。
- 迟到结果、切币、切链、切账户和切方向不会写入当前状态。
- cache miss/hit、DB v1 → v2 非破坏升级、entry schema v1、LRU/30 天定向清理、BigInt probe 和
  IndexedDB 失败内存回退正确。
- 从含 `routefi/routes`、`v2-child/routes` 的 v1 数据库升级后原记录仍可读；聚合 store/key、revision
  和 single-writer 顺序隔离，旧 revision 不覆盖新状态，聚合无效数据清理不影响既有记录。
- 多标签页 `versionchange` 会关闭旧连接；`blocked`/open/probe/transaction 失败不阻断报价、不删除
  数据库、不在热路径循环重开，并在安全的后续 hydration/新会话才重试。
- cache hit 仍固定 Route 重报价，不直接显示 baseline；config/capability/proof/hash 变化正确失效。
- 后台 seed 复用现有输入 debounce、30s context cooldown、single-flight、user 优先 supersede、
  隐藏/提交暂停和失败静默；聚合代码不产生第二个 effect、scheduler task 或 timer。
- seed 成功只在最新 identity 下原子替换，不出现 loading/CTA 闪烁，也不修改已 claim 的提交 Route。
- Profile 启用时 common-token 买入保留选择，临时无路线不改币；Profile 未启用/关闭后重新初始化、
  卖出和 Exact Output 继续当前归一化。
- Flap/Cheese Exact Output 保持不支持且聚合 RPC 调用数为零；其他平台只保留原有官方 Exact Output
  行为，不新增聚合路径。
- 聚合失败只在真实直连币对回退，不进入 RouteFi。
- 平台详情与税率保留，聚合金额不被官方金额覆盖。
- feeAmount 为零时隐藏，非零时按 feeToken decimals 展示。
- Native BNB 不生成 approve；ERC-20 spender 和 required amount 正确。
- 精准授权、无限授权、reset plan 与 allowance revision 正确。
- FinalQuote 拒绝 stale route/config/capability/recipient/slippage，并使用全局 EVM deadline 策略。
- 官方 FourMeme Manager、OpenFour、Flap、Cheese 卖出回归不变。
- 聚合 Executor 在启用时以独立授权管理角色出现，QuoteEngine/Adapter 不出现。

### 16.2 固定矩阵

确定性 fixture 至少覆盖：

```text
输入：BNB / WBNB / ETH / USDT / USDC / USD1 / FIST / actual raised token
平台：FourMeme / OpenFour / Flap / Cheese
方向：buy exactIn
```

无需机械复制 32 套实现，可用 `it.each` 驱动同一 Route invariant。每个平台还必须有一个失败 fixture，
OpenFour额外覆盖 proof 分支。

五个用户样本应作为链上 smoke fixture 的地址来源，并各自配套固定的 mock 响应；募集币、状态和 Route
不得在单元测试中通过实时 RPC 获取。OpenFour 地址保留用户给出的原始小写形式作为输入 fixture，进入
生产配置或 Route 比较前再使用项目现有地址规范化方式处理。

### 16.3 组件与 E2E

1. 连接 BSC mock 钱包，选择 USDT → Cheese 内盘币。
2. 输入金额后保持 USDT，不自动改为 BNB/募集币。
3. 页面显示聚合 Route、本地滑点公式计算的最小接收、平台详情和独立费用；合约固定 90% 最小值
   不得出现在 UI。
4. allowance 不足时显示现有授权布局，spender 为聚合 Executor。
5. 授权 receipt 后复查 allowance 并保留同一 executable quote。
6. Swap 请求 target、data、value、recipient、deadline 与 fixture 一致。
7. BNB 输入不出现授权，交易携带正确 value。
8. 用户拒签恢复 CTA，不清空当前报价。
9. common-token 聚合场景的 Exact Output 显示不支持且不调用聚合 RPC；Flap/Cheese 继续显示官方现有
   不支持状态，FourMeme/OpenFour 原有官方行为不变。
10. 聚合无路线时不进入 RouteFi、不自动切币。
11. 卖出继续调用官方平台合约。
12. 切换其他链后不下载聚合 chunk、不出现聚合文案或 spender。
13. 第二次进入相同上下文先用 cache Route 完成固定路线报价，后台刷新不显示 loading、不禁用 CTA。
14. 后台发现 Route 更新时只原子替换最新请求；提交期间保持当前 Route/calldata 不变。
15. Profile 未启用或关闭后重新初始化时恢复现有选币归一化；Profile 启用后的临时 RPC/no-route
    失败保留用户 common token，不发生静默切币。

E2E 使用 mock RPC 和 mock 钱包，不广播真实交易。

### 16.4 BSC 只读 smoke

2026-08-14 已完成的方案基线：

- 五个用户样本均完成“实际募集币直达内盘 leg”和“common token 普通段 + 内盘 leg”的固定 Route
  询价，结果均 `ok = true` 且正输出；
- 固定区块 `115908078` 上，`https://bsc-dataseed.bnbchain.org` 与
  `https://bsc-dataseed.binance.org` 对五条完整 Route 返回逐字节一致结果；
- 两个节点最新状态上的五个 Native BNB `swapExactInputWithRoute` 只读模拟均成功，返回量与同节点报价
  一致；`userMinOut` 使用项目本地 1% 滑点的 99% 值，没有采用合约 raw 90% 值；
- `https://bsc.publicnode.com` 对同类高开销调用返回过无原因 revert，已确认不能用单一节点失败推翻
  两个兼容节点的固定区块成功结果；
- 全程仅使用 RPC 读取/`eth_call`，没有签名、授权、广播或持久化状态。

实现后的独立开发脚本已覆盖：

- BNB、WBNB、ETH、USDT、USDC、USD1、FIST → 一个真实 Cheese 样本；
- USDT → FourMeme、OpenFour、Flap、Cheese 各一个真实样本；
- 每条路线校验 `ok`、Route hash、末段 venue、唯一内盘 leg、正输出和 fee；
- 分别记录 Native BNB QuoteParams 零地址/Route WBNB 与 WBNB ERC-20 语义；至少覆盖一个 Native
  募集池和一个 ERC-20 募集池，确认直接/普通段分支正确；
- 同一 `amountOut` 用 1% 本地滑点得到 99% `amountOutMin`，并确认未采用合约固定 90% 值；
- 两个兼容公共 RPC 在同一固定区块返回一致结构；记录节点、区块号和区块哈希；
- 脚本只执行 `eth_call`，不读取钱包、不签名、不授权、不广播。

上述 15 组在共同区块 `115917468` 全部通过，两个节点返回一致，写方法计数为 0；
详细证据记录在参考资料。公共 RPC smoke 不进入普通 `pnpm run build`，避免外部节点波动阻断
确定性构建；发布前使用 `pnpm run validate:bsc:internal-aggregator` 显式重跑。

### 16.5 验证命令

实施阶段至少执行：

```bash
pnpm run lint
pnpm run test:unit
pnpm run build
pnpm run test:e2e
pnpm run report:bundle
pnpm run check:first-screen-runtime
```

合并前执行：

```bash
pnpm run check:full
```

## 17. 首版验收标准

- [x] 功能只在 BSC Chain ID 56 启用。
- [x] 聚合模块不修改或调用当前 RouteFi Profile/Quote source/Executor。
- [x] UI 和文档不把聚合买入标记为 RouteFi。
- [x] 四个平台都可用 common token 和实际募集币完成 Exact Input 询价。
- [x] Profile 启用且满足聚合买入条件时 common token 选择保持不变，不再强制归一化。
- [x] Native BNB 在 QuoteParams 使用零地址、Route 使用 WBNB、交易发送 value 且不授权；WBNB 使用
      ERC-20 语义，二者不会混用。
- [x] 完整 Route 恰好包含一个末尾内盘 leg。
- [x] Route hash、平台、adapter、main token 和募集币在报价与提交之间完全一致。
- [x] 聚合询价金额和费用正确展示；最小接收统一由
      `computeExactInputAmountOutMin(amountOut, effectiveSlippageBps)` 生成，合约固定 10% 容差不进入
      preview、校验或 calldata。
- [x] 现有平台进度、税率和自动滑点继续工作。
- [x] Native BNB 不授权；ERC-20 只授权给聚合 Executor。
- [x] 聚合 Executor 以独立角色进入授权管理，官方五个内盘 spender 继续保留。
- [x] `swapExactInputWithRoute` 使用提交前最新固定 Route，不调用 `swapBest*`。
- [x] 聚合 Route cache 使用独立 store/key，cache hit 仍按当前金额固定 Route 重报价，现有 RouteFi 和
      V2 Child 缓存不受影响。
- [x] `w.swapCache.v2` 从 v1 到 v2 的升级保留既有两个 store/record；聚合 record 使用 entry schema、
      revision + single writer，BigInt/`versionchange`/`blocked` 失败安全降级且不删除数据库。
- [x] common-token Route 在后台静默刷新；用户请求优先、迟到结果丢弃、失败不闪烁或清空有效报价，
      提交中的 Route snapshot 不被替换，且不新增第二个 effect/scheduler/timer。
- [x] Exact Output 和卖出不进入聚合器；Flap/Cheese Exact Output 继续明确不支持，其他官方路径不变。
- [x] Profile 未启用/关闭后重新初始化沿用当前选币归一化；启用后的临时无路线不静默改币。
- [x] 聚合失败不进入普通 RouteFi，也不静默改币。
- [x] 用户拒签、RPC 故障、allowance receipt 和 pending 恢复沿用共享状态机。
- [x] 其他链、普通 Swap、V2 Child、Native Wrap、Liquidity 和 Solana 回归通过。
- [x] 聚合 runtime、cache 和 IndexedDB upgrade 未进入首屏静态闭包，bundle 与前台请求数门禁通过。
- [x] `pnpm run check:full` 全部通过。

## 18. 发布与回滚

### 18.1 发布顺序

1. 已在新分支完成类型、ABI、Route builder、quote/final quote 和测试。
2. 已完成 mock E2E、双 RPC 只读 BSC smoke、首屏对比和 `check:full`。
3. BSC Profile 已在本分支启用，授权管理已注册聚合 Executor。
4. Control Chrome 已完成桌面/移动布局与选币保持复核；当次会话因 BSC 公共节点不可用，
   实时页面询价尚需在可用节点下复核。
5. 用户明确批准后才做小额真实交易验收。
6. 所有人工结果通过后再合并 `master`，Git 提交说明使用简体中文。

### 18.2 回滚

回滚只需要把 BSC 聚合 Profile `enabled` 关闭：

- 四个平台 mode、官方报价和官方卖出逻辑仍在；
- common-token 聚合买入停止；开关生效导致 config/capability revision 变化后，下一次内盘初始化或页面
  重载恢复当前选币归一化规则。旧 intent 立即失效，但同一进行中的请求不得把已显示 common token
  静默改成其他资产；
- 不修改、不暂停任何链上合约；
- 不切换 RouteFi 地址；
- 已产生的聚合 Executor allowance 仍由授权管理显示并允许用户撤销；
- 回滚不得删除聚合 spender，否则用户无法发现历史授权。

## 19. 文档维护

本计划的代码实施已完成，但真实钱包小额交易和生产发布尚未完成，不能据此宣称功能已经上线。当前已：

1. 在 `project-rules.md` 增加 BSC common-token 内盘聚合买入例外、Exact Input、固定 Route、
   本地 `amountOutMin`、独立 Route cache/静默刷新、spender、失败隔离和回滚规则；同时把
   `w.swapCache.v2` 的第三个兼容 store 与非破坏升级要求登记清楚。
2. 在 `project-status.md` 记录分支启用状态、自动化/只读矩阵，并明确真实交易尚未执行。
3. 在 `frontend-reuse-guide.md` 登记 aggregator domain、mode 内执行提供方、cache/refresh、统一最小
   接收 helper、allowance 与提交接线。
4. 在授权管理规则中把聚合 Executor 与官方内盘 spender 明确区分。
5. 如果首屏或 bundle 基线发生变化，更新 `performance-budget.md` 的可复现结果。
6. 合约地址、ABI 和结构事实继续维护在
   `docs/references/bsc-internal-market-aggregator/`；功能状态不得写进参考资料代替
   `project-status.md`。
7. 用户完成真实钱包小额交易与生产发布验收、稳定规则确认无误后删除本计划，由 Git 历史保留实施过程。

## 20. 实施前固定决定

为避免开发阶段反复改变架构，首版按以下决定执行；如产品范围变化，应先更新本计划：

| 事项 | 首版决定 |
| --- | --- |
| 业务归属 | 独立 BSC 内盘聚合，不属于 RouteFi |
| 平台 | FourMeme、OpenFour、Flap、Cheese |
| 方向 | 只聚合买入；卖出保持官方直连 |
| 报价类型 | Exact Input |
| Exact Output | 聚合器一律不处理；Flap/Cheese 保持不支持，其他平台只保留现有官方能力 |
| 输入币 | 当前 BSC common token + 链上实际募集币 |
| 选币开关生命周期 | 未启用/关闭后新初始化沿用当前归一化；启用后的临时故障保留币对不静默改币 |
| Route | 前端显式构造，链上 `hashRoute`，完整固定 Route 重报价 |
| 交易入口 | `swapExactInputWithRoute` |
| ERC-20 spender | `0xfAD2FA47f00398223e47c8c3c3b9737bAea34C8F` |
| Native BNB | Route 内 WBNB，交易携带 value，不授权 |
| recipient | 当前连接账户 |
| deadline | 复用现有 1200 秒 EVM 策略 |
| `amountOutMin` | 忽略合约固定 10% 容差；复用 `computeExactInputAmountOutMin()` 按本地有效滑点计算 |
| 费用 | 使用合约返回值，显示为聚合交易费，不套用 RouteFi UI 偏移 |
| Route 缓存 | 独立内存 + `w.swapCache.v2/bsc-internal-aggregator/routes`；DB v2、entry schema v1，只缓存 Route、身份和非执行基线 |
| Route 刷新 | cache hit 前台固定 Route 重报价；同一 Swap refresh lane 登记 seed，最多每 30s 静默发现 |
| 授权管理 | 功能启用时以独立聚合角色收录 Executor |
| 失败回退 | 仅真实官方直连币对可回退；不得进入 RouteFi |
| 合约源码 | 非前端门禁 |
