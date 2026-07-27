# EVM V2 子母代币直连 Router 与链级 Handler 配套计划

更新时间：2026-07-27

状态：方案已重新设计，待实施；首个计划链为 BSC，其新 Handler 仍处于待开发状态。
旧方案中 Handler 构造 RouteFi `Route`、`V2_LIKE`
Leg、`routeHash` 并交给 RouteFi `SwapExecutor` 执行的方向已经废弃。新方案由 Handler
使用 Token List `v2Routing.routerAddress` 只读询价和寻找最优 V2 path，返回同一 Router
交易方法所需参数；前端完成授权、Gas 预估并直接向该 Router 提交交易。Handler 现有方法
继续保持 ABI 和行为不变。新 Handler 地址与 ABI 必须按链配置；新 BSC Handler 仍须先按
`ca/<chain>/` 规范迁入 `ca/bsc/`。
本文不授权部署、充值、提款或其他链上写入。

关联文档：

- [`../project-rules.md`](../project-rules.md)
- [`../ecosystem-runtime-boundary.md`](../ecosystem-runtime-boundary.md)
- [`../performance-budget.md`](../performance-budget.md)
- [`../backend/token-list-v2-routing-upgrade.md`](../backend/token-list-v2-routing-upgrade.md)
- [`../../contracts/README.md`](../../contracts/README.md)
- [`../../ca/README.md`](../../ca/README.md)

## 0. 本次重设计结论

1. `v2Routing.routerAddress` 是子币路径的唯一 V2 询价地址、allowance spender 和交易地址。
2. Handler 不再接收或构造 RouteFi `Route`，不再生成 `V2_LIKE` Leg、Adapter、
   VenueKey、Pool、`adapterData`、`poolHops` 或 `routeHash`。
3. 子币 V2 流程不调用 RouteFi `QuoteEngine`、`SwapExecutor`、`quoteBest*`、
   `quoteRoute*`、`hashRoute` 或任何 RouteFi Adapter。
4. 当前链的新 Handler 基于该链常用代币与 `v2Routing.additionalBaseAddresses` 枚举最多 3 个
   池跳；Exact Input 通过 `getAmountsOut` 选择最大输出，Exact Output 通过
   `getAmountsIn` 选择最小输入。
5. Handler 返回获胜 path、报价金额和同一 Router 的交易方法所需结构化参数。
6. Handler 增加指定 Router/path 的现价方法；该方法不重新寻路。
7. 第一版同时支持 Exact Input 与 Exact Output；Exact Input 使用
   `SupportingFeeOnTransferTokens` 方法族，Exact Output 使用标准 V2 Exact Output 方法族。
8. 前端执行滑点在用户滑点外增加 100 BPS，但只能应用一次；Handler 接收
   已合并的 `effectiveSlippageBps`。
9. Handler 现有池识别、现价、RouteFi 测税、权限和提款方法保持 ABI 与行为不变。
10. Token List parser 不按 `schemaVersion` 决定准入，也不把 `v2Routing` 写死为 BSC；
    `v2Routing` 只声明候选 metadata，实际支持由当前链配置的新 Handler 合约返回状态决定。

旧计划中的 RouteFi V2 模板、SwapExecutor 拓扑门禁、RouteFi 平台费、Route-aware
执行测税和 `routeHash` 章节全部作废，不得在实施时从 Git 历史恢复。

## 1. 目标

在不改变普通 RouteFi Swap、内盘、Native Wrap、Liquidity 和既有 Handler 功能的前提下，
为 EVM 子母代币增加可按链启用的独立 V2 交易来源；第一阶段只开发和验证 BSC：

1. 前端按字段能力解析 Token List；`schemaVersion` 可省略且不参与功能判断。
2. 任意 EVM 链的 token 都可携带 `v2Routing`，但只有当前链已配置并部署新 Handler 时
   才尝试加载该来源。
3. 前端把当前链常用代币、附加 Base、Router、端点、金额、收款人、截止时间和有效滑点
   传给 Handler。
4. Handler 最多搜索 3 个池跳：Exact Input 选择输出量最大的有效 path，Exact Output
   选择输入量最小的有效 path。
5. Handler 返回 Router、path、各跳金额、报价输入/输出、`amountOutMin`/`amountInMax`、
   交易方法类型、方法参数和原生币 `value`。
