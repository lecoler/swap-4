# BSC 内盘聚合询价与交易前端接入开发计划

更新时间：2026-08-14

状态：计划已完成，尚未修改前端业务代码、链级配置、授权注册表或测试。

首版建议：在 BSC Mainnet（Chain ID `56`）只接入“四个官方内盘的 Exact Input 聚合买入”，
支持当前 BSC 常用代币和目标内盘链上实际募集币作为支付币；现有 FourMeme、OpenFour、Flap、
Cheese 官方直连卖出、Exact Output 能力和其他链行为保持不变。

关联资料：

- [`../project-rules.md`](../project-rules.md)
- [`../project-status.md`](../project-status.md)
- [`../frontend-reuse-guide.md`](../frontend-reuse-guide.md)
- [`../tmp/bsc-internal-markets-v1-2026-08-14.md`](../tmp/bsc-internal-markets-v1-2026-08-14.md)
- [`../tmp/RouteFiOnchainQuoteEngineV1.json`](../tmp/RouteFiOnchainQuoteEngineV1.json)
- [`../tmp/RouteFiOnchainSwapExecutorV1.json`](../tmp/RouteFiOnchainSwapExecutorV1.json)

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
7. 只有聚合功能正式启用时，交易合约才以独立角色加入授权管理；本计划阶段不加入。
8. 合约是否开源、源码验证和合约安全审计不属于本计划的前端发布门禁。

当前规则与新需求存在一处明确冲突：现有规则要求内盘中选择其他常用币时归一化为 BNB 或
实际募集币；新功能要求保留用户选择的常用币并直接完成聚合买入。实施时只对“BSC、买入、
Exact Input、聚合器已启用且输入币受支持”的组合增加例外，卖出、Exact Output 和聚合器关闭时
继续执行现有归一化规则。稳定验收后再把该例外写入长期规则。

## 1. 首版目标与非目标

### 1.1 首版目标

1. 支持 BSC 当前四种内盘：FourMeme、OpenFour、Flap、Cheese。
2. 支持当前 BSC common token：BNB、WBNB、ETH、USDT、USDC、USD1、FIST。
3. 支持每个内盘链上解析出的实际募集币，即使该币不在 common token 列表中。
4. 输入为实际募集币或其 Native/Wrapped 等价资产时构造单内盘 leg。
5. 输入为其他常用币时构造“常用币到实际募集币的普通兑换 legs + 内盘 leg”。
6. 只使用 Exact Input，用户固定支付数量，最终交易使用完整固定路线。
7. 原生 BNB 支付不授权；ERC-20 支付统一授权给聚合交易合约。
8. 继续复用现有内盘详情、税率、自动滑点、余额、allowance、Gas、CTA 和 receipt 状态机。
9. 聚合询价失败不得污染现有报价、切换到其他平台或进入普通 RouteFi。
10. 保留官方直连交易作为现有能力和受限回退路径，确保功能关闭后能完整恢复当前行为。

### 1.2 首版非目标

- 不接入聚合卖出；卖出继续走当前官方内盘合约。
- 不支持聚合 Exact Output，也不调用任何 `quoteRouteExactOutput` 或 `swapExactOutput*`。
- 不调用 `swapBestExactInput`；交易必须复用前端已经询价确认的固定 Route。
- 不支持两个内盘代币之间的聚合交易。
- 不开放内盘自定义 recipient；首版 recipient 固定为当前连接账户。
- 不引入后端报价、签名、Relayer、数据库或新依赖。
- 不改造官方内盘合约、Handler 或链上聚合合约。
- 不把 common token 地址复制成第二份静态名单。
- 不把聚合询价结果写入现有 RouteFi IndexedDB 路线缓存。
- 不在本计划阶段发送授权、交易、部署或其他链上写入。

## 2. 合约与 ABI 事实

以下地址由用户提供，已按 BSC Mainnet（Chain ID `56`）校验 checksum 和非空 runtime code：

