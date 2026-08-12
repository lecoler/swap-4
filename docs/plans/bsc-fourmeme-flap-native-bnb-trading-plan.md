# BSC FourMeme / Flap 内盘 BNB 买卖支持计划

更新时间：2026-08-12

状态：产品交互方向已确认，尚未修改前端业务代码、ABI、类型或测试。FourMeme 的官方
BNB 买入与卖出接口已经确认；Flap 的 BNB 买入以及原生募集池卖出 BNB 已确认，ERC-20
募集池卖出 BNB 仍缺少官方接口说明，必须先通过本计划第 2 节的协议门槛，整个计划才可
进入完整实施和完成状态。

本计划只覆盖 BSC Mainnet（Chain ID `56`）上的 FourMeme 与 Flap 内盘交易。OpenFour、
迁移到 DEX 后的交易、RouteFi 普通交易、其他 EVM 链和 Solana 均不在本次范围内。

关联资料：

- [`../project-rules.md`](../project-rules.md)
- [`../project-status.md`](../project-status.md)
- [`../frontend-reuse-guide.md`](../frontend-reuse-guide.md)
- [`../ecosystem-runtime-boundary.md`](../ecosystem-runtime-boundary.md)
- [FourMeme Protocol Integration](https://four-meme.gitbook.io/four.meme/brand/protocol-integration)
- [Flap Trade Tokens](https://docs.flap.sh/flap/developers/wallet-and-terminal-and-bot-developers/trade-tokens)
- [Flap 官方 Portal 接口](https://github.com/flap-sh/FlapVaultExample/blob/main/src/flap/IPortal.sol)

## 0. 最终目标

在保留当前“检测到内盘后首次自动切换实际募集币”行为的前提下，让用户在内盘买入和
卖出两个方向都可以选择：

1. 链上实际募集币；
2. BNB。

BNB 路径只允许使用 FourMeme / Flap 官方合约在一笔交易内完成的能力，不经过
RouteFi，不新增第三方 Router，不先把内盘币卖成募集币后再发起第二笔兑换，也不增加
新的说明文案、徽标、Tooltip 或独立错误文案。

完成后的目标交易如下：

| 方向 | 用户选择 | 执行目标 |
| --- | --- | --- |
| 买入 | 实际募集币 | 继续使用现有募集币直买路径 |
| 买入 | BNB | 官方合约在同一笔交易中完成 BNB 到募集币再到内盘币，或直接使用原生募集池 |
| 卖出 | 实际募集币 | 继续使用现有内盘币卖出到募集币路径 |
| 卖出 | BNB | 官方合约在同一笔交易中完成内盘币到募集币再到 BNB，或直接使用原生募集池 |

BNB 买入不需要 ERC-20 授权。卖出 BNB 的输入资产是内盘 ERC-20，仍可能需要一次标准
授权；授权完成后只允许一笔卖出交易，不得再出现第二笔募集币兑换交易。

## 1. 产品交互规格

### 1.1 首次进入内盘

首次检测到 FourMeme 或 Flap 内盘币时，必须继续执行当前规则：

1. 使用 Handler 确认内盘平台和主代币；
2. 从 FourMeme `_tokenInfos` 或 Flap `getTokenV7` 读取链上实际募集币；
3. 进入内盘模式；
4. 无论当前另一侧是 BNB、常用币还是其他代币，都先把另一侧切换为实际募集币；
5. 完成初始化后才能开放用户主动选择 BNB。

不能因为初始币对里已经存在 BNB，就把它误判成用户主动选择的 BNB 路径。内盘检测和
可执行交易解析必须拆开：检测可以识别“BNB + 内盘币”候选，但初始化完成前不得生成
BNB 可执行报价。

### 1.2 内盘模式中的选币规则

下表同时适用于买入方向的支付侧和卖出方向的接收侧；“另一侧”指非内盘币的一侧。

| 用户在另一侧选择的代币 | 处理结果 | 当前内盘模式 |
| --- | --- | --- |
| 链上实际募集币 | 保留选择，使用募集币直买或直卖 | 保持 |
| BNB | 保留选择，使用官方原生币买入或卖出路径 | 保持 |
| 其他常用代币 | 不保留该代币，立即归一化为 BNB | 保持 |
| 其他非常用代币 | 不做内盘特判，交还现有 `applySwapTokenPairSelection()` | 退出当前内盘模式 |

判断顺序必须固定为：

1. 实际募集币；
2. BNB；
3. 其他常用代币；
4. 其他非常用代币。

实际募集币本身属于常用币时，第一条优先，不能被第三条改成 BNB。Native/Wrapped
Native 等价判断继续复用现有链级工具；实际募集币等价于 WBNB 时，UI 继续显示 BNB，
不得出现重复代币或创建一条虚假的桥接路线。

选择非常用代币时必须退出“当前”内盘会话。现有编排器随后仍可按正常规则识别新币对；
如果用户选择的代币本身属于另一个内盘，它可以在旧会话退出后重新进入新的内盘模式。

### 1.3 买卖方向切换

上下币换向时仍必须先失效上一方向的 `activeInternalMatch`、初始化结果、报价、allowance
readiness 和 executable snapshot，再按新方向重新构建，不能复用上一方向的 calldata。

如果用户已经在当前 `chain + platform + mainToken` 会话中明确选择过 BNB，点击换向后
保留该结算偏好，使 `BNB -> 内盘币` 可以自然切换为 `内盘币 -> BNB`；只保留偏好，不
保留旧 match 或旧报价。首次进入、新内盘币、切链或退出当前内盘模式时没有该偏好，仍
默认回到实际募集币。

### 1.4 代币列表置顶

内盘初始化成功后，在完整代币列表中优先展示：

1. 当前已选代币；
2. 内盘主代币；
3. BNB；
4. 链上实际募集币。

以上顺序按地址去重；“当前已选代币”继续保持现有第一项体验，其余三项构成内盘优先组。
置顶逻辑只重排当前筛选结果：

- 不把内盘币或募集币塞进现有“常用代币”区域；
- 不改变 common token 的事实源和固定顺序；
- 不绕过搜索条件；
- 不让“自定义”页签混入非 `imported` 代币；
- 不复制列表中已有的同地址代币；
- 正式 Token List metadata 继续覆盖会话级内盘募集币 metadata。

如果当前平台、池或方向没有经过官方原生币能力门槛，BNB 不得被伪装成可执行置顶项。
这属于协议安全例外，不通过增加禁用态说明文案解决。

### 1.5 文案边界

本次不增加任何新的可见说明文案：

- 不增加“官方路由”“BNB 直买”“卖成 BNB”等标签；
- 不增加 Tooltip、弹窗、二次确认或新帮助入口；
- 不增加新的代币列表分区标题；
- 报价失败、余额不足、授权、提交和链上错误继续复用现有状态与国际化文案；
- 协议能力不足时不展示不可执行选项，而不是新增一条解释文案。

## 2. 官方协议能力与强制门槛

### 2.1 FourMeme

FourMeme 最新官方集成文档和 Helper3 ABI 已明确提供：

- `buyWithEth`：用 BNB 购买 ERC-20 募集池的内盘币；
- `sellForEth`：把 ERC-20 募集池的内盘币卖成 BNB；
- `calcTokenOut`：估算 BNB 可换得的募集币；
- `calcEthOut`：估算募集币可换得的 BNB；
- `tryBuy` / `trySell`：计算内盘曲线买入或卖出结果。

因此 FourMeme 的 ERC-20 募集池可以在官方 Helper 内完成双向 BNB 交易。实际募集币本身
为原生币的池继续走现有 TokenManager 直连路径，不调用只适用于 ERC-20 募集池的 Helper
桥接方法。

ABI 名称和参数已经确认，但在实现前仍应使用官方生产 Helper 做只读样本复核：确认
`calcTokenOut` / `calcEthOut` 的输入资产与输出资产口径、`trySell` 返回的 TokenManager，
以及 `sellForEth` 实际要求的 ERC-20 spender。复核失败时停止该路径，不能根据交易 target
猜测授权对象。

### 2.2 Flap

Flap 官方 `quoteExactInput` / `swapExactInput` 明确支持：

- 原生募集池：BNB 买入以及内盘币卖出到 BNB；
- ERC-20 募集池：当 `nativeToQuoteSwapEnabled` 为真时，用 BNB 买入内盘币；
- 所有上述交易均为 Exact Input，最终输出由 `minOutputAmount` 保护。

截至 2026-08-12，官方文档没有明确说明 ERC-20 募集池可以把内盘币在同一笔交易中卖成
BNB，也没有提供 `quoteToNativeSwapEnabled` 或等价的反向能力字段。现有
`nativeToQuoteSwapEnabled` 只能作为买入能力依据，不能根据“理论上池子可反向兑换”就
自行扩展为卖出能力。

### 2.3 Flap ERC-20 募集池卖出 BNB 的发布门槛

实施业务代码前，必须至少取得以下一种权威依据：

1. Flap 官方文档或官方接口明确补充 ERC-20 募集池的 native-output 卖出场景；或
2. 当前生产 Portal 的已验证源码明确实现 quote-token 到 native 的同交易转换，并给出
   可判定的版本或能力条件。

取得权威依据后还必须完成只读验证：

1. 选择仍处于 bonding-curve 状态的真实 ERC-20 募集池样本；
2. 以“内盘币输入、原生币输出”调用 `quoteExactInput`，确认返回非零且语义为最终 BNB；
3. 在不广播交易的前提下验证 `swapExactInput` calldata、spender、permit/allowance、
   `value` 和最终最小接收保护；
4. 确认能力关闭、池状态变化或 Portal 版本不支持时会确定性失败，而不是把募集币金额
   误标成 BNB；
5. 把确认后的能力事实加入代码、单测和本文，再开放对应方向。

如果该门槛失败，本计划不得用以下方式兜底：

- 先卖募集币、再调用 RouteFi；
- 发送两笔 Swap；
- 新增自有中转合约；
- 调用未记录在官方资料中的猜测参数；
- 把募集币输出在 UI 中伪装成 BNB。

门槛失败时应停止 Flap ERC-20 募集池的 BNB 卖出实施，并由产品重新选择“允许两笔交易、
新增受审计聚合合约、等待官方支持、或缩小支持范围”之一。本计划不能在未确认的情况下
标记为完成。

## 3. 状态与类型设计

### 3.1 结算偏好与执行路线

建议新增以下页面会话类型：

```ts
type InternalSettlementPreference = 'raised' | 'native'
type InternalTradeDirection = 'buy' | 'sell'
type InternalExecutionRoute =
  | 'raised-direct'
  | 'native-direct'
  | 'fourmeme-native-bridge'
  | 'flap-native-bridge'
```

其中：

- `raised-direct`：实际募集币与内盘币直接交易；
- `native-direct`：实际募集币本身是原生币；
- `fourmeme-native-bridge`：FourMeme Helper 在交易内转换 BNB 与 ERC-20 募集币；
- `flap-native-bridge`：Flap Portal 已确认支持的交易内原生币转换。

`InternalSettlementPreference` 只保存在当前页面内存，不写 LocalStorage，不写自定义代币
存储。Key 固定为 `chainId + platform + mainToken`：

- 首次创建 key：默认 `raised`；
- 用户主动选择 BNB：写入 `native`；
- 用户主动选择实际募集币：写入 `raised`；
- 同一内盘币换向：保留偏好，但重新派生执行路线；
- 切链、切换内盘主代币、选择非常用币退出模式：删除偏好。

### 3.2 内盘事实与 UI 选择分离

`InternalPoolMatch.raisedTokenAddress` 必须始终表示链上实际募集币，不能在用户选择 BNB
后把它覆盖为 BNB。建议在 `InternalModeInitState` 中显式增加：

```ts
interface InternalModeInitState {
  key: string
  match: InternalPoolMatch
  raisedToken: Token
  settlementPreference: InternalSettlementPreference
  settlementToken: Token
  direction: InternalTradeDirection
  executionRoute: InternalExecutionRoute
  nativeCapabilities: {
    buy: boolean
    sell: boolean
    revision: string
  }
  sessionKey: string
  openFourRuntime?: OpenFourRuntime
}
```

`nativeCapabilities` 必须来自链上事实和已确认协议能力：

- FourMeme ERC-20 募集池：官方 Helper 双向能力；
- FourMeme 原生募集池：原生直连双向能力；
- Flap 原生募集池：原生直连双向能力；
- Flap ERC-20 募集池买入：`nativeToQuoteSwapEnabled`；
- Flap ERC-20 募集池卖出：只能使用第 2.3 节确认后的独立判断，不能复用买入标志猜测。

### 3.3 报价与提交身份

当前 `QuoteRequestContext` 只包含币对、金额、方向、滑点和 fee mode。新增 BNB 路径后，
不能仅凭“币对包含 BNB”推断用户已经明确选择官方原生币执行。

建议给内盘请求增加显式执行快照，至少包含：

```ts
interface InternalQuoteIntent {
  kind: 'fourmeme' | 'flap'
  mainTokenAddress: Address
  actualRaisedTokenAddress: Address
  settlementPreference: InternalSettlementPreference
  direction: InternalTradeDirection
  executionRoute: InternalExecutionRoute
  sessionKey: string
  capabilityRevision: string
}
```

该快照必须进入：

- 实时金额报价；
- quote request key；
- preview / executable identity；
- allowance readiness key；
- 最终交易计划；
- 提交前重报价；
- Gas 估算前的上下文校验。

没有匹配的 `InternalQuoteIntent` 时，现有 resolver 继续拒绝“BNB + 非原生募集池内盘币”，
避免首次检测的瞬时币对或旧缓存生成可执行交易。

## 4. 选币和初始化实现方案

### 4.1 只拦截非内盘侧

在 `SwapPage` 的现有 `selectToken()` 上方增加一个小型、纯函数化的内盘选择策略。只有
以下条件同时满足时才拦截：

- `activeSwapMode` 为 FourMeme 或 Flap；
- `InternalModeInitState` 已完成且 key 匹配；
- 用户操作的是当前非内盘币一侧；
- 当前 match 中的内盘主代币仍位于声明方向。

处理结果为：

- 选实际募集币：更新结算偏好为 `raised`；
- 选 BNB：更新结算偏好为 `native`；
- 选其他常用币：把实际选择改写为 BNB，并更新为 `native`；
- 选其他非常用币：不拦截，继续调用现有 `applySwapTokenPairSelection()`，让当前内盘币
  被默认 BNB 替换并退出模式。

不能修改通用 pair policy 来容纳内盘例外，否则会影响 RouteFi、V2 子币和历史币对恢复。

### 4.2 初始化竞态控制

初始化和用户选币都可能异步读取募集币 metadata。实现时必须：

- 使用现有 effect cancellation 防止旧请求回写；
- 把 chain、platform、main token、方向和 session key 全部纳入校验；
- 用户已经主动选择 BNB 后，迟到的首次初始化结果不得再次把它改回募集币；
- 新内盘会话没有明确偏好时，迟到结果仍必须执行首次募集币归一化；
- 每次 settlement 或方向变化立即清空旧 quote、被动侧金额、preview、final quote 和
  executable key；
- 只有新 execution intent 的聚合报价成功后才恢复交易 CTA。

### 4.3 TokenSelector 扩展

给共享 EVM `TokenSelector` 增加可选 `priorityTokens` 属性：

- 默认不传时行为完全不变，Liquidity 和其他页面不受影响；
- 先执行现有完整列表合并、过滤和余额排序；
- 再对过滤结果执行稳定置顶与地址去重；
- 当前 selected token 仍排第一；
- 搜索和“自定义”筛选不能被置顶逻辑绕过。

## 5. FourMeme 执行设计

### 5.1 实际募集币直买直卖

继续使用现有 `tryBuy` / `trySell` 报价，以及 TokenManager 的直买直卖交易：

- 实际募集币为 ERC-20 时沿用现有 allowance；
- 实际募集币为原生币时沿用现有 `value`；
- 现有 Exact Input / Exact Output 行为、方向税率、进度和交易详情保持不变。

### 5.2 BNB 买入 ERC-20 募集池

只支持 Exact Input：用户输入确定的 BNB，接收侧只读计算。

报价顺序：

1. `calcTokenOut(actualRaisedToken, bnbInput)` 估算 BNB 可换得的募集币；
2. `tryBuy(mainToken, 0, raisedAmount)` 估算最终内盘币输出；
3. 只对最终内盘币输出应用一次当前有效滑点；
4. 生成 `buyWithEth(origin=0, mainToken, wallet, bnbInput, minMainTokenOut)`；
5. 交易 `value` 等于用户输入 BNB；
6. 不生成 allowance 或 permit。

最终 `minMainTokenOut` 同时保护 Helper 内的 BNB 兑换和内盘曲线买入，不再对中间募集币
重复扣一层滑点。

### 5.3 内盘币卖出为 BNB

只支持 Exact Input：用户输入确定的内盘币数量，BNB 接收侧只读计算。

报价顺序：

1. `trySell(mainToken, mainTokenInput)` 得到扣除内盘交易费用后的募集币结果；
2. `calcEthOut(actualRaisedToken, raisedOutput)` 估算最终 BNB 输出；
3. 只对最终 BNB 输出应用一次当前有效滑点；
4. 使用可显式指定 `from` 与 `to` 的 `sellForEth` 官方重载；
5. `from` 和 BNB 接收地址都固定为当前钱包；
6. 交易不携带 `value`；
7. 不设置第三方费率或第三方 fee recipient。

卖出授权的 spender 不能简单等于交易 `to`。BNB 卖出交易发给 Helper，但内盘币可能由
Helper 查询到的实际 TokenManager 拉取。最终 `RawQuote` 应显式携带
`approvalSpender`，优先使用 `trySell` 返回的 TokenManager，并在提交前再次校验；不能把
Helper 地址误当作 ERC-20 spender。

## 6. Flap 执行设计

### 6.1 原生募集池

实际募集币为原生币时，使用现有 `quoteExactInput` / `swapExactInput`：

- 买入：原生币输入、内盘币输出，`value` 等于 BNB 输入；
- 卖出：内盘币输入、原生币输出，不携带 `value`；
- 买卖都使用最终 `minOutputAmount`；
- 卖出输入内盘币需要 Portal allowance。

### 6.2 ERC-20 募集池的 BNB 买入

只有 `getTokenV7.nativeToQuoteSwapEnabled` 为真时启用：

1. `quoteExactInput` 使用原生币输入、内盘币输出；
2. `swapExactInput` 使用同一方向；
3. `value` 等于 BNB 输入；
4. `permitData` 为空；
5. 不读取或申请 BNB allowance。

如果能力标志在报价或提交时变为假，立即失效 native intent 和 executable snapshot，回到
实际募集币选择，不生成猜测交易。

### 6.3 ERC-20 募集池的 BNB 卖出

只有第 2.3 节通过后才补入具体 calldata。确认后的目标形状应为：

- 内盘币作为 exact input；
- 原生币作为最终 output；
- `minOutputAmount` 保护最终 BNB；
- 交易不携带 `value`；
- 内盘币 spender 为当前 Portal；
- `permitData` 默认保持为空，继续走项目现有 allowance 流程。

不能为了减少授权交易，默认加入一次额外 EIP-712 permit 签名。这样会把“授权 + 交易”
交互变成“消息签名 + 交易”，并破坏项目现有统一 allowance readiness。若钱包已存在足额
allowance，卖出只拉起一笔交易；不足时继续由现有精准/无限授权和 Gas Saving 能力处理。

## 7. 报价、授权与提交一致性

当前实时内盘报价走 mode aggregate，提交前重报价则会重新通过 quote registry。新增路径
必须同时改造两条链路，不能只让页面金额显示 BNB，提交时又回到实际募集币交易。

### 7.1 RawQuote 和 FinalQuote

建议为 FourMeme / Flap raw quote 增加：

- `direction`；
- `executionRoute`；
- `actualRaisedTokenAddress`；
- `settlementTokenAddress`；
- `approvalSpender`；
- `swapTarget`；
- `capabilityRevision`；
- 最终而非中间资产口径的 `outputAmount` / `minOutputAmount`。

`buildInternalFinalQuote()` 必须消费 raw quote 的显式 spender 和交易 target：

- BNB 买入：无 approval；
- FourMeme BNB 卖出：approval spender 与 Helper 交易 target 分离；
- Flap 卖出：Portal 同时是 spender 和交易 target；
- 原生输入永远不得被标记 allowance stale。

### 7.2 提交前重报价

提交前必须重新读取并验证：

- 当前 chain 和 wallet；
- 当前内盘主代币与方向；
- 链上实际募集币；
- FourMeme TokenManager / Helper 执行身份；
- Flap token status、quote token 和 native capability；
- 用户输入金额、有效滑点和 settlement preference；
- allowance snapshot revision；
- quote / preview / final quote 的同一 execution key。

任一项变化都应返回现有报价刷新或不可用状态，不得自动退回 RouteFi，也不得继续提交旧
calldata。最终交易继续执行现有 Gas 估算；真实钱包签名和广播不属于自动化测试范围。

## 8. 预计代码落点

| 范围 | 主要文件 | 计划改动 |
| --- | --- | --- |
| 内盘事实类型 | `domains/quotes/internal/internal-pool-types.ts` | 明确实际募集币与执行结算币的边界 |
| 初始化状态 | `features/swap/page/swap-page-types.ts` | 增加偏好、方向、execution、能力和 session identity |
| 首次归一化 | `features/swap/page/use-internal-mode-init-effect.ts` | 保留首次募集币切换，读取并固化原生能力 |
| 选币策略 | `features/swap/page/SwapPage.tsx` 及新增纯策略文件 | 实现募集币/BNB/常用币/非常用币四级规则 |
| 通用 pair policy | `features/swap/core/swap-token-pair-policy.ts` | 原则上不改生产逻辑，只补回归测试 |
| 代币列表 | `components/TokenSelector.tsx` | 增加可选 priority tokens 稳定置顶 |
| 严格解析 | `domains/quotes/internal/internal-pool-resolver.ts` | 只有显式 internal intent 才接受非原生池 BNB |
| FourMeme ABI | `fourmeme-quote-abi.ts`、`fourmeme-trade-abi.ts` | 补充官方 calc、BNB 买入和卖出重载 |
| FourMeme 报价 | `fourmeme-mode.ts`、`fourmeme-quote-source.ts` | 双向原生桥接报价和最终 BNB 口径 |
| Flap 报价 | `flap-mode.ts`、`flap-quote-source.ts` | 能力受控的原生输入/输出报价 |
| 交易计划 | `internal-trade-plan.ts` | target/spender 分离、value、min output 和 allowance |
| 实时报价 | `features/swap/page/swap-refresh-runtime.ts` | aggregate 使用 execution intent |
| 提交重报价 | `features/swap/page/swap-submit-runtime.ts` | registry 重报价复用同一 execution snapshot |
| 报价身份 | quote cache / preview request 相关文件 | 把 settlement、direction 和 capability revision 纳入 key |
| 回归测试 | `tests/unit`、`e2e` 现有内盘与选币测试 | 覆盖双向选择、报价、授权、calldata 和竞态 |

实现时应优先在现有模块中小范围扩展；只有选币判定或 execution identity 无法保持为纯函数
时才新增文件，不引入新依赖，不修改 OpenFour。

## 9. 实施顺序

1. 完成 FourMeme Helper 资产口径/授权对象复核，以及 Flap ERC-20 募集池卖出 BNB 的
   官方能力确认和只读门槛。
2. 固化 `settlement preference + direction + execution route` 类型与 quote identity。
3. 分离内盘候选检测、首次募集币归一化和显式 BNB 可执行解析。
4. 实现方向无关的非内盘侧选币策略与三个代币置顶。
5. 补齐 FourMeme Helper ABI、双向报价和 BNB 买卖交易计划。
6. 实现 Flap 原生募集池双向路径和 ERC-20 募集池受控 BNB 买入。
7. 在第 1 步通过后实现 Flap ERC-20 募集池 BNB 卖出。
8. 统一实时 aggregate、quote source、提交重报价、allowance 与 Gas 估算身份。
9. 补全单元测试、E2E 和 Control Chrome 本地交互验证。
10. 全部回归通过后更新长期规则、项目状态和人工主网验证清单。

## 10. 自动化验收矩阵

### 10.1 进入与选币

- 首次从 BNB、募集币、其他常用币进入 FourMeme/Flap，均先切到实际募集币。
- 初始化完成后主动选择 BNB，买入和卖出都保持内盘模式。
- 主动选择实际募集币，买入和卖出都恢复 direct execution。
- 选择 USDT、USDC、WBNB 等其他常用币时，除非它本身是实际募集币，否则归一化 BNB。
- 选择非常用币时，当前内盘模式退出，现有 pair policy 保留用户刚选代币。
- 选择新的内盘币时，旧 session 清理后允许重新检测。
- 换向先清空旧 match/quote，再按保留的显式结算偏好构建相反方向。
- 切链、切主代币和退出模式清空结算偏好。

### 10.2 代币列表

- 当前选择、内盘币、BNB 和募集币稳定置顶且无重复。
- 募集币等价于 BNB/WBNB 时只出现一个可见项。
- 余额、自定义和后端顺序不能把内盘优先组挤走。
- 搜索只展示匹配项，置顶逻辑不注入无关代币。
- “自定义”页签仍只展示 `imported` 代币。
- Liquidity 和非内盘 Swap 不传 priority 时行为不变。

### 10.3 FourMeme

- ERC-20 募集池 BNB 买入按 `calcTokenOut -> tryBuy -> buyWithEth` 构建。
- BNB 买入 `value` 正确、无 allowance、最终内盘币 min output 正确。
- ERC-20 募集池 BNB 卖出按 `trySell -> calcEthOut -> sellForEth` 构建。
- BNB 卖出不携带 `value`，最终 BNB min output 正确。
- BNB 卖出的交易 target 是 Helper，approval spender 是实际 TokenManager。
- `from` 与 BNB recipient 均为当前钱包，不携带第三方 fee 配置。
- 原生募集池继续走 direct route，不误调用 ERC-20 Helper 桥接方法。
- native bridge 买卖都拒绝 Exact Output，募集币 direct 行为保持原样。

### 10.4 Flap

- 原生募集池买入和卖出分别使用正确的原生输入/输出与 `value`。
- ERC-20 募集池只在买入能力开启时接受 BNB 输入。
- 买入能力在提交前关闭时旧报价不可提交。
- ERC-20 募集池 BNB 卖出测试只能在第 2.3 节门槛通过后加入生产路径。
- 卖出使用内盘币 allowance，`permitData` 默认为空且不拉起额外消息签名。
- Exact Output 在所有 Flap 路径继续明确不可执行。

### 10.5 一致性与回归

- 实时报价、提交前报价和最终 calldata 使用同一 execution route。
- 快速切换 BNB/募集币、快速换向和切链不会提交迟到报价。
- actual raised token、平台、方向或 capability revision 变化后旧 snapshot 失效。
- BNB 买入不出现 allowance；内盘币卖出 allowance 与正确 spender 匹配。
- 无足额余额时不进行 Gas 估算或钱包请求。
- OpenFour、RouteFi、Native Wrap、V2 子币、Liquidity 和现有卖出募集币路径无回归。
- 不新增任何可见说明文案或国际化 key。

## 11. 验证与发布

实施阶段依次执行：

```bash
pnpm exec vitest run tests/unit/internal-pool-resolver.test.ts
pnpm exec vitest run tests/unit/fourmeme-mode.test.ts tests/unit/flap-mode.test.ts
pnpm exec vitest run tests/unit/internal-trade-plan.test.ts tests/unit/token-selector.test.tsx
pnpm run lint
pnpm test
pnpm run build
```

再使用 Control Chrome 在本地 BSC Mock 环境验证：

1. 首次募集币归一化；
2. 买入/卖出选择 BNB；
3. 常用币归一化 BNB；
4. 非常用币退出内盘；
5. 换向保留显式结算偏好且旧报价不可提交；
6. 代币列表置顶、搜索和自定义筛选；
7. FourMeme/Flap 两个平台的最终交易详情、授权目标和交易 `value`。

自动化和本地浏览器只允许 mock、只读报价、calldata 检查和 Gas 估算。真实 BSC 小额买入、
卖出、授权、签名和广播必须另建人工验收项，并在用户逐项明确授权后执行。

## 12. 文档收口

当前 [`../project-rules.md`](../project-rules.md) 仍明确禁止 FourMeme / Flap 非原生募集池的
BNB 一键购买，并要求不匹配时切回募集币。该规则代表当前生产事实，本计划阶段不修改。

业务代码实现、自动化回归和协议门槛全部通过后，再同步：

1. 修改 `project-rules.md`，把原来的全面禁止改为“首次仍切募集币，只有用户主动选择且
   官方单交易能力已确认时才允许 BNB 双向交易”；
2. 在 `project-status.md` 记录实际启用的平台、方向和 Flap 能力边界；
3. 如存在必须真实钱包验证的路径，更新 `manual-verification/`；
4. 稳定结论归入长期文档后删除本计划，由 Git 历史保留实施过程。
