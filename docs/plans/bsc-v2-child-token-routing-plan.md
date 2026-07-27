# EVM V2 子母代币直连 Router 与独立 V2RoutingHandler 配套计划

更新时间：2026-07-27

状态：方案已重新设计，待实施；首个计划链为 BSC，其独立 `V2RoutingHandler` 仍处于
待开发状态。旧方案中 Handler 构造 RouteFi `Route`、`V2_LIKE`
Leg、`routeHash` 并交给 RouteFi `SwapExecutor` 执行的方向已经废弃。新方案由
`V2RoutingHandler`
使用 Token List `v2Routing.routerAddress` 只读询价和寻找最优 V2 path，返回同一 Router
交易方法所需参数；前端完成授权、Gas 预估并直接向该 Router 提交交易。现有 BSC
`Handler` 不增加 V2 方法、不继承或调用新合约，继续保持现有地址、ABI、runtime 和行为。
`V2RoutingHandler` 使用独立地址与 ABI 按链配置。BSC 采用单一 `ca/bsc/` Remix
Workspace：现有 `Handler.sol` 与新 `V2RoutingHandler.sol` 源码并存，Remix 自动生成的
`artifacts/` 保持默认平铺结构，不由项目脚本重新分目录。
本文不授权部署、充值、提款或其他链上写入。

关联文档：

- [`../project-rules.md`](../project-rules.md)
- [`../ecosystem-runtime-boundary.md`](../ecosystem-runtime-boundary.md)
- [`../performance-budget.md`](../performance-budget.md)
- [`swap-approval-action-separation-plan.md`](swap-approval-action-separation-plan.md)
- [`../backend/token-list-v2-routing-upgrade.md`](../backend/token-list-v2-routing-upgrade.md)
- [`../../contracts/README.md`](../../contracts/README.md)
- [`../../ca/README.md`](../../ca/README.md)

## 0. 本次重设计结论

1. `v2Routing.routerAddress` 是子币路径的唯一 V2 询价地址、allowance spender 和交易地址。
2. `V2RoutingHandler` 不接收或构造 RouteFi `Route`，不生成 `V2_LIKE` Leg、Adapter、
   VenueKey、Pool、`adapterData`、`poolHops` 或 `routeHash`。
3. 子币 V2 流程不调用 RouteFi `QuoteEngine`、`SwapExecutor`、`quoteBest*`、
   `quoteRoute*`、`hashRoute` 或任何 RouteFi Adapter。
4. 当前链的 `V2RoutingHandler` 把该链常用代币与 `v2Routing.additionalBaseAddresses`
   合并、按地址
   去重为同一个询价基本代币组，并基于该组生成最多 3 个池跳；Exact Input 通过
   `getAmountsOut` 选择最大输出，Exact Output 通过 `getAmountsIn` 选择最小输入。具体候选
   组合和资源上限留到 `V2RoutingHandler` 专题最后冻结。
5. `V2RoutingHandler` 返回获胜 path、报价金额和同一 Router 的交易方法所需结构化参数。
6. `V2RoutingHandler` 提供指定 Router/path 的现价方法；该方法不重新寻路。
7. 第一版同时支持 Exact Input 与 Exact Output；Exact Input 使用
   `SupportingFeeOnTransferTokens` 方法族，Exact Output 使用标准 V2 Exact Output 方法族。
8. UI 只展示用户滑点；前端在构造上链保护值时额外增加 100 BPS，且只能应用一次；
   `V2RoutingHandler` 只接收不回显到 UI 的 `executionSlippageBps`。
9. 现有 `Handler` 的池识别、现价、RouteFi 测税、权限和提款方法保持地址、ABI、runtime
   与行为不变；`V2RoutingHandler` 不复制这些能力。
10. Token List parser 不按 `schemaVersion` 决定准入，也不把 `v2Routing` 写死为 BSC；
    `v2Routing` 只声明候选 metadata，实际支持由当前链配置的 `V2RoutingHandler`
    返回状态决定。
11. `executionSlippageBps` 是 `evm-v2-child` 来源私有的执行字段，只适用于本文的子母代币
    直连 Router 交易；RouteFi、FourMeme、OpenFour、Flap、Native Wrap、Liquidity 和其他
    交易来源继续使用各自现有滑点与保护值逻辑，不得读取或复用该字段。
