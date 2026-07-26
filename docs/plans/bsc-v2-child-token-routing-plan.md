# BSC V2 子母代币前端接入与 Handler 配套计划

更新时间：2026-07-27

状态：BSC 的 3 个 `V2_LIKE` 模板和 `routeHash` 生成路径已经确认；Handler 使用 V2
Router 独立询价、确定性拼装 Route 的方向成立，但“任意最多 3 个池跳都可执行”和“Router
末项可直接作为用户接收量”两项假设已被链上只读验证推翻。当前样本中，BNB/WBNB 路径可由
RouteFi SwapExecutor 执行，但必须先按实际买入税修正接收量和 `amountOutMin`；USDT
等非 WBNB ERC-20 路径虽然 Router 能报价，却被当前 SwapExecutor 的 Route 拓扑门禁拒绝。实现必须先加入
第 5.4.4、5.6 节的执行拓扑和税后金额门禁，不修改 RouteFi，也不得通过降低
`amountOutMin` 掩盖失败。新 BSC Handler 仍须先按 `ca/<chain>/` 规范迁入 `ca/bsc/`。
本文不授权部署、充值、提款或其他链上写入。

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
2. V2 Router 的 `getAmountsOut/getAmountsIn` 足以计算完整 V2 path 的池内金额，但
   RouteFi 的可执行 `Route` 还要求 `protocolType`、`venueKey`、`adapter`、`pool`、
   `fee`、`adapterData`、`poolHops` 和 `routeHash`。这些字段不必来自 RouteFi 询价；
   对已受支持的 V2 venue，可由正式模板和获胜 path 确定性构造。
3. 任意 Router 可作为后台配置，但新增来源只执行能匹配已验证 RouteFi V2 模板的
   Router。无法匹配模板时返回不可用，不尝试猜测 adapter、venue 或嵌套 RouteFi 询价。
4. Handler 原计划没有限制候选数量、单次 Router 调用 Gas 和返回数据长度；
   任意 Router 可通过耗尽 Gas 或异常 returndata 使整次只读调用失败。
5. 新 `sourceId=bsc-v2-child` 在当前代码中会被 FinalQuote、税率、Allowance、
   Native MAX 和提交刷新分支误判为内盘来源，必须统一引入“RouteFi 可执行来源”能力判断。
6. 当前 BSC Handler 不存在 `withdrawAllToken`；不得把不存在的方法列为兼容基线。
7. Solidity source unit 路径迁移会改变 metadata，因此迁移门禁应比较 ABI 和去 metadata
   后的 executable runtime，不能要求完整 runtime hash 必然相同。
8. “获胜 path 的每个 Pair 都拆成一个 Leg”不是充分条件。当前 SwapExecutor 对
   `USDT -> WBNB -> mother -> child` 三 Leg Route 返回 `NON_BASE_INTERMEDIATE`；
   把后两池压成 `poolHops=2` 的单 Leg 又返回 `POOL_HOPS_TOO_HIGH`。因此 Router 可报价
   不代表 RouteFi 可执行，Handler 必须在候选排序前应用 SwapExecutor 拓扑约束。
9. Pancake Router 对税币返回的是池公式输出，不是收款人实际到账。当前样本按 Router
   结果仅留 1% 滑点会触发 `INSUFFICIENT_OUTPUT`；同一 Route 在极低保护值下能够通过
   只读执行，并在最新复测中观测到实际到账为 Router 结果的 96%。这属于税后金额缺失，不是
   V2 Leg 字段或 `routeHash` 拼装失败。

原“必须扩展 QuoteEngine/Registry 才能物化 Route”的结论不成立，已删除。当前不需要
RouteFi 提供新的询价接口；需要冻结的是现有 SwapExecutor 所接受的 V2_LIKE 模板、
Route hash 算法、SwapExecutor Route 拓扑以及平台费率/取整规则。正式 V2 模板已在
第 5.4.3 节登记；平台费和税后保护金额仍是配置/执行门禁，不得用诊断样本或 UI-only
`0.8%` 偏移代替。

## 1. 目标

在不改变普通 Swap、内盘、Native Wrap、授权和其他链行为的前提下，为 BSC 增加一条
独立、按需加载的 Pancake/Uniswap V2-compatible 子母代币报价路径：

1. 前端从 BSC Token List v2 读取子币的 Router 和母币列表。
2. 当前交易对任意一端为子币时，才加载并触发新增报价来源。
3. 前端把当前币对、BSC 常用代币和子币母币交给 Handler，最多发现 3 个池跳，但只有
   满足当前 SwapExecutor Route 拓扑的候选才能进入排序。
4. Handler 通过配置的 Router 调用 `getAmountsOut/getAmountsIn`，按 RouteFi 平台费语义
   比较完整候选 path 的净接收量或总支付量。
5. Handler 按已冻结的 V2_LIKE 模板把可执行 path 拆成逐池 Leg，计算完整 Route 和
   `routeHash`；Router 金额只作为税前池输出，不再被直接标记为用户净接收量。
6. BNB 买入子币时，复用现有 Route-aware 测税按实际 Route/金额取得税后接收量，再计算
   `amountOutMin` 并执行 SwapExecutor Gas 估算。税后金额不可得时不生成 executable quote。
7. Handler 增加按指定 Route 计算现价的方法；现有 Route-aware 测税 ABI 保持不变。
8. 最终交易继续使用 RouteFi `SwapExecutor`，不新增交易提交器。
9. 新功能运行时代码进入独立异步 chunk，不进入普通首屏静态依赖闭包。

## 2. 职责边界

### 2.1 前端负责

- 兼容 Token List schema v1/v2。
- 解析 `v2Routing.routerAddress` 和 `v2Routing.additionalBaseAddresses`。
- 判断当前币对是否命中子币配置。
- 复用现有常用代币门禁和自动替换规则。
- 按需加载新增报价来源。
- 调用 Handler，消费其返回的完整 RouteFi Route、Router 金额和平台费；再编排同 Route
  测税、保护边界与 Gas 估算。
