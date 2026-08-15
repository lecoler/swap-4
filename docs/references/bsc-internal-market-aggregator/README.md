# BSC 内盘聚合合约参考（V1）

更新时间：2026-08-15

用途：保存 BSC 内盘聚合询价与交易合约的已确认事实、ABI 结构、只读主网验证结果和前端解释规则，
供开发、测试和排障查询。本页不是功能上线声明；当前实现边界、固定规则和发布状态分别以
[`../../frontend-reuse-guide.md`](../../frontend-reuse-guide.md)、[`../../project-rules.md`](../../project-rules.md)
和 [`../../project-status.md`](../../project-status.md) 为准。

## 1. 资料解释与优先级

1. 该能力是独立的 **BSC 内盘聚合询价与交易模块**，与项目现有 RouteFi 业务无关。
2. 原始 ABI 的文件名、`internalType`、函数或结构体中仍可能出现 `RouteFiOnchain`、`Route` 等历史命名；
   这些只描述 ABI 形状，不代表项目业务归属，也不得让 UI 显示 RouteFi 品牌。
3. 用户明确提供的合约只有 QuoteEngine 和 SwapExecutor。Internal-market Adapter 地址不是用户提供值，
   其来源与验证依据必须按第 2.2、9 节单独标记，不能再合并描述为“用户提供”。
4. 合约由用户自行编写且未开源。按用户确认，源码验证和合约安全审计不作为本次前端接入门禁。
5. 合约返回的 `QuoteResult.amountOutMin` 是合约内部固定 10% 容差，不是用户设置的滑点保护。前端必须
   解码但忽略该字段，预览和提交统一使用项目现有
   `computeExactInputAmountOutMin(amountOut, effectiveSlippageBps)` 计算。
6. 旧临时资料、旧交接描述或历史命名若与用户确认、当前链上只读结果和开发计划冲突，按该顺序处理；
   无法复核的旧内容不继续保留为当前事实。

## 2. 网络、入口合约与地址来源

网络：BSC Mainnet，Chain ID `56`。

### 2.1 用户提供的入口合约

| 角色 | 地址 | 前端用途 |
| --- | --- | --- |
| QuoteEngine | `0xD50E39f91DBEB9C0b017DB359F3497A23E841BE2` | 普通段路线发现、固定完整路线询价、Route hash |
| SwapExecutor | `0xfAD2FA47f00398223e47c8c3c3b9737bAea34C8F` | 所有聚合交易 target；common token 买入及非 FourMeme 卖出的默认 ERC-20 approval spender |

FourMeme V2 聚合卖出的 approval spender 是官方 TokenManager2
`0x5c952063c7fc8610FFDB798152D69F0B9550762b`；交易 target 仍为 SwapExecutor。该地址已在 BSC 官方
内盘 spender 注册表中收录，不是新增聚合入口合约。

2026-08-14 的 BSC 只读复核确认：两个地址 checksum 有效、均有非空 runtime code，大小分别为
`19,079` 和 `23,821` bytes。

### 2.2 只读验证出的 Route 依赖

| 角色 | 地址 | 来源与当前结论 |
| --- | --- | --- |
| Internal-market Adapter | `0x720C2f2bB38844081B08DCFBCE70DBB3DC777323` | 最初来自已清理的临时资料候选值；**不是用户提供地址**。2026-08-14 已通过五个用户样本、四个平台、双 RPC 的固定路线询价及 Executor 只读模拟复核，当前可作为 V1 Route 配置依赖 |

该 Adapter 有非空 runtime code，大小为 `14,514` bytes。验证只能说明给定 QuoteEngine/Executor 在当前
链上状态接受并实际使用该地址，不能扩展解释为用户曾提供该地址，也不证明地址的所有权、源码来源或
所谓“官方”身份。

旧临时资料中另外出现过 quote module、Registry overlay、direct-input module 等地址；本轮没有用户
确认，也未纳入五样本只读验证，故不再列为当前前端事实或实施依赖。

## 3. ABI 文件