6. 前端对 ERC-20 输入授权 `routerAddress`，执行 `eth_estimateGas` 后直接调用同一地址。
7. Handler 可按指定 path 批量计算 Route Rate，供价格展示、缓存和刷新使用。
8. 新功能独立分包，不进入普通首屏静态依赖闭包。

## 2. 职责边界

### 2.1 Token List 负责

- `v2Routing` 存在表示该 token 是 V2 子币路由候选，不等于当前链已启用。
- `routerAddress` 同时用于 quote、approve 和 swap，不另设第二个 Router。
- `additionalBaseAddresses` 提供额外路由 Base。
- 后台发布前人工确认 Router 的目标链、来源、runtime、Exact Input/Exact Output
  报价与交易方法。
- Token List 不发布 Factory、Pair、fee、税率、滑点、方法 selector、实时价格或 path。

### 2.2 前端负责

- 不按 Token List `schemaVersion` 分支，并保留任意 EVM 链的完整 `v2Routing` metadata。
- 从 `common-tokens.ts` 取得当前链常用代币，不维护第二份地址表。
- 从链级 `handlerProfile.v2RoutingHandler` 取得新 Handler；`planned`、缺失配置或没有
  已部署地址时不得调用旧 Handler 或零地址。
- 把 Native 端点规范化为 wrapped native，并显式传递 `nativeIn/nativeOut`。
- 只计算一次：

```text
effectiveSlippageBps = userSlippageBps + 100
```

- 调用 Handler 取得最优 path 和交易参数。
- ERC-20 输入时把 `routerAddress` 作为 spender。
- 把同一个 `routerAddress` 作为交易 `to`。
- 交易前强制执行当前钱包、账户、Router、calldata 和 value 的 `eth_estimateGas`；
  确定性 revert 不得自动降低 `amountOutMin` 或提高 `amountInMax`。
- 复用精准授权、无限授权、EIP-5792、Gas Price、余额、Native MAX、交易跟踪和 receipt
  刷新能力。

### 2.3 新 V2 Routing Handler 负责

- 接收调用方传入的 Router、端点、常用代币和附加 Base。
- 校验 Router 非零且存在 runtime code；只有 Native 输入/输出时才要求 wrapped native
  getter 匹配。
- 构造并比较最多 3 个池跳的 Exact Input/Exact Output path。
- Exact Input 候选调用 `routerAddress.getAmountsOut`，Exact Output 候选调用
  `routerAddress.getAmountsIn`。
- 隔离单条候选的 revert、超 Gas、异常 returndata 和非法 amounts。
- Exact Input 选择最终输出最大者，Exact Output 选择初始输入最小者；相同时优先 hop
  更少，再按 path 字节序选择。
- 根据获胜 path 和 `effectiveSlippageBps` 计算 `amountOutMin` 或 `amountInMax`。
- 根据 Native/ERC-20 方向返回交易方法类型、共享参数和 `value`。
- 按指定 path 计算 Route Rate，不得在现价方法内换路。
- 保持所有现有 external/public 方法不变。

### 2.4 链级 Handler 配置

新 Handler 与现有价格/测税 Handler 能力放在同一链级 Profile 中，但使用独立字段，
不能根据 Token List、旧 Handler 地址或链 ID 推导：

```ts
type EvmV2RoutingHandlerProfile =
  | { status: 'planned' }
  | {
      status: 'deployed';
      address: `0x${string}`;
      abiVersion: string;
    };

interface EvmHandlerProfile {
  // existing Handler fields...
  v2RoutingHandler?: EvmV2RoutingHandlerProfile;
}
```

当前登记：

| 链 | chainId | 状态 | 新 Handler 地址 | 运行时行为 |
| --- | ---: | --- | --- | --- |
| BSC Mainnet | 56 | `planned` | 无，待开发和部署 | 保留 `v2Routing` metadata，但不启用来源 |

后续链只有在完成合约开发、部署、只读验收并把配置原子切换为 `deployed` 后才进入候选。
`deployed` 只表示可调用；具体 token、Router、路径是否支持仍以新 Handler 的结构化状态为准。

### 2.5 本计划不负责