- 把 Handler 异常或无有效路径统一处理为暂无流动性；已识别子币不调用普通 RouteFi 询价。
- 复用现有授权、EIP-5792、Gas 预估、交易提交和跟踪能力。

### 2.2 Handler 负责

- 接收后台下发的 V2 Router 地址，并要求调用方同时提供与该 Router 匹配的、已经验证的
  RouteFi V2 venue 模板。
- 构造并比较最多 3 跳的候选路径。
- 在调用 Router 前按当前 SwapExecutor 的 Route 拓扑过滤候选；不可执行候选不参与
  “最优路径”比较，不能先选中再依赖前端 Gas 估算兜底。
- Exact Input 使用 `getAmountsOut`，Exact Output 使用 `getAmountsIn`。
- 隔离单条路径调用异常，继续尝试其他候选路径。
- 所有候选路径失败时返回 `NO_LIQUIDITY`。
- 对输入规模、候选总数、单次外部调用 Gas 和 returndata 长度执行硬上限。
- 按调用方提供的 Route 计算现价。
- 不调用 RouteFi `quoteBest*` 或 `quoteRoute*`；Router amounts 是子母币报价事实源。
- 按 SwapExecutor 的正式平台费率和相同整数取整规则计算平台费；税币的 Router 输出必须
  标记为税前预估，不能在缺少 Route-aware 实际到账结果时计算最终保护边界。
- 保持现有现价、测税、权限和提款方法不变。

### 2.3 本计划不负责

- 后台 Router 的录入、人工审核和可信度判断。
- 后台 Token List 发布、Manifest、CDN 或回滚实现。
- 前端预先调用 `eth_getCode`、`factory()`、`WETH()` 或测试 Router 路径。
- 前端扫描 Router bytecode 或验证 Router ABI 来源。
- 维护任意 Router 的品牌白名单；但 RouteFi 可执行模板本身必须按 Router 精确匹配，
  这是执行兼容性配置，不是展示或后台录入白名单。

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

- Router 地址完全来自当前子币的 Token List JSON，作为路径发现和 V2 venue 模板匹配输入。
- 前端不复制 Liquidity DEX 列表，也不按品牌推断执行参数；独立 lazy 来源维护最小、
  版本化的 RouteFi V2 执行模板，并按 Router 完整地址精确匹配。
- 同一个 Router 可以被多个子币复用。
- Handler 只依赖 Router 的标准 V2 方法：

```solidity
getAmountsOut(uint256,address[])
getAmountsIn(uint256,address[])
```

- Router 地址错误、调用 revert、返回异常或全部候选无结果时，Handler 返回无流动性。
- Router 能返回路径不代表 RouteFi SwapExecutor 能执行该路径；Router 无匹配模板时，
  新来源不可用。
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
- 命中子币配置时只使用本地 V2 Handler 报价，不调用不支持该子母币的普通 RouteFi
  `quoteBest*`/`quoteRoute*`。
- Handler 返回无流动性、模板不匹配或构造失败时直接显示暂无可用路径。
- Handler 只有在 Router 命中正式 V2 执行模板、全部 Pair 校验通过、Route hash 和平台费
  均按冻结规则计算完成时，才返回 Route candidate；税后金额和 Gas 门禁通过后才升级为
  executable quote。
- Router 报价成功但 Route 不符合当前 SwapExecutor 拓扑时按不可执行处理；当前已确认的
  `USDT -> WBNB -> mother -> child` 不得进入可用候选。
- 税币必须先得到同一 Route、同一主动金额下的实际税后接收量，再应用用户滑点。不得把
  Router 税前输出直接写入 `amountOut`，也不得通过逐步放宽 `amountOutMin` 直到 Gas
  估算成功。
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
                    └─ 调用 Handler.quoteBestV2Route
                                      │
                       ┌──────────────┴──────────────┐
                       ▼                             ▼
             最优可执行 V2 path              NO_LIQUIDITY
                       │                             │
                       ▼                             ▼
       Handler 按 V2_LIKE 模板构造 Route          暂无路径
                       │
                       ├─ 应用 SwapExecutor 平台费规则
                       └─ 计算 routeHash
                       │ 模板/Pair/计算失败则回退
                       ▼
        Handler Route-aware 现价/同 Route 测税
                       │
                       ├─ 取得税后实际接收量
                       ├─ 计算 amountOutMin / maxAmountIn
                       └─ SwapExecutor eth_estimateGas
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

### 5.2 V2 Route candidate 方法

建议接口：

```solidity
enum V2RouteStatus {
    OK,
    NO_LIQUIDITY,
    UNSUPPORTED_TOPOLOGY,
    INVALID_REQUEST
}

struct V2VenueTemplate {
    address router;
    address factory;
    address adapter;
    bytes32 venueKey;
    uint24 poolFee;
    bytes32 templateId;
}

struct RouteFiFeeConfig {
    uint16 platformFeeBps;
    bytes32 feeConfigId;
}

struct V2RouteSearchRequest {
    address routeHasher;
    address router;
    V2VenueTemplate venue;
    RouteFiFeeConfig feeConfig;
    uint16 slippageBps;
    uint8 feeMode;
    address tokenIn;
    address tokenOut;
    uint256 amountIn;
    uint256 amountOut;
    address childToken;
    address[] directBaseTokens;
    address[] bridgeTokens;
}

struct V2RouteQuote {
    V2RouteStatus status;
    address[] path;
    uint256[] amounts;
    Route route;
    uint256 amountIn;
    uint256 routerAmountOut;
    uint256 requiredAmountIn;
    uint256 feeAmount;
    address feeToken;
    uint256 candidateCount;
    uint256 failedCandidateCount;
}

function quoteBestV2Route(
    V2RouteSearchRequest calldata request
) external view returns (V2RouteQuote memory result);
```