| 文件 | 内容 | SHA-256 |
| --- | --- | --- |
| [`quote-engine-v1.abi.json`](quote-engine-v1.abi.json) | 用户提供的 QuoteEngine 完整 ABI | `ED2757F29D901058552C74FA115784D7DF39064B2D7CE7C848F152F188FA5DBD` |
| [`swap-executor-v1.abi.json`](swap-executor-v1.abi.json) | 用户提供的 SwapExecutor 完整 ABI | `C555C20461C8CFA6F024C69296BB570A92AB041A02412080A3F135BE9C6CFF8F` |

原始 ABI 只用于查询、生成最小 ABI 和 selector/编码测试。生产代码不得从 `docs/` 运行时导入 JSON；
应在聚合 domain 内提取仅包含当前生产方法的 `as const` ABI。

### 3.1 完整 ABI 暴露的方法

QuoteEngine：

- `hashRoute`
- `quoteBestExactInput`
- `quoteBestExactOutput`
- `quoteDiagnosticsExactInput`
- `quoteRouteExactInput`
- `quoteRouteExactOutput`

SwapExecutor：

- `feeBps`
- `feeRecipient`
- `swapBestExactInput`
- `swapBestExactOutput`
- `swapExactInputWithRoute`
- `swapExactOutputWithRoute`

ABI 存在 Exact Output selector 只说明合约接口暴露了入口，不能证明含内盘 leg 的 Route 可完成
Exact Output。2026-08-15 五样本只读探针确认：FourMeme/OpenFour 回滚
`TokenToTokenExactOutputUnsupported()`，Flap/Cheese 回滚 `CustomRouterDisabled()`；普通
`USDT -> WBNB` Exact Output 同期成功。因此当前聚合买入、卖出统一限定 Exact Input，不得调用
`quoteBestExactOutput`、`quoteRouteExactOutput` 或 `swapExactOutput*` 处理内盘 Route。FourMeme、
OpenFour 仅在实际募集币官方直连路径保留项目既有 Exact Output。

### 3.2 当前生产方法

```text
QuoteEngine
├─ hashRoute(route) -> bytes32
├─ quoteBestExactInput(params, slippageBps) -> QuoteResult
└─ quoteRouteExactInput(params, route, slippageBps) -> QuoteResult

SwapExecutor
├─ feeBps() -> uint16                         # 可选只读诊断
├─ feeRecipient() -> address                  # 可选只读诊断
└─ swapExactInputWithRoute(
     params,
     route,
     userMinOut,
     recipient,
     deadline
   ) -> amountOut
```

`quoteDiagnosticsExactInput` 只允许进入显式开发诊断脚本；正常报价失败时不得自动额外调用。
`swapBestExactInput` 不进入生产路径，交易必须复用前端已经展示并在提交前重报价确认的固定 Route。

## 4. 关键 ABI 结构

```text
QuoteParams
├─ tokenIn: address
├─ tokenOut: address
├─ amountIn: uint256
├─ amountOut: uint256
└─ feeMode: uint8

Leg
├─ protocolType: uint8
├─ venueKey: bytes32
├─ adapter: address
├─ tokenIn: address
├─ tokenOut: address
├─ pool: address
├─ fee: uint24
├─ adapterData: bytes
└─ poolHops: uint8

Route
├─ legs: Leg[]
├─ poolHopCount: uint8
└─ routeHash: bytes32

QuoteResult
├─ ok: bool
├─ route: Route
├─ amountIn: uint256
├─ amountOut: uint256
├─ amountOutMin: uint256
├─ requiredAmountIn: uint256
├─ maxAmountIn: uint256
├─ feeAmount: uint256
├─ feeToken: address
├─ candidateCount: uint256
├─ failedCandidateCount: uint256
└─ reason: bytes32
```

Exact Input 的 `QuoteParams.amountOut` 固定为 `0`。`feeMode` 使用聚合合约自己的枚举值，不能导入或
复用项目 RouteFi 的业务枚举。

## 5. 平台映射

五个样本的只读结果确认四个平台共用 `protocolType = 7` 和第 2.2 节 Adapter，但使用不同
`venueKey`：

