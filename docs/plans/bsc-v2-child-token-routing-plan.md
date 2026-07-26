# BSC V2 子母代币前端接入与 Handler 配套计划

更新时间：2026-07-26

状态：计划审查完成，存在一项实施阻断。新 BSC Handler 必须先按 `ca/<chain>/`
规范迁入 `ca/bsc/`；在 RouteFi 固定 Router/path 到完整可执行 Route 的物化契约冻结前，
不得开始报价来源和交易闭环实现。本文不展开后台管理、静态数据发布或 Router 审核流程，
也不授权部署、充值、提款或其他链上写入。

关联文档：

- [`../project-rules.md`](../project-rules.md)
- [`../routefi-onchain-integration.md`](../routefi-onchain-integration.md)
- [`../ecosystem-runtime-boundary.md`](../ecosystem-runtime-boundary.md)
- [`../performance-budget.md`](../performance-budget.md)
- [`../backend/token-list-v2-routing-upgrade.md`](../backend/token-list-v2-routing-upgrade.md)
- [`../../contracts/README.md`](../../contracts/README.md)
- [`../../ca/README.md`](../../ca/README.md)

## 0. 计划审查结论

原计划方向成立，但直接执行会遇到以下问题，本文已按这些结论修正：

1. `ca/bsc/` 目录草案使用了项目不存在的 Foundry/独立 ABI 布局，与现有
   Base、Ethereum、Arbitrum、PGP、X Layer Handler 规范不一致。
2. V2 Router 的 `getAmountsOut/getAmountsIn` 只返回 token path 和 amounts；
   RouteFi 的可执行 `Route` 还要求 `protocolType`、`venueKey`、`adapter`、`pool`、
   `fee`、`adapterData`、`poolHops` 和 `routeHash`。只有 Router 地址不能安全生成这些字段。
3. 任意 Router 可作为后台发现配置，但不等于该 Router 已被 RouteFi
   `SwapExecutor` 支持。没有正式物化契约时，不能把 Handler path 直接拼成可执行报价。
4. Handler 原计划没有限制候选数量、单次 Router 调用 Gas 和返回数据长度；
   任意 Router 可通过耗尽 Gas 或异常 returndata 使整次只读调用失败。
5. 新 `sourceId=bsc-v2-child` 在当前代码中会被 FinalQuote、税率、Allowance、
   Native MAX 和提交刷新分支误判为内盘来源，必须统一引入“RouteFi 可执行来源”能力判断。
6. 当前 BSC Handler 不存在 `withdrawAllToken`；不得把不存在的方法列为兼容基线。
7. Solidity source unit 路径迁移会改变 metadata，因此迁移门禁应比较 ABI 和去 metadata
   后的 executable runtime，不能要求完整 runtime hash 必然相同。

实施阻断只有第 2–3 项：必须由 RouteFi 合约/接口提供方冻结“指定 Router + token path
如何得到完整 RouteFi Route”的正式规则或接口。若当前 QuoteEngine/Registry 不提供该能力，
应先扩展 RouteFi 合约或后台交付契约；前端不得猜测 adapter、venue、pair、fee、
`adapterData` 或 `routeHash`。

## 1. 目标

在不改变普通 Swap、内盘、Native Wrap、授权和其他链行为的前提下，为 BSC 增加一条
独立、按需加载的 Pancake/Uniswap V2-compatible 子母代币报价路径：

1. 前端从 BSC Token List v2 读取子币的 Router 和母币列表。
2. 当前交易对任意一端为子币时，才加载并触发新增报价来源。
3. 前端把当前币对、BSC 常用代币和子币母币交给 Handler，最多计算 3 个池跳。
4. Handler 通过配置的 Router 调用 `getAmountsOut/getAmountsIn`，返回最优 token path。
5. 前端通过已冻结的 RouteFi 物化契约把最优 path 转为完整 Route，并使用
   `quoteRouteExactInput/quoteRouteExactOutput` 重新校验。