| 角色 | 地址 | 前端用途 |
| --- | --- | --- |
| 内盘聚合询价合约 | `0xD50E39f91DBEB9C0b017DB359F3497A23E841BE2` | 路线发现、固定路线询价、Route hash |
| 内盘聚合交易合约 | `0xfAD2FA47f00398223e47c8c3c3b9737bAea34C8F` | 提交固定路线交易；普通 ERC-20 approval spender |
| 内盘 Adapter | `0x720C2f2bB38844081B08DCFBCE70DBB3DC777323` | 构造四个平台共同使用的内盘 leg |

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

原始 JSON 文件只作为交接与测试输入。生产代码应提取最小 `as const` ABI，并采用与功能一致的
文件名，例如 `bsc-internal-aggregator-quote-abi.ts`，不能从 `docs/tmp` 运行时导入 JSON。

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

任一条件不满足时不得尝试聚合。卖出和现有 Exact Output 自动继续使用官方直连逻辑。

### 5.2 选币行为

- 用户选择 BNB、WBNB、ETH、USDT、USDC、USD1、FIST 买入内盘代币时保留原选择。
- 用户选择链上实际募集币时保留该募集币，不要求它进入全局 common token。
- 用户选择其他非常用代币时沿用当前 pair policy，退出聚合买入候选，不开放任意代币路由。
- 切换为卖出时立即失效聚合 intent、Route、allowance 和 executable snapshot。
- 切换到接收侧主动编辑时，若当前是 common-token 聚合买入，显示“内盘聚合买入仅支持固定支付数量”，
  不静默改币、不调用 Exact Output。
- 聚合器关闭或不可用时，不把已经选择的 common token 静默替换成其他资产；当前请求显示无可用路线。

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
| 卖出 | 始终使用当前官方直连 |
| Exact Output | 继续当前官方能力；common-token 聚合场景明确不支持 |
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
  inputToken: Address;
  mainToken: Address;
  actualRaisedToken: Address;
  params: BscInternalAggregatorQuoteParams;
  route: BscInternalAggregatorRoute;
  quote: BscInternalAggregatorQuoteResult;
  quoteEngine: Address;
  swapExecutor: Address;
  approvalSpender: Address;
  configVersion: string;
  identity: string;
}
```

现有官方 raw quote 不必一次性重构。`buildInternalFinalQuote()` 首先判断
`executionProvider`：聚合 raw quote 动态加载独立 final quote builder；其余继续走现有官方逻辑。

### 6.3 建议目录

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
```

文件可在实施时按实际依赖合并，但必须保持聚合合约 ABI、Route builder、quote client 和 final quote
不进入 `domains/routefi/onchain/**`。项目历史上的通用 `Token`、`QuoteResult`、`FinalQuote` 类型当前仍位于
`domains/routefi/types.ts`，首版允许 type-only 复用，不为本功能做无关类型搬迁。

### 6.4 链级 Profile

建议增加可按需加载的 BSC 聚合 Profile：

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
  defaultDeadlineSeconds: 1200;
}
```

- Profile 只在 BSC internal mode 初始化或报价时动态加载。
- 其他链没有 loader，能力明确为关闭。
- `approvalSpender` 首版必须与 `swapExecutor` 相同，但保留独立字段并在测试中断言，避免未来
  交易 target 与 spender 分离时错误复用。
- common token 只调用 `isCommonToken()` / `getCommonTokens()` 判断，不写入 Profile。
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
  inputTokenAddress: Address;
  mainTokenAddress: Address;
  actualRaisedTokenAddress: Address;
  venueKey: Hex;
  adapterAddress: Address;
  quoteEngineAddress: Address;
  swapExecutorAddress: Address;
  capabilityRevision: string;
  configVersion: string;
}
```

身份 key 至少包含：

```text
chainId
+ account（存在时）
+ platform kind
+ input token
+ main token
+ actual raised token
+ amountIn
+ slippageBps
+ venueKey
+ adapter
+ QuoteEngine
+ SwapExecutor
+ platform capability revision
+ config version
+ routeHash（路线生成后）
```

