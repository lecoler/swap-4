# EVM V2 子母代币直连 Router 与独立 V2RoutingHandler 配套计划

更新时间：2026-08-03

状态：实施中；首个计划链 BSC 已完成单一 Remix Workspace 迁移、独立
`V2RoutingHandler` 开发、部署前验证、主网部署和部署后只读验收。主网地址为
`0xa270A777C2E834719b3311f929eDA4160F4AA7F8`，链级配置已原子切换为 `deployed`；
前端交易来源已完成接入，等待小额真实钱包验收。旧方案中 Handler 构造 RouteFi `Route`、`V2_LIKE`
Leg、`routeHash` 并交给 RouteFi `SwapExecutor` 执行的方向已经废弃。新方案由
`V2RoutingHandler`
使用 Token List `v2Routing.routerAddress` 只读询价和寻找最优 V2 path，返回同一 Router
交易方法所需参数；前端完成授权、Gas 预估并直接向该 Router 提交交易。现有 BSC
`Handler` 不增加 V2 方法、不继承或调用新合约，继续保持现有地址、ABI、runtime 和行为。
`V2RoutingHandler` 使用独立地址与 ABI 按链配置。BSC 采用单一 `ca/bsc/` Remix
Workspace：现有 `Handler.sol` 与新 `V2RoutingHandler.sol` 源码并存，Remix 自动生成的
`artifacts/` 保持默认平铺结构，不由项目脚本重新分目录。
本次 `V2RoutingHandler` 部署已由用户独立完成；本文仍不授权充值、提款、重新部署或
其他链上写入。

关联文档：

- [`../project-rules.md`](../project-rules.md)
- [`../ecosystem-runtime-boundary.md`](../ecosystem-runtime-boundary.md)
- [`../performance-budget.md`](../performance-budget.md)
- [`../project-rules.md`](../project-rules.md) 中已落地的 Swap 授权动作与 allowance 生命周期规则
- [`../backend/token-list-v2-routing-upgrade.md`](../backend/token-list-v2-routing-upgrade.md)
  （已交付后端的历史契约，不再由本计划维护；冲突时以本文当前前端/Handler 边界为准）
- [`../../ca/bsc/README.md`](../../ca/bsc/README.md)
- [`../../ca/README.md`](../../ca/README.md)

### 当前实施进度（2026-08-03）

- 已建立 `ca/bsc/` 单一 Remix Workspace；现有 `Handler.sol` 原样迁移，生产地址、ABI 和行为
  均未切换，原 `contracts/` 可编辑副本已移除。
- 已完成 `V2RoutingHandler.sol` 三个冻结只读方法；Solidity `0.8.34`、optimizer
  runs `200`、`viaIR=true` 下完整 creation/runtime 分别为 `10,757 / 10,731 bytes`，
  external ABI 仅包含计划规定的三个方法。
- 已通过 state override 安全向量：请求/Router/WETH 门禁、50 BPS 严格边界、path
  tie-break、Exact Input/Output 六种方法映射、保护值舍入与溢出、异常 returndata、
  canonical WBNB 和 Oracle 异常。
- 已从生产 BSC Token List revision `20260727T144404Z-06344a7f` 读取三个用户试点代币的
  Router、additional Base 和 decimals，并在固定 BSC 区块通过 Exact Input、Exact Output、
  `quoteV2Path` 与 Token/USD reserve spot 候选验证。
- 用户已独立部署 `V2RoutingHandler`：
  `0xa270A777C2E834719b3311f929eDA4160F4AA7F8`，交易
  `0xcbecb2db54e5f477e64f4aead4463534c1ff98849f0b919284caaf4504b96308`，
  区块 `112459364`。部署后已确认 creation/runtime 与冻结编译产物逐字节一致，
  runtime 为 `10,731 bytes`、EIP-1967 三个槽均为空，三个只读方法在主网地址通过。
- 三个用户试点代币已直接调用已部署地址完成 Exact Input、Exact Output、固定 path 刷新
  和 Token/USD 价格验证；部署记录已补齐。BSC Profile 已切换为 `deployed`，
  `abiVersion=v2-routing-v1`、`cacheSchemaVersion=2`。
- 前端 `evm-v2-child` source、缓存、调度、交易提交与 UI 接入已完成，等待小额真实钱包
  验收。

## 0. 本次重设计结论

1. `v2Routing.routerAddress` 是子币路径的唯一 V2 询价地址、allowance spender 和交易地址。
2. `V2RoutingHandler` 不接收或构造 RouteFi `Route`，不生成 `V2_LIKE` Leg、Adapter、
   VenueKey、Pool、`adapterData`、`poolHops` 或 `routeHash`。
3. 子币 V2 流程不调用 RouteFi `QuoteEngine`、`SwapExecutor`、`quoteBest*`、
   `quoteRoute*`、`hashRoute` 或任何 RouteFi Adapter。
4. 前端把当前链常用代币与 `v2Routing.additionalBaseAddresses` 合并、按地址去重为一个
   `baseTokens` 数组；`V2RoutingHandler` 信任该数组，不再次去重、不区分来源，也不设置
   Base 或候选数量硬上限。选币规则在当前链 Handler 已部署且交易对恰好只有一个 V2 子币时，
   允许另一侧使用 common token 或该子币直接配置的母币；非常用母币可直接买卖子币，但不得
   放宽两个子币、未配置母币、递归母币或其他模式。
5. `V2RoutingHandler` 完整沿用 3.0 的 V2 路径图和最多 3 hop 规则：生成 direct、
   token/Base 和 Base/Base 候选；更长路径只有在执行价格改善严格超过 50 BPS 时才替换
   少 hop 路径。
6. `V2RoutingHandler` 返回获胜 path、报价金额和同一 Router 的交易方法所需结构化参数。
7. `V2RoutingHandler` 提供独立固定 path 刷新方法：首次或后台路径发现仍调用
   `quoteBestV2Route`，已有最优 path 后按 RouteFi 的固定路线刷新节奏调用
   `quoteV2Path`，只更新 Exact Input/Exact Output 报价金额和执行保护值，不重新寻路。
8. `V2RoutingHandler` 另以固定 10 USD 等值 WBNB 探测 WBNB→Base→Token 最佳路径，
   再读取获胜路径 Pair reserves，与 BNB/USD Oracle 组合为 Token/USD reserve spot；
   `quoteV2Path` 只服务交易报价刷新，不得冒充 Token/USD 现价方法。
9. 第一版同时支持 Exact Input 与 Exact Output；Exact Input 使用
   `SupportingFeeOnTransferTokens` 方法族，Exact Output 使用标准 V2 Exact Output 方法族。
10. UI 只展示用户滑点；前端在构造上链保护值时额外增加 100 BPS，且只能应用一次；
   `V2RoutingHandler` 只接收不回显到 UI 的 `executionSlippageBps`。
11. 现有 `Handler` 的池识别、现价、RouteFi 测税、权限和提款方法保持地址、ABI、runtime
   与行为不变；`V2RoutingHandler` 不复制这些能力。
12. Token List parser 不按 `schemaVersion` 决定准入，也不把 `v2Routing` 写死为 BSC；
    `v2Routing` 只声明候选 metadata，实际支持由当前链配置的 `V2RoutingHandler`
    返回状态决定。
13. `executionSlippageBps` 是 `evm-v2-child` 来源私有的执行字段，只适用于本文的子母代币
    直连 Router 交易；RouteFi、FourMeme、OpenFour、Flap、Native Wrap、Liquidity 和其他
    交易来源继续使用各自现有滑点与保护值逻辑，不得读取或复用该字段。
14. `evm-v2-child` 是独立 `SwapMode`。固定选择顺序为 Native Wrap → 当前链内盘 →
    `evm-v2-child` → RouteFi；只有前序模式不命中时才继续检查后序模式。

旧计划中的 RouteFi V2 模板、SwapExecutor 拓扑门禁、RouteFi 平台费、Route-aware
执行测税和 `routeHash` 章节全部作废，不得在实施时从 Git 历史恢复。

## 1. 目标

在不改变普通 RouteFi Swap、内盘、Native Wrap、Liquidity 和既有 Handler 功能的前提下，
为 EVM 子母代币增加可按链启用的独立 V2 交易来源；第一阶段只开发和验证 BSC：

1. 前端按字段能力解析 Token List；`schemaVersion` 可省略且不参与功能判断。
2. 任意 EVM 链的 token 都可携带 `v2Routing`，但只有当前链已配置并部署
   `V2RoutingHandler` 时
   才尝试加载该来源。
3. 前端把当前链常用代币与附加 Base 合并去重后，将单一 `baseTokens`、Router、端点、
   金额和执行滑点传给 `V2RoutingHandler`；
   收款人和截止时间仅在本地构造最终交易时注入，不属于只读询价请求。
4. `V2RoutingHandler` 最多搜索 3 个池跳，并按 3.0 的 50 BPS 少 hop 优先阈值选择 Exact
   Input/Exact Output 最佳 path。
5. 已有最优 path 后，通过独立 `quoteV2Path` 按固定 path 刷新金额；Exact Input 调用
   `getAmountsOut`，Exact Output 调用 `getAmountsIn`。
6. `V2RoutingHandler` 返回 Router、path、各跳金额、报价输入/输出、
   `amountOutMin`/`amountInMax`、
   交易方法类型、核心方法参数和原生币 `value`；不返回收款人和截止时间。
7. 前端对 ERC-20 输入授权 `routerAddress`；非批量 Trade 预估 Gas 后直接调用同一地址，
   “节省 Gas”原子批量按 `project-rules.md` 已落地的 Swap 授权动作与 allowance 生命周期
   规则由钱包处理。
8. `V2RoutingHandler` 可批量计算由 BNB/USD Oracle 锚定的 Token/USD reserve spot，供
   美元现价展示、缓存和刷新使用；前端交易详情继续直接使用交易报价计算执行汇率。
9. 新功能独立分包，不进入普通首屏静态依赖闭包。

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
- 把 common token 与当前 token 的 `additionalBaseAddresses` 合并，去除零地址、交易
  端点和重复地址，形成顺序稳定的单一 `baseTokens`；Handler 不重复执行这些清理。
- Token/USD 请求从同一合并结果生成 `V2PriceToken[]`，但按该价格请求的端点再次排除
  canonical WBNB 和 target token，避免产生 WBNB→WBNB 或 Token→Token 自跳。
- 从链级 `handlerProfile.v2RoutingHandler` 取得独立 `V2RoutingHandler`；`planned`、
  缺失配置或没有已部署地址时不得调用现有 `Handler` 或零地址代替。
- 把 Native 端点规范化为 wrapped native，并显式传递 `nativeIn/nativeOut`。
- UI 状态、共享 `QuoteRequestContext.slippageBps`、设置面板、确认弹窗和详情行始终使用
  并展示 `displayedSlippageBps`。自动滑点现有的 100 BPS 已包含在这个 UI 显示值中；
  手动模式则直接使用用户选择值。只有 `evm-v2-child` 已被选为当前来源后，才在该来源的
  lazy quote/submit adapter 内额外计算一次：

```text
executionSlippageBps = displayedSlippageBps + 100
```

- 自动模式示例：测税及现有自动缓冲最终在 UI 显示 400 BPS，则
  `evm-v2-child` 上链使用 500 BPS；这次再次叠加是已确认规则，不属于重复计算。
- `executionSlippageBps` 不得回写用户设置，不得用于 UI 展示，也不得在
  `V2RoutingHandler` 返回后再次增加 100 BPS；不得写回共享 quote context、通用
  preview/cache 或其他来源的提交参数。
- RouteFi、内盘、Native Wrap、Liquidity 和其他来源不得导入该字段的类型、常量或计算
  helper，也不得因本计划改变既有滑点结果。
- 调用 `V2RoutingHandler` 取得最优 path 和交易参数。
- 已有 path 后完整沿用 RouteFi 的路径发现/固定路线双层调度、IndexedDB Route/QuoteRate
  缓存和本地预估边界：后台低频重新寻路，活跃周期只调用 `quoteV2Path`；缓存和本地预估
  只能用于展示，不能生成保护值、calldata 或 executable snapshot。