6. Handler 增加按指定 Route 计算现价的方法；现有 Route-aware 测税方法保持不变。
7. 最终交易继续使用 RouteFi `SwapExecutor`，不新增交易提交器。
8. 新功能运行时代码进入独立异步 chunk，不进入普通首屏静态依赖闭包。

## 2. 职责边界

### 2.1 前端负责

- 兼容 Token List schema v1/v2。
- 解析 `v2Routing.routerAddress` 和 `v2Routing.additionalBaseAddresses`。
- 判断当前币对是否命中子币配置。
- 复用现有常用代币门禁和自动替换规则。
- 按需加载新增报价来源。
- 调用 Handler、消费最优路径、物化完整 RouteFi Route，并通过 QuoteEngine 固定路线接口
  取得规范金额和保护边界。
- 把 Handler 异常或无有效路径统一处理为暂无流动性或既定 RouteFi 回退。
- 复用现有授权、EIP-5792、Gas 预估、交易提交和跟踪能力。

### 2.2 Handler 负责

- 接收任意后台下发的 V2 Router 地址。
- 构造并比较最多 3 跳的候选路径。
- Exact Input 使用 `getAmountsOut`，Exact Output 使用 `getAmountsIn`。
- 隔离单条路径调用异常，继续尝试其他候选路径。
- 所有候选路径失败时返回 `NO_LIQUIDITY`。
- 对输入规模、候选总数、单次外部调用 Gas 和 returndata 长度执行硬上限。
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

- Router 地址完全来自当前子币的 Token List JSON，只作为路径发现输入。
- 前端不维护 Router 地址表，也不做 Router 准入检查。
- 同一个 Router 可以被多个子币复用。
- Handler 只依赖 Router 的标准 V2 方法：

```solidity
getAmountsOut(uint256,address[])
getAmountsIn(uint256,address[])
```

- Router 地址错误、调用 revert、返回异常或全部候选无结果时，Handler 返回无流动性。
- Router 能返回路径不代表 RouteFi 能执行该路径；完整 Route 物化或固定路线复核失败时，
  新来源不可用并回退普通 RouteFi。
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
- Handler 返回的路径只有通过正式 RouteFi 物化契约和固定路线复核时，才生成
  executable quote。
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
                    ├─ 分离常用 bridge 和直接母币
                    └─ 调用 Handler.findBestV2Route
                                      │
                       ┌──────────────┴──────────────┐
                       ▼                             ▼
                  最优 V2 path                 NO_LIQUIDITY
                       │                             │
                       ▼                             ▼
           正式物化 RouteFi Route            尝试普通 RouteFi
                       │
                       ▼
         QuoteEngine 固定路线复核金额/边界
                       │ 失败则回退普通 RouteFi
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
  .env.example
  .gitignore
  Handler.sol
  README.md
  remix.config.json
  deployments/bsc-mainnet.json
  scripts/handler-deployment-config.mjs
  scripts/validate-route-aware-price.mjs
  scripts/validate-handler-security.mjs
  scripts/withdraw-handler-assets.mjs
  scripts/withdraw-handler-assets.test.mjs
  test/HandlerValidationHarness.sol
  artifacts/                         # 由标准编译流程生成并校验
