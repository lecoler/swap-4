# BSC V2 子母代币路由扩展开发计划

更新时间：2026-07-26

状态：待执行。需求、产品边界和数据归属已由用户确认；本文件只冻结实施方案，
不代表合约已经部署、后端已经发布 Token List v2，或前端已经启用新报价源。

关联文档：

- [`../project-rules.md`](../project-rules.md)
- [`../routefi-onchain-integration.md`](../routefi-onchain-integration.md)
- [`../ecosystem-runtime-boundary.md`](../ecosystem-runtime-boundary.md)
- [`../performance-budget.md`](../performance-budget.md)
- [`../backend/token-list-v2-routing-upgrade.md`](../backend/token-list-v2-routing-upgrade.md)
- [`../../contracts/README.md`](../../contracts/README.md)
- [`../../ca/README.md`](../../ca/README.md)

## 1. 目标

在不改变普通 Swap、内盘、Native Wrap、授权、RouteFi 提交和其他链行为的前提下，
为 BSC 增加一条独立、按需加载的 V2 子母代币报价路径：

1. 后端在 BSC Token List JSON 中为“子币”配置一个 V2 Router 和一个或多个母币。
2. 当前交易对任意一端是子币时，前端才加载并触发新增报价源。
3. 候选路径由当前币对、BSC 常用代币和命中子币的母币共同构成，最多 3 个池跳。
4. 新 BSC Handler 接收任意 V2-compatible Router，在只读调用中比较候选路径并返回最优路径。
5. 新 BSC Handler 增加按调用方 Route 计算现价的方法；现有测税继续使用
   `simulateTokenTaxesWithRoutes`。
6. 最终交易仍调用 RouteFi `SwapExecutor`，授权 spender、精准/无限授权、
   EIP-5792 批量提交和交易跟踪保持不变。
7. 新功能运行时代码进入独立异步 chunk，不进入普通 BSC Swap 或其他链首屏静态闭包。

## 2. 已冻结的产品决策

### 2.1 Router 与母币配置

- V2 Router 地址由后端管理并随 Token List JSON 下发。
- 前端不维护允许的 Router 地址列表，也不按 Router 地址做白名单判断。
- 一个子币当前只绑定一个 Router；一个子币可以绑定多个母币。
- 同一个 Router 可以被多个子币复用。
- Router 调用失败、返回异常或所有候选路径均不可用时，对用户统一表现为“暂无可用流动性”；
  不暴露 Router、RPC revert 或 ABI 解码细节。
- 第一版只在 BSC 启用。其他链即使收到同名 JSON 字段也不得触发该报价源。

### 2.2 RouteFi 常用代币门禁

现有“交易对至少一端为常用代币”的规则继续生效，不为子币报价源放宽：

- 用户新选择子币时，如果另一端已经是 BSC 常用代币，则保持币对。
- 用户新选择子币时，如果另一端不是常用代币，则保留本次新选择的子币，
  并把另一端自动替换为 BSC 默认常用主币；当前实现即 BNB。
- 用户选择普通非常用代币导致两端均非常用时，继续沿用相同替换规则。
- 恢复本地保存币对时，如果两端均非常用，不恢复该非法组合，沿用当前默认币对恢复策略。
- 因此第一版不会向新增报价源提交“子币 A -> 子币 B”或其他两端均非常用的请求，
  也不会启用当前不支持的 `FROM_OUTPUT_CONVERT`。

现有
[`swap-token-pair-policy.ts`](../../src/ecosystems/evm/features/swap/core/swap-token-pair-policy.ts)
已经实现“保留新选择代币、把另一端替换为默认常用币”的主体行为。实施时只补充子币配置、
恢复状态、换向和排行榜快捷购买回归测试，不另建一套子币选择状态机。

### 2.3 交易与报价边界

- Handler 只负责只读寻路、V2 金额计算和 Route 现价，不持有用户资产、不代替钱包提交交易。
- 新报价源是独立 `QuoteSource`，建议 ID 冻结为 `bsc-v2-child`。
- Native Wrap 和 BSC 内盘报价优先级保持高于该来源。
- 命中有效子币配置时，`bsc-v2-child` 优先于普通 RouteFi QuoteEngine 报价。
- 子币配置缺失、结构无效、运行时尚未支持或新功能 chunk 加载失败时，不阻断普通 RouteFi；
  回退到当前 `routefi` 来源。