- 在本地执行层固定使用当前连接钱包账户作为 Router recipient，并按当前链现有 EVM
  `defaultDeadlineSeconds` 生成新 deadline 补全 Router ABI 参数。当前各 EVM 链该配置均为
  1200 秒（20 分钟），事实源为共享 `EVM_SWAP_TRANSACTION_POLICY`；不为 `evm-v2-child` 新增第二份 deadline 配置。该模式也不扩展仅 RouteFi 专家
  模式可用的自定义接收地址能力。
- ERC-20 输入时把 `routerAddress` 作为 spender。
- 把同一个 `routerAddress` 作为交易 `to`。
- “节省 Gas”关闭时严格复用授权动作分离方案：Reset、Approve、Trade 独立提交，每次点击
  最多发送一笔交易，授权未满足时不得把 approve/reset 与 swap 批量提交。
- 只有“节省 Gas”开启且钱包支持原子批量时，才复用 EIP-5792 将必要授权动作与 swap
  合并；不支持原子批量的钱包强制回退到关闭状态。
- 非批量 Trade 在 allowance 满足后，强制对当前钱包、账户、Router、calldata 和 value
  执行 `eth_estimateGas`；确定性 revert 不得自动降低 `amountOutMin` 或提高
  `amountInMax`。包含授权动作的原子批量继续由钱包管理整批 Gas，不在授权尚未生效时
  对独立 swap 做必然失败的预估。
- 其余精准授权、无限授权、Gas Price、余额、Native MAX、交易跟踪和 receipt 刷新能力
  按 `project-rules.md` 已落地的 Swap 授权动作与 allowance 生命周期规则复用。
- 三个 `V2RoutingHandler` 方法都通过独立 direct `eth_call` 调用并显式使用 viem
  `batch:false`；不得放入应用 Multicall3、viem multicall 或 JSON-RPC Batch。
  `quoteBestV2Route/quoteV2Path` 共用交易报价任务，`getV2TokenUsdPrices` 使用独立价格任务，
  两者不得合并调用或互相阻塞。空 revert、GasCap/OOG、超时、限流和网络/节点异常按当前
  共享 endpoint 能力策略有限切换；带非空 revert data 的确定性合约错误、已解码结构化
  status 和前端输入错误不得换节点。所有 endpoint 失败后保留 display-only 缓存；交易
  quote 失败清除 executable 并显示脱敏网络错误，独立 Token/USD price 失败只保留最近
  成功价格且不得清除交易 executable。endpoint 冷却按 `v2-route-quote` 与
  `v2-token-usd-price` 能力分离，任一任务失败不得冷却另一任务或余额/metadata 等普通读取。

### 2.3 新 V2 Routing Handler 负责

- 接收调用方已经合并去重的单一 `baseTokens`；不接收 `childToken`，也不判断
  `evm-v2-child` 模式资格。
- 校验 Router 非零且存在 runtime code；只有 Native 输入/输出时才要求 wrapped native
  getter 匹配。
- 构造 direct、单 Base 和双 Base 的最多 3 hop Exact Input/Exact Output path；双 Base
  按有向顺序组合且两个 Base 不同。
- Exact Input 候选调用 `routerAddress.getAmountsOut`，Exact Output 候选调用
  `routerAddress.getAmountsIn`。
- 使用不预复制返回数据的 `staticcall`，先检查精确 returndata 长度，再有限复制、解码和
  校验 amounts；普通 revert 或异常返回只使当前候选失败。
- 分别寻找 1、2、3 hop 的最佳结果，并完整沿用 3.0 的 50 BPS 阈值：更长路径的执行价格
  必须严格改善超过 50 BPS 才替换较少 hop 路径；同 hop 主指标相同再按 path 字节序选择。
- 根据获胜 path 和 `executionSlippageBps` 计算 `amountOutMin` 或 `amountInMax`。
- 根据 Native/ERC-20 方向返回交易方法类型、共享参数和 `value`。
- 提供独立固定 path 刷新报价方法，复用相同的精确 returndata、amounts 与算术校验，但
  不重新枚举 Base 或选择 path。
- BSC 合约内部固定 canonical WBNB 与经过验收的 BNB/USD Feed；价格请求不接收
  `wrappedNative`。价格方法把固定 10 USD 换算为 canonical WBNB 探测量，使用同一 Base
  图寻找
  WBNB→Token 最佳路径；再通过 `router.factory()`、`factory.getPair()` 读取获胜路径的
  Pair reserves，按调用方提供的 decimals 计算 Token/USD reserve spot。
- 不扫描 Factory 的 `allPairs` 或 `PairCreated`，不自动发现未知 Base；Factory 只用于
  查询已知获胜 path 的相邻 Pair。
- 合约自身只承载 V2 路由报价与 Token/USD reserve spot，不复制现有 `Handler` 的价格、测税、
  池识别、owner、提款或收款能力。
- 不继承、不调用现有 `Handler`，也不通过 `delegatecall`、Proxy 或共享存储与其耦合。
- 两个合约独立编译、部署、验收、配置和回滚；`V2RoutingHandler` 只读，新合约失败不得
  改变现有 `Handler` 的状态或调用结果。

### 2.4 链级 Handler 配置

`V2RoutingHandler` 与现有价格/测税 `Handler` 能力放在同一链级 Profile 中，但使用
独立字段，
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

| 链 | chainId | 状态 | V2RoutingHandler 地址 | 运行时行为 |
| --- | ---: | --- | --- | --- |
| BSC Mainnet | 56 | `deployed` | `0xa270A777C2E834719b3311f929eDA4160F4AA7F8` | 启用 `evm-v2-child` 来源 |

后续链只有在完成合约开发、部署、只读验收并把配置原子切换为 `deployed` 后才进入候选。
`deployed` 只表示可调用；具体 token、Router、路径是否支持仍以 `V2RoutingHandler`
的结构化状态为准。

本文冻结的三个方法首版 `abiVersion` 固定为字符串 `v2-routing-v1`。`planned` 状态不填写
地址或版本；首次部署时必须使用该精确值。任何 enum 数值/顺序、struct 字段类型/顺序或函数
签名的不兼容变化都必须发布新地址并提升该字符串，不能只修改前端 ABI 继续复用旧版本。

### 2.5 本计划不负责

- 修改任意 V2 Router。
- 为 Router 建立品牌白名单。
- 在 `V2RoutingHandler` 内固化 Token List Router、子币母币或常用 Base 地址；仅
  Token/USD 锚定允许固化当前链 canonical wrapped native 与已验收 USD Oracle。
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
    function factory() external view returns (address);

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
其他 wrapped token 语义而提前拒绝。Token/USD 价格方法不接受调用方传入 wrapped native，
所有请求先要求 Router 非零且有 runtime；target 不是 canonical WBNB 时必须要求
`router.WETH()` 等于 BSC 合约内部固定的 canonical WBNB，并在选出路径后要求
`factory()` 返回非零且有 runtime 的标准 V2 Factory、支持已知 token 对的 `getPair()`；
这不用于自动发现 Base。canonical WBNB 直接价格分支不调用 `WETH()`、Factory 或 Pair。
缺失所需方法、runtime 为空、Native 路径的 `WETH()` 不匹配、报价异常或 Gas revert
均视为当前来源不可用。

### 3.2 常用代币门禁

- 现有“EVM Swap 至少一端为当前链常用代币”规则继续生效。
- 选择子币时，如果另一端不是当前链常用代币，保留子币并把另一端替换为该链默认输出币。
- 恢复历史币对时不恢复两端均非常用的非法组合。
- 前端从 `common-tokens.ts` 去 Native、保留 wrapped native，再与 additional Base 合并
  去重为稳定基本代币组。交易报价排除 tokenIn/tokenOut 后生成 address `baseTokens`；
  Token/USD 请求排除 canonical WBNB/target 后生成带 decimals 的 `V2PriceToken[]`。

### 3.3 报价、滑点和交易

- 来源 ID 使用跨链名称 `evm-v2-child`，chainId 必须进入所有上下文和缓存 key。
- 本节的 `executionSlippageBps`、额外 100 BPS、`amountOutMin` 和 `amountInMax` 公式只属于
  `evm-v2-child`，不是 EVM Swap 的全局滑点规则；其他来源不得套用。
- `evm-v2-child` 作为独立 `SwapMode` 接入；固定模式顺序为 Native Wrap → 当前链内盘 →
  `evm-v2-child` → RouteFi。
- 命中子币配置时不调用普通 RouteFi `quoteBest*` 或 `quoteRoute*`。
- 第一版同时支持 Exact Input 与 Exact Output。
- UI 展示值与上链执行值必须分离：

```text
displayedSlippageBps = 当前 UI 实际显示的滑点（自动模式已含其现有 100 BPS）
executionSlippageBps = displayedSlippageBps + 100
amountOutMin = floor(quotedAmountOut × (10000 - executionSlippageBps) / 10000)
amountInMax = ceil(quotedAmountIn × (10000 + executionSlippageBps) / 10000)
```

- UI 设置、确认弹窗和交易详情只能显示 `displayedSlippageBps`，不能显示已加 100 BPS 的
  `executionSlippageBps`。
- 自动滑点显示值中的现有 100 BPS 与 `evm-v2-child` 私有执行缓冲用途不同，确认在
  `evm-v2-child` 中再次叠加。
- `executionSlippageBps` 必须小于 10000。
- Router 自身费用和 token tax 未必体现在 `getAmountsOut/getAmountsIn`。100 BPS
  是固定缓冲，不是
  税率证明，也不保证任意高税 token 成功。
- Handler 和前端都不得在 Gas 失败后继续降低 `amountOutMin` 或提高 `amountInMax`。
- Exact Output 按稳定运行的 3.0 项目口径实现：只生成标准 V2 Exact Output 方法，
  使用报价结果和执行滑点计算 `amountInMax`，不生成 Fee-on-Transfer Exact Output
  变体，也不静默改成 Exact Input。
- 对照依据为
  `D:/items/.tmp/musk-swap3.0/apps/web/src/hooks/useSwapCallArguments.ts` 和
  `useSwapCallback.ts`：前者只为 Exact Input 增加 `feeOnTransfer: true` 备选，
  Exact Output 保持标准调用；后者对最终 `methodName/args/value` 预估 Gas，并按
  `maximumAmountIn` 表达 Exact Output 最大输入。
- 非批量 Trade 的最终可执行性以当前 calldata 的 `eth_estimateGas` 成功为门禁；
  包含授权动作的“节省 Gas”原子批量遵循 `project-rules.md` 已落地规则，由钱包管理整批
  Gas。
- 路径发现与固定 path 刷新完整沿用 RouteFi 的双层节奏：
  - 首屏最终币对恢复、切币、换向或 route context 变化时，先 hydrate 匹配的持久化
    path/QuoteRate；当前已有有效主动金额时调用一次 `quoteBestV2Route`，没有有效金额时
    不为 V2 虚构 Seed 金额或发送 Handler 请求；
  - 用户有效金额稳定 100ms 后再次调用 `quoteBestV2Route`，并以该次用户金额请求为
    锚点每 30 秒后台重新寻路；
  - 已有 path 时，金额变化和链级活跃报价周期调用 `quoteV2Path`，BSC 继续使用共享公式
    `floor(expectedBlockTimeMs / 0.3) = 1500ms`；
  - 页面隐藏，或进入 `buildingTransaction`、`approving`、`batchSubmitting`、
    `swapSubmitting` 等实际认领执行快照、构造或发送交易的阶段时，暂停 30 秒路径发现和
    固定 path 刷新；拿到授权交易 hash 并进入 `approvalPending` 后立即恢复，两类刷新不得
    因旧 snapshot 曾被认领而持续停用；
  - `waitingDependencies`、`approveReady`、`approvalPending`、`swapReady` 均继续在存在
    有效金额时刷新；授权 receipt 确认后重新读取真实 allowance，并基于最新
    `quoteV2Path`/`quoteBestV2Route` 结果生成新的 swap snapshot，不得复用授权发送前的旧
    snapshot；
  - 进入上述构造/发送暂停阶段时递增对应 quote generation；此前已经在途的 best/path
    响应即使随后成功，也不得改写已认领 executable、当前发送参数或恢复后的新 generation。
    离开暂停阶段且仍有有效金额时立即按当前上下文发起一次新刷新。
  - 路径发现和固定 path 刷新各自 latest-wins、in-flight 防重入，Exact Input/Exact
    Output 完全隔离；迟到金额、旧 Token List revision 或旧 Handler ABI 响应不得写回。