```

实施要求：

1. 以当前 [`contracts/Handler.sol`](../../contracts/Handler.sol) 为迁移基线。
2. 迁移 `contracts/README.md` 中的当前部署、历史部署、编译参数、验证记录和提款说明，
   不丢失历史证据。
3. 使用项目现有 `solc standard-json + Remix` 口径；不新增 Foundry 或独立 `abi/`
   事实源。ABI 从同一次标准编译生成的 artifact 读取。
4. 先证明迁移前后现有 ABI、去 Solidity metadata 后的 executable runtime 和 Harness
   行为一致；完整 runtime metadata 因 source unit 路径变化允许不同，但必须记录差异原因。
5. 同步切换 `package.json` 命令、验证脚本导入、README/关联文档和 `.gitignore` 路径；
   禁止 `contracts/` 与 `ca/bsc/` 同时保留两份可编辑活跃源码。
6. 再增加两个新方法，不重写现有现价、池识别、测税和提款逻辑。
7. 新版本切换后，`ca/bsc/` 成为 BSC Handler 源码、artifact、验证、部署记录和运维脚本的
   唯一活跃事实源；`contracts/` 只允许删除或保留明确标记的历史说明，不得继续参与构建。
8. `deployments/bsc-mainnet.json` 在用户部署前保持候选字段为 `null`；历史部署记录迁入
   README 或版本化 deployment 记录，不伪造成新候选部署。
9. 更新 [`../../ca/README.md`](../../ca/README.md)，把 BSC 从 legacy `contracts/`
   边界切换为 `ca/bsc/`。
10. 新部署必须由用户另行明确确认；本文不授权链上广播。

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
    address childToken;
    address[] directBaseTokens;
    address[] bridgeTokens;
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
子币为输入：
  2 跳：tokenIn(child) -> directBase -> tokenOut
  3 跳：tokenIn(child) -> directBase -> bridge -> tokenOut
子币为输出：
  2 跳：tokenIn -> directBase -> tokenOut(child)
  3 跳：tokenIn -> bridge -> directBase -> tokenOut(child)
```

计算规则：

- 第一版固定最多 3 个池跳，ABI 不接受调用方可变 `maxHops`。
- `childToken` 必须严格等于 `tokenIn` 或 `tokenOut` 之一。
- `directBaseTokens` 只接收当前子币配置的直接母币，最多 8 个。
- `bridgeTokens` 只接收 Native 规范化后的 BSC 常用代币，第一版最多 6 个；BSC 常用代币
  数量增加时必须先升级 Handler 容量、缓存 schema 和 Gas 门禁。
- Handler 分别去重两个数组，并过滤零地址、端点、自引用和重复 token。
- 候选总数硬上限为 `1 + 8 + 8 * 6 = 57`；超过上限返回 `INVALID_REQUEST`，
  不静默截断，也不执行部分候选。
- Exact Input 对候选调用 `getAmountsOut`，选择最终输出最大者。
- Exact Output 对候选调用 `getAmountsIn`，选择初始输入最小者。
- 同结果时优先跳数更少；仍相同时按 path 地址字节序选择。
- 每条 Router `staticcall` 使用经 BSC fork 验证后冻结的 Gas 上限，并在复制前检查
  returndata 长度；禁止高层 ABI 解码任意大小的恶意 returndata。
- Router 返回数组长度必须等于 path 长度；Exact Input 的首项必须等于 `amountIn`，
  Exact Output 的末项必须等于 `amountOut`，全部金额必须为正，否则该候选无效。
- 单条路径调用失败、超 Gas 或返回异常时忽略该路径，继续尝试其他路径。
- 全部候选失败或没有正金额结果时返回 `NO_LIQUIDITY`。
- 方法只读，不接收 value、不授权、不转账。
- 实现前使用 Pancake V2、Uniswap V2 和恶意 Router Harness 冻结单次 Gas 上限；
  57 个候选的最坏总调用必须低于项目选用 RPC 的稳定 `eth_call` GasCap。

### 5.3 指定 Route 现价方法

新增 `getTokenPricesWithRoutes`，复用现有 Route 类型。实现前必须冻结完整 ABI，
至少显式包含 `RouteFiContracts`、目标 token、USD 锚 token、Route 和逐项状态结果，
不得只写方法名后在前端与合约两边分别猜参数：

- 调用方直接传入已经选中的 Route。
- 方法不再次发现或替换路线。
- 只支持最多 3 个连续 V2-like 单池 leg；每个 leg 必须 `poolHops=1`。
- 校验 Route 连续性、首尾 token、pool hop 总数、Pair 的 `token0/token1` 和
  `routeHash`。
- `routeHash` 必须与当前 QuoteEngine `hashRoute(route)` 的返回值一致；仅检查非零不算校验。
- 按各 Pair 的 `token0/token1/getReserves` 与 token decimals 组合 spot。
- 目标 token 必须位于 Route 一端；另一端作为 USD 锚。BNB/WBNB 直接使用 BNB/USD，
  其他锚通过当前 BSC Handler 的 RouteFi 锚定逻辑取得 USD 价格，再组合 Route spot。