金额语义：

- `amountIn > 0 && amountOut == 0`：Exact Input。
- `amountIn == 0 && amountOut > 0`：Exact Output。
- 其他组合返回 `INVALID_REQUEST`。
- `feeMode` 第一版只接受现有 BSC 规则允许的 `FROM_INPUT=0` 或 `FROM_OUTPUT=1`；
  `FROM_OUTPUT_CONVERT=2` 返回 `INVALID_REQUEST`。
- `routeHasher` 只调用当前 QuoteEngine 的 pure `hashRoute(Route)`，不调用任何询价接口；
  如果后续正式文档冻结完全相同的 hash 算法，可改为 Handler 内部计算并删除该参数。
- `venue` 必须是一个完整、版本化 RouteFi V2 执行模板；`feeConfig` 必须对应当前
  SwapExecutor 的平台费版本。不得从 Token List、Liquidity Profile、UI 偏移或 Router
  返回值拼凑这些字段。
- `routerAmountOut` 是扣除 RouteFi 平台费后的 Router 池公式输出，仍未扣除目标 token
  的 transfer/buy tax。它只用于候选排序和 Route-aware 测税的 `buyExpectedOut`，
  不能直接进入 FinalQuote。
- 第一版对命中买入税的子币只开放 Exact Input。Exact Output 只有在同 Route 的测税证明
  目标 token 无买入税且 Gas 估算通过时才可用，否则返回不可用。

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
- Exact Input 对候选调用 `getAmountsOut`，应用 RouteFi 平台费后选择用户净输出最大者。
- Exact Output 对候选调用 `getAmountsIn`，应用 RouteFi 平台费反推后选择用户总输入最小者。
- 同结果时优先跳数更少；仍相同时按 path 地址字节序选择。
- 每条 Router `staticcall` 使用经 BSC fork 验证后冻结的 Gas 上限，并在复制前检查
  returndata 长度；禁止高层 ABI 解码任意大小的恶意 returndata。
- Router 返回数组长度必须等于 path 长度；首尾金额必须等于应用平台费后的实际 Router
  输入/所需 Router 输出，全部金额必须为正，否则该候选无效。
- 单条路径调用失败、超 Gas 或返回异常时忽略该路径，继续尝试其他路径。
- 全部候选失败或没有正金额结果时返回 `NO_LIQUIDITY`。
- 候选 path 必须先通过第 5.4.4 节的 SwapExecutor 拓扑约束；Router 成功但拓扑不支持时
  计入不可执行候选。只有拓扑失败时返回 `UNSUPPORTED_TOPOLOGY`。
- 获胜 path 必须按第 5.4 节逐跳构造 Leg；任一 Pair 不存在、Pair token/factory 不匹配、
  模板无效或 `hashRoute` 失败时返回不可用，不返回半成品 path。
- 方法只读，不接收 value、不授权、不转账。
- 实现前使用 Pancake V2、Uniswap V2 和恶意 Router Harness 冻结单次 Gas 上限；
  57 个候选的最坏总调用必须低于项目选用 RPC 的稳定 `eth_call` GasCap。

平台费和 Router 金额计算：

| 模式 | Router 报价输入 | Handler 对外金额 |
| --- | --- | --- |
| Exact Input + `FROM_INPUT` | `amountIn - inputFee` | Router 最后一项为 `routerAmountOut` |
| Exact Input + `FROM_OUTPUT` | 原始 `amountIn` | Router 最后一项减 `outputFee` 后为 `routerAmountOut` |
| Exact Output + `FROM_INPUT` | Router 目标为原始 `amountOut` | 对 Router 首项反推含 input fee 的 `requiredAmountIn` |
| Exact Output + `FROM_OUTPUT` | 先反推扣费前 gross output | Router 首项为 `requiredAmountIn` |

- `amountOutMin` 只能在 Handler 返回 Route 后，从 Route-aware 测税得到的税后
  `actualBuyOut` 应用用户滑点计算；不得从 `routerAmountOut` 直接计算。
- `maxAmountIn` 只能从包含平台费的 `requiredAmountIn` 应用用户滑点计算。
- V2 池手续费已经包含在 Router 的 `getAmountsOut/getAmountsIn` 结果中；不得再根据
  `Leg.fee` 重复扣减。
- `feeAmount`、`feeToken` 和整数向上/向下取整必须与当前 SwapExecutor 完全一致。
- 项目的 `0.8%` 是 UI-only 展示偏移，禁止作为 `platformFeeBps` 或保护金额输入。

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

### 5.4 V2_LIKE 模板与完整 Route 构造

子母币不依赖 RouteFi 询价。Handler 使用获胜且拓扑可执行 path 的每一组相邻 token 构造一个单池
V2_LIKE Leg；Router amounts 同时作为报价金额事实源。

#### 5.4.1 已能确定的字段

| 字段 | 构造规则 | 当前依据 |
| --- | --- | --- |
| `protocolType` | 固定 `0`（`V2_LIKE`） | RouteFi 类型、展示文档和现有 Handler 常量一致 |
| `venueKey` | 对模板中的正式 venue 名称计算 `keccak256(bytes(name))` | 当前 `routeFiVenueKey()` 与展示文档 |
| `tokenIn/tokenOut` | `path[i] / path[i + 1]` | 获胜 path |
| `pool` | 模板 Factory 的 `getPair(tokenIn, tokenOut)` | 标准 V2 Factory；必须非零且校验 Pair tokens/factory |
| `fee` | 模板冻结的该 V2 venue fee bps | 不从 Router amounts 反推 |
| `adapterData` | `abi.encode(address[]([tokenIn, tokenOut]))` | 当前 V2 paired-route 解码/反向实现已验证两地址单跳格式 |
| `poolHops` | 固定 `1` | 每个 Leg 只表示一个 Pair |
| `route.poolHopCount` | `legs.length` | 全部 Leg 均为单池 |
| `route.routeHash` | 当前 `hashRoute(Route)` 结果，或其正式等价本地实现 | 不通过询价获得 |

