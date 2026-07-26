# BSC V2 子母代币前端接入与 Handler 配套计划

更新时间：2026-07-26

状态：待执行。本文只描述前端接入和新 BSC Handler 的配套改动，不展开后台管理、
静态数据发布或 Router 审核流程，也不授权部署、充值、提款或其他链上写入。

关联文档：

- [`../project-rules.md`](../project-rules.md)
- [`../routefi-onchain-integration.md`](../routefi-onchain-integration.md)
- [`../ecosystem-runtime-boundary.md`](../ecosystem-runtime-boundary.md)
- [`../performance-budget.md`](../performance-budget.md)
- [`../backend/token-list-v2-routing-upgrade.md`](../backend/token-list-v2-routing-upgrade.md)
- [`../../contracts/README.md`](../../contracts/README.md)
- [`../../ca/README.md`](../../ca/README.md)

## 1. 目标

在不改变普通 Swap、内盘、Native Wrap、授权和其他链行为的前提下，为 BSC 增加一条
独立、按需加载的 Pancake/Uniswap V2-compatible 子母代币报价路径：

1. 前端从 BSC Token List v2 读取子币的 Router 和母币列表。
2. 当前交易对任意一端为子币时，才加载并触发新增报价来源。
3. 前端把当前币对、BSC 常用代币和子币母币交给 Handler，最多计算 3 个池跳。
4. Handler 通过配置的 Router 调用 `getAmountsOut/getAmountsIn`，返回最优路径。
5. Handler 增加按指定 Route 计算现价的方法；现有 Route-aware 测税方法保持不变。
6. 最终交易继续使用 RouteFi `SwapExecutor`，不新增交易提交器。
7. 新功能运行时代码进入独立异步 chunk，不进入普通首屏静态依赖闭包。

## 2. 职责边界

### 2.1 前端负责

- 兼容 Token List schema v1/v2。
- 解析 `v2Routing.routerAddress` 和 `v2Routing.additionalBaseAddresses`。
- 判断当前币对是否命中子币配置。
- 复用现有常用代币门禁和自动替换规则。
- 按需加载新增报价来源。
- 调用 Handler、消费最优路径并生成 RouteFi 报价。
- 把 Handler 异常或无有效路径统一处理为暂无流动性或既定 RouteFi 回退。
- 复用现有授权、EIP-5792、Gas 预估、交易提交和跟踪能力。

### 2.2 Handler 负责

- 接收任意后台下发的 V2 Router 地址。
- 构造并比较最多 3 跳的候选路径。
- Exact Input 使用 `getAmountsOut`，Exact Output 使用 `getAmountsIn`。
- 隔离单条路径调用异常，继续尝试其他候选路径。
- 所有候选路径失败时返回 `NO_LIQUIDITY`。
- 按调用方提供的 Route 计算现价。
- 保持现有现价、测税、权限和提款方法不变。

### 2.3 本计划不负责

- 后台 Router 的录入、人工审核和可信度判断。
- 后台 Token List 发布、Manifest、CDN 或回滚实现。
- 前端预先调用 `eth_getCode`、`factory()`、`WETH()` 或测试 Router 路径。
- 前端扫描 Router bytecode 或验证 Router ABI 来源。
- 为 Router 建立前端白名单。

后台只需按独立后端契约提供数据。前端把配置视为输入，Router 和路径的运行时异常由
Handler 捕获，不把后台管理责任复制到前端。

## 3. 已冻结的产品规则

### 3.1 子币与母币

- `v2Routing` 存在即表示该 token 是子币，不另设 `isChild`。
- 一个子币配置一个 Router，可以配置 1–8 个母币。
- 母币是子币底池中的直接配对代币：在该子币配置的 Router 对应 V2 体系中，
  母币应与子币存在预期的直接流动性池。
- 母币可以作为子币路径的第一跳或最后一跳。
- 母币不表示所有权关系，也不要求属于常用代币。
- 母币数组顺序不代表路径优先级；全部母币都参与候选路径计算。
- 母币允许 `visible=false`，但仍需保留在前端路由 metadata 中。
- 只读取当前子币直接配置的一层母币，不递归展开母币自身的 `v2Routing`。
- 自定义导入 token 没有后端 `v2Routing`，不识别为子币。

### 3.2 Router

- Router 地址完全来自当前子币的 Token List JSON。
- 前端不维护 Router 地址表，也不做 Router 准入检查。
- 同一个 Router 可以被多个子币复用。
- Handler 只依赖 Router 的标准 V2 方法：