- 单项失败返回对应状态，不回滚整批。
- 现价只用于展示、缓存和税率 UI，不用于保护金额或授权额度。

现有 `simulateTokenTaxesWithRoutes` 继续负责指定 Route 测税，不新增第三套测税流程。

### 5.4 RouteFi 可执行 Route 物化

这是进入实现前的阻断门禁。Handler 的 `path/amounts` 不是 RouteFi `Route`，不得直接进入
FinalQuote。RouteFi 提供方必须先冻结以下任一方案：

1. QuoteEngine/Registry 提供按指定 Router + path 返回完整 Route 的正式只读接口；或
2. RouteFi 提供任意 V2 Router 的正式 Custom Router adapter 规范，明确
   `protocolType`、`venueKey`、`adapter`、`pool`、`fee`、`adapterData`、`poolHops`
   和 `routeHash` 的来源及验证规则；或
3. 后台契约升级为交付经 RouteFi 审核的执行 metadata，并由 QuoteEngine/Registry
   在链上重新验证。前端仍不得自行维护 Router 白名单。

物化完成后必须调用：

- Exact Input：`quoteRouteExactInput(params, route, slippageBps)`；
- Exact Output：`quoteRouteExactOutput(params, route, slippageBps)`。

只有 QuoteEngine 返回 `ok=true`、route hash 与物化 Route 一致、金额和保护边界完整时，
才生成 `bsc-v2-child` 报价。最终 `amountIn/amountOut/amountOutMin/maxAmountIn`、手续费、
spender 和 calldata 全部来自该次 RouteFi 固定路线结果，Handler/Router 的 amounts 只用于
候选排序，不能直接成为交易保护值。

任意后台 Router 仍可进入发现阶段；若它没有 RouteFi 可执行适配，新增来源返回不可用并
回退普通 RouteFi，不在前端增加品牌白名单。

### 5.5 现有方法保持不变

以下方法的 selector、参数、返回值和行为不得改变：

- `detectTokenPoolTypes`
- `getTokenPrices`
- `simulateTokenTaxes`
- `simulateTokenTaxesWithRoutes`
- `owner`
- `withdrawAllBNB`

当前 BSC Handler 没有 `withdrawAllToken`，本计划不新增该方法。新增寻路和现价方法不消费
Handler 的 BNB 预充值余额。

### 5.6 Handler 验证

- `contracts/` 到 `ca/bsc/` 的 ABI、metadata-stripped runtime 和现有 Harness 迁移门禁通过。
- 现有 BSC Handler Harness 全部原样通过。
- Exact Input/Output 覆盖直连、1 个母币、2 个中间币和最多 3 跳。
- 覆盖单条 revert、部分路径失败、全部路径失败和异常返回。
- 全部候选失败时稳定返回 `NO_LIQUIDITY`，不向调用方抛出 Router 内部错误。
- 覆盖重复 base、重复 path、零地址、同币和非法金额。
- 现价覆盖单池、两池、三池、反向 token、decimals 差异、零储备和错误 Route。
- Route-aware 测税继续通过严格反向卖出 Route。
- 使用 Pancake V2 和 Uniswap V2 Router 完成 BSC fork/state override 只读样本。
- 恶意 Router 覆盖无限循环/超 Gas、revert、短返回、超长返回、错误数组长度和伪造首尾金额。
- RouteFi 物化后的每个字段都有正式来源，固定路线 Exact Input/Output 复核通过；
  未适配 Router 稳定回退，不能生成 executable quote。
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

metadata registry 还必须暴露当前 BSC Token List entry 的内容 hash/version。缓存 token list
或恢复本地币对时，如果子币 metadata 尚未到达，可以暂时走普通 RouteFi；metadata 到达、
revision 变化或 `v2Routing` 被移除后必须在同一请求上下文重新执行 `supports()`、取消旧请求、
清除旧 executable 并触发一次重新报价，不能要求用户重新选币或改金额。