## 4. 总体流程

```text
EVM Token List
  └─ token.v2Routing
       ├─ routerAddress
       └─ additionalBaseAddresses[]
                    │
                    ▼
  当前链 V2RoutingHandler 配置判定
       │              │                │
   无 metadata     planned/缺失        deployed
       │              │                │
       └──────────────┴──► 原有来源     ▼
                              动态加载 evm-v2-child
                                │
                     ├─ common-tokens.ts
                     ├─ Native -> wrapped native
                     ├─ common + additional Base 合并去重
                     └─ execution slippage
                                │
                                ▼
               V2RoutingHandler.quoteBestV2Route
                        │                  │
                     最优 path         无有效 path
                        │                  │
                        ▼                  ▼
                  V2 交易参数      此交易暂无流动性
                        │
             ├─ 活跃刷新: quoteV2Path(path)
             ├─ allowance(routerAddress)
             ├─ 普通 Trade: eth_estimateGas(routerAddress)
             └─ 节省 Gas: wallet atomic batch
```

Token/USD reserve spot 独立调用 `V2RoutingHandler.getV2TokenUsdPrices`，不参与交易参数
生成；交易详情执行汇率继续直接由本次报价的 quoted input/output 在前端计算。

## 5. 首个 BSC V2RoutingHandler 配套改动

### 5.1 单一 Remix Workspace 与自动产物

BSC 采用一个 `ca/bsc/` Remix Workspace，允许多个名称唯一、彼此独立的合约源码共存：

```text
ca/bsc/
  .env.example
  .gitignore
  Handler.sol
  V2RoutingHandler.sol
  README.md
  remix.config.json
  deployments/
    bsc-handler-mainnet.json
    bsc-v2-routing-handler-mainnet.json
  scripts/
  test/
  artifacts/
    Handler.json
    Handler_metadata.json
    V2RoutingHandler.json
    V2RoutingHandler_metadata.json
    <编译产生的接口 artifacts>
    build-info/<dynamic-hash>.json
```

要求：

1. 原 [`contracts/Handler.sol`](../../ca/bsc/Handler.sol) 已原样迁移为
   `ca/bsc/Handler.sol`；迁移只改变源码归档位置，不修改合约逻辑、不重新部署、不切换
   现有地址。
2. 迁移后先证明现有 `Handler` 的源码内容、ABI、填充 owner immutable 并去除 Solidity
   metadata 后的可执行 runtime 和 Harness 行为一致，再移除原 `contracts/` 中的第二份
   可编辑源码。源码路径进入 Solidity metadata，因此迁移后不要求重新编译产物的完整
   creation/runtime（含 metadata）与历史 artifact 逐字节相同；现有链上 runtime 和部署
   记录当然不得改变。
3. 新增独立 `ca/bsc/V2RoutingHandler.sol`，只实现本文三个 V2 只读方法；不得向
   `Handler.sol` 追加 V2 方法。
4. 两个合约使用同一 `remix.config.json`、Solidity `0.8.34`、optimizer runs=200 和
   `viaIR=true`，继续支持现有 `solc standard-json + Remix`，不新增 Foundry。
5. Remix 成功编译后自动写入平铺的 `artifacts/<contractName>.json`、
   `artifacts/<contractName>_metadata.json` 和
   `artifacts/build-info/<dynamic-hash>.json`；项目不得移动、重命名或按合约重新整理
   这些自动产物。
6. 同一 Workspace 的所有 contract/interface/library 名称必须唯一，主合约固定命名为
   `Handler` 与 `V2RoutingHandler`，避免 artifact 文件名碰撞。
7. 验证脚本必须同时按 source path、contract name 和 build-info 校验目标 artifact，
   不能只按“最新文件”或数组顺序选择编译结果。
8. 部署记录不是 Remix 自动产物，按合约独立维护为
   `deployments/bsc-handler-mainnet.json` 与
   `deployments/bsc-v2-routing-handler-mainnet.json`；两者不得覆盖或互相推导。
   `V2RoutingHandler` 记录至少包含 chainId/network、contract/source 名、完整部署地址、
   部署者、部署交易 hash/区块、UTC 时间、Solidity 完整版本、optimizer/viaIR 设置、源码
   SHA-256、creation/runtime bytecode hash 与大小、ABI hash/`abiVersion`、构造参数、已验收
   canonical wrapped native/Oracle 身份及验证来源、非代理检查和只读验收结果。尚未部署时
   地址、交易和区块字段保持 `null`，不得生成占位地址。
9. `ca/bsc/.env` 仍只保存本机 RPC 与私钥，不为两个合约复制两套环境文件，也不保存
   合约地址。
10. 同步切换 package scripts、验证脚本、README 和 `.gitignore`；部署前记录地址保持
    `null`，用户部署并通过部署后验收后原子写入真实地址、交易与区块。

### 5.2 最优路径与交易参数方法

第一版 ABI 冻结如下：

```solidity
enum V2RoutingStatus {
    UNSET,
    OK,
    NO_LIQUIDITY,
    INVALID_REQUEST,
    UNSUPPORTED_ROUTER,
    AMOUNT_TOO_SMALL,
    ARITHMETIC_ERROR
}

enum V2SwapMethod {
    NONE,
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
    uint256 amountSpecified;
    uint16 executionSlippageBps;
    bool nativeIn;
    bool nativeOut;
    address[] baseTokens;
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
    uint256 value;
}

struct V2RouteQuote {
    V2RoutingStatus status;
    V2SwapParameters swap;
    uint256[] amounts;
    uint256 candidateCount;
    uint256 failedCandidateCount;
}

function quoteBestV2Route(
    V2RouteSearchRequest calldata request
) external view returns (V2RouteQuote memory result);
```

上述 enum 数值/顺序、struct 字段类型/顺序和函数签名均属于链级 `abiVersion`，实施时不得
自行增删或重排；任何不兼容变更必须提升 `abiVersion`，并与合约地址、前端 ABI、缓存
identity 原子切换。

输入校验：

- Router、wrapped native、tokenIn、tokenOut 均非零且 tokenIn != tokenOut。
- tokenIn/tokenOut 是 path 使用的 ERC-20 地址，Native 方向由布尔值表达。
- `nativeIn` 和 `nativeOut` 不能同时为真。
- Native in/out 端点必须等于 wrapped native。
- `amountSpecified > 0`，`executionSlippageBps < 10000`。Exact Input 时
  `amountSpecified` 是固定输入，Exact Output 时是固定输出。
- `baseTokens` 是前端已经去除零地址、端点和重复地址后的稳定数组；Handler 信任该前置
  条件，不接收 common/additional 来源标识，也不再次清理或去重。
- 不设置 Base 数量或候选数量硬上限。生产前端仍受 common token 固定列表和 Token List
  additional Base 1–8 项约束；任意外部调用者传入过大数组时允许整次调用以 RPC
  out-of-gas 失败，不返回部分最优结果或伪造结构化超限状态。

候选完整沿用 3.0 的 Pair 图语义：

```text
1 hop: [tokenIn, tokenOut]
2 hops: [tokenIn, B1, tokenOut]
3 hops: [tokenIn, B1, B2, tokenOut]，B1 != B2
```

双 Base 使用有向组合，`B1 → B2` 与 `B2 → B1` 是不同候选。每个 hop 数内部 Exact Input
按最终输出最大、Exact Output 按初始输入最小选择；再从 1 hop 依次比较到 3 hops。跨 hop
比较完整沿用 3.0 的分数语义：

```text
oldExecutionPrice = oldAmountOut / oldAmountIn
newExecutionPrice = newAmountOut / newAmountIn

只有 oldExecutionPrice × 10050 / 10000 < newExecutionPrice 时才替换
```

实现必须用原始 amounts 交叉相乘并使用 512-bit/full-precision 比较，不得先截断为 X18；
严格改善超过 50 BPS 才替换，等于或低于 50 BPS 保留少 hop。Exact Input 与 Exact Output
都比较同一个 `amountOut / amountIn` 分数。相同 hop、主指标相同时按 path 地址字节序选择。

每条候选使用不预复制返回内容的 `staticcall`。调用完成后先读取 `returndatasize`，只有
长度精确等于 `64 + 32 × path.length`（2/3/4 token 分别为 128/160/192 bytes）时才有限
复制和 ABI 解码；数组长度必须等于 path 长度且所有金额为正。Exact Input 还要求
`amounts[0] == amountSpecified`，Exact Output 要求 `amounts[last] == amountSpecified`。
普通 revert、短/长/伪造 returndata 或非法 amounts 只使当前候选失败；不设置单候选 Gas
stipend，Router 耗尽整次调用 Gas 时允许 RPC 原样返回 OOG。

状态和输出规则：

- `UNSET` 只作为 Solidity 零值防御哨兵，任何正常返回分支都必须显式写入最终 status，
  不得把 `UNSET` 返回给前端；前端若收到它必须按 Handler/ABI 异常处理且不得生成交易。
- 至少一条完整候选成功时返回 `OK`，其他失败候选保留计数。
- 请求基本字段非法时返回 `INVALID_REQUEST`。
- Router runtime 为空，或 Native 路径 `WETH()` 失败/异常/不匹配时返回
  `UNSUPPORTED_ROUTER`。
- 基本校验通过但全部候选失败时返回 `NO_LIQUIDITY`；合约无法可靠区分“方法缺失”和
  “路径无流动性”，Router ABI 支持由后台发布前验证。
- Exact Input 的有效报价经滑点向下取整后 `amountOutMin == 0` 时返回
  `AMOUNT_TOO_SMALL`，不得生成零保护交易。
- 候选比较或保护值计算无法在 `uint256` 内安全表示时不得让整个方法意外 revert：单候选
  比较失败时把该候选计为失败；获胜结果计算 `amountOutMin/amountInMax` 失败时返回
  `ARITHMETIC_ERROR`。
- `status != OK` 时 `swap` 全部清零且 `amounts` 为空；`NO_LIQUIDITY` 保留实际
  candidate/failed 数；最终保护值计算产生的 `ARITHMETIC_ERROR` 保留候选计数，其他
  非 OK 状态两个计数为零。`swap.method` 清零后必须为 `NONE`，不能落到任一有效 Router
  方法。
- `candidateCount` 是实际调用 Router 的候选数，`failedCandidateCount` 是其中
  revert、异常返回或 amounts 非法的候选数。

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
- Exact Input 的 `amountOutMin` 按 execution slippage 向下取整；Exact Output 的
  `amountInMax` 按 execution slippage 向上取整。
- `V2RoutingHandler` 只返回结构化参数，不返回 Router 提供的 calldata，也不执行 swap。
- `V2RoutingHandler` 的询价 ABI 不接收或返回 `recipient/deadline`。前端在提交前把当前
  连接钱包账户
  固定为 recipient、生成 deadline，再用固定本地 ABI 按 method 编码，并断言交易 `to`
  等于返回 Router。

### 5.3 固定最优路径刷新报价方法

已有最优 path 后不需要按活跃周期重新枚举全部 Base。新增 ABI：