币种、金额、方向、账户、链、平台能力、合约地址、滑点或 Route hash 任一变化都必须让旧报价、
allowance decision、FinalQuote 和 calldata 失效。Native BNB 与 WBNB 即使 Route 内部边界相同，
也必须通过 `nativeIn` 或原始输入地址保持不同执行身份。

## 8. 路线构造

### 8.1 总流程

```text
现有内盘检测与初始化
        │
        ▼
取得 platform / main token / actual raised token
        │
        ▼
判断输入类型与聚合 eligibility
        │
        ├─ BNB/WBNB/actual raised ──► 构造单个内盘 leg
        │
        └─ 其他 BSC common token
                    │
                    ▼
        quoteBestExactInput(input → actual raised)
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

### 8.2 直接募集币路线

当规范化后的输入地址等于实际募集币时：

1. 构造一个内盘 leg。
2. `poolHopCount` 按 leg 的 `poolHops` 求和，当前为 `1`。
3. 以零 `routeHash` 构造 hash 输入，通过合约 `hashRoute()` 取得最终 hash。
4. 使用完整 hash 后的 Route 调用 `quoteRouteExactInput()`。

BNB 与 WBNB 的资产身份不同，但当实际募集币是 canonical WBNB 时都可以形成单内盘 leg：

- BNB：Route token 使用 WBNB，交易携带 `value = amountIn`；
- WBNB：Route token 使用 WBNB，交易不携带 value，需要 ERC-20 allowance。

### 8.3 common token 聚合路线

当输入是 common token 且不等于实际募集币时：

1. 规范化 Native 输入为 WBNB，仅用于 Route 边界。
2. 调用 `quoteBestExactInput(input → actualRaised)` 发现前半段普通路线。
3. 只消费返回的 Route，不把发现阶段的 `amountOutMin` 当最终用户保护。
4. 校验发现 Route：
   - `ok == true`；
   - legs 非空；
   - 第一段 `tokenIn` 等于规范化输入；
   - 最后一段 `tokenOut` 等于实际募集币；
   - 不包含 `protocolType = 7`；
   - 每段地址、`poolHops`、`adapterData` 和数量范围合法；
   - Route 中不存在主代币或第二个内盘边界。
5. 追加当前平台的内盘 leg。
6. `poolHopCount = sum(legs.poolHops)`，使用 bigint/number 边界检查后写入 `uint8`。
7. 调用 `hashRoute()` 生成完整 Route hash。
8. 使用原始用户 `amountIn` 对完整固定 Route 调用 `quoteRouteExactInput()`。
9. 最终只信任完整 Route 的 `amountOut/amountOutMin/feeAmount/feeToken/reason`。

首版选择调用链上 `hashRoute()`，不猜测或复制缺失的本地 hash 实现。后续如果要减少一次 RPC，
必须先获得准确 hash 规则，并用四平台真实 Route 做“本地 hash == 链上 hash”逐项测试后再替换。

### 8.4 Route 最终校验

完整 Route 进入 UI 或 FinalQuote 前必须再次断言：

- 第一个 token 与本次输入规范化地址一致；
- 最后一个 token 是当前 main token；
- 相邻 leg 的 `tokenOut == next.tokenIn`；
- 恰好存在一个 `protocolType = 7`，并且位于最后一段；
- 内盘 leg 的 venue、adapter、pool、main token 和 actual raised token 与 intent 完全一致；
- `routeHash` 等于本次 `hashRoute()` 返回值；
- `quote.ok == true` 且 `quote.route.routeHash` 与请求 Route 一致；
- `quote.amountIn` 与本次 Exact Input 金额一致；
- `amountOut > 0` 且 `amountOutMin <= amountOut`；
- `feeToken` 为零地址或 Route 上合法的输入/结算资产；
- 不接受超过 ABI `uint8/uint16/uint24` 边界的值。

任何断言失败都按前端配置或 ABI 不一致处理，不尝试其他交易入口。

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
  tokenIn: normalizedInput,
  tokenOut: mainToken,
  amountIn,
  amountOut: 0n,
  feeMode: 0, // 聚合合约的 FROM_INPUT 数值；使用独立 enum，不导入 RouteFi FeeMode
}
```