## 7. 独立报价来源

### 7.1 注册与触发

在 `QuoteSourceId` 增加 `bsc-v2-child`，通过 `createLazyQuoteSource` 注册：

- `chainId === 56`。
- 输入或输出 token 存在有效 `v2Routing`。
- 币对已经通过至少一端常用代币门禁。
- 不是 Native Wrap。
- 不是 BSC 内盘优先模式。

`supports()` 只能读取轻量 metadata，不加载 Handler ABI、路径构造器或 RouteFi encoder。

新增统一能力判断（例如 `isRouteFiExecutableSource`），把 `routefi` 和
`bsc-v2-child` 都归类为 RouteFi 可执行来源。FinalQuote builder、Allowance readiness、
税率 Route 准备、Native MAX、QuoteDetails、提交前刷新、EIP-5792 和交易记录不得继续散落
`sourceId === 'routefi'` 的单值判断。

新增来源的受控流程：

1. 调用本地 V2 Handler。
2. 按第 5.4 节物化完整 Route，并调用 RouteFi 固定路线接口重新报价。
3. 成功时返回 `sourceId=bsc-v2-child`，但 `raw` 必须继续使用完整
   `RouteFiOnchainRawQuote`，以复用现有 FinalQuote 和提交实现。
4. Handler 返回无流动性、功能不可用、物化失败或固定路线复核失败时，委托现有
   `RouteFiOnchainQuoteSource`。
5. 回退结果保留真实 `sourceId=routefi`。

不得修改所有 QuoteSource 共用的全局失败切换语义。

### 7.2 候选参数

命中后：

1. 将 Native sentinel 规范化为 WBNB。
2. 将命中子币的全部直接母币作为 `directBaseTokens`。
3. 将当前 BSC 常用代币作为 `bridgeTokens`。
4. 两组分别过滤零地址、端点、自引用和重复地址。
5. 两组分别按地址小写值确定性排序；不得合并为无法区分邻接约束的单一 base 数组。
6. Router 直接取自命中子币的 `v2Routing.routerAddress`。
7. 传入明确的 `childToken`，按固定最多 3 跳调用 Handler。

正常币对门禁下只会命中一个非常用子币。如果异常状态同时命中两个 Router 不同的子币，
本地来源返回不可用并等待币对策略修正，不随机选择 Router。

### 7.3 报价、缓存和过期

- Handler 的最大 `amountOut`/最小 `amountIn` 只决定候选 path；对外报价金额使用
  RouteFi 固定路线复核结果。
- 新来源使用独立缓存命名空间，不读写旧 RouteFi route cache。
- 缓存键至少包含 chain、tokenIn、tokenOut、Router、母币集合、方向、主动金额、
  Token List 内容 hash、Handler identity、RouteFi 物化能力版本和完整 route hash。
- “Token List revision”固定指 BSC Token List entry 的内容 hash/version，不使用全局
  Manifest revision，避免无关静态资源更新清空路径缓存。
- Router、母币、Token List 内容 hash/version 或 Handler 地址变化时，旧路径、报价和
  executable snapshot 全部失效。
- 切链、改币、改方向、改金额或请求 superseded 后，旧响应不得回写当前状态。

### 7.4 RouteFi FinalQuote

Handler path 必须先按第 5.4 节物化并由 QuoteEngine 固定路线复核，不能仅凭相邻 token
自行伪造 V2 Leg：

- Leg 数等于池跳数，最多 3。
- 完整 Leg 字段和 `routeHash` 来自正式 RouteFi 物化契约。
- 复用现有 RouteFi Route 类型、固定路线 quote 结果和 FinalQuote builder。
- 复用现有手续费、滑点、`minOut/maxIn` 和 executable key 逻辑。
- 不使用 UI 展示偏移代替真实 RouteFi 执行金额。
- 无法按正式契约物化或无法通过固定路线复核的路径不生成 executable quote，
  转入普通 RouteFi 回退。