- 修改任意 V2 Router。
- 为 Router 建立品牌白名单。
- 在 Handler 内固化 Router、母币或常用币地址。
- 通过 RouteFi 询价或执行子币交易。
- 自动探测或补偿 Router 管理费、平台费或 token 税。
- Gas 失败后自动放宽滑点。
- 部署、充值、提款或真实交易。

## 3. 已冻结的产品规则

### 3.1 子币、Router 与 Base

- `v2Routing` 存在即表示子币，不另设 `isChild`。
- 一个子币配置一个 Router，可以配置 1–8 个附加 Base。
- 附加 Base 必须存在于同链 Token List；允许 `visible=false`。
- 只读取一层 `additionalBaseAddresses`，不递归展开。
- 两端都带 `v2Routing` 时第一版返回不支持；现有常用代币门禁也不允许把两个非常用子币
  组成交易对。
- 常用代币与附加 Base 按地址去重；Native sentinel 不进入 path，只保留 wrapped native。
- Router 地址只来自当前 Token List revision，不能从 Liquidity 配置或品牌推断。
- 同一地址贯穿 quote、allowance、Gas estimate 和 transaction。

第一版要求 Router 至少兼容：

```solidity
interface IV2RoutingRouter {
    function WETH() external view returns (address);

    function getAmountsOut(
        uint256 amountIn,
        address[] calldata path
    ) external view returns (uint256[] memory amounts);

    function getAmountsIn(
        uint256 amountOut,
        address[] calldata path
    ) external view returns (uint256[] memory amounts);

    function swapExactETHForTokensSupportingFeeOnTransferTokens(
        uint256 amountOutMin,
        address[] calldata path,
        address to,
        uint256 deadline
    ) external payable;

    function swapExactTokensForETHSupportingFeeOnTransferTokens(
        uint256 amountIn,
        uint256 amountOutMin,
        address[] calldata path,
        address to,
        uint256 deadline
    ) external;

    function swapExactTokensForTokensSupportingFeeOnTransferTokens(
        uint256 amountIn,
        uint256 amountOutMin,
        address[] calldata path,
        address to,
        uint256 deadline
    ) external;

    function swapETHForExactTokens(
        uint256 amountOut,
        address[] calldata path,
        address to,
        uint256 deadline
    ) external payable returns (uint256[] memory amounts);

    function swapTokensForExactETH(
        uint256 amountOut,
        uint256 amountInMax,
        address[] calldata path,
        address to,
        uint256 deadline
    ) external returns (uint256[] memory amounts);

    function swapTokensForExactTokens(
        uint256 amountOut,
        uint256 amountInMax,
        address[] calldata path,
        address to,
        uint256 deadline
    ) external returns (uint256[] memory amounts);
}
```

BSC ABI 沿用历史 `ETH` 方法名，产品文案仍使用 BNB。Native 输入/输出时 Handler 读取
`WETH()` 并要求与调用方传入的 wrapped native 一致；纯 ERC-20 路径不因 Router 使用
其他 wrapped token 语义而提前拒绝。缺失所需方法、runtime 为空、Native 路径的 `WETH()`
不匹配、报价异常或 Gas revert 均视为当前来源不可用。

### 3.2 常用代币门禁

- 现有“EVM Swap 至少一端为当前链常用代币”规则继续生效。
- 选择子币时，如果另一端不是当前链常用代币，保留子币并把另一端替换为该链默认输出币。
- 恢复历史币对时不恢复两端均非常用的非法组合。
- Handler 请求中的 `commonTokens` 是 `common-tokens.ts` 去 Native、保留 wrapped native
  后的结果。

### 3.3 报价、滑点和交易

- 来源 ID 使用跨链名称 `evm-v2-child`，chainId 必须进入所有上下文和缓存 key。
- Native Wrap 和当前链内盘优先于该来源。
- 命中子币配置时不调用普通 RouteFi `quoteBest*` 或 `quoteRoute*`。
- 第一版同时支持 Exact Input 与 Exact Output。
- 执行保护值：

```text
effectiveSlippageBps = userSlippageBps + 100
amountOutMin = floor(quotedAmountOut × (10000 - effectiveSlippageBps) / 10000)
amountInMax = ceil(quotedAmountIn × (10000 + effectiveSlippageBps) / 10000)
```

- `effectiveSlippageBps` 必须小于 10000。
- Router 自身费用和 token tax 未必体现在 `getAmountsOut/getAmountsIn`。100 BPS
  是固定缓冲，不是
  税率证明，也不保证任意高税 token 成功。