- Handler 明确返回无流动性时，第一版仍允许普通 RouteFi 做一次回退，
  避免 V3、Infinity 或其他 RouteFi venue 本来可用却被 V2 扩展误伤。
- 如果两个来源都失败，才向用户展示暂无可用路径。
- 本地 V2 Route 只有在通过 RouteFi 执行兼容门禁后才能生成 executable snapshot；
  纯展示金额、未校验 Router 或不完整 Route 不得生成授权金额、`minOut/maxIn` 或 calldata。

## 3. 总体架构

```text
BSC Token List v2
  └─ token.v2Routing
       ├─ routerAddress
       └─ additionalBaseAddresses[]
                    │
                    ▼
轻量子币判定（不加载报价实现）
                    │ 命中任意一端
                    ▼
动态加载 bsc-v2-child-routing chunk
                    │
                    ├─ 规范化 native 为 WBNB
                    ├─ 合并常用代币和母币
                    └─ 调用新 BSC Handler.findBestV2Route
                                      │
                                      ▼
                           最优 V2 path / amounts
                                      │
                    ┌─────────────────┴─────────────────┐
                    ▼                                   ▼
          构造 RouteFi 多 Leg Route          Handler Route-aware 现价
                    │                                   │
                    └──────────────┬────────────────────┘
                                   ▼
                   现有 Handler routed tax / 自动滑点
                                   │
                                   ▼
             现有 FinalQuote / allowance / EIP-5792 / Gas
                                   │
                                   ▼
                         RouteFi SwapExecutor
```

## 4. 阶段 0：实施前兼容性门禁

这一阶段只做源码和链上只读核验，不修改生产配置，不部署合约。

### 4.1 RouteFi V2 Route 结构

分别使用当前 BSC RouteFi QuoteEngine 获取 PancakeSwap V2 与 Uniswap V2 的真实样本，
冻结以下字段的生成规则：

- `protocolType`
- `venueKey`
- `adapter`
- `tokenIn/tokenOut`
- `pool`
- `fee`
- `adapterData`
- `poolHops`
- `routeHash`

重点确认：

1. 每个 V2 池能否表示为一条 `poolHops=1` 的独立 Leg。
2. 同一 Router 的多跳路径能否表示为 1–3 条连续 Leg。
3. Router、Factory、Pair、RouteFi Adapter 和 venue 的对应关系。
4. RouteFi Adapter 信息能否由 Router/Factory 确定；如果不能，必须从 RouteFi 可验证配置源读取，
   不得猜测 Adapter。
5. 本地构造 Route 经过 `hashRoute` 后能否被 `quoteRoute*`、Handler routed tax 和
   `SwapExecutor` 的只读模拟共同接受。

Handler 可以对任意 Router 返回 V2 path，但只有 RouteFi 已支持其执行 Adapter 的 Router
才能生成可执行交易。未知 Router 找到的结果不得套用 Pancake 或 Uniswap Adapter。

### 4.2 RouteFi 费用与保护金额

V2 Router 返回的是 AMM 原始 `amounts`，RouteFi quote 还包含 FeeMode、平台费用、
`amountOutMin/requiredAmountIn/maxAmountIn` 等执行字段。实施前必须通过当前合约只读样本冻结：

- `FROM_INPUT` 与 `FROM_OUTPUT` 的费用口径；
- Exact Input 的净输入、净输出与 `minOut`；
- Exact Output 的目标输出、所需输入与 `maxIn`；
- `feeConfigVersion` 变化时的缓存和 executable key 失效规则。

不得使用 UI-only 的 0.8% 展示偏移代替真实 RouteFi 费用。若当前 SwapExecutor 没有可读取、
可复现的费用口径，新报价源在该门禁完成前只能作为展示候选，不得上线交易。

### 4.3 Router 只读能力

对后端文档给出的两个示例 Router 验证：

- EIP-55 checksum；
- BSC 主网 `eth_getCode` 非空；
- V2 `getAmountsOut/getAmountsIn` ABI；
- `factory()` 与 wrapped native getter；
- 至少一条真实、只读候选路径。