- 用户报价 Route 不一定以 WBNB 为一端。测税必须为目标子币单独执行一次固定样本额的
  `WBNB -> child` 候选搜索、RouteFi 物化和固定路线复核，再生成同池、反序、连续的
  `child -> WBNB` Route；不得把任意 `common -> child` 用户 Route 直接冒充测税买入 Route。
- 测税买卖 Route 继续满足现有 Handler 最多 4 legs、每 leg 单池和严格反向约束；
  无法构造时税率返回 unavailable，不阻断正常报价和交易。
- 对指定 Route 调用新现价方法和现有 `simulateTokenTaxesWithRoutes`。
- 提交前继续执行现有 `eth_estimateGas`；失败时不拉起钱包。

授权 spender、精准/无限授权、EIP-5792 批量、普通授权发送和交易跟踪均保持现状。

## 8. 独立分包

新增单一 lazy 入口，例如：

```text
src/ecosystems/evm/domains/quotes/bsc-v2-child/
  index.ts
  source.ts
  handler-client.ts
  candidate-path.ts
  routefi-materializer.ts
```

QuoteSource 属于当前 `domains/quotes`，不得在 `features/swap` 下创建第二套 QuoteSource
分层。轻量 metadata 判定留在 token/domain 层，重型 Handler ABI、物化器和 RouteFi
固定路线实现只从上述 lazy 入口加载。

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
| Router 恶意耗 Gas 或返回异常数据 | 单候选失败；硬上限保护整次调用 |
| 部分候选路径失败 | 忽略失败路径，继续比较 |
| 全部候选失败 | 回退普通 RouteFi；仍失败后显示暂无路径 |
| Handler 新方法不可用 | 禁用新增来源，普通来源继续运行 |
| 缺少正式 RouteFi 物化契约 | 阻断功能实现，不允许猜测 Route 字段 |
| 路径无法物化或固定路线复核失败 | 不生成 executable，回退普通 RouteFi |
| 两端均非常用 | 保留新选择 token，另一端自动换成 BNB |
| 母币 `visible=false` | 不展示，但仍参与候选路径 |
| 后台移除 `v2Routing` | revision 更新后清除相关缓存并恢复普通来源 |

Router、RPC、ABI、候选数量和内部错误只进入脱敏开发日志，不直接展示给用户。

## 10. 实施顺序

1. 将当前 BSC Handler 及配套脚本、记录统一迁入 `ca/bsc/`，切换全部命令和文档，
   并通过 ABI、metadata-stripped runtime 和现有回归。
2. 与 RouteFi 提供方冻结第 5.4 节物化契约，并用一个 Pancake V2、一个 Uniswap V2
   和一个未适配 Router 样本证明“可执行/回退”边界；未完成时停止后续实现。
3. 冻结 `getTokenPricesWithRoutes` 完整 ABI、逐项状态和 route hash 校验方法。
4. 实现 `findBestV2Route`、Route-aware 现价、调用硬上限和恶意 Router Harness。
5. 增加 Token List v2 类型、parser、fixtures、cache schema 和完整 metadata registry。
6. 补充子币选择、常用币自动替换、恢复状态和 metadata 延迟到达后的重新选源测试。
7. 注册轻量 `bsc-v2-child` lazy QuoteSource 和统一 RouteFi 可执行来源能力判断。
8. 实现 Handler client、候选参数、Exact Input/Output 和 RouteFi 物化/固定路线复核。
9. 打通完整 Route 到现价、测税、Preview、FinalQuote 和提交前重新报价。
10. 完成独立缓存、stale response 和 RouteFi 回退。
11. 完成异步分包、首屏和跨链构建门禁。
12. 完成组件、E2E、授权、EIP-5792 和交易回归。
13. 由用户另行确认后部署并只读验收新 Handler。
14. 前端支持 v2 后，再由后台按独立契约发布少量试点配置。
15. 完成人工 BSC 小额真实钱包验收后扩大启用范围。

## 11. 测试矩阵