`slippageBps` 使用当前 UI 已解析的有效滑点。税率仍由现有内盘自动滑点管线计算，不能在聚合
client 中再次叠加。完整 Route 返回的 `amountOutMin` 直接进入 preview；提交前重新询价后，
最新 `amountOutMin` 进入 `userMinOut`。

### 9.3 平台详情合并

聚合询价只替换金额与交易路线，不替换当前平台事实：

- FourMeme：模板、迁移状态、募集币、买卖税；
- OpenFour：token 状态、quote asset、Vault、proof 能力；
- Flap：状态、版本、募集币、进度和方向税率；
- Cheese：PoolManager runtime、fund manager、token type、进度和可选税率。

实施时应把“平台详情读取”与“官方金额报价”解耦。聚合路径只运行必要的详情 items，避免为了
显示进度再次执行一笔不会用于交易的官方金额报价。与路线发现无依赖的详情读取可以并行，
最后在当前 request identity 下合并为同一个 `QuoteResult.internalDetails`。

### 9.4 调度与 latest-wins

- 继续由现有 Swap refresh lane 调度，不创建第二个 React effect 或轮询器。
- 每个阶段开始和结束都检查 `AbortSignal` 与 request identity。
- 旧 RPC 无法真正取消时，只丢弃迟到结果，不允许覆盖新金额、新币种或新账户。
- 页面隐藏、提交阶段、切链和切 mode 继续沿用现有暂停规则。
- 相同请求进行中只允许一条聚合 promise；新请求只保留最新 queued identity。
- 聚合路线不写入 RouteFi cache；首版也不新增 IndexedDB。
- 报价 freshness 沿用当前内盘刷新节奏，不用 transaction deadline 充当 freshness。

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
7. Native/Wrapped 身份与 `value` 一致。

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

- 新 role kind：建议 `internal-aggregator-swap-executor`；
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
  quote.amountOutMin,
  connectedAccount,
  nowSeconds + EVM_SWAP_TRANSACTION_POLICY.deadlineSeconds,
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

建议错误分类：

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
- 最小接收量直接显示完整 Route 的 `amountOutMin`；
- 聚合费用只在 `feeAmount > 0` 时显示，并按 `feeToken` decimals 格式化；
- 平台税与聚合费用分行展示；
- common-token 聚合买入时只允许支付侧主动编辑；
- 加载、无路线、过期和错误继续使用现有固定高度区域，避免报价切换造成布局跳动。

## 13. 加载与性能边界

1. 聚合 Profile、ABI、client、Route builder 和 error map 只在 BSC 内盘买入候选出现后动态加载。
2. 不进入 `App`、`EvmShell`、普通 RouteFi、Liquidity、Solana 或其他链首屏静态闭包。
3. 选币但金额为空时只完成现有内盘初始化，不发聚合 QuoteEngine 请求。
4. common-token 路线存在顺序依赖，预期最多三阶段只读调用：发现 Route → hash Route → 完整 Route 报价。
5. 实际募集币直连预期最多两阶段：hash Route → 完整 Route 报价。
6. 平台详情读取与路线发现可并行，但 hash 和完整报价必须等待前一步结果。
7. 首版不持久化聚合 Route；金额会影响最优路线，不能按币对盲目复用旧 Route。
8. 不因为 Profile 预取提前请求 QuoteEngine、RPC、token metadata 或 allowance。
9. 实施前后使用 `report:bundle` 和首屏门禁确认聚合 chunk 没有进入初始闭包。

## 14. 预计修改位置