`adapter` 不是从 path、Pair 或 Router 推导的地址，必须来自与 Router/Factory/venueKey/fee
同版本的 RouteFi V2 执行模板。模板不匹配时不得构造 Route。

#### 5.4.2 构造和验证规则

1. 前端 lazy 来源按完整 Router 地址选中唯一版本化 V2 模板，并把模板与请求一起传给
   Handler；Token List 不得提供或覆盖 adapter、factory、fee 或平台费。
2. Handler 要求 `request.router == request.venue.router`，并验证 Router、Factory、adapter
   和 `routeHasher` 都有 runtime code。Handler 只能验证模板内部一致性；模板的正式来源
   由前端 RouteFi Profile 和部署验收负责，最终可执行性仍由 SwapExecutor Gas 估算门禁确认。
3. 获胜 path 按相邻 token 拆为 `path.length - 1` 个 Leg，不把多跳 path 塞进一个 Leg。
4. 每个 Pair 必须存在，Pair 的 `factory/token0/token1` 必须与模板及当前相邻 token 一致。
5. Handler 先把 `routeHash` 置零，再调用 `hashRoute` 得到最终 hash；该调用只做 pure
   哈希，不调用 `quoteBest*` 或 `quoteRoute*`。
6. Handler 返回完整 Route、Router 金额和平台费；前端不再次调用 QuoteEngine
   改写金额或路线，但必须按第 7.1 节完成同 Route 测税和保护边界。
7. 前端按现有 RouteFi FinalQuote 结构生成 `SwapExecutor` calldata，并在拉起钱包前执行
   既有 `eth_estimateGas`。Gas 估算是执行可行性门禁，不是第二次报价。

#### 5.4.3 已确认的 BSC `V2_LIKE` 模板

合约方提供的模板已与 BSC
`VenueRegistry=0xd41458f01cd4ebfa2aC9Fd544c898cbF8CB00BBD`
通过两个公共 RPC 交叉只读确认。名称是 `V2_LIKE`，不是 `V2_LINK`：

| venue | `protocolType` | `venueKey` | `adapter` | `fee` |
| --- | ---: | --- | --- | ---: |
| `PANCAKE_V2` | 0 | `0xbed4079be2b2085074c8e018c29e583ba528d02bf887af9ab44f3ec550095725` | `0x206C705dbA91981a577cAC8C1F804ecA3B513F87` | 25 bps |
| `UNISWAP_V2` | 0 | `0x8a5241480a73bf476e4826ae4372451e49de6306e6b13db57502e69718ef75d0` | `0x206C705dbA91981a577cAC8C1F804ecA3B513F87` | 30 bps |
| `FST_SWAP` | 0 | `0xcd4aa5c68746ecaa98b082baeb17c775c4ef8479124f1e1075dad1edb7261aa8` | `0xf3EDDF427c48fA92a269C984D4BCB5F4Ce0CB494` | 30 bps |

固定规则：

- `venueKey = keccak256(bytes(venueName))`。
- Pancake V2 与 Uniswap V2 共用普通 V2 Adapter；FST Swap 使用 Pair Direct Adapter。
- `fee` 单位是 BPS。
- 单池 Leg 的 `pool` 是对应 Factory `getPair` 返回的 Pair，`poolHops=1`，
  `adapterData=abi.encode(address[]([tokenIn, tokenOut]))`。
- Route 字段确定后，先将 `routeHash` 置零，再调用当前 BSC
  `QuoteEngine=0x704E7698a6E50C896ED1b320dE1d9eFb14C81e95`
  的 pure `hashRoute(Route)`；不调用任何 QuoteEngine 询价方法。
- 最终执行合约是
  `SwapExecutor=0xCdC4ed21b5C3E9E9524C886501fA323EA1726eD6`。

Router、Factory 和 RouteFi 执行 venue 必须分开建模。Pancake V2 当前验证使用
`Router=0x10eD43C718714eb63D5Aa57B78b54704e256024E`、
`Factory=0xcA143Ce32Fe78f1f7019d7d551a6402fC5350c73`。FST Swap 的
`0x9A272d734c5a0d7d84E0a892e891a553e8066dce` 是 Factory，不是 Router；
传统询价 Router 是 `0x1B6C9c20693afDE803B27F8782156c0f892ABC2d`，而 RouteFi 的
FST venue 使用 Pair Direct Adapter，Registry 中 router 字段为零。不得把 Token List 的
询价 Router 机械写入 RouteFi Leg。

仍未冻结的生产门禁：

1. SwapExecutor 实际平台费率、fee token、`FROM_INPUT/FROM_OUTPUT` 的整数取整顺序；
   本次 live Quote 观察到 80 bps 只作为诊断输入，不能据此写死。
2. 每个允许下发的询价 Router 对应 Factory 和上述 venue 模板的版本化映射；当前只完成
   本次 Pancake V2 样本验证。
3. 第 5.4.4 节执行拓扑必须形成合约级规则和回归，不能只依赖最终 Gas 失败。
4. 税后接收量和 `amountOutMin` 的生产计算规则必须完成同 Route 测税向量。

因此当前剩余门禁不是“RouteFi 必须支持子母币询价”，也不是“必须修改 RouteFi”；
而是补齐平台费、执行拓扑和税后保护金额。`.tmp` 历史报价、Liquidity Profile、
UI-only `0.8%` 偏移和单次诊断样本不能单独成为生产参数来源。

#### 5.4.4 SwapExecutor 执行拓扑门禁

Handler 搜索的是“可执行路径”，不是单纯 Router 数学输出最大的路径。当前
SwapExecutor 已通过只读 Gas 估算确认：