- Handler 和前端都不得在 Gas 失败后继续降低 `amountOutMin` 或提高 `amountInMax`。
- Exact Output 没有标准 Fee-on-Transfer 兼容方法；涉及 Router 额外扣费或税币时可能
  无法执行，必须由当前 calldata 的 Gas 预估门禁拒绝，不能静默改成 Exact Input。
- 最终可执行性以当前 calldata 的 `eth_estimateGas` 成功为门禁。

## 4. 总体流程

```text
EVM Token List
  └─ token.v2Routing
       ├─ routerAddress
       └─ additionalBaseAddresses[]
                    │
                    ▼
      当前链新 Handler 配置判定
       │              │                │
   无 metadata     planned/缺失        deployed
       │              │                │
       └──────────────┴──► 原有来源     ▼
                              动态加载 evm-v2-child
                                │
                     ├─ common-tokens.ts
                     ├─ Native -> wrapped native
                     ├─ 合并 additional Base
                     └─ effective slippage
                                │
                                ▼
                   Handler.quoteBestV2Route
                       │                  │
                    最优 path         无有效 path
                       │                  │
                       ▼                  ▼
                 V2 交易参数           暂无路径
                       │
             ├─ allowance(routerAddress)
             ├─ eth_estimateGas(routerAddress)
             └─ wallet transaction
```

指定 path 现价独立调用 `Handler.getV2RoutePrices`，不参与交易参数生成。

## 5. 首个 BSC Handler 配套改动

### 5.1 统一归档

新 BSC Handler 统一迁入：

```text
ca/bsc/
  .env.example
  .gitignore
  Handler.sol
  README.md
  remix.config.json
  deployments/bsc-mainnet.json
  scripts/
  test/
  artifacts/
```

要求：

1. 以 [`contracts/Handler.sol`](../../contracts/Handler.sol) 为迁移基线。
2. 使用现有 `solc standard-json + Remix`，不新增 Foundry。
3. 先证明迁移前后旧 ABI、去 metadata runtime 和 Harness 行为一致。
4. 再追加两个新只读方法，不重写旧功能。
5. `ca/bsc/` 成为唯一活跃源码，`contracts/` 不保留第二份可编辑 Handler。
6. 同步切换 package scripts、验证脚本、部署记录、README 和 `.gitignore`。
7. 用户部署前候选地址保持 `null`。

### 5.2 最优路径与交易参数方法

建议冻结 ABI：

```solidity
enum V2RoutingStatus {
    OK,
    NO_LIQUIDITY,
    INVALID_REQUEST,
    UNSUPPORTED_ROUTER
}

enum V2SwapMethod {
    EXACT_NATIVE_FOR_TOKENS_SUPPORTING_FOT,
    EXACT_TOKENS_FOR_NATIVE_SUPPORTING_FOT,
    EXACT_TOKENS_FOR_TOKENS_SUPPORTING_FOT,
    NATIVE_FOR_EXACT_TOKENS,
    TOKENS_FOR_EXACT_NATIVE,
    TOKENS_FOR_EXACT_TOKENS
}

enum V2QuoteKind {
    EXACT_INPUT,
    EXACT_OUTPUT
}

struct V2RouteSearchRequest {
    V2QuoteKind quoteKind;
    address router;
    address wrappedNative;
    address tokenIn;
    address tokenOut;
    address childToken;
    uint256 amountSpecified;
    uint16 effectiveSlippageBps;
    address recipient;
    uint40 deadline;
    bool nativeIn;
    bool nativeOut;
    address[] commonTokens;
    address[] additionalBaseAddresses;
}

struct V2SwapParameters {
    V2SwapMethod method;
    address router;
    uint256 quotedAmountIn;
    uint256 quotedAmountOut;
    uint256 amountIn;
    uint256 amountOut;
    uint256 amountOutMin;
    uint256 amountInMax;
    address[] path;
    address recipient;
    uint40 deadline;
    uint256 value;
}

struct V2RouteQuote {
    V2RoutingStatus status;
    V2SwapParameters swap;
    uint256[] amounts;
    uint16 candidateCount;
    uint16 failedCandidateCount;
}

function quoteBestV2Route(
    V2RouteSearchRequest calldata request
) external view returns (V2RouteQuote memory result);
```