| 位置 | 计划变化 |
| --- | --- |
| `config/chain-registration.ts` | 增加聚合 Profile/能力类型，不改 RouteFi Profile |
| `config/registrations/bsc.ts` | BSC-only lazy loader 与能力开关 |
| `config/profiles/bsc/internal-market-aggregator.ts` | 地址、版本、adapter、venue 和 deadline |
| `domains/quotes/internal/aggregator/**` | 最小 ABI、类型、intent、Route、quote、final quote、错误 |
| `domains/quotes/internal/internal-pool-types.ts` | 新增独立 aggregator intent 类型与 key |
| `domains/quotes/quote-source.ts` | QuoteRequestContext 可选聚合 intent；sourceId 不新增 |
| 四个平台 quote source/mode | 聚合 helper 接线；详情读取与官方金额报价解耦 |
| `use-internal-mode-init-effect.ts` | 生成聚合 intent，允许受支持 common token 保持选择 |
| `internal-token-selection-policy.ts` | 买入 Exact Input 聚合例外；卖出规则不变 |
| `swap-page-types.ts` | InternalModeInitState 增加聚合状态 |
| `swap-internal-allowance.ts` | spender override 或跳过错误官方 allowance 预读 |
| `internal-trade-plan.ts` | 按 provider 委派聚合 final quote builder |
| `swap-allowance-readiness.ts` | 验证 raw quote 显式聚合 spender；尽量不新增分支 |
| `QuoteDetails` view model | 聚合路线与费用投影，不增加专属 DOM |
| `approval-spender-registry.ts` | 启用时新增独立聚合 Executor role |
| i18n | 聚合来源、Exact Input 限制、Route/配置错误文案 |
| tests / e2e | 路线、报价、授权、提交、回退和回归矩阵 |

## 15. 分阶段实施

### 阶段一：配置、最小 ABI 与纯类型

1. 建立 BSC-only Profile，初始 `enabled: false`。
2. 从两份交接 JSON 提取首版最小 ABI。
3. 定义独立 params、leg、route、quote result、raw quote 和 intent 类型。
4. 定义四个平台 venue 常量和 OpenFour adapterData encoder。
5. 增加 checksum、地址完整性、ABI selector 和 Profile lazy-load 测试。

完成标准：不接页面即可稳定编码/解码 ABI，其他链不会加载该 Profile。

### 阶段二：Route builder 与 quote client

1. 实现 Native/Wrapped 规范化和直接内盘 leg。
2. 实现普通路线校验、内盘 leg 追加和 hop 汇总。
3. 实现链上 `hashRoute()`。
4. 实现 `quoteBestExactInput()` 发现前半段路线。
5. 实现 `quoteRouteExactInput()` 完整报价和最终断言。
6. 实现 reason/error 分类、AbortSignal 和 latest-wins 单飞。

完成标准：固定 fixture 可为四个平台和全部 common token 生成确定的完整 Route，错误 Route 全部被拒绝。

### 阶段三：内盘初始化、选币与报价接线

1. 扩展 `InternalModeInitState` 和 quote context，加入聚合 intent。
2. 只在买入 Exact Input 保留 common-token 选择。
3. 四个平台 source 共用同一聚合 helper。
4. 解耦平台详情与官方金额，聚合金额成为唯一事实。
5. 保留 sourceId/platform mode identity 和现有自动滑点。
6. 实现受限官方直连回退。

完成标准：输入常用币时不再被自动替换，卖出与现有 Exact Output 行为不变。

### 阶段四：FinalQuote、allowance 与提交

1. 实现聚合 final quote builder。
2. raw quote 显式绑定 Executor spender。
3. 修正 init allowance 预读，避免读取官方 spender 后误判已就绪。
4. 构造 `swapExactInputWithRoute` calldata 和 Native value。
5. 接入精准/无限授权、EIP-5792、Gas 和 receipt。
6. 在功能启用提交中把 Executor 以独立角色加入授权管理。

完成标准：BNB 无授权；ERC-20 只对聚合 Executor 授权；提交始终使用同一次重报价 Route。

### 阶段五：详情、错误、E2E 与启用

1. 投影 RoutePath、最小接收、聚合费用和平台详情。
2. 补齐简中、繁中、英文、日文、韩文文案。
3. 完成单元、组件和 mock E2E。
4. 在两个公共 BSC RPC 上执行只读 smoke matrix。
5. 记录 bundle 与首屏结果，确认没有静态泄漏。
6. 将 Profile 切换为 `enabled: true`，再完整执行发布门禁。
7. 真实小额交易只在用户针对金额、账户和交易明确确认后执行。

完成标准：自动化、只读主网和人工页面验收全部通过后才启用。