| 平台 | `venueKey` | `adapterData` |
| --- | --- | --- |
| FourMeme | `0x1194109d37095eec9216da62c7ee832726559c50d371c709efddaba80a1cb0a8` | `0x` |
| OpenFour | `0x73400a1b8d142e50760f0154ae7cf6d3738ba0e0f7449d6f1a1e520d19c36b5b` | `abi.encode(uint256 options, bytes proof)` |
| Flap | `0x201cecf05815d0e6dddbb4ce6128a3b982527e622bf5b026a7e1a5db3ec5e71a` | `0x` |
| Cheese | `0x631cbfeb5774c37aa168cdcdbc162bff73e1e58d79286f9b669f7802316afa77` | `0x` |

内盘 leg 的共同字段固定，token 方向随交易方向变化：

```ts
{
  protocolType: 7,
  venueKey,
  adapter: INTERNAL_MARKET_ADAPTER,
  tokenIn: direction === 'buy' ? settlementRouteToken : mainToken,
  tokenOut: direction === 'buy' ? mainToken : settlementRouteToken,
  pool: mainToken,
  fee: 0,
  adapterData,
  poolHops: 1,
}
```

前端展示不能把整条聚合路线压成一个协议标签。每个普通 leg 按 `protocolType + venueKey` 投影既有池类型，
唯一 `protocolType=7` leg 按其平台投影 FourMeme/OpenFour/Flap/Cheese；协议数组必须与 Route legs 保持
同长度、同顺序，供共享兑换路径组件把图标放到正确箭头。该展示映射不把本模块归类为 RouteFi。

`pool` 是内盘主代币地址，不是 DEX pair。OpenFour 只有在项目现有 runtime 明确不需要 anti-sniper proof
时才可编码空 proof；本轮 OpenFour 样本读取到 `antiSniperEnabled = false`，因此只验证了空 proof 路径。
需要 proof 但拿不到合法值时仍必须 fail closed。

实际募集币、迁移/暂停状态及 OpenFour proof 条件必须由项目现有四个平台官方 Profile/runtime 每次读取，
不能从本页样本结果硬编码第二套平台配置。

## 6. 正确的询价组装方式

### 6.1 实际募集币直接买入

当规范化后的输入 Route token 等于 `settlementRouteToken` 时：

1. 直接构造一个末尾内盘 leg；
2. 调用 `hashRoute()` 写入完整 Route hash；
3. 调用 `quoteRouteExactInput()` 获取最终报价。

### 6.2 common token 聚合买入

当输入 token 与实际募集币边界不相等时：

1. 仅用 `quoteBestExactInput(common token → settlementRouteToken)` 发现普通兑换段；
2. 校验普通段不包含 `protocolType = 7`；
3. 在末尾追加当前平台唯一的内盘 leg；
4. 对完整 Route 调用 `hashRoute()`；
5. 用原始输入参数调用 `quoteRouteExactInput()` 获取最终金额。

2026-08-14 实测确认：把 BNB、WBNB 或 USDT 直接传给
`quoteBestExactInput(common token → 内盘主代币)` 会得到 `ok = false`、`reason = NO_ROUTE`、空 Route；
因此不能依赖 `quoteBestExactInput` 自动发现内盘。它只负责发现“common token → 实际募集币”的普通段，
内盘 leg 必须由前端显式追加。

### 6.3 实际募集币直接卖出

当规范化后的输出 Route token 等于 `settlementRouteToken` 时：

1. 构造 `mainToken -> settlementRouteToken` 的单内盘 leg；
2. 调用 `hashRoute()` 写入完整 Route hash；
3. 用用户主代币输入量调用 `quoteRouteExactInput()` 获取最终报价。

### 6.4 common token 聚合卖出

当输出 token 与实际募集币边界不相等时：

1. 对单内盘 leg 执行 `hashRoute()` 和 `quoteRouteExactInput(mainToken -> settlementRouteToken)`，
   得到真实中间输出；
2. 用中间输出调用
   `quoteBestExactInput(settlementRouteToken -> selected output)` 发现普通兑换段；
3. 校验普通段不包含 `protocolType = 7`，并把内盘 leg 放在 Route 第一段；
4. 对“内盘 leg + 普通 legs”重新 `hashRoute()`；
5. 用用户原始主代币输入量调用 `quoteRouteExactInput()`，只消费该完整固定 Route 的最终报价。

## 7. Native、授权与提交语义