- 每个 `V2_LIKE` Leg 必须保持单池 `poolHops=1`；把
  `WBNB -> mother -> child` 压成一个 `poolHops=2` Leg 会返回
  `POOL_HOPS_TOO_HIGH`。
- `USDT -> WBNB -> mother -> child` 拆成 3 个连续单池 Leg 会返回
  `NON_BASE_INTERMEDIATE`，即使所有 Pair、adapter、venue、fee 和 `routeHash` 都正确。
- `WBNB -> mother -> child` 的 2 Leg 路径可以进入实际交换；说明该样本失败点是当前
  SwapExecutor 对非 base 输入 Route 的拓扑限制，不是 child/mother Pair 或 hash 错误。

第一版必须采用保守白名单式拓扑：

1. Native/BNB 输入规范化为 WBNB 后，以及 ERC-20 WBNB 直接输入时，允许已通过向量
   验证的最多 2 个单池 `V2_LIKE` Leg。
2. 其他 ERC-20 输入只允许当前 SwapExecutor 已证明可执行的形状；本次 ETH、USDT、
   USDC、USD1、FIST 的 `input -> WBNB -> mother -> child` 均明确标记为不可执行。
3. 不允许用 `poolHops>1` 压缩路径，也不允许把多个 Pair 伪装为一个单池 Leg。
4. 新形状必须先以完整 Route、真实 `routeHash` 和 SwapExecutor `eth_estimateGas`
   建立回归向量，再加入 Handler；没有向量时返回 `UNSUPPORTED_TOPOLOGY`。
5. Gas 估算仍保留为最终门禁，但 Handler 不得把已知不支持的拓扑返回为“最优路径”。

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

#### 5.6.1 2026-07-27 BSC 只读样本

输入：

- child：`0xabe8f9D58a1A84a11b7E8B2c61f08458586b3a72`（symbol `酷马`，18 decimals）
- mother：`0x671ECbCb89EE3F85E2199294E723D309d98C4444`（symbol `哭哭马`，18 decimals）
- child/mother Pancake Pair：
  `0x4f9fAd62f65fC95d2E33F2a5Fd34785e21f26d35`
- 诊断金额：BNB Exact Input `0.001 BNB`、USDT Exact Input `1 USDT`
- 为复现当前 live 平台费行为，Router 输入临时按 `gross * 9920 / 10000` 计算；80 bps
  来自 live Quote 观察，不是本计划冻结的正式常量。

路径搜索结果：

| 输入 | Handler 候选中的唯一有效 Pancake V2 path | Router 税前输出 |
| --- | --- | ---: |
| BNB | `WBNB -> mother -> child` | 区块 112274551：`445.514519331674367612` child |
| USDT | `USDT -> WBNB -> mother -> child` | 区块 112273893：`749.668528206292992223` child |

三组相关 Pair 均非零，且 `factory/token0/token1` 校验通过：

- USDT/WBNB：`0x16b9a82891338f9bA80E2D6970FddA79D1eb0daE`
- WBNB/mother：`0x8c46930C8A84dC5f8f9F545bE1E255ce41d0b206`
- mother/child：`0x4f9fAd62f65fC95d2E33F2a5Fd34785e21f26d35`

BNB Route 使用 2 个单池 Leg，`routeHash` 为
`0x54dd930e01fc31b06441aba8270ae5608e1998ea4b834a143f5df9fe2f567f90`。
SwapExecutor 只读执行结果：

- `amountOutMin = Router 输出的 99%`：失败，`INSUFFICIENT_OUTPUT`。
- `amountOutMin = 1` 的 `eth_call` 返回实际到账
  `427.693938558407392908` child，恰为该区块 Router 输出的 `96%`。
- 以实际到账再扣 1% 滑点得到
  `amountOutMin=423.416999172823318978` 后，Gas 估算成功：
  `1,038,561 gas`；两个公共 RPC 返回完全一致。

结论：BNB 寻路和 Route 拼装正确，税后修正后的正常 1% 滑点 Gas 估算已成功。生产代码
不得采用任意放宽阈值；必须用同 Route、同主动金额的 `simulateTokenTaxesWithRoutes` 实际
`actualBuyOut` 计算用户展示量和滑点保护，再以正常保护值重新估算 Gas。

USDT Route 使用 3 个单池 Leg，`routeHash` 为
`0xa5bdbca669915b5613e15286bd9e65a32164b69dd2f7200441724e953175a10d`。
即使 `amountOutMin=1`、全部 Pair 校验通过，并通过 state override 注入隔离的 USDT
余额和 Allowance，SwapExecutor 仍返回 `NON_BASE_INTERMEDIATE`。将后两池压成
`poolHops=2` 的 V2 Leg 则稳定返回 `POOL_HOPS_TOO_HIGH`。两个公共 RPC 得到相同错误，
因此当前方案不能把 USDT Router 最优 path 标记为 RouteFi 可执行。

本次仅使用 `eth_call`、`eth_estimateGas` 和 state override，没有签名、广播或链上状态
变更。

#### 5.6.2 BSC 全部 common token 扩展样本

完整复现环境、脚本、地址、候选算法、state override、Route 编码、原始结果和排错说明见
[`../bsc-v2-child-routing-reproduction.md`](../bsc-v2-child-routing-reproduction.md)。

按项目唯一事实源 `src/ecosystems/evm/config/profiles/bsc/tokens.ts` 覆盖 BNB、WBNB、
ETH、USDT、USDC、USD1、FIST。测试区块范围为 `112276171–112276361`；每个输入枚举
7 条受邻接约束的 Pancake V2 候选，均只有表中 1 条 Router 报价成功。所有 ERC-20
输入均已校验 EIP-55、runtime code、symbol 和 decimals；所有 Route 的逐 Pair
`factory/token0/token1` 及 `routeHash` 均通过。