```solidity
getAmountsOut(uint256,address[])
getAmountsIn(uint256,address[])
```

- Router 地址错误、调用 revert、返回异常或全部候选无结果时，Handler 返回无流动性。
- 前端不区分 Router、RPC、ABI 或真实无池等内部原因，对用户统一使用现有无路径文案。
- 第一版只在 BSC `chainId=56` 启用。

### 3.3 常用代币门禁

现有“交易对至少一端为常用代币”的规则继续生效：

- 如果用户新选择子币时另一端已经是 BSC 常用代币，保持币对。
- 如果另一端不是常用代币，保留本次新选择的子币，把另一端自动替换为 BSC 默认常用主币；
  当前实现为 BNB。
- 恢复本地保存币对时，不恢复两端均非常用的非法组合。
- 第一版不向新增报价来源提交子币 A 到子币 B 等两端均非常用的请求。
- 不启用当前未支持的 `FROM_OUTPUT_CONVERT`。

现有
[`swap-token-pair-policy.ts`](../../src/ecosystems/evm/features/swap/core/swap-token-pair-policy.ts)
已经实现主体规则，本功能只补充子币相关回归测试，不创建第二套选择状态机。

### 3.4 报价与交易

- 新报价来源 ID 冻结为 `bsc-v2-child`。
- Native Wrap 和 BSC 内盘来源优先级高于该来源。
- 命中子币配置时，本地 V2 路径优先于普通 RouteFi QuoteEngine。
- Handler 返回无流动性时，允许普通 RouteFi 再尝试一次，避免其他 venue 本来可用却被误伤。
- 两个来源都失败后才显示暂无可用路径。
- Handler 返回的路径只有能用现有 RouteFi V2 Route 结构表达时，才生成 executable quote。
- 最终 spender、保护金额、calldata、授权和提交继续使用现有 RouteFi 实现。

## 4. 总体流程

```text
BSC Token List v2
  └─ token.v2Routing
       ├─ routerAddress
       └─ additionalBaseAddresses[]
                    │
                    ▼
轻量子币判定
                    │ 命中任意一端
                    ▼
动态加载 bsc-v2-child-routing chunk
                    │
                    ├─ Native 规范化为 WBNB
                    ├─ 合并常用代币和母币
                    └─ 调用 Handler.findBestV2Route
                                      │
                       ┌──────────────┴──────────────┐
                       ▼                             ▼
                  最优 V2 path                 NO_LIQUIDITY
                       │                             │
                       ▼                             ▼
              构造 RouteFi V2 Route          尝试普通 RouteFi
                       │
                       ▼
            Handler Route-aware 现价/测税
                       │
                       ▼
             现有 FinalQuote 与 SwapExecutor
```

## 5. BSC Handler 配套改动

### 5.1 代码归档

新 BSC Handler 统一迁入：

```text
ca/bsc/
  Handler.sol
  foundry.toml
  README.md
  abi/
  scripts/
  test/
```

实施要求：

1. 以当前 [`contracts/Handler.sol`](../../contracts/Handler.sol) 为迁移基线。
2. 先证明迁移前后现有 ABI、runtime 和 Harness 行为一致。
3. 再增加两个新方法，不重写现有现价、池识别、测税和提款逻辑。
4. 新版本切换后，`ca/bsc/` 成为 BSC Handler 唯一活跃事实源。
5. 新部署必须由用户另行明确确认；本文不授权链上广播。

### 5.2 最优路径方法

建议接口：

```solidity
enum V2RouteStatus {
    OK,
    NO_LIQUIDITY,
    INVALID_REQUEST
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
}

function findBestV2Route(
    V2RouteSearchRequest calldata request
) external view returns (V2RouteSearchResult memory result);
```

金额语义：

- `amountIn > 0 && amountOut == 0`：Exact Input。
- `amountIn == 0 && amountOut > 0`：Exact Output。
- 其他组合返回 `INVALID_REQUEST`。

候选路径：

```text
1 跳：tokenIn -> tokenOut
2 跳：tokenIn -> baseA -> tokenOut
3 跳：tokenIn -> baseA -> baseB -> tokenOut
```

计算规则：

- `maxHops` 第一版固定为 `3`。
- Handler 对 `baseTokens` 去重并过滤零地址、端点和重复 token。
- Exact Input 对候选调用 `getAmountsOut`，选择最终输出最大者。
- Exact Output 对候选调用 `getAmountsIn`，选择初始输入最小者。
- 同结果时优先跳数更少；仍相同时按 path 地址字节序选择。
- 单条路径调用失败或返回异常时忽略该路径，继续尝试其他路径。
- 全部候选失败或没有正金额结果时返回 `NO_LIQUIDITY`。
- 方法只读，不接收 value、不授权、不转账。