- Native BNB 输入：`QuoteParams.tokenIn` 使用零地址；Route 边界使用项目当前 BSC canonical WBNB；
  交易 `msg.value = amountIn`；不读取或发起 ERC-20 allowance。
- Native BNB 输出：`QuoteParams.tokenOut` 使用零地址；Route 边界使用 canonical WBNB；交易不携带
  `value`，输入内盘主代币按 ERC-20 授权。
- WBNB：QuoteParams 与 Route 都使用 WBNB 地址；`msg.value = 0`；按普通 ERC-20 授权。
- common token 买入及 OpenFour、Flap、Cheese 卖出：approval spender 是 SwapExecutor
  `0xfAD2FA47f00398223e47c8c3c3b9737bAea34C8F`。
- FourMeme V2 卖出：approval spender 是官方 TokenManager2
  `0x5c952063c7fc8610FFDB798152D69F0B9550762b`，交易 target 仍是聚合 SwapExecutor。该地址必须进入
  intent、Route cache、allowance snapshot、FinalQuote 与提交身份，不能把交易 target 当成通用 spender。
- QuoteEngine 和 Adapter 不是用户 ERC-20 spender，不得加入授权管理。
- recipient 固定为当前连接账户；deadline 复用项目 EVM 全局交易策略。
- 最终只调用 `swapExactInputWithRoute`，其 `params`、Route、`userMinOut` 必须来自同一次提交前固定
  Route 重报价。

聚合卖出的输入始终是内盘主代币，但 spender 取决于平台执行机制。FourMeme V2 聚合卖出直接授权给
TokenManager2；其他当前聚合卖出授权给 Executor。FourMeme/OpenFour 实际募集币官方直连及其他受限
回退仍按项目现有官方 spender 规则处理，不能与聚合路线的 allowance 混用。

## 8. 金额、滑点、费用与缓存

聚合询价成功时：

- `amountOut` 是聚合报价金额事实；
- raw `amountOutMin` 只作为诊断字段保留，不展示、不校验、不缓存、不提交；
- `userMinOut = floor(amountOut × (10000 - effectiveSlippageBps) / 10000)`，必须通过项目共享 helper
  使用 `bigint` 计算；
- 手动/自动滑点只应用一次，不叠加合约内部固定 10% 容差；
- `feeAmount/feeToken` 继续作为每次合约返回的报价与执行事实保留，但交易详情不展示“聚合交易费”；
  不得因为隐藏该行而改写费用、报价金额、Route 或最终 calldata。

Route 缓存边界：

- 只保存已经过结构校验的固定 Route、必要上下文和非执行基线金额；其中募集币基线只供 OpenFour
  官方 helper 恢复费用率详情；
- 不保存最终报价、raw/local `amountOutMin`、recipient、allowance、calldata 或 deadline；
- cache hit 后仍按当前金额执行 `quoteRouteExactInput()`；
- 金额稳定 100ms 后后台发现当前金额最优 Route，成功后立即触发同一当前 quote key 的固定 Route 重报价并
  应用；迟到金额结果不得写回页面；
- 后台 Route 发现只能在前台金额报价 lane 空闲时启动，不能排队、替换或取消当前金额的前台报价；被新金额
  替换的调度请求属于控制流，不得映射为“内盘聚合询价暂不可用”或清空最新报价；
- 同一金额随后最多每 30 秒静默重发现一次，且不改变已 claim 的提交快照；
- 前端不设置三跳上限，四跳及更多 Route 按 ABI `uint8` 边界校验，总 `poolHopCount` 最大为 255。

## 9. 2026-08-14 BSC 主网只读验证

### 9.1 验证边界

- 所有动作均为 RPC 读取或 `eth_call`；没有读取钱包、签名、授权、广播或持久化链上状态。
- 固定路线询价在 BSC 区块 `115908078`、区块哈希
  `0xa612992379da20c96d58f3c18c932a3d96c469e21536c7e8e32e41ddbc6221cb` 上交叉验证。
- 交叉节点为 `https://bsc-dataseed.bnbchain.org` 与 `https://bsc-dataseed.binance.org`；五个完整
  Route 的 ABI 返回值逐字节一致。