新增 Handler 不把这两个地址固化为白名单；它们只用于部署前样本和后端配置参考。

## 5. 阶段 1：BSC Handler 统一迁入 `ca`

### 5.1 目录与事实源

新增：

```text
ca/bsc/
  Handler.sol
  README.md
  remix.config.json
  .env.example
  deployments/bsc-mainnet.json
  scripts/
  test/HandlerValidationHarness.sol
```

实施规则：

1. 以当前 [`contracts/Handler.sol`](../../contracts/Handler.sol) 为唯一迁移基线。
2. 先复制并证明未增加两个新方法时，编译 ABI、runtime、现有 Harness 行为与当前源码一致。
3. 再增加新结构体和方法；不得重写现有价格、池识别、测税和提款流程。
4. `ca/bsc/` 成为新 BSC Handler 的唯一源码、验证、部署记录和提款工具事实源。
5. 更新 `package.json` 中 BSC Handler 命令指向 `ca/bsc/`。
6. 新部署切换完成后，`contracts/` 不再保留第二份活跃 Handler 源码；
   历史版本从 Git 查询，避免双事实源。

### 5.2 新方法一：V2 最优路径

建议 ABI：

```solidity
enum V2RouteStatus {
    UNAVAILABLE,
    OK,
    INVALID_REQUEST,
    INVALID_ROUTER,
    NO_LIQUIDITY
}

struct V2RouteSearchRequest {
    address router;
    address tokenIn;
    address tokenOut;
    uint256 amountIn;
    uint256 amountOut;
    address[] baseTokens;
    uint8 maxHops;
}

struct V2RouteSearchResult {
    V2RouteStatus status;
    address[] path;
    uint256[] amounts;
    uint256 candidateCount;
    uint256 failedCandidateCount;
}

function findBestV2Route(
    V2RouteSearchRequest calldata request
) external view returns (V2RouteSearchResult memory result);
```

精确语义：

- `amountIn > 0 && amountOut == 0`：Exact Input，逐路径调用 `getAmountsOut`，选择最终输出最大者。
- `amountIn == 0 && amountOut > 0`：Exact Output，逐路径调用 `getAmountsIn`，选择初始输入最小者。
- 其他金额组合返回 `INVALID_REQUEST`。
- `tokenIn/tokenOut` 必须非零、不同且具有 code；Native 在前端调用前转换为 WBNB。
- `maxHops` 第一版只能为 `1..3`，前端固定传 `3`。
- `baseTokens` 由前端传入，Handler 只规范化、去重和过滤端点，不保存配置。
- 同结果时优先池跳更少；仍相同时按 path 的确定性字节序选择，保证跨 RPC 结果稳定。

候选路径：

```text
1 跳：tokenIn -> tokenOut
2 跳：tokenIn -> baseA -> tokenOut
3 跳：tokenIn -> baseA -> baseB -> tokenOut
```

禁止：

- 相邻代币相同；
- path 内重复 token；
- `baseA == baseB`；
- 超过 3 个池跳；
- 生成超过 Handler 固定上限的候选集合。

候选上限在 BSC fork/state-override Gas 基准后冻结。初始设计按“BSC 常用代币 +
最多 8 个母币、最多 256 条候选路径”验证；如果 Gas 不满足主流 RPC 的 `eth_call`
上限，优先缩小单子币母币数或候选上限，不取消独立分包或把计算移回首屏。

### 5.3 任意 Router 的异常隔离

Router 不设白名单，但每条路径必须独立隔离：

- Router 为零、EOA或无 runtime：返回 `INVALID_ROUTER`。
- 对每条候选使用 `staticcall`，并设置单次调用 Gas 上限。
- revert、空返回、超长/畸形返回、ABI 解码失败、`amounts.length != path.length`、
  首项/末项不匹配或金额为零：计入 `failedCandidateCount` 并继续下一条。
- 单条路径失败不得回滚整个查询。
- 所有候选失败或均无正金额：返回 `NO_LIQUIDITY`。
- 只返回固定上限内的数据，避免恶意 Router 通过异常 returndata 放大内存。
- 方法不修改状态、不接收 value、不授权、不转账。