### 5.3 指定 Route 现价方法

新增 `getTokenPricesWithRoutes`，复用现有 Route 类型：

- 调用方直接传入已经选中的 Route。
- 方法不再次发现或替换路线。
- 支持最多 3 个连续 V2 池跳。
- 校验 Route 连续性、首尾 token 和 `routeHash`。
- 按各 Pair 的 `token0/token1/getReserves` 与 token decimals 组合 spot。
- 继续使用当前 BSC Handler 的 BNB/USD 锚换算 USD X18。
- 单项失败返回对应状态，不回滚整批。
- 现价只用于展示、缓存和税率 UI，不用于保护金额或授权额度。

现有 `simulateTokenTaxesWithRoutes` 继续负责指定 Route 测税，不新增第三套测税流程。

### 5.4 现有方法保持不变

以下方法的 selector、参数、返回值和行为不得改变：

- `detectTokenPoolTypes`
- `getTokenPrices`
- `simulateTokenTaxes`
- `simulateTokenTaxesWithRoutes`
- `owner`
- `withdrawAllBNB`
- `withdrawAllToken`

新增寻路和现价方法不消费 Handler 的 BNB 预充值余额。

### 5.5 Handler 验证

- 现有 BSC Handler Harness 全部原样通过。
- Exact Input/Output 覆盖直连、1 个母币、2 个中间币和最多 3 跳。
- 覆盖单条 revert、部分路径失败、全部路径失败和异常返回。
- 全部候选失败时稳定返回 `NO_LIQUIDITY`，不向调用方抛出 Router 内部错误。
- 覆盖重复 base、重复 path、零地址、同币和非法金额。
- 现价覆盖单池、两池、三池、反向 token、decimals 差异、零储备和错误 Route。
- Route-aware 测税继续通过严格反向卖出 Route。
- 使用 Pancake V2 和 Uniswap V2 Router 完成 BSC fork/state override 只读样本。
- 合约 runtime 低于 EIP-170 上限。

## 6. Token List v2 前端接入

后台字段的独立交付契约见
[`token-list-v2-routing-upgrade.md`](../backend/token-list-v2-routing-upgrade.md)；
本文不重复后台实现。

### 6.1 数据结构

单个 BSC token 可选：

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

前端类型：

```ts
interface TokenV2Routing {
  readonly routerAddress: Address;
  readonly additionalBaseAddresses: readonly Address[];
}
```

解析规则：

- schema v1 沿用当前 exact-key 规则和行为。
- schema v2 才允许可选 `v2Routing`。
- `routerAddress` 必须是完整非零 EVM 地址。
- `additionalBaseAddresses` 必须包含 1–8 个完整非零地址。
- 大小写不敏感去重，并按地址小写值确定性排序。
- 母币不能等于当前子币。
- 结构错误时拒绝整份 v2 payload，继续使用 last-known-good。
- Token List cache schema 升级，避免复用旧解析结果。

### 6.2 完整 metadata

当前展示列表可能过滤 `visible=false` token。本功能需要拆分：

- 展示 token：继续用于选币弹层。
- 完整路由 metadata：保留所有合法 token，包括 `visible=false` 母币。

完整 metadata 只保存地址、symbol、decimals、visible 和 `v2Routing` 等轻量字段，
不得静态导入 Handler ABI 或报价实现。

## 7. 独立报价来源

### 7.1 注册与触发

在 `QuoteSourceId` 增加 `bsc-v2-child`，通过 `createLazyQuoteSource` 注册：

- `chainId === 56`。
- 输入或输出 token 存在有效 `v2Routing`。
- 币对已经通过至少一端常用代币门禁。
- 不是 Native Wrap。
- 不是 BSC 内盘优先模式。

`supports()` 只能读取轻量 metadata，不加载 Handler ABI、路径构造器或 RouteFi encoder。

新增来源的受控流程：

1. 调用本地 V2 Handler。
2. 成功时返回 `sourceId=bsc-v2-child`。
3. Handler 返回无流动性、功能不可用或路径无法转换为 RouteFi Route 时，委托现有
   `RouteFiOnchainQuoteSource`。
4. 回退结果保留真实 `sourceId=routefi`。