- 测试金额为 `0.001 BNB` 或 `1 USDT`；金额只用于可行性验证，不作为产品默认值。

### 9.2 用户提供的五个样本

以下地址保留用户提供的原始书写形式：

| 样本 | 地址 | 官方 runtime 读取到的募集边界 | 完整 common-token 路线样本 |
| --- | --- | --- | --- |
| FourMeme 内盘代币 | `0x21eE0d0262C1255F23D3138aA7Dec6551948fFFF` | NVDAB：`0x02Fca66C1D1aFB4E2A7884261eB00F63598a7436` | BNB → 普通段 → NVDAB → 内盘代币 |
| Cheese | `0xC1ECb71022d432f2DAdF40851784769491df6666` | Native BNB；Route 内归一化为项目 canonical WBNB | USDT → 普通段 → WBNB → 内盘代币 |
| FourMeme | `0xaa9a88884b7C743DBe8BD6337d230bd89aCF4444` | USDT：`0x55d398326f99059fF775485246999027B3197955` | BNB → 普通段 → USDT → 内盘代币 |
| Flap | `0x324DCF77801ACe7a3449417946398F0D33a97777` | Native BNB；Route 内归一化为项目 canonical WBNB | USDT → 普通段 → WBNB → 内盘代币 |
| OpenFour | `0x8ac3cb3497731272dfbd5ca7b7f8cfde8eeaffff` | NVDAB：`0x02Fca66C1D1aFB4E2A7884261eB00F63598a7436` | BNB → 普通段 → NVDAB → 内盘代币 |

样本的募集币仅记录当时链上读取结果。生产实现必须继续从对应官方平台 runtime 动态获取，不能据此
假设一个平台永远只使用 BNB、USDT 或 NVDAB。

### 9.3 询价与 Route 结果

| 检查项 | 结果 |
| --- | --- |
| 实际募集币 → 内盘代币的单内盘 leg | 五个样本全部 `ok = true`、`amountOut > 0` |
| common token → 普通段 → 实际募集币 → 内盘代币 | 五个样本全部 `ok = true`、`amountOut > 0` |
| `hashRoute()` 后固定完整 Route 重报价 | 五个样本全部通过 |
| 完整 Route 的最后一段 | 均为 `protocolType = 7`，Adapter 为第 2.2 节地址，venue 与平台匹配 |
| 错误募集币边界 | FourMeme/Cheese/OpenFour 返回明确 pair 错误；Flap 返回内部询价失败，不应尝试提交 |
| raw `amountOutMin` | 五个样本均精确等于 `floor(amountOut × 9000 / 10000)` |

### 9.4 SwapExecutor 只读模拟

在两个节点各自的最新区块上，使用同节点生成的完整 Route 和报价，对五个样本分别执行原生 BNB 买入的
`swapExactInputWithRoute` 只读 `eth_call`。模拟账户余额通过 RPC state override 临时提供，仅存在于
该次调用：

- 五个样本在两个节点上均成功返回；
- 模拟返回 `amountOut` 与同节点固定 Route 报价一致；
- `userMinOut` 使用项目本地 1% 滑点结果，即 `floor(amountOut × 9900 / 10000)`；
- 99% 本地最小接收高于合约 raw 90% 值，仍可成功模拟，确认提交参数无需采用 raw `amountOutMin`。

这证明当前合约、Route 结构、Adapter、venue 和本地 `userMinOut` 组合具备只读执行可行性；它不等于
真实钱包交易验收，也没有覆盖 ERC-20 approve/allowance 或 OpenFour proof-required 场景。

### 9.5 RPC 兼容性结论

`https://bsc.publicnode.com` 对同一批高开销询价返回过无原因的 `execution reverted`；两个 BNB Chain
公共端点在固定区块上则成功且结果一致。因此 smoke 必须：

1. 至少使用两个兼容 BSC RPC 交叉验证；
2. 固定同一区块比较结构和结果；
3. 把单节点无 data revert 归类为 RPC/节点兼容性候选错误，不能据此覆盖另一个兼容节点的成功结果；
4. 产品运行时仍按失败隔离规则处理，不能在用户请求中无限切换或重试节点。

## 10. 前端实施必须保持的结论