前端把 `INVALID_ROUTER/NO_LIQUIDITY/UNAVAILABLE` 映射为中性无流动性；
详细状态只进入脱敏开发诊断。

### 5.4 新方法二：按 Route 计算现价

建议在 BSC Handler 增加：

```solidity
function getTokenPricesWithRoutes(
    RouteFiContracts calldata routeFi,
    RoutedPriceRequest[] calldata requests
) external view returns (PriceResult[] memory results);
```

以
[`ca/base/prototype/RouteAwarePriceHandler.sol`](../../ca/base/prototype/RouteAwarePriceHandler.sol)
的结构为参考，但适配 BSC 当前 Handler：

1. 普通 `getTokenPrices` 原样保留。
2. 新方法仅消费调用方提供的 Route，不调用 `quoteBest*` 发现路线。
3. 校验 Route 非空、最多 3 个池跳、Leg 连续、首尾 token、总 hop 数和 `routeHash`。
4. 第一版只接受可验证的 V2-like、每 Leg 单池路线。
5. 读取每个 Pair 的 `token0/token1/getReserves`，按方向和 decimals 组合 spot。
6. 用当前 BSC Handler 已有 BNB/USD 锚换算 USD X18。
7. `quotedAmountOut` 只用于 spot/quote 质量诊断，不把有价格冲击的用户成交价直接当现价。
8. 返回逐项状态；单个 Route 失败不回滚整批。
9. 价格只用于展示、缓存和税率 UI，不用于 `minOut`、授权、借贷或清算。

### 5.5 现有方法保持不变

以下方法的 selector、参数、返回值和行为不得因新功能改变：

- `detectTokenPoolTypes`
- `getTokenPrices`
- `simulateTokenTaxes`
- `simulateTokenTaxesWithRoutes`
- `owner`
- `withdrawAllBNB`
- `withdrawAllToken`

新 Handler 仍使用现有 owner、提款权限和 BNB 预充值测税样本。新寻路和现价方法
不消费预充值余额。

### 5.6 合约验证

新增或扩展验证：

- 编译设置继续为 Solidity `0.8.34`、optimizer `runs=200`、`viaIR=true`。
- 现有 BSC Handler 全部 Harness 必须原样通过。
- V2 Exact Input/Output：直连、1 个母币、2 个中间币、无池、部分 revert、全部 revert。
- 任意 Router：EOA、空代码、畸形 returndata、错误数组长度、超大 returndata、Gas 消耗异常。
- 重复 base、重复 path、零地址、同币、非法 amount、超过 3 跳、候选数量上限。
- 现价：单池、两池、三池、token 顺序反转、decimals 差异、零储备、错误 Pair、错误 hash。
- 测税：本地构造买入 Route 与严格反向卖出 Route继续通过 paired-route。
- 合约 runtime 必须低于 EIP-170 上限并保留充足余量。
- 通过 BSC fork/state override 执行真实 Pancake V2、Uniswap V2 Router 只读样本。
- 部署前执行独立安全审查；部署、充值、验证和生产地址切换必须拆成用户明确确认的后续步骤。

本计划不授权部署、充值、提款或任何链上广播。

## 6. 阶段 2：Token List v2 与前端数据模型

后端完整协议见
[`token-list-v2-routing-upgrade.md`](../backend/token-list-v2-routing-upgrade.md)。

### 6.1 Schema

Token List payload 升级为 `schemaVersion: 2`，单个 BSC token 可选：

```json
{
  "v2Routing": {
    "routerAddress": "<EIP-55 V2 Router 地址>",
    "additionalBaseAddresses": [
      "<EIP-55 母币地址>"
    ]
  }
}
```

- `v2Routing` 存在即表示该 token 是子币；不再增加重复的 `isChild` 开关。
- `routerAddress` 必填。
- `additionalBaseAddresses` 必填、非空、大小写不敏感去重，最多 8 项。
- 每个母币必须存在于同一份 BSC Token List，允许 `visible=false`。
- Solana 和非 BSC Token List 第一版禁止发布 `v2Routing`。

### 6.2 前端兼容