```solidity
struct V2PathQuoteRequest {
    V2QuoteKind quoteKind;
    address router;
    uint256 amountSpecified;
    uint16 executionSlippageBps;
    address[] path;
}

struct V2PathQuoteResult {
    V2RoutingStatus status;
    uint256 quotedAmountIn;
    uint256 quotedAmountOut;
    uint256 amountOutMin;
    uint256 amountInMax;
    uint256[] amounts;
}

function quoteV2Path(
    V2PathQuoteRequest calldata request
) external view returns (V2PathQuoteResult memory result);
```

该方法的 struct 字段类型/顺序和函数签名与 5.2 共用同一链级 `abiVersion` 冻结规则；任何
不兼容变更必须与合约地址、三个方法的前端 ABI 和缓存 identity 一起原子切换。

规则：

- `router` 非零且有 runtime，`amountSpecified > 0`，
  `executionSlippageBps < 10000`。
- 零 Router 与其他基本字段错误返回 `INVALID_REQUEST`；Router 非零但无 runtime 返回
  `UNSUPPORTED_ROUTER`，与 5.2 的优先级一致。
- path 必须包含 2–4 个非零 token，相邻 token 不能相同。该上限不是 Base/候选数量限制，
  而是首次寻路已经冻结的最多 3 hop 路径结构。
- Exact Input 调用 `getAmountsOut(amountSpecified, path)`；Exact Output 调用
  `getAmountsIn(amountSpecified, path)`。
- 完整复用 `quoteBestV2Route` 的不预复制 `staticcall`、精确 returndata 长度、amounts
  端点、全正数和算术校验；不枚举 Base、不改 path、不执行 50 BPS 路径比较。
- `OK` 时返回最新 quoted input/output 和重新计算的 `amountOutMin/amountInMax`。
  `NO_LIQUIDITY`、`INVALID_REQUEST`、`UNSUPPORTED_ROUTER`、`AMOUNT_TOO_SMALL`、
  `ARITHMETIC_ERROR` 沿用相同清零语义。
- 该方法不返回 method/value；前端只能在 router、path、quoteKind、Native 方向、
  Token List revision 和 Handler ABI 均与当前 route identity 一致时，把刷新结果与本地
  固定 Router 方法映射组合成新的 quote snapshot。
- 前端不得沿用旧 snapshot 的 method、value 或 calldata。每次 `quoteV2Path` 成功后必须按
  当前 `quoteKind + nativeIn/nativeOut` 重新选择 method、重新编码 calldata：
  Exact Input Native in 使用 `EXACT_NATIVE_FOR_TOKENS_SUPPORTING_FOT` 且
  `value=amountSpecified`；Exact Output Native in 使用 `NATIVE_FOR_EXACT_TOKENS` 且
  `value=本次刷新返回的 amountInMax`；其余 Native out/ERC-20 输入方向按 5.2 的固定映射
  重新选择 method 且 `value=0`。新的 method/value/calldata 必须进入新的
  `quoteSnapshotId`。
- 该方法只刷新交易规模下的执行报价，不计算 Token/USD 现价。

### 5.4 Token/USD reserve spot 方法

第一版批量 ABI 冻结如下：

```solidity
enum V2TokenUsdPriceStatus {
    UNSET,
    OK,
    INVALID_REQUEST,
    UNSUPPORTED_ROUTER,
    ORACLE_UNAVAILABLE,
    NO_ROUTE,
    INVALID_POOL,
    ARITHMETIC_ERROR
}

struct V2PriceToken {
    address token;
    uint8 decimals;
}

struct V2TokenUsdPriceRequest {
    address router;
    V2PriceToken targetToken;
    V2PriceToken[] baseTokens;
}

struct V2TokenUsdPriceResult {
    V2TokenUsdPriceStatus status;
    uint256 priceUsdX18;
    address[] path;
}

function getV2TokenUsdPrices(
    V2TokenUsdPriceRequest[] calldata requests
) external view returns (V2TokenUsdPriceResult[] memory results);
```

上述 enum 数值/顺序、struct 字段类型/顺序和函数签名同样属于链级 `abiVersion`；不兼容
变更必须提升版本并与地址、前端 ABI 和缓存 identity 原子切换。

语义：

- 空 requests 返回空 results 且不执行任何外部调用。每项 `targetToken.token == address(0)`
  或 Router 为零返回 `INVALID_REQUEST`；Router 非零但无 runtime 返回
  `UNSUPPORTED_ROUTER`。调用方提供的
  baseTokens/decimals 继续按已确认边界信任，Handler 不去重、不排序、不设置数量上限；
  target 或获胜 path 上无法安全使用的 decimals 返回 `ARITHMETIC_ERROR`，未进入获胜 path
  的 Base decimals 不影响结果；无效 Base 只影响包含它的候选。target 为 canonical WBNB
  时要求 `targetToken.decimals == 18`，否则返回 `INVALID_REQUEST`。
- 单项状态优先级固定为：请求/target 基本字段、零 Router 与 canonical decimals
  `INVALID_REQUEST` → Router 非零但无 runtime `UNSUPPORTED_ROUTER` → Oracle
  `ORACLE_UNAVAILABLE` → canonical WBNB 直接 `OK` → 非 canonical WBNB 的 WETH/Factory
  能力与路径/池/算术状态。批量实现可以只读取一次 Oracle，但不得让 Oracle 故障覆盖本应
  先返回的单项请求或 Router 错误。
- 该方法只计算前端展示用 Token/USD 参考现价，不重复计算交易详情已经根据 quoted
  input/output 得到的执行汇率，也不参与 route quote、`amountOutMin`、`amountInMax`
  或交易提交。
- BSC `V2RoutingHandler` 把 canonical WBNB 和经过现有 Handler 验收的 BNB/USD Feed
  固定为链级只读常量，价格请求不得覆盖。所有请求的 `router` 都必须非零且有 runtime；
  target 不是 canonical WBNB 时还必须要求 `router.WETH()` 精确等于 canonical WBNB。
  canonical WBNB 直接价格分支不调用 `WETH()`、Factory 或 Pair。
  Oracle 读取复用现有 BNB/USD Chainlink 规则并冻结为：`decimals()` 与
  `latestRoundData()` returndata 长度正确，`roundId != 0`、`answer > 0`、
  `answeredInRound >= roundId`、`updatedAt != 0`、`updatedAt <= block.timestamp` 且
  `block.timestamp - updatedAt <= 3600`。按 Oracle decimals 以显式溢出检查归一化为 X18，
  指数/乘法无法安全表示或归一化后为零同样视为 Oracle 数据不可用；任一条件失败返回
  `ORACLE_UNAVAILABLE`，不得继续计算探测量。
- 固定 `DEFAULT_PROBE_USD_X18 = 10e18`。根据 BNB/USD 按下式向下取整换算 WBNB 原始
  18 decimals 数量：

```text
probeAmountIn =
  floor(DEFAULT_PROBE_USD_X18 × 1e18 / bnbUsdX18)
```

  `probeAmountIn` 只用于选择路径，不作为最终价格；结果为零或换算无法安全表示时，该批量
  项返回 `ARITHMETIC_ERROR`，不得向 Router 发送零金额请求。只有 Oracle answer/round/
  timestamp/decimals 本身无效时才返回 `ORACLE_UNAVAILABLE`。
- 候选为 WBNB→Token direct、WBNB→B1→Token 和 WBNB→B1→B2→Token，完整复用交易
  寻路的 3 hop 与 50 BPS 少 hop 优先规则；调用 `router.getAmountsOut` 比较固定探测量。
- Base 来源完全由调用方提供，Handler 不去重、不扫描 `allPairs`、不读取 `PairCreated`
  发现未知 Base。
- 获胜后调用 `router.factory()`，再对 path 每个相邻 token 调用
  `factory.getPair(tokenA, tokenB)`；Pair 必须有 runtime，`token0/token1` 必须与预期
  token 对一致，reserves 必须为正。
- 调用方提供的 decimals 视为可信配置；Handler 仍使用全精度 `mulDiv` 和显式溢出检查，
  无法安全表示时只使当前批量项返回 `ARITHMETIC_ERROR`，不得回滚其他项。
- 每一跳按 reserves 与 decimals 计算零冲击现货比例：

```text
outPerInX18 =
  reserveOut × 10^tokenInDecimals × 1e18
  / (reserveIn × 10^tokenOutDecimals)

tokensPerBnbX18 = 各 hop outPerInX18 依次按 X18 串联
priceUsdX18 = bnbUsdX18 × 1e18 / tokensPerBnbX18
```

- target 为 canonical WBNB 时不执行 Router/Factory/Pair 寻路，直接返回
  `status=OK`、`priceUsdX18=bnbUsdX18`、`path=[canonical WBNB]`；否则返回获胜 path，
  便于缓存和诊断。非 OK 结果仍保持空 path，不得用 `OK + 空 path` 表示 canonical WBNB。
- Router/factory/WETH 基础能力不兼容时返回 `UNSUPPORTED_ROUTER`；固定 10 USD 候选均失败
  时返回 `NO_ROUTE`；Router 报价成功但获胜 path 的 Factory/Pair/reserves 不一致时返回
  `INVALID_POOL`。
- 每项失败返回自身状态，不回滚整批；非 OK 时 `priceUsdX18=0` 且 path 为空。
- 批量结果数组的每一项都必须显式写入最终 status；`UNSET` 不得作为正常结果返回。前端若
  收到 `UNSET`，按 Handler/ABI 异常丢弃该项，不能把默认零价格解释为成功。
- BNB/USD 锚点来自 Oracle，但 Token/BNB 部分仍是可被交易或闪电贷短时影响的 AMM
  reserve spot，只用于 UI 展示，不得作为执行保护、税率证明或安全预言机。

### 5.5 现有功能保持不变

以下能力继续由独立的现有 `Handler` 提供，并保持现有地址、ABI、runtime、权限和行为：

- owner；
- `withdrawAllBNB`；
- `detectTokenPoolTypes`；
- `getTokenPrices`；
- `simulateTokenTaxes`；
- `simulateTokenTaxesWithRoutes`；
- FourMeme、OpenFour、Flap、RouteFi 现价与测税逻辑；
- 现有 Chainlink、decimals、池读取和错误语义。

`V2RoutingHandler` 不复制、继承或调用现有 Handler 的 external ABI、测税、池类型识别、
权限或资金管理能力；仅在独立 Token/USD 方法内部实现最小必要的 BNB/USD Oracle、
decimals 归一化和标准 V2 Pair reserves 读取。现有 `Handler` 不删除、不改名、不重排
external/public ABI，也不加入三个 V2 方法；新合约不依赖或修改现有 RouteFi 地址参数和
测税流程，不持久化 Router/path/quote 状态，失败不得影响现有 Handler。

### 5.6 安全边界

- `V2RoutingHandler` 校验 Router/token/wrapped native 非零及 Router `code.length > 0`；
  前端在最终
  交易编码前独立校验 recipient 严格等于当前连接钱包账户且非零，并校验 deadline 有效。
- 交易路由方法只有 `nativeIn` 或 `nativeOut` 时才要求
  `router.WETH() == request.wrappedNative`；Token/USD 方法在 target 不是 canonical WBNB
  时要求 `router.WETH() == canonical WBNB`，canonical WBNB 直接价格分支只校验 Router
  非零且有 runtime，不调用 `WETH()`、Factory 或 Pair。
- Router 只允许 `staticcall` 报价；`V2RoutingHandler` 不 approve、不转币、不 swap，
  不包含 `receive()`、提款或其他资金管理入口。
- canonical wrapped native、Oracle 和其他实现常量使用 `private/internal constant`，不得因
  `public` 自动 getter 扩大“仅三个 external 方法”的 ABI；部署验收通过已验证源码编译、
  完整 runtime 对比和三个方法的功能向量确认常量身份。
- 不设置 Base 数量、候选数量、批量价格项数量或单候选 Gas stipend 硬上限；生产前端按
  Token List 规则约束正常输入。过大输入或 Router 消耗整次调用 Gas 时允许 RPC 原样
  返回 OOG，不返回部分最优结果。