输入校验：

- Router、wrapped native、tokenIn、tokenOut、childToken、recipient 均非零。
- tokenIn/tokenOut 是 path 使用的 ERC-20 地址，Native 方向由布尔值表达。
- `childToken` 必须严格等于 tokenIn 或 tokenOut 之一。
- `nativeIn` 和 `nativeOut` 不能同时为真。
- Native in/out 端点必须等于 wrapped native。
- `amountSpecified > 0`，`effectiveSlippageBps < 10000`。Exact Input 时
  `amountSpecified` 是固定输入，Exact Output 时是固定输出。
- deadline 不早于当前区块，并设置最大未来窗口。
- common 和 additional Base 分别设置容量上限；超限返回 `INVALID_REQUEST`。

附加 Base 固定作为与子币相邻的母币，常用代币只作为非子币端与母币之间的 bridge。
候选路径固定为：

```text
1 hop:
  tokenIn -> tokenOut

子币为 tokenOut:
  2 hops: tokenIn -> additionalBase -> child
  3 hops: tokenIn -> commonBase -> additionalBase -> child

子币为 tokenIn:
  2 hops: child -> additionalBase -> tokenOut
  3 hops: child -> additionalBase -> commonBase -> tokenOut
```

`commonTokens` 与 `additionalBaseAddresses` 分别去重；生成前删除零地址、端点、自引用和
跨数组重复项，path 内不能出现重复 token。第一版 `commonTokens` 最多 8 项、
`additionalBaseAddresses` 最多 8 项，因此候选总数最多
`1 + 8 + 8 × 8 = 73`。超过任一上限返回 `INVALID_REQUEST`，不得静默截断，也不能由
调用方提高最大 hops。

每条候选使用带 Gas 上限的 `staticcall`：Exact Input 调用 Router `getAmountsOut`，
数组必须满足 `amounts[0] == amountSpecified`，按最终输出最大选择；Exact Output 调用
`getAmountsIn`，数组必须满足 `amounts[last] == amountSpecified`，按初始输入最小选择。
returndata 在复制和 ABI 解码前先检查长度；数组长度必须等于 path 长度且所有金额为正。
单条失败继续其他候选。主指标相同时，依次按 hop 更少、path 字节序选择。

交易参数：

- Exact Input Native in：`EXACT_NATIVE_FOR_TOKENS_SUPPORTING_FOT`，`value=amountIn`。
- Exact Input Native out：`EXACT_TOKENS_FOR_NATIVE_SUPPORTING_FOT`，`value=0`。
- Exact Input ERC-20 到 ERC-20：
  `EXACT_TOKENS_FOR_TOKENS_SUPPORTING_FOT`，`value=0`。
- Exact Output Native in：`NATIVE_FOR_EXACT_TOKENS`，`value=amountInMax`。
- Exact Output Native out：`TOKENS_FOR_EXACT_NATIVE`，`value=0`。
- Exact Output ERC-20 到 ERC-20：`TOKENS_FOR_EXACT_TOKENS`，`value=0`。
- `quotedAmountIn = amounts[0]`，`quotedAmountOut = amounts[last]`。
- Exact Input 设置 `amountIn = amountSpecified`、`amountOut = 0`；Exact Output 设置
  `amountIn = 0`、`amountOut = amountSpecified`。未适用的保护字段同样返回 `0`。
- Exact Input 的 `amountOutMin` 按 effective slippage 向下取整；Exact Output 的
  `amountInMax` 按 effective slippage 向上取整。
- Handler 只返回结构化参数，不返回 Router 提供的 calldata，也不执行 swap。
- 前端用固定本地 ABI 按 method 编码，并断言交易 `to` 等于返回 Router。

### 5.3 指定 path 现价方法

建议冻结批量 ABI：

```solidity
enum V2RoutePriceStatus {
    OK,
    INVALID_REQUEST,
    UNSUPPORTED_ROUTER,
    QUOTE_FAILED
}

struct V2RoutePriceRequest {
    address router;
    address[] path;
    uint256 amountIn;
    uint8 tokenInDecimals;
    uint8 tokenOutDecimals;
}

struct V2RoutePriceResult {
    V2RoutePriceStatus status;
    uint256 amountIn;
    uint256 amountOut;
    uint256 priceX18;
}

function getV2RoutePrices(
    V2RoutePriceRequest[] calldata requests
) external view returns (V2RoutePriceResult[] memory results);
```