12. `evm-v2-child` 是独立 `SwapMode`。固定选择顺序为 Native Wrap → 当前链内盘 →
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
3. 前端把当前链常用代币、附加 Base、Router、端点、金额和执行滑点传给
   `V2RoutingHandler`；
   收款人和截止时间仅在本地构造最终交易时注入，不属于只读询价请求。
4. `V2RoutingHandler` 最多搜索 3 个池跳：Exact Input 选择输出量最大的有效 path，
   Exact Output
   选择输入量最小的有效 path。
5. `V2RoutingHandler` 返回 Router、path、各跳金额、报价输入/输出、
   `amountOutMin`/`amountInMax`、
   交易方法类型、核心方法参数和原生币 `value`；不返回收款人和截止时间。
6. 前端对 ERC-20 输入授权 `routerAddress`；非批量 Trade 预估 Gas 后直接调用同一地址，
   “节省 Gas”原子批量按授权动作分离计划由钱包处理。
7. `V2RoutingHandler` 可按指定 path 批量计算 Route Rate，供价格展示、缓存和刷新使用。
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
  按关联的授权动作分离计划复用。

### 2.3 新 V2 Routing Handler 负责

- 接收调用方传入的 Router、端点、常用代币和附加 Base，并把后两组按地址合并去重为同一
  询价基本代币组；两组不存在保留优先级。
- 校验 Router 非零且存在 runtime code；只有 Native 输入/输出时才要求 wrapped native
  getter 匹配。
- 构造并比较最多 3 个池跳的 Exact Input/Exact Output path。
- Exact Input 候选调用 `routerAddress.getAmountsOut`，Exact Output 候选调用
  `routerAddress.getAmountsIn`。
- 隔离单条候选的 revert、超 Gas、异常 returndata 和非法 amounts。
- Exact Input 选择最终输出最大者，Exact Output 选择初始输入最小者；相同时优先 hop
  更少，再按 path 字节序选择。
- 根据获胜 path 和 `executionSlippageBps` 计算 `amountOutMin` 或 `amountInMax`。
- 根据 Native/ERC-20 方向返回交易方法类型、共享参数和 `value`。
- 按指定 path 计算 Route Rate，不得在现价方法内换路。
- 合约自身只承载 V2 路由报价与指定 path 现价，不复制现有 `Handler` 的价格、测税、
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
| BSC Mainnet | 56 | `planned` | 无，待开发和部署 | 保留 `v2Routing` metadata，但不启用来源 |

后续链只有在完成合约开发、部署、只读验收并把配置原子切换为 `deployed` 后才进入候选。
`deployed` 只表示可调用；具体 token、Router、路径是否支持仍以 `V2RoutingHandler`
的结构化状态为准。

### 2.5 本计划不负责

- 修改任意 V2 Router。
- 为 Router 建立品牌白名单。
- 在 `V2RoutingHandler` 内固化 Router、母币或常用币地址。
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
- `V2RoutingHandler` 请求中的 `commonTokens` 是 `common-tokens.ts` 去 Native、保留
  wrapped native 后的结果。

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
  包含授权动作的“节省 Gas”原子批量遵循授权动作分离计划，由钱包管理整批 Gas。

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
             ├─ allowance(routerAddress)
             ├─ 普通 Trade: eth_estimateGas(routerAddress)
             └─ 节省 Gas: wallet atomic batch