- 所有外部只读调用都使用不预复制返回内容的低级 `staticcall`，先检查
  `returndatasize` 再有限复制和解码：address/uint8 getter 为 32 bytes，
  `getReserves()` 为 96 bytes，Oracle `latestRoundData()` 为 160 bytes，
  Router amounts 按 path 长度为 128/160/192 bytes。异常长度只使当前候选或当前价格项
  失败，避免异常超长返回数据扩大调用方内存。
- 使用全精度 `mulDiv` 或明确溢出安全顺序。
- Router 的普通 revert、异常 returndata 或非法 amounts 只使当前候选失败；耗尽整次调用
  Gas 的 Router 仍可使本次只读 RPC 整体失败，但不会影响现有 `Handler` 或任何链上状态。
- 禁止 delegatecall、任意 calldata、任意 selector 和回调。
- EIP-170 部署 runtime 硬上限为 24,576 bytes；项目预警目标为不超过 23,500 bytes。
  超过 23,500 但未超过硬上限不表示执行变慢，但必须停止发布并评估继续拆分；超过
  24,576 bytes 不得部署。两条门禁都以 artifact 中最终
  `evm.deployedBytecode.object` 的完整部署 runtime（包含 Solidity metadata 和已链接/
  填充内容）计数；去除 metadata 的 executable runtime 只用于源码等价诊断，不得用于
  规避大小门禁。
- 部署前独立验证 `V2RoutingHandler` bytecode、非代理、ABI 和三个新方法；现有 `Handler`
  继续执行独立的旧功能回归，不要求新合约具有 owner 或旧 ABI。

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
- Router 为非零完整 EVM 地址；目标链、runtime 与方法支持由后台验收和当前链
  `V2RoutingHandler` 运行时结果确认。
- Base 1–8 项，非零、非自身、去重并引用同一 Token List。
- `visible=false` Base 不进入选币列表，但保留完整 metadata。
- Token List revision 变化时清理 path、quote、price 和 executable snapshot。
- 已交付的后端功能负责保证同一 Router 配置用于 quote/approve/swap；本计划不再修改或
  重新发布后端交付文档。

## 7. 独立 V2 来源

### 7.1 触发和映射

- 来源 ID：`evm-v2-child`；第一阶段只有 BSC 配置进入开发计划。
- 同名独立 `SwapMode` 在 Native Wrap 和内盘之后、RouteFi 之前判定；不得仅通过提高
  Quote Source priority 模拟该模式。
- 任意一端命中 `v2Routing` 且当前链 `V2RoutingHandler` 状态为 `deployed` 时触发；
  两端都命中时第一版返回不支持。
- 普通 token、`V2RoutingHandler` 未部署链、Native Wrap 和内盘不下载该 chunk。
- 子币来源启用后不并行调用 RouteFi 争价。

`V2RoutingHandler` 返回分成“公共展示投影”和“V2 提交详情”两层：

- 公共 `QuoteResult` 使用 `sourceId = evm-v2-child`，映射输入/输出金额、价格、交易方向保护值、
  path 地址和展示 metadata，供现有交易详情 UI 消费；
- `V2ChildQuoteDetails` 只保存 V2 提交需要的 Router/spender、nativeIn/nativeOut、完整 path、method、
  `amountOutMin/amountInMax`、Native value、`V2RoutingHandler` ABI version 和 Token
  List revision；
- V2 client 在生成 QuoteResult 前必须做独立运行时一致性校验，不能仅依赖 TypeScript 类型
  或 ABI 解码：
  - `OK` best quote 的 Router 等于请求 Router，path 为 2–4 个非零且无重复的地址、端点等于
    当前 tokenIn/tokenOut、所有中间 token 均来自请求 baseTokens，amounts 长度等于 path
    且全正；quoted input/output 等于 amounts 首尾，Exact Input/Output 固定端等于
    `amountSpecified`；
  - `amountIn/amountOut`、`amountOutMin/amountInMax`、method 和 value 必须与
    quoteKind、Native 方向、execution slippage 及 5.2 映射完全一致；candidateCount/
    failedCandidateCount 必须满足对应 status 的保留/清零规则且 failed 不得大于 total；
  - `OK` path refresh 响应只能写回发起它的 Router/path/quoteKind/amountSpecified identity，
    并重新验证返回的 amounts、quoted 值和保护值；非 OK 必须满足计划定义的清零/空数组
    语义；
  - Token/USD results 长度必须等于 requests；每项 `OK` 时价格为正，canonical WBNB 为
    单元素 path，其他 target 为 2–4 token、无重复、WBNB→target 端点正确且所有中间 token
    均来自该 request 的 baseTokens；非 OK 必须 price 为零且 path 为空。
  best/path quote 任一不一致、未知 enum 或数组长度异常都按 Handler/ABI 异常处理并清除
  executable，不得尝试“修正”合约结果后继续提交；Token/USD price 不一致只丢弃对应价格
  批次/单项并保留最近成功展示值，不得清除独立交易 executable 或阻断交易；
- `V2ChildQuoteDetails` 通过 `sourceId: 'evm-v2-child'` 判别，只有 V2 submit runtime 可以
  消费；不得把这些字段散落成所有 QuoteResult 来源都可见的可选字段，也不得只放进
  `raw: unknown`；
- `transaction.to = routerAddress`、`transaction.value = swap.value`；
- Exact Input 映射 `expectedAmountOut = quotedAmountOut`、
  `minimumAmountOut = amountOutMin`；
- Exact Output 映射 `expectedAmountIn = quotedAmountIn`、
  `maximumAmountIn = amountInMax`；
- 不创建 RouteFi Route、Leg 或 `routeHash`。

#### 7.1.1 交易详情 UI 复用

- `evm-v2-child` 必须继续复用现有 `QuoteDetails` → `SwapTradeDetailsView` 交易详情界面、
  展开交互、样式、响应式与无障碍契约；不得新建 V2 专属详情面板或复制 CSS。
- 现有 `routeFiState` 仅代表 RouteFi 的命名需要泛化为共享交易详情状态，不能把
  `evm-v2-child` 伪装成 `sourceId = routefi`。
- 公共展示投影按现有行结构提供：
  - 价格：使用 V2 quoted input/output；
  - 滑点：只显示 `displayedSlippageBps`，不显示私有执行缓冲；
  - 方向保护：Exact Input 显示“最小接收”，Exact Output 显示“最大支付”；
  - 税率：保留现有买/卖/转 UI 位置；没有适用于当前 V2 path 的可靠测税结果时显示现有
    unavailable 占位，不得冒用 RouteFi 路径测税结果；
  - 兑换路径：复用现有 `RoutePath` 单行轨道、横向 viewport 和 token metadata；协议 badge
    使用通用 V2 来源标识，不伪造 Router 品牌。
- `V2ChildQuoteDetails` 不直接传给展示组件；UI 只接收公共 view model，提交层私有字段变化
  不得导致 RouteFi 详情组件分叉。

### 7.2 授权和提交

- 本节以
  [`../project-rules.md`](../project-rules.md) 中的 Swap 授权动作与 allowance 生命周期规则
  为授权交互和提交边界的事实源；本文只补充 V2 Router spender、calldata 和 snapshot
  要求。
- Native 输入不读 ERC-20 allowance。
- ERC-20 输入以 Router 为 spender；Exact Input 精准授权 `amountIn`，Exact Output
  精准授权 `amountInMax`。
- “节省 Gas”关闭时显示独立 Reset Approval、Approve、Trade 按钮；每次点击最多提交
  一笔交易。Reset 成功不自动 Approve，Approve 成功不自动 Swap；授权不足时 Trade
  保持禁用。
- “节省 Gas”开启且钱包支持原子批量时只显示 Trade 按钮，并按真实 allowance 生成
  `[swap]`、`[approve(target|max), swap]` 或
  `[approve(0), approve(target|max), swap]`。钱包不支持时强制关闭该模式并恢复独立按钮。
- 普通流程完成每笔授权 receipt 后强制读取真实 allowance，再重建 swap。
- V2 ERC-20 输入必须进入共享 CTA allowance readiness：后台尚未解析 Router allowance
  plan 时只显示单一禁用交易按钮；解析为 direct/reset plan 后再进入共享两按钮/三按钮
  布局，已满足时保持单一交易按钮。Native 输入不增加该门禁。
- cache-only 构造遇到未就绪 snapshot 时使用共享 `SWAP_ALLOWANCE_NOT_READY`，由提交控制器
  统一标记 Router allowance stale、触发后台 readiness/最终报价重建并清除临时错误，不得
  降级成 V2 私有通用失败。
- 报价暂停严格服从共享提交状态机：仅在 `buildingTransaction`、`approving`、
  `batchSubmitting`、`swapSubmitting` 的实际构造/发送阶段暂停；获得授权交易 hash 并进入
  `approvalPending` 后必须恢复 `quoteV2Path` 和后台最优路径发现。Handler Token/USD 是
  独立价格任务，在页面可见且金额有效时不因 quote/executable 暂停而停用；只有页面隐藏、
  金额失效或价格上下文本身变化时按其规则暂停/切换。授权确认后使用最新报价重新派生
  required allowance、calldata/value 和 executable key，不得因为旧 snapshot 曾被认领而
  继续停刷或复用它。
- `V2RoutingHandler` 结果只是 quote snapshot。可执行 calldata 由本地固定 ABI、
  `V2RoutingHandler` 结构化结果、当前连接钱包账户和按当前链现有
  `defaultDeadlineSeconds` 新生成的 deadline 共同生成；不得把 recipient/deadline
  写入或复用 `V2RoutingHandler` quote cache。
- 提交前按 chain/account/token/router/amount/path/executionSlippage/deadline 重建
  executable key；recipient 固定等于 account，不另建可变接收地址状态。
- 非批量 Trade 必须在 allowance 满足后对最终 calldata/value 执行 `eth_estimateGas`，
  成功后才拉起钱包；包含授权动作的 EIP-5792 原子批量由钱包管理整批 Gas。
- 当前 Token List Router 与 snapshot 不一致时必须废弃 snapshot。

### 7.3 缓存与快照身份

缓存完整沿用 RouteFi 的 IndexedDB、内存 LRU、QuoteRate 和本地 estimate 安全边界，并在
新的 `w.swapCache.v2` 数据库使用独立 `v2-child/routes` 记录，不能与 RouteFi Route
互相反序列化或复用：

- 持久化最优 path、未偏移 quoted baseline、display-only QuoteRate、更新时间和最后访问
  时间；不持久化 calldata、deadline、签名请求、钱包交易或 executable snapshot。
- 当前 `w.swapCache.v1` 与新缓存 schema 视为不兼容：实施时不读取、不迁移其记录，
  RouteFi 与 V2 都从空缓存开始使用 `w.swapCache.v2`。旧数据库可以保留为无人读取的遗留
  数据；不得因为清理旧库失败阻断新数据库启用。
- `routefi/routes` 明确表示 object store `routefi` 中主键为 `routes` 的单记录；
  `v2-child/routes` 表示 object store `v2-child` 中主键为 `routes` 的单记录，不得把带
  `/` 的组合名称直接用作 object store 名。
- `w.swapCache.v2` 是新的兼容基线，必须由单一共享数据库模块负责 `open`、schema version、
  `onupgradeneeded`、BigInt 探测、`versionchange/blocked` 和关闭；RouteFi/V2 cache 模块
  不得各自维护第二套 `indexedDB.open` 或竞争升级。首次创建时由该模块在同一升级事务中
  同时建立 `routefi` 与 `v2-child` store，并各写入/读取自身的 `routes` record。此后的
  数据库版本升级必须保留所有仍兼容 store/record，使用
  `database.onversionchange` 主动关闭旧连接；升级被其他标签页阻塞或 IndexedDB 不可用时
  回退当前会话内存并有限重试，不得删除、清空或重建整个 `w.swapCache.v2` 数据库。