| 输入样本 | 唯一可报价 path | 池跳 | Router 税前输出 | SwapExecutor 结果 |
| --- | --- | ---: | ---: | --- |
| `0.001 BNB` | `WBNB -> mother -> child` | 2 | `444.086231943992805829` | 通过；税后 `426.322782666233093596`，税后再扣 1% 的 Gas 为 `1,038,565` |
| `0.001 WBNB` | `WBNB -> mother -> child` | 2 | `444.086231943992805829` | 通过；税后 `426.322782666233093596`，税后再扣 1% 的 Gas 为 `1,060,464` |
| `0.001 ETH` | `ETH -> WBNB -> mother -> child` | 3 | `1481.905872375096257367` | 失败：`NON_BASE_INTERMEDIATE` |
| `1 USDT` | `USDT -> WBNB -> mother -> child` | 3 | `772.244145330115554128` | 失败：`NON_BASE_INTERMEDIATE` |
| `1 USDC` | `USDC -> WBNB -> mother -> child` | 3 | `773.188655048115842276` | 失败：`NON_BASE_INTERMEDIATE` |
| `1 USD1` | `USD1 -> WBNB -> mother -> child` | 3 | `772.768048423831373029` | 失败：`NON_BASE_INTERMEDIATE` |
| `100 FIST` | `FIST -> WBNB -> mother -> child` | 3 | `18584.124640789548494949` | 失败：`NON_BASE_INTERMEDIATE` |

BNB 与 WBNB 使用完全相同的 2 Leg Route，`routeHash` 均为
`0x54dd930e01fc31b06441aba8270ae5608e1998ea4b834a143f5df9fe2f567f90`；
两者实际到账均为 Router 输出的 `96%`。两个公共 RPC 对成功/失败分类、错误类型和成功
Gas 完全一致，Router 输出的细微差异只来自测试期间池储备变化。

扩展结论：当前 child/mother 配置只能对外声明支持 BNB 和 WBNB 买入。其他 5 个 common
token 虽然 Router 均能找到数学最优路径，但当前 RouteFi SwapExecutor 不支持该 3 Leg
形状，Handler 必须在候选阶段返回 `UNSUPPORTED_TOPOLOGY`，不能展示可交易报价。

- `contracts/` 到 `ca/bsc/` 的 ABI、metadata-stripped runtime 和现有 Harness 迁移门禁通过。
- 现有 BSC Handler Harness 全部原样通过。
- Exact Input 覆盖直连、1 个母币、2 个中间币和最多 3 跳；无税 token 的 Exact Output
  单独覆盖。每个用例必须分别断言“Router 可报价”和“SwapExecutor 拓扑可执行”，不能
  混为一个结果。
- 覆盖单条 revert、部分路径失败、全部路径失败和异常返回。
- 全部候选失败时稳定返回 `NO_LIQUIDITY`，不向调用方抛出 Router 内部错误。
- 覆盖重复 base、重复 path、零地址、同币和非法金额。
- 现价覆盖单池、两池、三池、反向 token、decimals 差异、零储备和错误 Route。
- Route-aware 测税继续通过严格反向卖出 Route。
- 使用 Pancake V2 和 Uniswap V2 Router 完成 BSC fork/state override 只读样本。
- 恶意 Router 覆盖无限循环/超 Gas、revert、短返回、超长返回、错误数组长度和伪造首尾金额。
- V2 模板、Pair、逐跳 Leg、平台费、保护边界和 route hash 均有正式来源及向量测试；
   未适配 Router 稳定返回不可用，不能生成 executable quote。
- 覆盖税币 Router 输出与实际到账差异，验证 `amountOutMin` 只从同 Route 税后实际输出
  计算；禁止以逐步降低保护值作为算法。
- 覆盖 `NON_BASE_INTERMEDIATE`、`POOL_HOPS_TOO_HIGH` 和其他 SwapExecutor Route
  形状门禁，已知不支持的路径在 Handler 候选阶段即排除。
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
或恢复本地币对时，如果远程 token 的子币 metadata 尚未到达，保持该币对报价 pending，
不得抢先调用普通 RouteFi；metadata 到达、revision 变化或 `v2Routing` 被移除后必须在同一
请求上下文重新执行 `supports()`、取消旧请求、清除旧 executable 并触发一次重新报价，
不能要求用户重新选币或改金额。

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

1. 按 Router 选择唯一、版本匹配的 V2 执行模板。
2. 调用 `Handler.quoteBestV2Route`，取得满足已知 SwapExecutor 拓扑的完整 Route、
   Router 税前输出和平台费。
3. 对买入税币调用现有 `simulateTokenTaxesWithRoutes`，以同 Route、同主动金额取得
   `actualBuyOut`，再计算 `amountOutMin`；税后结果不可得时返回不可用。
4. 以完整 Route 和正常保护值执行 SwapExecutor `eth_estimateGas`。
5. 成功时返回 `sourceId=bsc-v2-child`，`raw` 继续映射为完整
   `RouteFiOnchainRawQuote`，以复用现有 FinalQuote 和提交实现。
6. Handler 返回无流动性、不支持拓扑、模板不匹配、Pair/哈希/金额计算失败或功能不可用时，本来源
   返回不可用；不得再调用普通 RouteFi 询价。

不得修改所有 QuoteSource 共用的全局失败切换语义。

### 7.2 候选参数

命中后：

1. 将 Native sentinel 规范化为 WBNB。
2. 将命中子币的全部直接母币作为 `directBaseTokens`。
3. 将当前 BSC 常用代币作为 `bridgeTokens`。
4. 两组分别过滤零地址、端点、自引用和重复地址。
5. 两组分别按地址小写值确定性排序；不得合并为无法区分邻接约束的单一 base 数组。
6. Router 直接取自命中子币的 `v2Routing.routerAddress`。
7. 以 Router 精确匹配 V2 执行模板；不匹配时不调用 Handler，直接返回暂无路径。
8. 传入明确的 `childToken`、feeMode、slippage 和模板，按固定最多 3 跳调用 Handler。