语义：

- 调用方传入已经选中的 Router 和 path，方法不重新寻路。
- path 长度为 2–4 个 token，`amountIn > 0`。
- 每项调用 `router.getAmountsOut(amountIn, path)`。
- `amountOut` 是指定名义金额、指定 path 的当前报价。
- decimals 归一化：

```text
priceX18 =
  amountOut × 10^tokenInDecimals × 1e18
  / (amountIn × 10^tokenOutDecimals)
```

- 这是包含池费和指定金额价格影响的 Route Rate，不冒充零冲击 reserve spot。
- 单项失败返回状态，不回滚整批。
- 结果只用于展示和缓存，不用于 `amountOutMin` 或交易。

### 5.4 现有功能保持不变

以下能力必须保持现有 ABI、权限和行为：

- owner；
- `withdrawAllBNB`；
- `detectTokenPoolTypes`；
- `getTokenPrices`；
- `simulateTokenTaxes`；
- `simulateTokenTaxesWithRoutes`；
- FourMeme、OpenFour、Flap、RouteFi 现价与测税逻辑；
- Chainlink、decimals、池读取和错误语义。

不删除、不改名、不重排现有 external/public ABI。新方法不得依赖或修改现有 RouteFi
地址参数和测税流程，不持久化 Router/path/quote 状态，失败不得影响旧方法。

### 5.5 安全边界

- Router/token/recipient/wrapped native 非零，Router `code.length > 0`。
- 只有 `nativeIn` 或 `nativeOut` 时，`router.WETH()` 才必须等于 wrapped native。
- Router 只允许 `staticcall` 报价；Handler 不 approve、不转币、不 swap。
- 单调用 Gas、单条 returndata、整次返回、Base、候选和批量价格请求均设置硬上限。
- 使用全精度 `mulDiv` 或明确溢出安全顺序。
- 恶意 Router 只能使自己的候选失败。
- 禁止 delegatecall、任意 calldata、任意 selector 和回调。
- 部署前验证 owner、bytecode、非代理、ABI、旧功能和新方法。

## 6. Token List 前端接入

```ts
interface TokenV2Routing {
  routerAddress: `0x${string}`;
  additionalBaseAddresses: `0x${string}`[];
}

interface TokenListToken {
  address: `0x${string}`;
  symbol: string;
  name?: string;
  decimals: number;
  logoUrl?: string;
  visible: boolean;
  v2Routing?: TokenV2Routing;
}
```

规则：

- `schemaVersion` 可省略；存在时只要求为正整数，不按具体版本号准入或分支。
- 任意 EVM 链普通 token 可省略 `v2Routing`，存在时按相同结构严格校验。
- `v2Routing` 只允许两个固定字段。
- Router 为非零完整 EVM 地址；目标链、runtime 与方法支持由后台验收和当前链新 Handler
  运行时结果确认。
- Base 1–8 项，非零、非自身、去重并引用同一 Token List。
- `visible=false` Base 不进入选币列表，但保留完整 metadata。
- Token List revision 变化时清理 path、quote、price 和 executable snapshot。
- 后端文档同步要求同一 Router 支持 quote/approve/swap，不再只检查只读报价方法。

## 7. 独立 V2 来源

### 7.1 触发和映射

- 来源 ID：`evm-v2-child`；第一阶段只有 BSC 配置进入开发计划。
- 任意一端命中 `v2Routing` 且当前链新 Handler 状态为 `deployed` 时触发；两端都命中时
  第一版返回不支持。
- 普通 token、Handler 未部署链、Native Wrap 和内盘不下载该 chunk。
- 子币来源启用后不并行调用 RouteFi 争价。

Handler 返回映射为现有 QuoteResult：

- `sourceId = evm-v2-child`；
- `spender = routerAddress`；
- `transaction.to = routerAddress`；
- `transaction.value = swap.value`；
- Exact Input 映射 `expectedAmountOut = quotedAmountOut`、
  `minimumAmountOut = amountOutMin`；
- Exact Output 映射 `expectedAmountIn = quotedAmountIn`、
  `maximumAmountIn = amountInMax`；