- `w.swapCache.v2` 是固定数据库名称，不等于 IndexedDB 的整数 version。新基线初始整数
  version 从 `1` 开始；后续 schema 变更只单调递增该整数并执行幂等
  `onupgradeneeded`，不得为每次兼容升级继续改数据库名称。各 store record 内部的
  `schemaVersion` 独立于数据库整数 version，用于逐记录验证和丢弃不兼容记录。
- `v2-child` store 自身沿用最多 64、单链最多 32、连续 30 天未访问清理；RouteFi store
  继续保留自己的 64/32 配额，两者不共享 entry 数量预算，也不得互相淘汰记录。共享数据库
  只执行一次 BigInt structured clone 探测；两个 store 各自维护 record schema、revision
  与单 writer queue，任一写入失败不得覆盖或回滚另一 store 已完成的记录。IndexedDB
  不可用时两者分别回退当前会话内存。
- 缓存 QuoteRate 和本地 estimate 可在链上刷新返回前恢复被动侧显示，并沿用现有非常用
  代币 0.8% UI-only 偏移；它们不能生成 `amountOutMin`、`amountInMax`、授权金额、
  calldata 或 executable key。
- 从 IndexedDB hydrate 的 path 必须先在前端重新校验：首尾地址分别等于当前规范化后的
  tokenIn/tokenOut，所有地址非零且全路径不得出现重复地址，Native 端点等于当前链
  canonical wrapped native，完整 path fingerprint 与记录一致，并且 chain、quoteKind、
  nativeIn/nativeOut、Router、Token List revision、`V2RoutingHandler` address/ABI version
  全部匹配。任一条件不满足时立即丢弃该缓存 path 并调用 `quoteBestV2Route`，不得将其送入
  `quoteV2Path` 或生成 executable snapshot。
- 展示报价 freshness 沿用 RouteFi 的“链级活跃报价周期 × 2”，BSC 为 3000ms；到期只
  触发后台 `quoteV2Path` 刷新，不单独禁用按钮。
- transport/RPC 失败保留已缓存 path、QuoteRate 和本地 estimate，但清除当前
  executable snapshot；状态处理必须避免无效重试循环：
  - `NO_LIQUIDITY`：废弃当前 path，并对同一失败 generation 最多立即触发一次
    `quoteBestV2Route` 重新发现；若 best 仍无流动性，后续只能等待正常 30 秒发现周期或
    上下文变化，不得在 1500ms 活跃 tick 紧密重试；best 确认仍无流动性后清除当前上下文
    QuoteRate/本地 estimate，并通过 writer queue 删除对应持久化 entry，不能一边显示旧
    可成交数量一边显示暂无流动性；
  - `AMOUNT_TOO_SMALL`、`ARITHMETIC_ERROR`：保留 path、清除 executable 并展示对应错误，
    仅在金额、滑点、path、Token List 或 Handler identity 变化后再按固定 path 重试，不在
    1500ms 活跃 tick 重复同一确定性请求，也不因该状态重新寻路；
  - `INVALID_REQUEST`、`UNSUPPORTED_ROUTER`、`UNSET` 或未知状态：清除 path 与 executable，
    同时清除当前上下文 QuoteRate/本地 estimate 并删除对应持久化 entry，标记请求/配置/
    ABI 异常，不在相同上下文自动调用 best/path 形成循环；只有 Token List、Handler 配置/
    ABI 或用户交易上下文变化后才允许重新进入；
  - transport/RPC/OOG：保留 path 和 display-only 缓存，按共享 endpoint/调度规则有限重试，
    不把网络失败转换成 `NO_LIQUIDITY`。
- 只有当前完整上下文下最新成功的 `quoteBestV2Route` 或 `quoteV2Path` 链上结果可以
  生成内存 executable snapshot；本地 estimate 永远不能提交。

持久化 path 先使用不含金额的 `routeCacheKey`：chain、tokenIn/out、quoteKind、
nativeIn/nativeOut、router、合并后基本代币组 fingerprint、executionSlippage、Token List revision 和
`V2RoutingHandler` address/ABI version。金额变化可以用同一缓存 path 立即调用
`quoteV2Path`，但不能复用旧 amounts 或保护值。

所有 fingerprint 必须使用带 schema tag 的确定性长度定界序列，不能直接拼接可变长度显示
字符串：交易基本代币组按前端最终稳定顺序编码完整 20-byte address；价格基本代币组按同一
顺序编码完整 address + uint8 decimals；path 按实际方向编码完整 address。实现统一使用
项目已有哈希工具生成固定长度结果，并为顺序变化、地址边界和 decimals 变化建立碰撞回归
向量；不得使用 symbol、name、logo 或截断地址参与身份。

运行时请求、链上结果、提交和美元现价继续按四层隔离：

1. `routeSearchKey`：`routeCacheKey + amountSpecified + request kind`；request kind 区分
   best discovery 与固定 path refresh，后者还必须加入完整 path fingerprint；
2. `quoteSnapshotId`：在 `routeSearchKey` 上加入返回 path、quoted amounts、保护值、
   method/value、结果来源（best/path refresh）和本次请求序号，唯一标识本次
   `V2RoutingHandler` 链上结果；
3. `executableKey`：在 `quoteSnapshotId` 上加入当前 account、deadline、最终 calldata/value
   和提交设置；只用于当前提交尝试，不进入报价缓存；
4. `tokenUsdPriceKey`：chain、router、target token/decimals、合并后基本代币描述
   fingerprint、Token List revision、`V2RoutingHandler` address/ABI version；
   只用于当前页面会话的 Token/USD reserve spot 内存缓存与刷新身份，不包含用户交易金额，
   不进入 IndexedDB。

交易 Quote 和 Token/USD reserve spot 使用独立任务。价格方法内部使用固定 10 USD
WBNB 探测量重新选择价格路径，不能复用用户交易 path 或金额。价格缓存完整沿用现有
RouteFi/Handler Token/USD 方式：只写入现有 60 秒 TTL 的当前会话内存缓存，不写入
IndexedDB；进入有效上下文且存在有效交易金额后立即读取一次，页面可见时再按链级共享
刷新周期调度，BSC 为 `floor(expectedBlockTimeMs / 0.3) = 1500ms`；没有有效金额时不发送
Token/USD Handler 请求。刷新必须使用
`tokenUsdPriceKey` 做 dependency/latest-wins 隔离、跳过同 key in-flight；页面隐藏时暂停，
上下文变化时切换到新 key，单次刷新失败保持静默并保留最近一次成功的内存展示值。价格
结果和缓存都不能生成保护值、授权金额、calldata 或 executable。

## 8. 独立分包

动态加载 Token List v2 parser、`V2RoutingHandler` ABI、V2 client/mapper、Router 交易 ABI、
path 展示和错误映射。普通首屏禁止静态导入完整 Router ABI、子币 fixtures、V2 client
和专用弹层。完成后执行首屏 runtime 与 bundle budget 门禁。

## 9. 错误与回退

| 场景 | 行为 |
| --- | --- |
| `schemaVersion` 缺失或为其他正整数 | 继续按实际字段解析 |
| `v2Routing` 非法 | 拒绝该 Token List 候选 |
| 当前链 `V2RoutingHandler` 未配置或为 `planned` | 保留 metadata，不启用 V2 子币来源 |
| 两端都为子币 | 当前币对不支持 |
| `V2RoutingHandler` 返回不支持 | 当前来源不可用，不能由前端假定支持或混用旧 ABI |
| 任一方法返回 `UNSET` status | 按 Handler/ABI 异常处理，不生成交易或成功价格 |
| Router runtime 为空 | 来源不可用 |
| Native 路径的 `WETH()` 不匹配 | `UNSUPPORTED_ROUTER` |
| 单条 path 报价失败 | 尝试其他候选 |
| `evm-v2-child` 全部 path 失败/返回 `NO_LIQUIDITY` | 显示“此交易暂无流动性”，不回退 RouteFi |
| `amountOutMin` 向下取整为零/返回 `AMOUNT_TOO_SMALL` | 显示交易金额过小，不生成交易 |
| 路由保护值无法安全计算/返回 `ARITHMETIC_ERROR` | 显示报价计算失败，不生成交易 |
| `evm-v2-child` execution slippage 非法 | 阻止该来源报价，不影响其他来源的滑点状态 |
| Gas estimate revert | 不提交，不降低 `amountOutMin` 或提高 `amountInMax` |
| Base 数量过大或 Router 耗尽整次调用 Gas | 本次只读请求按 RPC/OOG 失败，不返回部分结果 |
| Token List revision 更新 | 废弃全部 V2 snapshot |
| BNB/USD Oracle 或 Token/USD 现价单项失败 | 保留已有展示价，不阻断交易或其他价格项 |

一旦当前币对命中 `evm-v2-child` 模式，`INVALID_REQUEST`、`UNSUPPORTED_ROUTER`、
`ARITHMETIC_ERROR`、RPC/OOG 和其他 V2 来源失败都不得回退 RouteFi；分别展示本地化的
配置、报价计算或网络错误。只有当前币对本来没有命中该模式时才继续按模式优先级进入
RouteFi。

前端对两个 status enum 和 `V2SwapMethod` 必须使用穷尽映射；`UNSET`、超出当前 ABI
定义的数值或无法解码的返回一律归类为 Handler/ABI 异常，不得按 `OK`、默认 method 或
暂无流动性继续执行。交易 quote/method 异常清除 executable；独立 Token/USD price 异常
只丢弃价格结果并保留最近成功展示值，不得影响交易 executable。

内部错误只进入脱敏日志，不展示完整 RPC URL 或 calldata。

### 9.1 本轮已确认

1. 自动滑点中现有的 100 BPS 继续显示在 UI；`evm-v2-child` 再在该显示值上增加私有
   100 BPS 执行缓冲。
2. `evm-v2-child` 是独立 `SwapMode`，顺序固定为 Native Wrap → 内盘 →
   `evm-v2-child` → RouteFi。
3. deadline 复用共享 `EVM_SWAP_TRANSACTION_POLICY`，当前为 1200 秒（20 分钟）；不新增
   `evm-v2-child` deadline 配置。
4. 前端把 common token 与 additional Base 合并，去除零地址、端点和重复地址，形成单一
   `baseTokens`；Handler 信任该数组，不接收两组来源、不再次去重，也不设置数量硬上限。
5. 链级启用只使用 `status + address + abiVersion`；不增加另一套 capability 字段。
6. “节省 Gas”关闭时，授权满足后由前端预估最终 swap；开启且批次包含授权动作时，不对
   尚未获得 allowance 的独立 swap 做预估，由钱包管理整个 EIP-5792 批次的模拟/估算。
7. `evm-v2-child` 命中但全部 path 失败或 `V2RoutingHandler` 返回 `NO_LIQUIDITY` 时，
   不回退 RouteFi，UI 固定显示“此交易暂无流动性”。
8. 缓存与快照身份按 route search、quote snapshot、executable、Token/USD price 四层隔离；
   不缓存可重复提交的钱包交易。
9. `V2ChildQuoteDetails` 采用 `sourceId` 判别的类型安全方案，但展示层继续复用 RouteFi 当前
   使用的 `QuoteDetails` 和 `SwapTradeDetailsView`，不得创建 V2 专属交易详情 UI。
10. V2 路由能力拆分为独立 `V2RoutingHandler`；现有 `Handler` 不追加新方法、不重新部署，
    两者不继承、不互调并使用独立地址、ABI、部署记录和链级配置。
11. BSC 使用单一 `ca/bsc/` Remix Workspace，`Handler.sol` 与
    `V2RoutingHandler.sol` 同级共存；Remix 自动生成的 `artifacts/` 保持默认平铺结构，
    部署记录按合约分文件管理。该结构作为其他链未来增加多个合约时的扩展方向，但本计划
    不批量迁移无关链。
12. `V2RouteSearchRequest` 不包含 `childToken` 或 `chainId`。是否进入
    `evm-v2-child`、当前钱包链是否正确均由前端判断；BSC 合约部署所在链本身就是执行
    上下文。