正常币对门禁下只会命中一个非常用子币。如果异常状态同时命中两个 Router 不同的子币，
本地来源返回不可用并等待币对策略修正，不随机选择 Router。

### 7.3 报价、缓存和过期

- Handler 返回的 `routerAmountOut`/总 `requiredAmountIn` 用于候选排序；税币 Exact
  Input 对外 `amountOut` 必须来自同 Route 的税后 `actualBuyOut`，两者不能混用。
- 新来源使用独立缓存命名空间，不读写旧 RouteFi route cache。
- 缓存键至少包含 chain、tokenIn、tokenOut、Router、母币集合、方向、主动金额、
  feeMode、slippage、Token List 内容 hash、Handler identity、V2 模板版本、平台费版本
  和完整 route hash。
- “Token List revision”固定指 BSC Token List entry 的内容 hash/version，不使用全局
  Manifest revision，避免无关静态资源更新清空路径缓存。
- Router、母币、Token List 内容 hash/version 或 Handler 地址变化时，旧路径、报价和
  executable snapshot 全部失效。
- 切链、改币、改方向、改金额或请求 superseded 后，旧响应不得回写当前状态。

### 7.4 RouteFi FinalQuote

Handler 必须按第 5.4 节的已验证模板和执行拓扑构造完整 V2 Route：

- 每个 Leg 是单池且 `poolHops=1`；Route 总池跳最多 3，但只允许第 5.4.4 节已经证明
  可执行的 Leg 拓扑。
- 完整 Leg 字段来自模板、获胜 path 和逐 Pair 校验；`routeHash` 来自 pure `hashRoute`
  或正式等价算法。
- Handler quote 映射为现有 RouteFi Route/QuoteResult 类型并复用 FinalQuote builder。
- 平台费由 Handler 按冻结规则计算；税币的滑点和 `minOut` 在 Route-aware 实际到账结果
  之后计算，前端只做编排和一致性校验，不自行猜税率。
- 不使用 UI 展示偏移代替真实 RouteFi 执行金额。
- 模板、Pair、金额、平台费或 hash 任一项无法验证时不生成 executable quote。
- 用户报价 Route 不一定以 WBNB 为一端。测税必须为目标子币单独执行一次固定样本额的
  `WBNB -> child` Handler 报价，再生成同池、反序、连续的
  `child -> WBNB` Route；不得把任意 `common -> child` 用户 Route 直接冒充测税买入 Route。
- 测税买卖 Route 继续满足现有 Handler 最多 4 legs、每 leg 单池和严格反向约束；
  无法构造时税率返回 unavailable，不阻断正常报价和交易。
- 对指定 Route 调用新现价方法和现有 `simulateTokenTaxesWithRoutes`。
- 提交前继续执行现有 `eth_estimateGas`；`INSUFFICIENT_OUTPUT` 不得触发自动放宽保护值，
  任一失败都不拉起钱包。

授权 spender、精准/无限授权、EIP-5792 批量、普通授权发送和交易跟踪均保持现状。

## 8. 独立分包

新增单一 lazy 入口，例如：

```text
src/ecosystems/evm/domains/quotes/bsc-v2-child/
  index.ts
  source.ts
  handler-client.ts
  v2-template.ts
  quote-mapper.ts
```

QuoteSource 属于当前 `domains/quotes`，不得在 `features/swap` 下创建第二套 QuoteSource
分层。轻量 metadata 判定留在 token/domain 层，重型 Handler ABI、V2 模板和 quote
映射只从上述 lazy 入口加载。

加载要求：

- 普通 BSC 默认币对不请求该 chunk。
- 其他链不请求该 chunk。
- 只有任意一端命中有效子币 metadata 时才动态 import。
- loading 使用现有品牌 Loading，不增加加载文案。
- 空金额可以加载 chunk，但不发 Handler 请求。
- chunk 加载失败时子币报价不可用；普通非子币 RouteFi 不受影响。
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
| chunk 加载失败 | 子币报价不可用；普通非子币 RouteFi 不受影响 |
| Router 地址错误或调用异常 | Handler 返回无流动性 |
| Router 恶意耗 Gas 或返回异常数据 | 单候选失败；硬上限保护整次调用 |
| 部分候选路径失败 | 忽略失败路径，继续比较 |
| 全部候选失败 | 显示暂无路径，不调用普通 RouteFi 询价 |
| Router 可报价但 SwapExecutor 拓扑不支持 | 返回 `UNSUPPORTED_TOPOLOGY`；不生成 executable |
| `NON_BASE_INTERMEDIATE` / `POOL_HOPS_TOO_HIGH` | 视为已知结构性不支持，不自动改写或压缩 Leg |
| Router 输出未包含子币买入税 | 先做同 Route 测税；税后实际输出不可得则不生成 executable |
| 正常 `amountOutMin` 下 Gas 估算失败 | 终止；不得逐步降低保护值重试 |
| Handler 新方法不可用 | 禁用新增来源，普通来源继续运行 |
| Router 没有匹配的 V2 执行模板 | 不调用 Handler；显示暂无路径 |
| 缺少 Router/Factory 模板映射、平台费或 hash 规则 | 该模板保持禁用，不允许用样本值代替 |
| Pair、Route 构造或 hash 失败 | 不生成 executable，显示暂无路径 |
| 两端均非常用 | 保留新选择 token，另一端自动换成 BNB |
| 母币 `visible=false` | 不展示，但仍参与候选路径 |
| 后台移除 `v2Routing` | revision 更新后清除相关缓存并恢复普通来源 |

Router、RPC、ABI、候选数量和内部错误只进入脱敏开发日志，不直接展示给用户。