- 保存完整 path 地址和展示 metadata；
- 不创建 RouteFi Route、Leg 或 `routeHash`。

### 7.2 授权和提交

- Native 输入不读 ERC-20 allowance。
- ERC-20 输入以 Router 为 spender；Exact Input 精准授权 `amountIn`，Exact Output
  精准授权 `amountInMax`。
- EIP-5792 可提交 `[approve(0)?, approve(target|max)?, swap]`。
- 普通流程完成 approve receipt 和真实 allowance 复查后重建 swap。
- calldata 只从本地固定 ABI 和 Handler 结构化结果生成。
- 提交前按 chain/account/token/router/amount/path/slippage/deadline 重建 key。
- `eth_estimateGas` 成功后才拉起钱包。
- 当前 Token List Router 与 snapshot 不一致时必须废弃 snapshot。

### 7.3 缓存

缓存至少按以下字段隔离：

```text
chainId
tokenIn
tokenOut
quoteKind
amountSpecified
routerAddress
path
effectiveSlippageBps
tokenListRevision
handlerAddress
handlerAbiVersion
```

Quote 和指定 path 现价使用独立任务。path 可在相同 Router、端点和 Base revision 下复用，
再调用固定 path 刷新。持久化 price 只用于显示，不能生成交易。

## 8. 独立分包

动态加载 Token List v2 parser、新 Handler ABI、V2 client/mapper、Router 交易 ABI、
path 展示和错误映射。普通首屏禁止静态导入完整 Router ABI、子币 fixtures、V2 client
和专用弹层。完成后执行首屏 runtime 与 bundle budget 门禁。

## 9. 错误与回退

| 场景 | 行为 |
| --- | --- |
| `schemaVersion` 缺失或为其他正整数 | 继续按实际字段解析 |
| `v2Routing` 非法 | 拒绝该 Token List 候选 |
| 当前链新 Handler 未配置或为 `planned` | 保留 metadata，不启用 V2 子币来源 |
| 两端都为子币 | 当前币对不支持 |
| 新 Handler 返回不支持 | 当前来源不可用，不能由前端假定支持或混用旧 ABI |
| Router runtime 为空 | 来源不可用 |
| Native 路径的 `WETH()` 不匹配 | `UNSUPPORTED_ROUTER` |
| 单条 path 报价失败 | 尝试其他候选 |
| 全部 path 失败 | 暂无可用路径 |
| effective slippage 非法 | 阻止报价 |
| Gas estimate revert | 不提交，不降低 `amountOutMin` 或提高 `amountInMax` |
| Token List revision 更新 | 废弃全部 V2 snapshot |
| 现价单项失败 | 保留已有展示价，不阻断其他项 |

内部错误只进入脱敏日志，不展示完整 RPC URL 或 calldata。

## 10. 实施顺序

1. 将 BSC Handler、脚本、artifact、部署记录和 README 迁入 `ca/bsc/`。
2. 完成旧 ABI、runtime、现价、测税、池识别和提款基线回归。
3. 冻结两个新方法 ABI。
4. 实现 Router/runtime/WETH 校验、候选生成、调用上限和恶意 Router隔离。
5. 实现 Exact Input/Exact Output 最优 path、tie-break、`amountOutMin`、
   `amountInMax` 和交易参数。
6. 实现指定 path 批量现价。
7. 更新 Token List v2 后端契约。
8. 增加按字段能力解析的 parser、fixtures、metadata registry 和 revision 清理。
9. 完成链级 `v2RoutingHandler` 配置，并注册 `evm-v2-child` lazy source。
10. 实现 Handler client、QuoteResult mapper、本地 Router ABI 和 path 展示。
11. 接入 Router spender、授权、EIP-5792 和普通提交。
12. 接入 `userSlippageBps + 100`，确保不重复叠加。
13. 完成 Gas estimate 和 executable snapshot 门禁。
14. 完成缓存、刷新和 stale response 隔离。
15. 完成组件、E2E、构建、首屏与 bundle 验证。
16. 由用户另行确认后部署并只读验收新 Handler。
17. 后台发布少量试点配置，小额真实钱包验收后再扩大。

## 11. 测试矩阵

### 11.1 Handler