## 16. 测试计划

### 16.1 单元测试

- 三个前端直接使用的合约地址保持完整 checksum。
- QuoteEngine/Executor 最小 ABI selector 与交接 JSON 一致。
- 四个平台 venueKey、protocol type、adapter、pool、fee、poolHops 正确。
- FourMeme/Flap/Cheese `adapterData = 0x`。
- OpenFour 空 proof 与需要 proof 的 fail-closed 分支。
- BNB 与 WBNB Route 地址相同但 native identity、value、allowance 不同。
- 实际募集币生成单 leg；其他 common token 生成普通 legs + 最后内盘 leg。
- 路线首尾、相邻边界、hopCount、唯一内盘 leg 和 hash 校验。
- 拒绝双内盘、内盘 leg 不在末尾、main token 错误、venue 错误和 hash 错误。
- `quoteBestExactInput` 只用于发现普通段，最终金额只取 `quoteRouteExactInput`。
- `ok=false`、零输出、`amountOutMin > amountOut` 和未知 reason 正确失败。
- Quote identity 覆盖链、账户、币、金额、滑点、平台、募集币、capability、合约和 Route hash。
- 迟到结果、切币、切链、切账户和切方向不会写入当前状态。
- common-token 买入保留选择；卖出和 Exact Output 继续当前归一化。
- 聚合失败只在真实直连币对回退，不进入 RouteFi。
- 平台详情与税率保留，聚合金额不被官方金额覆盖。
- feeAmount 为零时隐藏，非零时按 feeToken decimals 展示。
- Native BNB 不生成 approve；ERC-20 spender 和 required amount 正确。
- 精准授权、无限授权、reset plan 与 allowance revision 正确。
- FinalQuote 拒绝 stale route/config/capability/recipient。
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

### 16.3 组件与 E2E

1. 连接 BSC mock 钱包，选择 USDT → Cheese 内盘币。
2. 输入金额后保持 USDT，不自动改为 BNB/募集币。
3. 页面显示聚合 Route、最小接收、平台详情和独立费用。
4. allowance 不足时显示现有授权布局，spender 为聚合 Executor。
5. 授权 receipt 后复查 allowance 并保留同一 executable quote。
6. Swap 请求 target、data、value、recipient、deadline 与 fixture 一致。
7. BNB 输入不出现授权，交易携带正确 value。
8. 用户拒签恢复 CTA，不清空当前报价。
9. Exact Output 显示不支持且不调用聚合 RPC。
10. 聚合无路线时不进入 RouteFi、不自动切币。
11. 卖出继续调用官方平台合约。
12. 切换其他链后不下载聚合 chunk、不出现聚合文案或 spender。

E2E 使用 mock RPC 和 mock 钱包，不广播真实交易。

### 16.4 BSC 只读 smoke

独立开发脚本覆盖：

- BNB、WBNB、ETH、USDT、USDC、USD1、FIST → 一个真实 Cheese 样本；
- USDT → FourMeme、OpenFour、Flap、Cheese 各一个真实样本；
- 每条路线校验 `ok`、Route hash、末段 venue、唯一内盘 leg、正输出和 fee；
- 两个公共 RPC 返回一致结构；
- 脚本只执行 `eth_call`，不读取钱包、不签名、不授权、不广播。

公共 RPC smoke 不进入普通 `pnpm run build`，避免外部节点波动阻断确定性构建；可以作为发布前显式命令。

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