## 10. 实施顺序

1. 将当前 BSC Handler 及配套脚本、记录统一迁入 `ca/bsc/`，切换全部命令和文档，
   并通过 ABI、metadata-stripped runtime 和现有回归。
2. 将第 5.4.3 节 3 个 V2 template 固化为版本化常量，补齐允许下发的
   Router/Factory 映射和正式平台费/取整规则；用 Pancake V2、Uniswap V2、FST Swap
   和未适配 Router 样本证明“可执行/不可用”边界。
3. 将第 5.4.4 节 SwapExecutor Route 拓扑固化为 Handler 预过滤规则，并为
   `NON_BASE_INTERMEDIATE`、`POOL_HOPS_TOO_HIGH` 建立回归。
4. 冻结 `getTokenPricesWithRoutes` 完整 ABI、逐项状态和 route hash 校验方法。
5. 实现 `quoteBestV2Route`、Route-aware 现价、调用硬上限和恶意 Router Harness。
6. 增加 Token List v2 类型、parser、fixtures、cache schema 和完整 metadata registry。
7. 补充子币选择、常用币自动替换、恢复状态和 metadata 延迟到达后的重新选源测试。
8. 注册轻量 `bsc-v2-child` lazy QuoteSource 和统一 RouteFi 可执行来源能力判断。
9. 实现 Handler client、V2 模板匹配、Exact Input、平台费和 Route 构造；税币 Exact
   Output 保持关闭。
10. 打通完整 Route 到同 Route 测税、税后 `amountOut/minOut`、现价、Preview、
    FinalQuote 和提交前 Handler 重新报价。
11. 完成独立缓存、stale response 和子币失败隔离。
12. 完成异步分包、首屏和跨链构建门禁。
13. 完成组件、E2E、授权、EIP-5792 和交易回归。
14. 由用户另行确认后部署并只读验收新 Handler。
15. 前端支持 v2 后，再由后台按独立契约发布少量试点配置。
16. 完成人工 BSC 小额真实钱包验收后扩大启用范围。

## 11. 测试矩阵

### 11.1 单元测试

- Token List v1/v2、exact keys、非法地址、重复母币、自引用和超过 8 项。
- `visible=false` 母币保留在 metadata，但不进入选币列表。
- 子币识别、任意一端触发、普通 token 不触发。
- 两端非常用时自动替换、换向、恢复和排行榜快捷购买。
- direct base / bridge 分组、去重、排序、邻接规则和最多 3 跳。
- Exact Input 最优路径选择；无税 token 的 Exact Output 单独验证，税币 Exact Output
  保持关闭。
- 候选邻接约束、57 条硬上限、单调用 Gas/returndata 防护和恶意 Router 隔离。
- V2 模板字段来源、Pair 校验、平台费/滑点取整、route hash 和未适配 Router 不可用。
- Router 可报价但 RouteFi 不可执行的拓扑过滤；至少覆盖本次 USDT
  `NON_BASE_INTERMEDIATE` 与多池 Leg `POOL_HOPS_TOO_HIGH` 向量。
- 税币 Router 输出、Route-aware `actualBuyOut`、滑点和 `amountOutMin` 的分层；
  正常保护值失败时不得自动放宽。
- Handler 无流动性时不触发普通 RouteFi 询价。
- RouteFi Leg、route hash、严格反向 Route、现价和测税请求。
- `bsc-v2-child` 在 Allowance、FinalQuote、税率、Native MAX、刷新和提交中统一按
  RouteFi 可执行来源处理，不能落入内盘分支。
- 新缓存隔离和 stale response 防回写。

### 11.2 组件与 E2E

- 普通默认币对不下载新增 chunk。
- 选中子币后只下载一次新增 chunk并显示品牌 Loading。
- 子币作为输入和输出均能触发。
- Router 异常时不泄露内部错误。
- Exact Input、换向、改金额和改滑点；税币 Exact Output 显示不支持，不构造伪报价。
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
2. 试点 Router 的 V2 模板、平台费、route hash、税后保护金额和 SwapExecutor Gas
   估算门禁通过。每个子币必须逐一验证对外宣称支持的常用币输入；当前样本只能证明
   BNB、WBNB 可在税后修正后执行，不能宣称 ETH、USDT、USDC、USD1、FIST 可用。
3. 部署并只读验收新 Handler。
4. 原子更新 BSC Handler 地址、ABI、缓存 schema 和能力标识。
5. 后台发布少量试点子币配置。
6. 开启 `bsc-v2-child`，观察 Handler/RPC 失败率、报价延迟和暂无路径率。
7. 小额真实钱包验证通过后再扩大配置范围。

### 12.2 回滚

- 关闭 `bsc-v2-child` 后恢复发布前行为，不影响 token 展示和普通非子币 RouteFi。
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
- Handler 已按正式 V2 执行模板和已验证 SwapExecutor 拓扑，把“最优可执行 path”变成
  完整 Route；Router 可报价但不可执行的路径不会进入 FinalQuote。
- 子母币流程不调用 RouteFi 询价；`routeHash` 只通过 pure `hashRoute` 生成。
- 税币对外 `amountOut/minOut` 来自同 Route 实际到账结果，不来自 Router 税前末项；
  Gas 失败不会触发自动放宽保护值。
- 已声明支持的输入币、最多 3 跳、多母币、Exact Input、指定 Route 现价和测税闭环通过；
  税币 Exact Output 在有安全模型前保持关闭。
- 候选数量、Router 单调用 Gas、returndata 和最坏总 Gas 均有硬上限及恶意合约回归。
- 最终交易继续使用现有 RouteFi SwapExecutor。
- 普通首屏、普通 BSC token、其他链、授权和交易行为不变。
- 新功能独立分包并通过严格构建与首屏预算。
- 新 Handler 仅在用户明确确认后部署；本文不授权任何链上写入。