1. `0x720C2f2bB38844081B08DCFBCE70DBB3DC777323` 是经当前五样本只读验证的 Route 依赖，**不是用户提供的
   第三个合约地址**。
2. `quoteBestExactInput` 只发现 common token 与实际募集币之间的普通段；前端显式构造唯一内盘 leg，
   买入放在末尾、卖出放在首位。
3. 完整 Route 必须 `hashRoute()` 后再用 `quoteRouteExactInput()` 报价，提交使用同一路线快照。
4. 实际募集币与平台状态继续由现有官方内盘 runtime 动态读取。
5. raw `amountOutMin` 固定 90% 只供诊断；UI、FinalQuote 和 calldata 使用项目共享本地公式。
6. Native BNB 不授权；ERC-20 使用路线解析出的 spender。FourMeme V2 卖出授权给官方 TokenManager2
   `0x5c952063c7fc8610FFDB798152D69F0B9550762b`，其余当前聚合 ERC-20 输入授权给用户提供的 SwapExecutor。
7. 所有含内盘 leg 的聚合 Exact Output 当前都不可用；FourMeme/OpenFour 只有实际募集币官方直连
   Exact Output 得以保留，Flap/Cheese 与 common-token 聚合路径必须锁定接收端。
8. 当前只读验证足以解除“合约是否能询价”的方案阻塞，但其证据类型不能替代 route-specific spender、Gas、
   钱包与 receipt 验收；第 12 节记录 FourMeme V2 卖出 spender 的纠正，第 13 节记录指定小额询价竞态。

## 11. 2026-08-15 实现后只读 smoke

仓库脚本 `pnpm run validate:bsc:internal-aggregator` 已使用生产最小 ABI、链级 Profile 与官方平台
runtime 完成实现后复核。脚本只允许 `eth_blockNumber`、`eth_getBlockByNumber`、`eth_getCode`、
`eth_call` 等只读方法，检测到签名、approve、发送交易或其他写方法会直接失败；本轮写入计数为 `0`。

最新一轮使用两个兼容 BSC RPC 的共同区块 `115938048`，区块哈希为
`0x92706fc6e629fbda4b9ecf88b157ca92763720ff31ada5d72ddbdb90bd08e342`。验证矩阵共 25 组：

- BNB、WBNB、ETH、USDT、USDC、USD1、FIST 分别买入 Cheese 样本；
- USDT 分别买入 FourMeme、OpenFour、Flap 样本；
- 用户提供的五个样本分别使用其链上实际募集币直买；
- 五个样本分别卖出到其链上实际募集币；
- 五个样本分别卖出到 USDT common token。

25 组在两个节点上均得到结构和数值一致的成功结果：`ok=true`、正 `amountOut`、完整 Route hash、
平台 venue/Adapter/边界一致；买入唯一 `protocolType=7` 内盘 leg 位于末尾，卖出位于首位。Native BNB
使用零地址 QuoteParams 与 WBNB Route 边界，ERC-20 保持实际 token 地址。合约 raw `amountOutMin`
继续等于 90%，脚本同时验证项目本地 1% 公式为 99%，生产前端不消费 raw 值。

2026-08-14 的固定历史区块 `115908078` 在 2026-08-15 已被所用公共端点裁剪，返回
`missing trie node`，无法继续作为每次联网 smoke 的强制历史状态。脚本仍优先尝试该历史基线；当且仅当
所有候选端点都明确缺少历史状态时，才退到两个节点的共同最新区块，并记录区块号、哈希和
`recent-common-fallback` 模式。该退化只影响可复现区块选择，不降低“双 RPC、同区块、逐结果一致、零写入”
门禁，也不得把历史状态裁剪误判为聚合合约业务失败。

该结果完成了当前买卖 common-token 与实际募集币矩阵的自动只读验收；该轮 smoke 本身不等于真实
ERC-20 approve、钱包签名、交易广播、receipt 或生产站点发布验收。后续完整人工与发布验收已由用户于
2026-08-15 确认完成，当前状态见 `project-status.md`。

## 12. 2026-08-15 FourMeme V2 卖出 spender 纠正