不得修改所有 QuoteSource 共用的全局失败切换语义。

### 7.2 候选参数

命中后：

1. 将 Native sentinel 规范化为 WBNB。
2. 读取当前 BSC 常用代币地址。
3. 合并命中子币的全部直接母币。
4. 过滤零地址、端点、自引用和重复地址。
5. 按地址小写值确定性排序。
6. Router 直接取自命中子币的 `v2Routing.routerAddress`。
7. 固定 `maxHops=3` 调用 Handler。

正常币对门禁下只会命中一个非常用子币。如果异常状态同时命中两个 Router 不同的子币，
本地来源返回不可用并等待币对策略修正，不随机选择 Router。

### 7.3 报价、缓存和过期

- Exact Input 使用 Handler 返回的最大 `amountOut`。
- Exact Output 使用 Handler 返回的最小 `amountIn`。
- 新来源使用独立缓存命名空间，不读写旧 RouteFi route cache。
- 缓存键至少包含 chain、tokenIn、tokenOut、Router、母币集合、方向、主动金额、
  Token List revision 和 Handler identity。
- Router、母币、Token List revision 或 Handler 地址变化时，旧路径、报价和
  executable snapshot 全部失效。
- 切链、改币、改方向、改金额或请求 superseded 后，旧响应不得回写当前状态。

### 7.4 RouteFi FinalQuote

Handler path 中每一组相邻 token 转换为一条连续 V2 Leg：

- Leg 数等于池跳数，最多 3。
- 复用现有 RouteFi Route 类型、`hashRoute` 和 FinalQuote builder。
- 复用现有手续费、滑点、`minOut/maxIn` 和 executable key 逻辑。
- 不使用 UI 展示偏移代替真实 RouteFi 执行金额。
- 无法使用现有 RouteFi V2 结构表达的路径不生成 executable quote，转入普通 RouteFi 回退。
- 为测税生成同池、反序、连续的严格反向 Route。
- 对指定 Route 调用新现价方法和现有 `simulateTokenTaxesWithRoutes`。
- 提交前继续执行现有 `eth_estimateGas`；失败时不拉起钱包。

授权 spender、精准/无限授权、EIP-5792 批量、普通授权发送和交易跟踪均保持现状。

## 8. 独立分包

新增单一 lazy 入口，例如：

```text
src/ecosystems/evm/features/swap/quote-sources/bsc-v2-child/
  index.ts
  source.ts
  handler-client.ts
  path.ts
  routefi-adapter.ts
```

加载要求：

- 普通 BSC 默认币对不请求该 chunk。
- 其他链不请求该 chunk。
- 只有任意一端命中有效子币 metadata 时才动态 import。
- loading 使用现有品牌 Loading，不增加加载文案。
- 空金额可以加载 chunk，但不发 Handler 请求。
- chunk 加载失败时只禁用新增来源，不影响普通 RouteFi。
- 不新增依赖；复用现有 viem、RouteFi 类型和工具。

构建验收：

- 新功能形成独立异步 chunk。
- `index`、`app`、`swap-core` 等首屏 chunk 不静态包含 Handler ABI 和路径实现。
- 普通首屏、跨链 chunk 和总构建预算继续通过现有严格门禁。

## 9. 错误与回退

| 场景 | 行为 |
| --- | --- |
| Token List v1 | 完全保持现有行为 |
| schema v2 普通 token | 完全保持现有 QuoteSource |
| `v2Routing` 结构错误 | 拒绝新 payload，使用 last-known-good |
| chunk 加载失败 | 禁用新增来源，回退普通 RouteFi |
| Router 地址错误或调用异常 | Handler 返回无流动性 |
| 部分候选路径失败 | 忽略失败路径，继续比较 |
| 全部候选失败 | 回退普通 RouteFi；仍失败后显示暂无路径 |
| Handler 新方法不可用 | 禁用新增来源，普通来源继续运行 |
| 路径无法转换为 RouteFi V2 Route | 不生成 executable，回退普通 RouteFi |
| 两端均非常用 | 保留新选择 token，另一端自动换成 BNB |
| 母币 `visible=false` | 不展示，但仍参与候选路径 |
| 后台移除 `v2Routing` | revision 更新后清除相关缓存并恢复普通来源 |

Router、RPC、ABI、候选数量和内部错误只进入脱敏开发日志，不直接展示给用户。

## 10. 实施顺序