### 11.1 单元测试

- Token List v1/v2、exact keys、非法地址、重复母币、自引用和超过 8 项。
- `visible=false` 母币保留在 metadata，但不进入选币列表。
- 子币识别、任意一端触发、普通 token 不触发。
- 两端非常用时自动替换、换向、恢复和排行榜快捷购买。
- direct base / bridge 分组、去重、排序、邻接规则和最多 3 跳。
- Exact Input/Output 最优路径选择。
- 候选邻接约束、57 条硬上限、单调用 Gas/returndata 防护和恶意 Router 隔离。
- RouteFi Route 物化字段来源、固定路线复核、未适配 Router 回退。
- Handler 无流动性和普通 RouteFi 回退。
- RouteFi Leg、route hash、严格反向 Route、现价和测税请求。
- `bsc-v2-child` 在 Allowance、FinalQuote、税率、Native MAX、刷新和提交中统一按
  RouteFi 可执行来源处理，不能落入内盘分支。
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
pnpm run validate:handler:bsc:price
pnpm run validate:handler:bsc:security:candidate
pnpm run validate:handler:bsc
pnpm run test:handler:bsc-withdraw
pnpm run build
pnpm run check:first-screen-runtime
pnpm run report:bundle
```

上述 BSC Handler 命令在迁移到 `ca/bsc/` 时按其他链命名规则新增；
`validate:handler-price`、`validate:handler-tax`、`test:handler-withdraw` 和
`withdraw:handler-bnb` 同步迁移或改为明确的兼容别名，不能继续指向 `contracts/`。
部署后另设 `validate:handler:bsc:funded`，候选验证不得冒充真实 funded 验收。

## 12. 发布与回滚

### 12.1 发布

1. 前端先支持 Token List v1/v2，新增来源保持功能关闭。
2. RouteFi 物化契约和试点 Router 的固定路线复核门禁通过。
3. 部署并只读验收新 Handler。
4. 原子更新 BSC Handler 地址、ABI、缓存 schema 和能力标识。
5. 后台发布少量试点子币配置。
6. 开启 `bsc-v2-child`，观察 Handler/RPC 失败率、报价延迟和 RouteFi 回退。
7. 小额真实钱包验证通过后再扩大配置范围。

### 12.2 回滚

- 关闭 `bsc-v2-child` 后恢复普通 RouteFi，不影响 token 展示。
- Handler 地址与 ABI 可原子切回上一版本。
- Token List 回滚 v1 后，前端停止识别子币并清理新来源缓存。
- 不删除历史内容寻址 JSON、Handler 部署记录或验证报告。
- 新来源缓存和 executable snapshot 不得复用到普通 RouteFi。

## 13. 完成定义

- `ca/bsc/` 成为 BSC Handler 唯一活跃事实源。
- `contracts/` 不再被 BSC Handler 构建、验证、提款或文档入口引用。
- 两个新 Handler 方法通过现有回归、BSC fork/state override 和安全审查。
- 现有 Handler 方法 ABI 和行为保持不变。
- 前端正确解析 Token List v1/v2 和子母币配置。
- 任意一端为子币时才加载并触发独立报价来源。
- 两端非常用时保留新选择代币，并自动恢复 BNB 常用币锚。
- Router 异常由 Handler 转换为无流动性，前端不做 Router 预验证。
- Handler path 已通过正式 RouteFi 物化契约变成完整 Route，并由
  `quoteRouteExactInput/quoteRouteExactOutput` 复核；不存在前端猜测字段。
- 最多 3 跳、多母币、Exact Input/Output、指定 Route 现价和测税闭环通过。
- 候选数量、Router 单调用 Gas、returndata 和最坏总 Gas 均有硬上限及恶意合约回归。
- 最终交易继续使用现有 RouteFi SwapExecutor。
- 普通首屏、普通 BSC token、其他链、授权和交易行为不变。
- 新功能独立分包并通过严格构建与首屏预算。
- 新 Handler 仅在用户明确确认后部署；本文不授权任何链上写入。