- Router 零地址、EOA、空 runtime、错误 chain。
- `WETH()` 成功、revert、异常返回和 wrapped native 不匹配。
- common/additional Base 去重、自引用、端点和重复 token 过滤。
- 直接、2 hop、3 hop path。
- Base、候选、批量现价硬上限。
- Router revert、Gas 耗尽、超长/短 returndata、非法 amounts。
- Exact Input 输出最大路径、Exact Output 输入最小路径；相同时 hop/path tie-break。
- `amountOutMin` 向下取整、`amountInMax` 向上取整和滑点上限。
- Exact Input/Exact Output 的 Native in、Native out、ERC-20 to ERC-20 method/value。
- 指定 path 价格 decimals 归一化与单项失败隔离。
- 恶意 Router 不影响旧方法。
- 全部旧 Handler ABI 和行为回归。

### 11.2 前端与 E2E

- Token List 缺失/历史/未来正整数 `schemaVersion`、非法 Router/Base、跨 token 引用。
- 非 BSC EVM 链携带合法 `v2Routing` 可以解析；Solana 携带时拒绝。
- BSC `planned`、无配置链和 `deployed` 配置的来源门禁。
- `visible=false` Base 保留 metadata。
- 子币任意一端触发；普通 token 不触发。
- 两端都为子币时返回不支持。
- 常用币自动替换、Native 规范化和历史恢复。
- effective slippage 只增加一次。
- spender、transaction.to 和 Router 一致。
- 不生成 RouteFi Route、Leg 或 `routeHash`。
- 上下文变化使 snapshot 失效。
- Gas 失败不降低 `amountOutMin` 或提高 `amountInMax`。
- Exact Output 构造标准 V2 Exact Output 钱包请求；Native 输入以 `amountInMax` 作为
  `value`，ERC-20 输入按 `amountInMax` 检查授权。
- BNB/ERC-20 买入和卖出、授权/EIP-5792、path 展示。
- 普通 RouteFi、内盘、Native Wrap、Liquidity 和其他链回归。

### 11.3 验证命令

```bash
pnpm run lint
pnpm exec tsc --noEmit
pnpm run test
pnpm run validate:handler:bsc:price
pnpm run validate:handler:bsc:security:candidate
pnpm run validate:handler:bsc:v2-routing
pnpm run validate:handler:bsc
pnpm run test:handler:bsc-withdraw
pnpm run build
pnpm run check:first-screen-runtime
pnpm run report:bundle
```

部署后另设 funded 验收；候选验证不得冒充真实 funded 验收。

## 12. 发布、回滚与完成定义

发布顺序：先部署按字段能力解析的前端并保持子币来源关闭；完成 BSC 新 Handler 开发、
迁移和验证；用户确认后部署；
只读核验 checksum、bytecode、owner、非代理、ABI、WETH 和固定 path；原子更新 Handler
链级配置为 `deployed` 并写入地址、ABI version、capability 和缓存 schema；后台发布
少量试点；小额真实钱包验收后扩大。

回滚时把当前链 `v2RoutingHandler` 恢复为 `planned` 或移除配置，Handler 地址/ABI 原子
回退，Token List 可指回任意已验证历史内容，清理 V2
path/quote/price/snapshot；不得把 V2 snapshot 复用到 RouteFi。

完成标准：

- `ca/bsc/` 是唯一活跃 BSC Handler 事实源。
- 两个新方法通过旧功能回归、BSC fork 和安全 Harness。
- Handler 现有 ABI、权限和行为不变。
- Router 从 Token List 贯穿 quote、allowance、Gas estimate 和 transaction。
- Handler 基于 common token 与附加 Base 找到最多 3 hop 的最优 Exact Input/Exact Output
  path。
- Handler 返回结构化 Router 参数，指定 path 现价不重新寻路。
- 子币流程不调用 RouteFi，不生成 RouteFi Route、Leg 或 `routeHash`。
- 100 BPS 执行缓冲只应用一次，Gas 失败不放宽最小接收或最大支付。
- 第一版支持 Exact Output，使用 `getAmountsIn` 和标准 V2 Exact Output 方法，并通过
  当前 calldata 的 Gas 预估门禁。
- 普通 RouteFi、内盘、Native Wrap、Liquidity、其他链和旧 Handler 功能不变。
- 新功能独立分包并通过构建与首屏预算。
- 新 Handler 仅在用户明确确认后部署；本文不授权任何链上写入。