```

指定 path 现价独立调用 `V2RoutingHandler.getV2RoutePrices`，不参与交易参数生成。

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

1. 现有 [`contracts/Handler.sol`](../../contracts/Handler.sol) 原样迁移为
   `ca/bsc/Handler.sol`；迁移只改变源码归档位置，不修改合约逻辑、不重新部署、不切换
   现有地址。
2. 迁移后先证明现有 `Handler` 的源码内容、ABI、填充 owner immutable 并去除 Solidity
   metadata 后的可执行 runtime 和 Harness 行为一致，再移除 `contracts/` 中的第二份
   可编辑源码。源码路径进入 Solidity metadata，因此迁移后不要求重新编译产物的完整
   creation/runtime（含 metadata）与历史 artifact 逐字节相同；现有链上 runtime 和部署
   记录当然不得改变。
3. 新增独立 `ca/bsc/V2RoutingHandler.sol`，只实现本文两个 V2 只读方法；不得向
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
9. `ca/bsc/.env` 仍只保存本机 RPC 与私钥，不为两个合约复制两套环境文件，也不保存
   合约地址。
10. 同步切换 package scripts、验证脚本、README 和 `.gitignore`；用户部署前
    `V2RoutingHandler` 候选地址保持 `null`。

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
    uint16 executionSlippageBps;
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

- Router、wrapped native、tokenIn、tokenOut、childToken 均非零。
- tokenIn/tokenOut 是 path 使用的 ERC-20 地址，Native 方向由布尔值表达。
- `childToken` 必须严格等于 tokenIn 或 tokenOut 之一。
- `nativeIn` 和 `nativeOut` 不能同时为真。
- Native in/out 端点必须等于 wrapped native。
- `amountSpecified > 0`，`executionSlippageBps < 10000`。Exact Input 时
  `amountSpecified` 是固定输入，Exact Output 时是固定输出。
- common 和 additional Base 分别设置容量上限；超限返回 `INVALID_REQUEST`。

`commonTokens` 与 `additionalBaseAddresses` 都是询价基本代币来源。
`V2RoutingHandler` 先分别清理
零地址、端点和自引用，再把两组按地址合并去重；相同地址只保留一个，不区分来自哪一组，
也不存在 common 或 additional 优先。path 内不能出现重复 token。

以下 `V2RoutingHandler` 细节本轮不冻结，统一留到其合约专题最后讨论：

- 合并后的基本代币组如何生成 2 hop/3 hop 组合；
- 是否允许两个不同基本代币连续作为中间跳；
- 合并后数量上限、候选总数和超限状态；
- 每条询价与整次 Handler 调用的 Gas/returndata 上限。

因此旧的“additional Base 必须与子币相邻”、`1 + 8 + 8 × 8 = 73` 候选公式及所谓跨数组
保留优先级均不再作为实施规则。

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
- Exact Input 的 `amountOutMin` 按 execution slippage 向下取整；Exact Output 的
  `amountInMax` 按 execution slippage 向上取整。
- `V2RoutingHandler` 只返回结构化参数，不返回 Router 提供的 calldata，也不执行 swap。
- `V2RoutingHandler` 的询价 ABI 不接收或返回 `recipient/deadline`。前端在提交前把当前
  连接钱包账户
  固定为 recipient、生成 deadline，再用固定本地 ABI 按 method 编码，并断言交易 `to`
  等于返回 Router。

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

以下能力继续由独立的现有 `Handler` 提供，并保持现有地址、ABI、runtime、权限和行为：

- owner；
- `withdrawAllBNB`；
- `detectTokenPoolTypes`；
- `getTokenPrices`；
- `simulateTokenTaxes`；
- `simulateTokenTaxesWithRoutes`；
- FourMeme、OpenFour、Flap、RouteFi 现价与测税逻辑；
- Chainlink、decimals、池读取和错误语义。

`V2RoutingHandler` 不复制、继承或调用上述能力。现有 `Handler` 不删除、不改名、不重排
external/public ABI，也不加入两个 V2 方法；新合约不依赖或修改现有 RouteFi 地址参数和
测税流程，不持久化 Router/path/quote 状态，失败不得影响现有 Handler。

### 5.5 安全边界

- `V2RoutingHandler` 校验 Router/token/wrapped native 非零及 Router `code.length > 0`；
  前端在最终
  交易编码前独立校验 recipient 严格等于当前连接钱包账户且非零，并校验 deadline 有效。
- 只有 `nativeIn` 或 `nativeOut` 时，`router.WETH()` 才必须等于 wrapped native。
- Router 只允许 `staticcall` 报价；`V2RoutingHandler` 不 approve、不转币、不 swap，
  不包含 `receive()`、提款或其他资金管理入口。
- 单调用 Gas、单条 returndata、整次返回、Base、候选和批量价格请求均设置硬上限。
- 使用全精度 `mulDiv` 或明确溢出安全顺序。
- 恶意 Router 只能使自己的候选失败。
- 禁止 delegatecall、任意 calldata、任意 selector 和回调。
- 部署前独立验证 `V2RoutingHandler` bytecode、非代理、ABI 和两个新方法；现有 `Handler`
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
- 后端文档同步要求同一 Router 支持 quote/approve/swap，不再只检查只读报价方法。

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
- `V2ChildQuoteDetails` 只保存 V2 提交需要的 Router/spender、完整 path、method、
  `amountOutMin/amountInMax`、Native value、`V2RoutingHandler` ABI version 和 Token
  List revision；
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
  [`swap-approval-action-separation-plan.md`](swap-approval-action-separation-plan.md)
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

本节的缓存只用于页面会话内减少相同上下文的重复 Handler/RPC 请求、在后台刷新期间保留
可展示报价，并让迟到的旧响应无法覆盖新币对/新金额。它不能绕过正常刷新，也不能保存可
重复发送的交易。最终 calldata、deadline、签名请求和钱包交易不得写入报价缓存；
executable key 只是提交前证明“当前交易仍对应当前报价”的一次性身份校验。

已确认按四层隔离：

1. `routeSearchKey`：chain、tokenIn/out、quoteKind、amountSpecified、router、合并后基本
   代币组 fingerprint、executionSlippage、Token List revision、`V2RoutingHandler`
   address/ABI version；
2. `quoteSnapshotId`：在 `routeSearchKey` 上加入返回 path、quoted amounts、保护值、
   method/value 和本次请求序号，唯一标识本次 `V2RoutingHandler` 结果；
3. `executableKey`：在 `quoteSnapshotId` 上加入当前 account、deadline、最终 calldata/value
   和提交设置；只用于当前提交尝试，不进入报价缓存；
4. `routePriceKey`：chain、router、固定 path、用于刷新价格的 amountIn、Token List revision
   和 `V2RoutingHandler` ABI version；只用于展示现价。

Quote 和指定 path 现价使用独立任务。path 只能在相同 Router、端点、基本代币组 fingerprint
和 Token List revision 下复用，再调用固定 path 刷新。持久化 price 只用于显示，不能生成
交易。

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
| Router runtime 为空 | 来源不可用 |
| Native 路径的 `WETH()` 不匹配 | `UNSUPPORTED_ROUTER` |
| 单条 path 报价失败 | 尝试其他候选 |
| `evm-v2-child` 全部 path 失败/返回 `NO_LIQUIDITY` | 显示“此交易暂无流动性”，不回退 RouteFi |
| `evm-v2-child` execution slippage 非法 | 阻止该来源报价，不影响其他来源的滑点状态 |
| Gas estimate revert | 不提交，不降低 `amountOutMin` 或提高 `amountInMax` |
| Token List revision 更新 | 废弃全部 V2 snapshot |
| 现价单项失败 | 保留已有展示价，不阻断其他项 |

内部错误只进入脱敏日志，不展示完整 RPC URL 或 calldata。

### 9.1 本轮已确认

1. 自动滑点中现有的 100 BPS 继续显示在 UI；`evm-v2-child` 再在该显示值上增加私有
   100 BPS 执行缓冲。
2. `evm-v2-child` 是独立 `SwapMode`，顺序固定为 Native Wrap → 内盘 →
   `evm-v2-child` → RouteFi。
3. deadline 复用共享 `EVM_SWAP_TRANSACTION_POLICY`，当前为 1200 秒（20 分钟）；不新增
   `evm-v2-child` deadline 配置。
4. common token 与 additional Base 合并后按地址去重为同一个询价基本代币组，不区分来源，
   不存在保留优先级。
5. 链级启用只使用 `status + address + abiVersion`；不增加另一套 capability 字段。
6. “节省 Gas”关闭时，授权满足后由前端预估最终 swap；开启且批次包含授权动作时，不对
   尚未获得 allowance 的独立 swap 做预估，由钱包管理整个 EIP-5792 批次的模拟/估算。
7. `evm-v2-child` 命中但全部 path 失败或 `V2RoutingHandler` 返回 `NO_LIQUIDITY` 时，
   不回退 RouteFi，UI 固定显示“此交易暂无流动性”。
8. 缓存与快照身份按 route search、quote snapshot、executable、fixed-path price 四层隔离；
   不缓存可重复提交的钱包交易。
9. `V2ChildQuoteDetails` 采用 `sourceId` 判别的类型安全方案，但展示层继续复用 RouteFi 当前
   使用的 `QuoteDetails` 和 `SwapTradeDetailsView`，不得创建 V2 专属交易详情 UI。
10. V2 路由能力拆分为独立 `V2RoutingHandler`；现有 `Handler` 不追加新方法、不重新部署，
    两者不继承、不互调并使用独立地址、ABI、部署记录和链级配置。
11. BSC 使用单一 `ca/bsc/` Remix Workspace，`Handler.sol` 与
    `V2RoutingHandler.sol` 同级共存；Remix 自动生成的 `artifacts/` 保持默认平铺结构，
    部署记录按合约分文件管理。该结构作为其他链未来增加多个合约时的扩展方向，但本计划
    不批量迁移无关链。

### 9.2 留到最后讨论的 V2RoutingHandler 问题

- 合并后的基本代币组如何生成 2 hop/3 hop 候选、候选数量及 Gas/returndata 上限。
- 指定 path 现价方法是否由 `V2RoutingHandler` 做 decimals 归一化，以及 Exact Output
  使用哪个 `amountIn` 刷新价格。
- `status != OK` 时返回字段如何清零，以及 `amountOutMin == 0` 使用哪个错误状态。
- `V2RoutingHandler` 没有 chainId 参数时，“错误链”测试应放在前端 Profile/钱包门禁
  还是改写为 runtime/`WETH()` 不匹配测试。

## 10. 实施顺序

1. 建立单一 `ca/bsc/` Remix Workspace，原样迁移现有 `Handler.sol`，同步脚本、README、
   `.gitignore` 和独立部署记录。
2. 完成现有 `Handler` 的 ABI、去 metadata 可执行 runtime、现价、测税、池识别和提款
   基线回归，记录因 source path 变化导致的 metadata 差异，确认迁移不要求重新部署。
3. 新建完全独立的 `V2RoutingHandler.sol`，冻结其两个只读方法 ABI，并验证 Remix
   平铺 artifacts 可由 source path、contract name 和 build-info 唯一定位。
4. 实现 Router/runtime/WETH 校验、候选生成、调用上限和恶意 Router隔离。
5. 实现 Exact Input/Exact Output 最优 path、tie-break、`amountOutMin`、
   `amountInMax` 和交易参数。
6. 实现指定 path 批量现价。
7. 更新 Token List v2 后端契约。
8. 增加按字段能力解析的 parser、fixtures、metadata registry 和 revision 清理。
9. 完成链级 `v2RoutingHandler` 独立配置，并注册 `evm-v2-child` lazy source。
10. 实现 `V2RoutingHandler` client、公共 QuoteResult 展示投影、
    `V2ChildQuoteDetails` 判别联合、
    本地 Router ABI，并让 V2 复用现有 QuoteDetails/SwapTradeDetailsView 与 RoutePath。
11. 按授权动作分离计划接入 Router spender；默认独立 Reset/Approve/Trade，仅在
    “节省 Gas”开启且钱包支持时接入 EIP-5792 原子批量。
12. 在 `evm-v2-child` lazy adapter 内基于 UI 当前显示滑点计算
    `executionSlippageBps = displayedSlippageBps + 100`；自动滑点显示值已包含其现有
    100 BPS，V2 私有执行缓冲确认再次叠加。确保私有缓冲不展示、不回写，并保持 RouteFi、
    内盘、Native Wrap、Liquidity 和其他来源零行为变化。
13. 完成 Gas estimate 和 executable snapshot 门禁。
14. 完成缓存、刷新和 stale response 隔离。
15. 完成组件、E2E、构建、首屏与 bundle 验证。
16. 由用户另行确认后独立部署并只读验收 `V2RoutingHandler`；不重新部署现有 `Handler`。
17. 后台发布少量试点配置，小额真实钱包验收后再扩大。

## 11. 测试矩阵

### 11.1 V2RoutingHandler 与现有 Handler 回归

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
- 恶意 Router 不影响现有 `Handler`。
- `V2RoutingHandler` 不含现有 Handler ABI、owner、提款、收款或状态写入能力。
- Remix 平铺 artifacts 中两个主合约和相关接口名称唯一，验证脚本能按 source path、
  contract name 和 build-info 精确选择目标。
- 现有 `Handler` 全部 ABI、去 metadata 可执行 runtime 和行为独立回归；完整 artifact
  允许且仅允许出现由 source path 引起的 metadata/build-info 差异。

### 11.2 前端与 E2E

- Token List 缺失/历史/未来正整数 `schemaVersion`、非法 Router/Base、跨 token 引用。
- 非 BSC EVM 链携带合法 `v2Routing` 可以解析；Solana 携带时拒绝。
- BSC `planned`、无配置链和 `deployed` 配置的来源门禁。
- `visible=false` Base 保留 metadata。
- 子币任意一端触发；普通 token 不触发。
- 两端都为子币时返回不支持。
- 常用币自动替换、Native 规范化和历史恢复。
- 模式选择顺序为 Native Wrap → 内盘 → `evm-v2-child` → RouteFi。
- 自动滑点现有 100 BPS 继续显示；`executionSlippageBps` 在该显示值上再增加 100 BPS，
  且只进入 `evm-v2-child` 上链保护值。RouteFi、内盘、Native Wrap、Liquidity 和其他
  来源保持现状。
- spender、transaction.to 和 Router 一致。
- 不生成 RouteFi Route、Leg 或 `routeHash`。
- 上下文变化使 snapshot 失效。
- routeSearch、quoteSnapshot、executable、routePrice 四层身份隔离；迟到响应、切换账户、
  deadline 或 calldata 变化时不能复用旧 executable。
- V2 与 RouteFi 使用同一个 QuoteDetails/SwapTradeDetailsView；价格、显示滑点、方向保护、
  税率占位和路径行结构一致，不新增 V2 专属详情 DOM/CSS。
- Gas 失败不降低 `amountOutMin` 或提高 `amountInMax`。
- Exact Output 构造标准 V2 Exact Output 钱包请求；Native 输入以 `amountInMax` 作为
  `value`，ERC-20 输入按 `amountInMax` 检查授权。
- 全部 path 失败/`NO_LIQUIDITY` 显示“此交易暂无流动性”，且不触发 RouteFi 询价。
- BNB/ERC-20 买入和卖出、默认授权动作分离、“节省 Gas”开启/关闭、钱包原子批量能力
  降级和 path 展示。
- `V2RoutingHandler` quote 不含 recipient/deadline；提交时使用当前连接钱包账户作为
  recipient，按当前链现有 `defaultDeadlineSeconds` 生成新 deadline 并构造 executable
  snapshot，旧 snapshot 不得复用。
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

发布顺序：先部署按字段能力解析的前端并保持子币来源关闭；完成 BSC 现有 `Handler`
源码无行为迁移和独立 `V2RoutingHandler` 开发、编译与验证；用户确认后只部署
`V2RoutingHandler`；只读核验 checksum、bytecode、非代理、ABI、WETH 和固定 path；
原子更新 `v2RoutingHandler` 链级配置为 `deployed` 并写入地址、ABI version 和缓存
schema；后台发布
少量试点；小额真实钱包验收后扩大。

回滚时把当前链 `v2RoutingHandler` 恢复为 `planned` 或移除配置，其地址/ABI 原子回退；
现有 `Handler` 地址和能力不变。Token List 可指回任意已验证历史内容，清理 V2
path/quote/price/snapshot；不得把 V2 snapshot 复用到 RouteFi。

完成标准：

- `ca/bsc/` 是唯一活跃 BSC 合约 Workspace；现有 `Handler.sol` 与独立
  `V2RoutingHandler.sol` 同级共存，Remix artifacts 保持自动平铺。
- `V2RoutingHandler` 两个只读方法通过 BSC fork 和安全 Harness；其部署记录与现有
  `Handler` 分离。
- 现有 `Handler` 地址、ABI、runtime、权限和行为不变，不增加 V2 方法也不重新部署。
- Router 从 Token List 贯穿 quote、allowance、Gas estimate 和 transaction。
- `V2RoutingHandler` 基于 common token 与附加 Base 找到最多 3 hop 的最优 Exact
  Input/Exact Output path。
- `V2RoutingHandler` 返回结构化 Router 参数，指定 path 现价不重新寻路。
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
- `V2RoutingHandler` 仅在用户明确确认后部署；本文不授权任何链上写入，也不授权重新
  部署现有 `Handler`。