- `parseTokenListPayload` 同时读取 schema v1 与 v2。
- v1 保持现有 exact-key 规则和行为。
- v2 才允许 `v2Routing`；普通 token 省略该对象。
- 新字段结构无效时拒绝该 v2 payload，并继续使用 last-known-good，不部分接受错误路由配置。
- Token List cache key/schema 升级，避免旧解析结果被当作已包含路由元数据。
- 普通展示用 `Token` 可增加只读可选 `v2Routing`，或使用独立轻量 metadata registry；
  不得让 Handler ABI、V2 询价实现或 viem codec 因类型扩展静态进入 Token Selector。
- `visible=false` 的母币不进入选币列表，但必须保留在路由 metadata registry 中，
  供候选路径解析 symbol、decimals 和地址。
- 自定义导入 token 没有后端 v2 元数据，因此不能被识别为子币；继续走普通 RouteFi。

## 7. 阶段 3：独立报价来源

### 7.1 注册与触发

在 `QuoteSourceId` 增加 `bsc-v2-child`，通过 `createLazyQuoteSource` 注册：

- `chainId === 56`；
- 输入或输出 token 在当前 Token List v2 metadata 中存在有效 `v2Routing`；
- 币对已经通过至少一端常用代币门禁；
- 非 Native Wrap；
- 非 BSC 内盘优先模式。

`supports()` 只能读取轻量 token metadata，不加载 Handler ABI、V2 path builder、
RouteFi route encoder 或 viem action。

当前 QuoteSource Registry 只选择最高优先级的一个来源，不会在其报价失败后自动尝试下一来源。
实施时不得把这个行为改成影响所有来源的全局 failover；应只为 `bsc-v2-child` 增加受控组合逻辑：
先调用本地 V2 实现，满足本节约定的失败条件时再委托现有 `RouteFiOnchainQuoteSource`。
回退结果保留真实 `sourceId=routefi`，不得伪装成本地 V2 成功。

建议优先级：

```text
Native Wrap
> FourMeme/OpenFour/Flap
> BSC V2 Child
> RouteFi QuoteEngine
```

### 7.2 候选集合

命中后：

1. 将 Native sentinel 规范化为 WBNB，仅在最终 QuoteParams/交易边界恢复 Native 语义。
2. 读取 BSC 当前常用代币地址。
3. 合并输入端子币母币和输出端子币母币。
4. 加入输入、输出 token。
5. 大小写不敏感去重，过滤零地址、自引用、跨链和重复项。
6. 按固定顺序传给 Handler，避免后台 JSON 数组重排导致同结果路径随机变化。
7. Router 从命中子币的 `v2Routing.routerAddress` 取得。

由于币对门禁会自动修正两端均非常用的组合，正常情况下只会命中一个子币配置。
若异常状态同时命中两个子币且 Router 不同，报价源必须拒绝该上下文并等待币对策略修正，
不得随机选择 Router。

### 7.3 Exact Input / Exact Output

- Exact Input：传 `amountIn`，选择 Handler 返回的最大 `amountOut`。
- Exact Output：传 `amountOut`，选择 Handler 返回的最小 `amountIn`。
- 缓存按 chain、source、tokenIn、tokenOut、Router、母币集合、方向、主动金额、
  slippage、fee mode、feeConfigVersion、Token List revision 和 Handler identity 隔离。
- Router、母币、Token List revision 或 Handler 地址变化必须使旧 Route、展示报价和
  executable snapshot 同时失效。
- 旧 RouteFi QuoteEngine route cache 不得被新来源读写；两个来源使用独立缓存命名空间。

### 7.4 RouteFi Route、FinalQuote 与测税

1. 按阶段 0 冻结的 Adapter 规则，把 Handler path 拆成每池一条 V2 Leg。
2. 每条 Leg 的 `adapterData` 只编码当前 `[tokenIn, tokenOut]`，`poolHops=1`。
3. Route `poolHopCount` 等于 Leg 数，最多 3。
4. 计算并验证 `routeHash`。
5. 生成与现有 `RouteFiOnchainRawQuote` 等价、但带独立 source identity 的 raw quote。
6. 复用现有 `buildRouteFiOnchainFinalQuote` 的 spender、allowance、approval 和 SwapExecutor calldata；
   不复制交易提交器。