13. 候选和跨 hop 选择完整沿用 3.0：direct、单 Base、双 Base，最多 3 hop；更长路径
    以原始 `amountOut / amountIn` 分数和 full-precision 交叉比较，只有执行价格严格改善
    超过 50 BPS 时才替换较少 hop 路径。
14. Router 报价保留精确 returndata 长度保护；不设置 Base/候选数量上限或单候选 Gas
    stipend。超大输入或 Router 耗尽整次 Gas 时允许 RPC 原样 OOG。
15. 增加 `AMOUNT_TOO_SMALL`；所有 `status != OK` 的 swap 清零、amounts 为空，
    `NO_LIQUIDITY` 和最终保护值计算产生的 `ARITHMETIC_ERROR` 保留候选计数，其他非 OK
    状态计数清零。
16. 增加 `ARITHMETIC_ERROR` 和 `V2SwapMethod.NONE`，避免算术失败整体意外 revert 或
    非 OK 的零值 method 落到有效 Router 方法。
17. 新增 `quoteV2Path`：传入已选 path，按 Exact Input/Exact Output 刷新最新 amounts
    与保护值，不重新寻路；路径发现与固定 path 刷新周期完整沿用 RouteFi。
18. V2 Route、QuoteRate 和本地 estimate 进入新的 `w.swapCache.v2` 独立 IndexedDB
    记录；旧 `w.swapCache.v1` 不读取、不迁移，RouteFi/V2 从空缓存开始；新基线建立后所有
    后续升级必须由单一共享数据库模块保留兼容数据并处理多标签页连接，RouteFi/V2 不得
    分别竞争打开或升级数据库。只有最新链上结果可生成 executable，本地 estimate 只用于
    显示。
19. Token/USD 现价使用内部固定的 canonical WBNB、BNB/USD Oracle、
    固定 10 USD 等值 WBNB 探测量、同一 3 hop/50 BPS 路由选择，以及获胜路径 Pair
    reserves 的零冲击比例；`V2TokenUsdPriceRequest` 不再接收 `wrappedNative`，结果只用于
    UI；价格只使用现有 60 秒 TTL 会话内存缓存，并完整沿用 RouteFi/Handler 的有效金额下
    首轮立即读取、页面可见时链级周期刷新、无有效金额不请求、in-flight 去重和失败静默
    规则，不写入 IndexedDB。
20. Handler 不通过 Factory 自动发现 Base，不扫描 `allPairs` 或 `PairCreated`；Factory
    只负责为调用方已知的获胜 path 查询 Pair。
21. 所有 Router/Factory/Pair/Oracle 只读调用均先检查精确 returndata 长度再有限复制。
22. runtime 24,576 bytes 是部署硬上限，23,500 bytes 是停止发布并评估拆分的项目预警线。
23. 报价只在交易构造/发送瞬间暂停；`approvalPending` 必须继续刷新，授权确认后基于最新
    quote 和真实 allowance 重建 swap，不复用授权发送前 snapshot。
24. 固定 10 USD 到 WBNB 的探测量向下取整，零值返回 `ARITHMETIC_ERROR`；canonical
    WBNB 的成功价格结果固定返回单元素 path，ABI enum/struct/函数签名均按
    `abiVersion` 冻结。
25. 两个 status enum 都以 `UNSET=0` 作为零值防御哨兵；合约所有正常分支必须显式写入其他
    status，前端收到 `UNSET` 一律按 ABI/Handler 异常处理。

### 9.2 V2RoutingHandler 讨论结论

本轮产品语义已全部确认，没有剩余 Handler 方案问题。实施阶段仍需通过编译、BSC fork、
恶意 Router Harness、Oracle/Pair fixture 和 runtime size 门禁验证实现；验证暴露的新事实
另行回到计划讨论，不在本文预设新的产品分支。

## 10. 实施顺序

1. 建立单一 `ca/bsc/` Remix Workspace，原样迁移现有 `Handler.sol`，同步脚本、README、
   `.gitignore` 和独立部署记录。
2. 完成现有 `Handler` 的 ABI、去 metadata 可执行 runtime、现价、测税、池识别和提款
   基线回归，记录因 source path 变化导致的 metadata 差异，确认迁移不要求重新部署。
3. 新建完全独立的 `V2RoutingHandler.sol`，冻结其三个只读方法 ABI，并验证 Remix
   平铺 artifacts 可由 source path、contract name 和 build-info 唯一定位。
4. 实现 Router/runtime/WETH 校验、3 hop 候选生成、精确 returndata 校验和普通候选
   失败隔离。
5. 实现 Exact Input/Exact Output 最优 path、完整 3.0 的 50 BPS 跨 hop 规则、
   tie-break、`amountOutMin`、
   `amountInMax` 和交易参数。
6. 实现固定最优 path 的 Exact Input/Exact Output 刷新报价。
7. 实现固定 canonical WBNB、BNB/USD Oracle、固定 10 USD WBNB 探测、
    Factory/Pair reserves 读取和批量
    Token/USD reserve spot；冻结探测量向下取整/零值错误语义和 canonical WBNB
    单元素成功 path。
8. 增加按字段能力解析的 parser、fixtures、metadata registry 和 revision 清理；后端
   Token List 文档和已经交付的后端实现不属于本计划维护范围。
9. 完成链级 `v2RoutingHandler` 独立配置，并注册 `evm-v2-child` lazy source。
10. 实现 `V2RoutingHandler` client、公共 QuoteResult 展示投影、
    `V2ChildQuoteDetails` 判别联合、
    本地 Router ABI，并让 V2 复用现有 QuoteDetails/SwapTradeDetailsView 与 RoutePath。
11. 按 `project-rules.md` 已落地的 Swap 授权动作与 allowance 生命周期规则接入 Router
    spender；默认独立 Reset/Approve/Trade，仅在“节省 Gas”开启且钱包支持时接入
    EIP-5792 原子批量。
12. 在 `evm-v2-child` lazy adapter 内基于 UI 当前显示滑点计算
    `executionSlippageBps = displayedSlippageBps + 100`；自动滑点显示值已包含其现有
    100 BPS，V2 私有执行缓冲确认再次叠加。确保私有缓冲不展示、不回写，并保持 RouteFi、
    内盘、Native Wrap、Liquidity 和其他来源零行为变化。
13. 完成 Gas estimate 和 executable snapshot 门禁。
14. 提取单一共享 Swap IndexedDB 模块，以 `w.swapCache.v2` 建立 RouteFi/V2 新缓存基线，
    把现有 RouteFi cache 切换到该模块且不迁移旧 `w.swapCache.v1`；在同一升级事务建立
    `routefi`、`v2-child` 两个 store，各自使用 `routes` record。完成 Route/QuoteRate、
    本地 estimate、best/path-refresh 双层调度、stale response 隔离和新基线后续向前兼容
    升级管理；同步当前 RouteFi 缓存说明。Token/USD 价格继续只使用现有会话内存缓存和链级
    周期刷新。
15. 完成组件、E2E、构建、首屏与 bundle 验证。
16. 用户已独立部署并完成 `V2RoutingHandler` 只读验收；未重新部署现有 `Handler`。
17. 后台发布少量试点配置，小额真实钱包验收后再扩大。

## 11. 测试矩阵

### 11.1 V2RoutingHandler 与现有 Handler 回归

合约回归优先复用当前 `solc standard-json + viem + BSC eth_call/state override` Harness：
V2RoutingHandler、恶意 Router/Factory/Pair/Oracle fixture 在同一编译输入中生成，使用
state override 注入隔离 runtime 并读取真实 BSC 状态；不得为本计划强制引入 Foundry、
Hardhat 或新的测试依赖。文中的“BSC fork”统一包含该现有等价执行方式，不得只做 ABI
mock 后宣称通过链上 runtime 验收。

- Router 零地址、EOA、空 runtime。
- `WETH()` 成功、revert、异常返回和 wrapped native 不匹配。
- 前端 common/additional Base 合并、去重、自引用和端点过滤；Handler 按可信
  `baseTokens` 原样构造候选。
- 直接、2 hop、3 hop path。
- 不设 Base/候选硬上限；超大输入或 Router 整体 Gas 耗尽时 RPC 原样 OOG，且不返回
  部分最优结果。
- Router revert、超长/短 returndata、非法 amounts；精确 128/160/192 bytes 返回成功。
- Exact Input 输出最大路径、Exact Output 输入最小路径；跨 hop 改善小于、等于和大于
  50 BPS 的 full-precision 边界，以及相同时 hop/path tie-break。
- `amountOutMin` 向下取整、`amountInMax` 向上取整和滑点上限。
- `AMOUNT_TOO_SMALL`、`ARITHMETIC_ERROR`、`V2SwapMethod.NONE`、全部非 OK 输出清零
  和候选计数规则。
- 两个 status enum 的 `UNSET=0` 哨兵、所有正常分支显式赋值，以及前端收到 `UNSET` 时
  不生成交易/成功价格。
- Exact Input/Exact Output 的 Native in、Native out、ERC-20 to ERC-20 method/value。
- `quoteV2Path` 的 2/3/4 token path、Exact Input/Exact Output、固定 path 不换路、
  金额保护值刷新和 route identity 校验；每次刷新重新推导 method、value 和 calldata，
  特别验证 Exact Output Native in 的 `value` 使用本次最新 `amountInMax`。
- BNB/USD Oracle 正常、零/负值、roundId 零、answeredInRound 落后、updatedAt 零/未来/
  超过 3600 秒、decimals/归一化溢出和异常 returndata；失败统一
  `ORACLE_UNAVAILABLE` 且不继续探测。
- 固定 10 USD 探测量向下取整、结果为零/算术失败返回 `ARITHMETIC_ERROR` 且不调用
  Router；Oracle 无效与探测量算术错误必须保持不同状态。
- Token/USD direct、单 Base、双 Base 路径选择，Factory/getPair、token0/token1、
  reserves、decimals 归一化、算术错误和批量单项失败隔离。
- Token/USD 空批次不外调；零 target、零/无 runtime Router、canonical WBNB decimals
  非 18、获胜 path decimals 不可安全使用及未获胜 Base decimals 异常的状态边界。
- canonical WBNB 直接返回 Oracle 价格与单元素 path，不调用 Router/Factory/Pair；
  非 OK 结果 path 为空。
- 不扫描 Factory 自动发现 Base；交易金额和交易 path 不进入价格计算。
- WETH/factory/getPair/token0/token1/getReserves/Oracle getter 的精确 returndata 长度；
  单项普通失败隔离与整次 OOG 的边界。
- artifact 完整 `evm.deployedBytecode.object` runtime（包含 metadata）不超过 23,500
  bytes 预警目标和 24,576 bytes 硬上限；去 metadata 结果不能替代该门禁。
- Router 整体失败不影响现有 `Handler`。
- `V2RoutingHandler` 不含现有 Handler ABI、owner、提款、收款或状态写入能力。
- external ABI 只有冻结的三个方法；canonical wrapped native/Oracle 等常量不生成 public
  getter，artifact methodIdentifiers 不得出现意外入口。
- Remix 平铺 artifacts 中两个主合约和相关接口名称唯一，验证脚本能按 source path、
  contract name 和 build-info 精确选择目标。
- V2 部署记录 schema 完整；未部署候选保持地址/交易/区块为 `null`，部署后记录的
  compiler/settings、源码/ABI/creation/runtime hash、runtime size、部署者、交易、区块、
  canonical wrapped native/Oracle 验收和非代理结果与实际 artifact/链上数据一致。
- 现有 `Handler` 全部 ABI、去 metadata 可执行 runtime 和行为独立回归；完整 artifact
  允许且仅允许出现由 source path 引起的 metadata/build-info 差异。

### 11.2 前端与 E2E