- [ ] 功能只在 BSC Chain ID 56 启用。
- [ ] 聚合模块不修改或调用当前 RouteFi Profile/Quote source/Executor。
- [ ] UI 和文档不把聚合买入标记为 RouteFi。
- [ ] 四个平台都可用 common token 和实际募集币完成 Exact Input 询价。
- [ ] common token 选择保持不变，不再强制归一化。
- [ ] 完整 Route 恰好包含一个末尾内盘 leg。
- [ ] Route hash、平台、adapter、main token 和募集币在报价与提交之间完全一致。
- [ ] 聚合询价金额、最小接收和费用正确展示。
- [ ] 现有平台进度、税率和自动滑点继续工作。
- [ ] Native BNB 不授权；ERC-20 只授权给聚合 Executor。
- [ ] 聚合 Executor 以独立角色进入授权管理，官方五个内盘 spender 继续保留。
- [ ] `swapExactInputWithRoute` 使用提交前最新固定 Route，不调用 `swapBest*`。
- [ ] Exact Output 和卖出不进入聚合器。
- [ ] 聚合失败不进入普通 RouteFi，也不静默改币。
- [ ] 用户拒签、RPC 故障、allowance receipt 和 pending 恢复沿用共享状态机。
- [ ] 其他链、普通 Swap、V2 Child、Native Wrap、Liquidity 和 Solana 回归通过。
- [ ] 聚合 runtime 未进入首屏静态闭包，bundle 与请求数门禁通过。
- [ ] `pnpm run check:full` 全部通过。

## 18. 发布与回滚

### 18.1 发布顺序

1. 新分支实现，Profile 保持关闭。
2. 合入纯类型、ABI、Route builder 和测试。
3. 接入 quote/final quote，但仍不启用用户路径。
4. 完成 mock E2E、只读 BSC smoke 和首屏对比。
5. 单独提交启用开关和授权管理聚合 Executor 注册。
6. 本地 Control Chrome 完成桌面与移动端验收。
7. 用户明确批准后才做小额真实交易验收。
8. 所有结果通过后合并 `master`，Git 提交说明使用简体中文。

### 18.2 回滚

回滚只需要把 BSC 聚合 Profile `enabled` 关闭：

- 四个平台 mode、官方报价和官方卖出逻辑仍在；
- common-token 聚合买入停止，选币恢复当前归一化规则；
- 不修改、不暂停任何链上合约；
- 不切换 RouteFi 地址；
- 已产生的聚合 Executor allowance 仍由授权管理显示并允许用户撤销；
- 回滚不得删除聚合 spender，否则用户无法发现历史授权。

## 19. 文档维护

本计划处于未实施状态，不能据此在 `project-status.md` 宣称功能已经上线。完成实现和验收后：

1. 在 `project-rules.md` 增加 BSC common-token 内盘聚合买入例外、Exact Input、固定 Route、
   spender、失败隔离和回滚规则。
2. 在 `project-status.md` 记录实际启用状态、验证矩阵和真实交易验收结论。
3. 在 `frontend-reuse-guide.md` 登记 aggregator domain、mode 内执行提供方、allowance 与提交接线。
4. 在授权管理规则中把聚合 Executor 与官方内盘 spender 明确区分。
5. 如果首屏或 bundle 基线发生变化，更新 `performance-budget.md` 的可复现结果。
6. 稳定规则完成迁移后删除本计划，由 Git 历史保留实施过程。

## 20. 实施前固定决定

为避免开发阶段反复改变架构，首版按以下决定执行；如产品范围变化，应先更新本计划：

| 事项 | 首版决定 |
| --- | --- |
| 业务归属 | 独立 BSC 内盘聚合，不属于 RouteFi |
| 平台 | FourMeme、OpenFour、Flap、Cheese |
| 方向 | 只聚合买入；卖出保持官方直连 |
| 报价类型 | Exact Input |
| 输入币 | 当前 BSC common token + 链上实际募集币 |
| Route | 前端显式构造，链上 `hashRoute`，完整固定 Route 重报价 |
| 交易入口 | `swapExactInputWithRoute` |
| ERC-20 spender | `0xfAD2FA47f00398223e47c8c3c3b9737bAea34C8F` |
| Native BNB | Route 内 WBNB，交易携带 value，不授权 |
| recipient | 当前连接账户 |
| deadline | 复用现有 1200 秒 EVM 策略 |
| 费用 | 使用合约返回值，显示为聚合交易费，不套用 RouteFi UI 偏移 |
| Route 缓存 | 首版不持久化 |
| 授权管理 | 功能启用时以独立聚合角色收录 Executor |
| 失败回退 | 仅真实官方直连币对可回退；不得进入 RouteFi |
| 合约源码 | 非前端门禁 |