7. 为 Handler tax 同时准备严格反向、同池、反序 Leg 的卖出 Route。
8. 对指定 Route 调用新现价方法；现有 Handler price 继续服务普通 token。
9. 任一路径在提交前无法通过 SwapExecutor `eth_estimateGas` 时，不发送钱包请求。

## 8. 阶段 4：独立分包和加载边界

新增唯一功能入口，例如：

```text
src/ecosystems/evm/features/swap/v2-child-routing/
  feature.ts
  runtime.ts
  handler-client.ts
  route-builder.ts
  quote-source.ts
  cache.ts
  types.ts
```

加载规则：

- `feature.ts` 只保留轻量 `supports` 和动态 import。
- 其余实现合并为单个 `bsc-v2-child-routing` 异步 chunk，避免多个极小串行碎片。
- 只有 BSC 且当前币对命中子币时才请求该 chunk。
- 普通 BSC 默认币对、其他 BSC token、Base/Ethereum/Arbitrum/PGP/X Layer/Solana
  都不得下载该 chunk。
- 空金额可以预加载 chunk，但不得发 Handler 请求；有效金额稳定后才询价。
- 不在 `SwapPage`、EvmShell、AppShell、BSC Profile 或通用 Quote 类型中静态导入重 ABI。
- 优先复用现有 `evm-viem` vendor，不新增 SDK或路由依赖。
- 只有自动分包不能稳定形成单个功能 chunk 时，才在 `vite.config.ts` 增加精确 manual chunk；
  不把通用 RouteFi runtime 一并合入。

性能门禁：

- `SwapPage` 继续满足当前 gzip 硬上限。
- 普通 BSC 首屏新增核心 gzip 目标为 `0B`；只允许轻量 source ID/metadata predicate
  造成可解释的微小变化。
- 新功能业务 chunk 建议不超过 `15KiB gzip`，共享 `evm-viem` 不重复计入。
- `check:first-screen-runtime` 增加 forbidden resource：
  普通币对和所有非 BSC 场景不得出现 `bsc-v2-child-routing`。
- 增加命中子币的正向性能场景，确认只加载一次且没有串行重复 vendor。
- 执行 `pnpm run build`、`pnpm run report:bundle`、
  `pnpm run check:first-screen-runtime` 和定向首屏测量。

## 9. 阶段 5：兼容、错误和回退

| 场景 | 预期行为 |
| --- | --- |
| Token List v1 | 完全保持现有行为，不注册任何子币 |
| Token List v2 普通 token | 完全保持现有 QuoteSource 选择 |
| v2Routing 结构错误 | 拒绝新 payload，使用 last-known-good |
| 子币 Router 无 code/ABI 不兼容 | 新来源记为不可用，回退 RouteFi |
| 部分候选路径 revert | 忽略失败候选，继续比较 |
| 全部候选无流动性 | 回退 RouteFi；仍失败后显示暂无路径 |
| Handler 新方法不可用 | 熔断新增来源，普通来源继续运行 |
| Router 找到路径但 RouteFi Adapter 不支持 | 不生成 executable，回退 RouteFi |
| 两端均非常用 | 保留新选择 token，另一端自动换成 BNB |
| 母币 visible=false | 不展示，但仍可参与候选路径 |
| 后端移除 v2Routing | revision 更新后清理该子币新来源缓存并恢复普通 RouteFi |
| 生产回滚到旧 Handler | 前端能力探测失败并自动禁用新增来源 |

错误展示保持现有国际化和中性业务文案。Router/Handler revert、selector、路径候选数和内部状态
只进入脱敏开发日志，不向普通用户展示。

## 10. 实施顺序