- Token List 缺失/历史/未来正整数 `schemaVersion`、非法 Router/Base、跨 token 引用。
- 非 BSC EVM 链携带合法 `v2Routing` 可以解析；Solana 携带时拒绝。
- BSC `planned`、无配置链和 `deployed` 配置的来源门禁。
- `visible=false` Base 保留 metadata。
- 子币任意一端触发；普通 token 不触发。
- 两端都为子币时返回不支持。
- 常用币自动替换、V2 子币与直接配置母币的双向选币例外、Native 规范化和历史恢复。
- 模式选择顺序为 Native Wrap → 内盘 → `evm-v2-child` → RouteFi。
- 自动滑点现有 100 BPS 继续显示；`executionSlippageBps` 在该显示值上再增加 100 BPS，
  且只进入 `evm-v2-child` 上链保护值。RouteFi、内盘、Native Wrap、Liquidity 和其他
  来源保持现状。
- spender、transaction.to 和 Router 一致。
- V2 client 运行时校验 best/path-refresh/price 返回：Router、path 端点/长度/唯一性、
  amounts、quoted 值、固定端、保护值、method/value、非 OK 清零语义和批量结果长度；任一
  quote 不一致均按 Handler/ABI 异常且不能生成 QuoteResult/executable，price 不一致只
  丢弃价格结果并保留交易流程。
- 不生成 RouteFi Route、Leg 或 `routeHash`。
- 上下文变化使 snapshot 失效。
- routeSearch、quoteSnapshot、executable、tokenUsdPrice 四层身份隔离；迟到响应、切换账户、
  deadline 或 calldata 变化时不能复用旧 executable。
- Native BNB 与 ERC-20 WBNB 即使规范化后 tokenIn/tokenOut 地址相同，也必须因
  nativeIn/nativeOut 不同使用不同 route/search/snapshot identity，不能跨方向复用 method、
  value、allowance 或 executable。
- Base/path/price fingerprint 使用带 schema tag 的长度定界完整 address/decimals 编码；
  验证顺序、地址边界和 decimals 变化不会产生错误复用，symbol/name/logo 变化不参与身份。
- `w.swapCache.v2` 同时建立 RouteFi/V2 独立记录、内存 LRU、30 天清理、IndexedDB 失败
  回退和缓存 QuoteRate/本地 estimate 即时展示；验证旧 `w.swapCache.v1` 不读取、不迁移，
  以及新基线后续版本升级、多标签页 `versionchange/blocked`、兼容 store 保留和
  display-only 数据不能生成 executable。
- 单一共享数据库模块在并发 RouteFi/V2 首次 hydrate 时只执行一次 open/upgrade，并在同一
  `onupgradeneeded` 创建 `routefi` 与 `v2-child` store；两个 cache 模块不得竞争版本或
  因任一 store 创建失败清空另一 store。
- RouteFi 与 V2 分别执行自身最多 64/单链 32 的 LRU 和独立 revision/writer queue；并发
  写入、其中一个 store 写入失败或清理时不得覆盖、淘汰或回滚另一 store 的记录。
- hydrate 的 V2 path 必须验证当前 tokenIn/out 端点、全路径无重复地址、Native canonical
  wrapped native、path fingerprint、chain、quoteKind、nativeIn/nativeOut、Router、
  Token List revision 和 Handler ABI identity；任一不匹配时丢弃并重新寻路。
- Token/USD 价格不进入 IndexedDB；验证现有 60 秒 TTL 会话内存缓存、首轮立即读取、
  BSC 1500ms 页面可见周期刷新、无有效金额不请求、同 key in-flight 去重、上下文
  latest-wins、隐藏暂停和单次失败保留最近成功展示值。
- 100ms 用户路径发现、30 秒 best refresh、BSC 1500ms `quoteV2Path` 活跃刷新和 3000ms
  display freshness；页面隐藏、提交阶段暂停与 latest-wins。
- `waitingDependencies`、`approveReady`、`approvalPending`、`swapReady` 持续刷新；
  `buildingTransaction`、`approving`、`batchSubmitting`、`swapSubmitting` 只在构造/发送
  期间暂停，授权 hash 后恢复，receipt 后按最新 quote/allowance 重建且不复用旧 snapshot。
- Handler Token/USD 调度与 quote 暂停相互独立；页面可见且金额有效时，即使处于
  building/approving/batch/swap 构造或发送阶段也继续自身周期，不能被 executable claim
  连带停用。
- 进入暂停阶段前已在途的 best/path 响应不得修改已认领交易或恢复后的新 generation；
  离开暂停阶段后立即按当前上下文刷新一次。
- V2 与 RouteFi 使用同一个 QuoteDetails/SwapTradeDetailsView；价格、显示滑点、方向保护、
  税率占位和路径行结构一致，不新增 V2 专属详情 DOM/CSS。
- Gas 失败不降低 `amountOutMin` 或提高 `amountInMax`。
- Exact Output 构造标准 V2 Exact Output 钱包请求；Native 输入以 `amountInMax` 作为
  `value`，ERC-20 输入按 `amountInMax` 检查授权。
- 全部 path 失败/`NO_LIQUIDITY` 显示“此交易暂无流动性”，且不触发 RouteFi 询价。
- 固定 path 状态机：`NO_LIQUIDITY` 每个失败 generation 最多立即触发一次重新寻路，后续
  等待 30 秒正常发现周期，best 仍失败时清除旧显示估算；
  `AMOUNT_TOO_SMALL/ARITHMETIC_ERROR` 保留 path，等待相关上下文变化且不在活跃 tick
  重复/重新寻路；
  `INVALID_REQUEST/UNSUPPORTED_ROUTER/UNSET/未知状态` 清除旧显示估算并停止同上下文自动
  重试；
  transport/RPC/OOG 保留 path 并有限重试，所有分支都清除 executable。
- BNB/ERC-20 买入和卖出、默认授权动作分离、“节省 Gas”开启/关闭、钱包原子批量能力
  降级和 path 展示。
- V2 ERC-20 allowance checking、direct approval、reset-to-zero、satisfied 和
  cache-only not-ready 恢复均走共享 CTA/提交恢复；readiness 未完成时不得开放 Trade，
  Native V2 不增加 allowance 门禁。
- `V2RoutingHandler` quote 不含 recipient/deadline；提交时使用当前连接钱包账户作为
  recipient，按当前链现有 `defaultDeadlineSeconds` 生成新 deadline 并构造 executable
  snapshot，旧 snapshot 不得复用。
- 普通 RouteFi、内盘、Native Wrap、Liquidity 和其他链回归。
- 三个 V2 方法均为 direct `eth_call + batch:false`，不进入 Multicall/JSON-RPC Batch；
  quote 与 Token/USD 价格任务独立。验证可恢复 RPC 故障按 endpoint 策略有限切换，确定性
  revert/结构化 status 不换节点，route-quote/price 能力冷却互不影响且不影响普通读取，
  错误信息不泄露 RPC URL 或 calldata。

### 11.3 验证命令

下列 BSC 命令已作为本计划的最终门禁落地；V2 命令在部署记录存在地址时会自动执行
creation/runtime、非代理槽和主网三个只读方法的部署后验收：

```bash
pnpm run lint
pnpm exec tsc --noEmit
pnpm run test
pnpm run validate:handler:bsc:price
pnpm run validate:handler:bsc:security:candidate
pnpm run validate:handler:bsc:v2-routing
pnpm run validate:handler:bsc:v2-usd-price
pnpm run validate:handler:bsc
pnpm run test:handler:bsc-withdraw
pnpm run build
pnpm run check:first-screen-runtime
pnpm run report:bundle
```

`V2RoutingHandler` 为无资产、无状态只读工具合约，不设 funded 验收；候选 state override
验证与真实地址部署后验收在输出中明确区分。

## 12. 发布、回滚与完成定义

发布顺序：BSC 现有 `Handler` 源码无行为迁移、独立 `V2RoutingHandler` 开发/编译/
验证、用户独立部署、checksum/bytecode/非代理/ABI/WETH/Factory/Pair/BNB/USD Oracle
只读核验、`v2RoutingHandler` 链级配置的 `deployed` 原子切换，以及前端 source、缓存、
调度、交易提交和 UI 接入均已完成。当前仅对 Token List 中少量试点开放；小额真实钱包
验收后扩大。

回滚时把当前链 `v2RoutingHandler` 恢复为 `planned` 或移除配置，其地址/ABI 原子回退；
现有 `Handler` 地址和能力不变。Token List 可指回任意已验证历史内容，清理 V2
path/quote/price/snapshot；不得把 V2 snapshot 复用到 RouteFi。

完成标准：

- `ca/bsc/` 是唯一活跃 BSC 合约 Workspace；现有 `Handler.sol` 与独立
  `V2RoutingHandler.sol` 同级共存，Remix artifacts 保持自动平铺。
- `V2RoutingHandler` 三个只读方法通过 BSC fork 和安全 Harness；其部署记录与现有
  `Handler` 分离。
- 第一版三个只读方法的 enum 数值/顺序、struct 字段类型/顺序和函数签名均已按
  `abiVersion` 冻结；不兼容变更会提升版本并原子切换地址、ABI 与缓存 identity。
- 现有 `Handler` 地址、ABI、runtime、权限和行为不变，不增加 V2 方法也不重新部署。
- Router 从 Token List 贯穿 quote、allowance、Gas estimate 和 transaction。
- 前端合并去重 common token 与附加 Base，`V2RoutingHandler` 基于该单一数组找到最多
  3 hop 的最优 Exact
  Input/Exact Output path。
- `V2RoutingHandler` 返回结构化 Router 参数；独立价格方法以固定 10 USD 等值 WBNB
  向下取整后的非零探测量寻路，再按获胜 path 的 Pair reserves 与 BNB/USD Oracle 计算
  UI Token/USD 现价；canonical WBNB 直接返回 Oracle 价格和单元素 path。
- 已有最优 path 后由 `quoteV2Path` 按 RouteFi 活跃周期刷新交易数量与保护值，不在每个
  tick 重新枚举 Base；后台仍按 RouteFi 30 秒节奏重新发现最优 path。
- 子币流程不调用 RouteFi，不生成 RouteFi Route、Leg 或 `routeHash`。
- UI 只展示用户滑点；100 BPS 执行缓冲只在 `evm-v2-child` 上链保护值中应用一次，
  RouteFi、内盘、Native Wrap、Liquidity 和其他来源不受影响；Gas 失败不放宽最小接收
  或最大支付。
- 第一版支持 Exact Output，使用 `getAmountsIn` 和标准 V2 Exact Output 方法，并通过
  与 3.0 一致的最终 method/args/value Gas 门禁；含授权动作的“节省 Gas”原子批量由钱包
  管理整批模拟/估算。
- `V2RoutingHandler` quote ABI 不包含 recipient/deadline；前端在最终提交时注入并纳入
  executable snapshot。
- 默认授权动作完全分离；只有“节省 Gas”开启且钱包支持原子批量时才批量提交授权与 swap。
- V2 提交详情保持来源私有和类型安全，但交易详情 UI、行结构、展开交互、RoutePath、
  响应式和样式完整复用 RouteFi 现有实现。
- 普通 RouteFi、内盘、Native Wrap、Liquidity、其他链和旧 Handler 功能不变。
- 新功能独立分包并通过构建与首屏预算。
- V2 Route、QuoteRate 和本地 estimate 已按 RouteFi 边界进入新的 `w.swapCache.v2`；
  旧 `w.swapCache.v1` 不迁移；单一共享数据库模块管理 RouteFi/V2 store，新基线的后续
  升级能保留兼容数据并正确处理并发首次打开与多标签页连接。
  Token/USD 价格只使用现有会话内存缓存和链级周期刷新，不进入 IndexedDB；所有缓存和
  本地计算仅用于显示，不能构造 executable。
- `V2RoutingHandler` runtime 不超过 23,500 bytes 项目预警目标，并严格低于 24,576 bytes
  部署硬上限；计数使用包含 metadata 的完整 deployed runtime。
- `V2RoutingHandler` 已由用户明确确认并独立部署；本文不授权其他链上写入，也不授权
  重新部署现有 `Handler` 或 `V2RoutingHandler`。