用户报告内盘代币 `0xa342FAEe36756f318EEfAd8Fb52136Ca1f364444` 卖出到 USDT 时，交易按钮短暂
loading 后恢复且没有钱包确认。最初只读预检看到用户已向 Executor 授权、Executor 调用回滚
`ERC20: insufficient allowance`，曾误判为 Executor 的下游 allowance 阻塞。复核 FourMeme 官方直连实现
和 Helper3 返回值后，确认根因是前端把交易 target 错当成了该路线的 approval spender：

- 页面询价成功，完整路线为 `主代币 -> NVDAB -> USDC -> USDT`；
- BSC 两个独立 RPC 的只读 `Helper3.trySell(token, 1e18)` 均返回 TokenManager
  `0x5c952063c7fc8610FFDB798152D69F0B9550762b` 和募集币
  `0x02Fca66C1D1aFB4E2A7884261eB00F63598a7436`；
- FourMeme V2 的卖出由官方 TokenManager 从用户账户拉取主代币，因此用户必须直接授权该 TokenManager；
  聚合 SwapExecutor 仍是最终交易 target，但不是这条卖出路线的 spender；
- 先前“用户 -> Executor”为无限额度无法满足 TokenManager 的 `transferFrom`，所以
  `ERC20: insufficient allowance` 与错误 spender 完全一致，不能据此要求聚合合约修改下游授权。

前端现按 `平台 + 方向` 解析 spender，并把它绑定到 intent、可执行报价、Route cache、allowance snapshot、
授权 calldata 与 FinalQuote：FourMeme V2 聚合卖出使用 TokenManager2，common token 买入和其他当前聚合
卖出继续使用 Executor。配置版本与 Route cache schema 已提升，旧 spender 身份不能被复用。Control Chrome
只读页面验证同一代币卖出 `1` 到 USDT 已得到报价和“授权 女大”CTA；没有点击授权、签名或广播。

精准/重置授权属于独立 intent：当前 fresh executable 的账户、输入代币、路线 spender、required amount 与
授权模式一致时，直接使用 readiness 已构建的授权计划，不为 approve 重新发现 Swap Route。授权 receipt
确认后先强制回读 allowance，再废弃短有效期聚合报价并静默刷新；不得用已经过期的 raw quote 重建
FinalQuote，也不得把 identity/protection 变化的内部控制码显示给用户。该刷新不会自动继续提交 Swap。

原始临时资料 `docs/tmp/bsc-internal-markets-v1-2026-08-14.md` 在资料归档时未保留为仓库文件；本文作为其
整理后的事实源补回 FourMeme V2 直接授权 TokenManager 的规则。后续 allowance 类预检必须复查“用户输入
代币 -> 当前路线 approvalSpender”，不得写死 Executor；任何新增真实授权或交易仍需用户针对当次操作明确批准。

## 13. 2026-08-15 指定 0.0065 USDT 询价复核

对 `0.0065 USDT -> 0x6cB37895FCd588E1a4B812431Cb44435dD637777` 完成两层只读验证：

- 两个独立 BSC RPC 的普通段发现与完整固定 Route 询价均成功；每个节点连续三次固定 Route 报价均返回
  `ok=true`、三段 Route 和正 `amountOut`，说明金额、代币和聚合合约本身可询价；
- Control Chrome 单次输入 `0.0065` 可展示约 `1425` 个目标代币、完整
  `USDT -> Pancake V3 -> SPCXB -> Pancake V2 -> SKHYB -> Flap -> 目标代币` 路径并开放交易按钮；
- 快速把金额从 `0.0066` 改回 `0.0065` 时可稳定复现“询价暂不可用”：100ms 后台最优 Route 发现与
  前台金额报价共用 single-flight lane，后台任务会替换尚未完成的前台请求，而调度层又把
  `BSC_INTERNAL_AGGREGATOR_REQUEST_SUPERSEDED` 错映射为业务询价失败；
- 修复后后台发现仅在前台 lane 空闲时启动，superseded 只作为控制流退出。相同快速输入复测中交易按钮
  保持可用，错误文案出现次数为 0，最新 `0.0065` 报价立即生效。

本节所有链上与页面操作均为读取、询价或 `eth_call`，没有授权、签名、广播或状态写入。