1. 将当前 BSC Handler 原样迁入 `ca/bsc/` 并通过现有回归。
2. 实现 `findBestV2Route`、Route-aware 现价方法和 Handler 测试。
3. 增加 Token List v2 类型、parser、fixtures、cache schema 和完整 metadata registry。
4. 补充子币选择、常用币自动替换和恢复状态测试。
5. 注册轻量 `bsc-v2-child` lazy QuoteSource。
6. 实现 Handler client、候选参数和 Exact Input/Output。
7. 打通 Handler path 到现有 RouteFi Route、现价、测税和 FinalQuote。
8. 完成独立缓存、stale response 和 RouteFi 回退。
9. 完成异步分包、首屏和跨链构建门禁。
10. 完成组件、E2E、授权、EIP-5792 和交易回归。
11. 由用户另行确认后部署并只读验收新 Handler。
12. 前端支持 v2 后，再由后台按独立契约发布少量试点配置。
13. 完成人工 BSC 小额真实钱包验收后扩大启用范围。

## 11. 测试矩阵

### 11.1 单元测试

- Token List v1/v2、exact keys、非法地址、重复母币、自引用和超过 8 项。
- `visible=false` 母币保留在 metadata，但不进入选币列表。
- 子币识别、任意一端触发、普通 token 不触发。
- 两端非常用时自动替换、换向、恢复和排行榜快捷购买。
- 候选 base 合并、去重、排序和最多 3 跳。
- Exact Input/Output 最优路径选择。
- Handler 无流动性和普通 RouteFi 回退。
- RouteFi Leg、route hash、严格反向 Route、现价和测税请求。
- 新缓存隔离和 stale response 防回写。

### 11.2 组件与 E2E

- 普通默认币对不下载新增 chunk。
- 选中子币后只下载一次新增 chunk并显示品牌 Loading。
- 子币作为输入和输出均能触发。
- Router 异常时不泄露内部错误。
- Exact Input、Exact Output、换向、改金额和改滑点。
- 切链、切钱包、断开重连和 Token List revision 更新。
- 精准授权、无限授权、EIP-5792 和普通授权路径。
- 选择子币时另一端非常用，自动切换 BNB 且不丢失本次选择。
- 后台从 v2 回滚 v1 后恢复普通 RouteFi，不使用旧路径缓存。

### 11.3 验证命令

```bash
pnpm run lint
pnpm exec tsc --noEmit
pnpm run test
pnpm run validate:handler:bsc
pnpm run build
pnpm run check:first-screen-runtime
pnpm run report:bundle
```

`validate:handler:bsc` 是迁移到 `ca/bsc/` 时需要新增的聚合命令；其余命令均复用当前
`package.json`。若实际脚本名称调整，以最终命令为准并同步本文。

## 12. 发布与回滚

### 12.1 发布

1. 前端先支持 Token List v1/v2，新增来源保持功能关闭。
2. 部署并只读验收新 Handler。
3. 原子更新 BSC Handler 地址、ABI、缓存 schema 和能力标识。
4. 后台发布少量试点子币配置。
5. 开启 `bsc-v2-child`，观察 Handler/RPC 失败率、报价延迟和 RouteFi 回退。
6. 小额真实钱包验证通过后再扩大配置范围。

### 12.2 回滚

- 关闭 `bsc-v2-child` 后恢复普通 RouteFi，不影响 token 展示。
- Handler 地址与 ABI 可原子切回上一版本。
- Token List 回滚 v1 后，前端停止识别子币并清理新来源缓存。
- 不删除历史内容寻址 JSON、Handler 部署记录或验证报告。
- 新来源缓存和 executable snapshot 不得复用到普通 RouteFi。

## 13. 完成定义

- `ca/bsc/` 成为 BSC Handler 唯一活跃事实源。
- 两个新 Handler 方法通过现有回归、BSC fork/state override 和安全审查。
- 现有 Handler 方法 ABI 和行为保持不变。
- 前端正确解析 Token List v1/v2 和子母币配置。
- 任意一端为子币时才加载并触发独立报价来源。
- 两端非常用时保留新选择代币，并自动恢复 BNB 常用币锚。
- Router 异常由 Handler 转换为无流动性，前端不做 Router 预验证。
- 最多 3 跳、多母币、Exact Input/Output、指定 Route 现价和测税闭环通过。
- 最终交易继续使用现有 RouteFi SwapExecutor。
- 普通首屏、普通 BSC token、其他链、授权和交易行为不变。
- 新功能独立分包并通过严格构建与首屏预算。
- 新 Handler 仅在用户明确确认后部署；本文不授权任何链上写入。