1. 完成阶段 0 的 RouteFi Adapter、费用和两个示例 Router 门禁。
2. 创建 `ca/bsc/`，迁移当前 Handler 与全部验证工具，不改变行为。
3. 编写 `findBestV2Route`、Route-aware 现价方法和 Harness。
4. 完成合约静态、state override、fork 和安全验证。
5. 在前端增加 Token List v2 双版本 parser、缓存和 metadata registry。
6. 扩展 fixtures 与后端交付文档；先部署可读 v2 的前端，后发布后端 v2。
7. 增加轻量子币检测、独立 lazy QuoteSource 和独立缓存。
8. 打通 Handler path -> RouteFi Route -> 现价 -> routed tax -> FinalQuote。
9. 完成 Exact Input/Output、授权、EIP-5792、非批量 Gas 和错误回退测试。
10. 完成 bundle、首屏、跨链、Token List v1 和普通 BSC 回归。
11. 由用户单独确认后部署并验证新 Handler；未确认前不得广播。
12. 新 Handler 地址、ABI、schema/cache version 和生产 Profile 原子切换。
13. 后端发布 BSC Token List v2，并从真实 CDN 完成 manifest/hash/回滚验证。
14. 完成人工 BSC 小额真实钱包验收后再标记计划完成。

## 11. 测试矩阵

### 11.1 单元测试

- Token List v1/v2 parser、exact keys、错误 Router、重复母币、跨链引用、自引用。
- visible/hidden 母币 metadata 与选币列表隔离。
- 子币识别、任意一端触发、普通 token 不触发。
- 两端非常用自动替换、换向、恢复、排行榜购买。
- 1/2/3 跳候选生成、去重、排序、Exact Input/Output 最优选择。
- Router、Token List revision、Handler identity、feeConfigVersion 缓存隔离。
- local source -> RouteFi fallback 和 stale response 防写回。
- RouteFi Leg 构造、hash、反向 Route、Handler price/tax request。

### 11.2 组件与 E2E

- 普通默认币对不下载新 chunk。
- 选中子币后只下载一次新 chunk并进入品牌 Loading/现有 quote loading 状态。
- Router 无流动性时展示现有无路径文案，不泄露内部错误。
- 子币输入和输出两个方向。
- Exact Input、Exact Output、换向、改金额、改滑点、切链、切钱包。
- 精准授权、无限授权、EIP-5792 与普通授权发送路径。
- 选择子币时另一侧非常用，自动切换 BNB 且用户本次选择不丢失。
- 后端从 v2 回滚 v1 后，页面恢复普通 RouteFi且不使用旧 local route。

### 11.3 回归命令

```bash
pnpm run lint
pnpm run test:unit
pnpm run validate:handler-price
pnpm run validate:handler-tax
pnpm run build
pnpm run report:bundle
pnpm run check:first-screen-runtime
pnpm run check:full
```

新增 `ca/bsc` 后同步提供对应 candidate/security/funded 命令，并逐步替换旧 `contracts` 命令。

## 12. 发布与回滚

### 12.1 发布顺序

1. 前端先上线 Token List v1/v2 双读，但新增来源保持能力门禁关闭。
2. 部署并只读验收新 Handler。
3. 原子更新 BSC Handler Profile、ABI、缓存 schema 与能力标识。
4. 后端发布包含少量试点子币的 Token List v2。
5. 观察 Handler/RPC 失败率、无流动性率、Quote 延迟和 fallback。
6. 扩大后端子币配置范围。

### 12.2 回滚

- 后端可把 BSC token list manifest entry 回滚到 v1 内容；前端继续兼容。
- 前端可关闭 `bsc-v2-child` 注册并回到普通 RouteFi，不影响 token 展示。
- Handler Profile 可原子切回上一部署；新方法能力探测失败时新增来源自动关闭。
- 不删除历史内容寻址 JSON 和部署记录。
- 不复用新来源 Route/cache/executable snapshot 到普通 RouteFi。

## 13. 完成定义

- `ca/bsc/` 成为 BSC Handler 唯一活跃事实源。
- 两个新 Handler 方法通过单元、Harness、state override、BSC fork和安全审查。
- 现有 Handler 方法 ABI 和行为全部回归通过。
- Token List v2 前后端契约、示例、校验、发布和回滚文档完整。
- schema v1 仍可正常加载；普通 token和其他链行为不变。
- 子币任意一端触发独立报价源，两端非常用时自动恢复常用币锚。
- 最多 3 跳、多母币、Exact Input/Output、现价、测税和 RouteFi 提交闭环通过。
- 普通首屏不加载新增 chunk，严格构建和首屏门禁通过。
- 新 Handler 已由用户明确确认后部署、验证并记录；计划本身不授权链上写入。
