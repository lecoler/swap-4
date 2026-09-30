# Robinhood 内盘与发行平台接入计划

状态：设计与本地只读验证；尚未实现、部署新的内盘适配器或市场详情辅助合约，前端尚未启用本计划。范围为用户提供的 26 个 Robinhood 样本及对应协议。沿用现有四跳、不拆本金、跨平台组合、完整 EI/EO、一次收费与原币退款规则。

## 1. 核验结论与实现划分

平台名称、发行阶段、交易协议分开保存。不能因为页面标为“内盘”就强制调用独立曲线，也不能因为进度达到 100% 就假定发生迁池。

| 平台 | 本次链上依据 | 交易实现 |
| --- | --- | --- |
| Pons V1 | `token.launchFactory()/liquidityPool()`；工厂 `getLaunchedToken()/graduationStatus()`。四个样本均使用 WETH/V3 1% 池 | 复用 V3 适配器；毕业前后不换交易协议。单独增加详情解析器 |
| Pons V2 | 工厂登记 `curve/pairToken/phase`；曲线储备与毕业状态。两例 phase=0，两例 phase=2 | 新增 `PonsV2CurveAdapter`；phase=2 使用现有 V4 适配器 |
| Flap / Flap Tax | 同一 Portal；实测 `getTokenV8Safe` 已可用。status=1 为曲线，样本 status=4 已迁移 | 共用一个 `FlapCurveAdapter`，按官方版本和有效买卖税字段处理；已迁移样本使用 V2 |
| Long.xyz | Airlock 登记及 Initializer `getState`；四例均为 Doppler `Locked(2)`，底币 META/SPCX | 复用 V4 适配器；增加 Doppler 详情解析器及 Long 身份映射 |
| Bankr | 同一 Airlock/Initializer，业务 Doppler Hook 不同；四例均为 `Locked(2)`，底币 WETH | 复用 V4 适配器；与 Long 共用 Doppler 解析器 |
| Pools Instant | 四例均有 ETH/V4 池，fee=2500、tickSpacing=25、hooks=0，当前流动性非零 | 复用 V4 适配器；不另造买卖协议。发行品牌识别与交易池识别分开 |

需要新增的是 **两个曲线交易适配器 + 一个市场辅助合约（MarketLens）**。MarketLens 提供独立的识别/详情和批量市价方法；参考 BSC 三个辅助合约的职责，保持此前两个辅助合约的部署划分，独立测税合约仍为后续范围。所有平台都纳入识别及详情解析，包括复用 V2/V3/V4 交易的发行平台；市价与阶段不由交易协议名称推断。本轮补齐市价设计和读取验证，未实现生产 Lens；交易继续复用现有账户动态税模拟。

重要差异：

- Pons V1 两个用户标注“已发射”的样本，官方 `graduationStatus` 当前均返回 false；仍可正常通过 V3 交易。新 V1 样本的工厂为 `0xF4fC0CD27fC8EcF17E55eE4c3f7201897dF3eb75`，不能只探测旧文档列出的两个工厂。
- Long/Bankr 八个样本均为 `Locked(2)`；业务 Hook 的 `isDopplerHookEnabled` 均为 `3`（初始化+交易），未包含毕业位 `4`。八个 `graduate(token)` 只读模拟均返回 `CannotMigratePoolNoProvidedDopplerHook()`（`0x110d0bf4`）。当前不能经此入口毕业；保留 `Live` 和原始状态，不映射为 Raising 或 Graduated。此结论针对当前来源版本及配置，不能套用到其他 Doppler 发行器。
- Pools Instant 官方样本页及说明明确立即可买卖、无毕业门槛；不能套用 Crowd Launch 的募集条件。相同 PoolKey 参数只能证明池存在，不能单独证明发行品牌。品牌缺少可靠证明时返回 Unknown，仍可按已核验 V4 池交易。
- Flap 零募集储备仍可买入。本次 AIPROTEUS 的独立卖出测试因实际储备/流通量为零而回滚，先买后卖 EI/EO 均成功；普通池的零流动性剔除规则不得套用到曲线。

## 2. 本地验证边界

使用公开 RPC、真实协议/池/Hook 和当前聚合部署。测试账户余额/授权通过已核验 storage slot 覆盖；曲线测试夹具仅通过 `eth_call` 注入，没有签名、广播或部署。

| 检查 | 结果及意义 |
| --- | --- |
| 26 个样本状态读取 | 读取工厂、募集币、官方阶段、实际池/PoolKey；身份和完整原始字段在报告中保留 |
| 21 个普通池样本 | 84 项买入/卖出 EI/EO，固定报价 → 已部署主入口执行 → `eth_estimateGas` 全部通过 |
| 两个 Pons V2 曲线 | 买卖 EI 及反算输入后执行 EI 满足 EO 目标，共 8 项通过 |
| 三个 Flap 曲线 | 12 项中 10 项通过；AIPROTEUS 的独立卖出 EI/EO 为真实零储备前提失败 |
| 两个 Flap Tax 同次先买后卖 | EI/EO 四项通过，补齐上述零储备样本的可卖出证据 |
| Flap 必要转发 | 三个曲线样本的成功模拟中，Portal → 夹具 → 收款人未发现额外输出扣减；不外推为所有版本/金额永久免税 |

普通池整笔 Gas 区间：Pons V1 30.7–33.2 万，Pons V2 已毕业 36.2–37.9 万，Flap 已迁移 29.7–39.8 万，Long 103.5–108.9 万，Bankr 90.0–107.2 万，Pools Instant 32.6–36.0 万。金额小、单池固定路线；不代表完整寻路或新曲线适配器成本。

曲线 EO 验证中的二分反算用于确认可行性。Flap Tax“买入 + 二分 + 卖出”夹具约 239–246 万 Gas，不能把这一验证算法原样搬进每次正式交易。正式方案见下一节。

尚未验证：新适配器和统一 Lens 的最终字节码、用户→新适配器的完整资金路径、两个曲线之间组合、曲线毕业边界和所有平台版本。它们是实施验收项，不是本轮已通过项。

## 3. 交易适配器

继续使用 [SwapTypes.sol](../../../ca/swap/robinhood/SwapTypes.sol) 的四个报价/执行方法、`getFundingPlan` 与 `getQuoteScope`。不新增第二套内盘交易 ABI，不引入适配器注册表；当前主入口优先复用，新增适配器兼容性纳入实施验收。

### 公共规则

- 曲线跳使用 `Protocol.Internal`，没有独立池地址也可形成首/末边。`hopData` 使用明确版本结构：Pons 为 `(uint8 version,address factory,address curve,address token,address quoteToken)`；Flap 为 `(uint8 version,address portal,address token,address quoteToken,bytes extensionData)`。调用 selector 由适配器固定，不接受任意 target/calldata。
- `getFundingPlan`：原生输入为 `Native`、target=适配器；ERC20 为 `Callback`、target=适配器。适配器按本次必要输入请求主入口付款，再精确授权官方曲线/Portal，执行后清零。官方拉取 `msg.sender` 的代币时，不能把代币直接预付给协议并假定可用。
- Pons 使用官方 `recipient` 直接交付段收款人。Flap 当前 `swapExactInput` 和 `swapExactInputV3` 都没有 recipient：Portal 先交适配器，再由适配器转给主入口或最终收款人，仅此一次必要转发。禁止再经主入口无意义转发最终输出。
- 使用实测资金凭证、协议前后余额差和收款人净到账，禁止把协议返回量直接当作净到账。EO 输入计算包括已知的入金/协议支付/输出转发损耗；动态税负责测量，适配器负责消费有效参数和保证金额。
- 输入余款、协议退款、协议内部包装余款均交回主入口，主入口按现有规则原币退付款人。只使用本笔增量，不扫适配器旧余额；输出多出的最小单位一并给接收人。
- 聚合手续费仍由主入口处理；适配器不收第二次千八。募集币属于收费币时，路径报价选择主路线上的收费节点；前端不读收费配置。
- `getQuoteScope` 用 chainId + 协议 + 曲线/Portal + 目标币生成市场身份；V4 继续完整 PoolKey，不把业务 Doppler Hook 错填为 PoolKey.hooks。
- 适配器执行只允许主入口；回调按当前段、币种、目标及预算约束。不重新运行整套内盘识别；必要来源/币对绑定校验保留。阶段变化由官方调用失败和正常前端刷新处理。

### 曲线段的资金与扣减契约

- 两个曲线适配器均使用单市场段：`tokens.length=2`、`hopData.length=1`。`FixedRouteQuoter.mergeContext` 当前不合并 Internal 跳；两端曲线即使使用同一适配器也保持两个段，普通 V2/V3/V4 多跳段规则不变。
- `context` 使用 `abi.encode(SwapTypes.TransferLoss)`，两个数组长度均为 1：`fundingBps` 是付款来源→适配器的额外扣减；`paymentBps[0]` 是适配器→官方协议、且尚未计入官方报价的扣减；`outputBps[0]` 是官方报价之外的段输出扣减，包含 Flap 必要转发产生的额外损耗。已包含在官方 EI 数量中的协议费/买卖税不能再次填入。空 context 表示暂无额外扣减提示，不证明代币免税。
- 当前 `route-enumeration.ts` 将 Internal 边的 context 写成 `0x`。接入时由新模式在完整路线枚举后、批量报价前按市场与方向填入曲线上下文；固定重报保留它。使用现有 `QuoteLeg.context`，无需为此更改已部署 Boundary/主入口 ABI。
- 扩展 `transfer-observations.ts` 的适配器能力映射，沿用 `TransferAmountMismatch`：边界 0=入金、1=段输出额外扣减、2=协议付款额外扣减。曲线均为 hop=0，核对实际币种、段身份、account/recipient/amount 和版本；协议内部扣费与实际转账观察分开比较，不混填。只在已有付款/交付步骤记录证据，不为测税增加转账。EO 修正后仍须同路线完整模拟成功，不扩大用户输入上限。
- `SegmentAmounts.amountInSpent` 必须等于资金来源实际扣减减去主入口实际收到的本段输入退款，不能使用“适配器净收币减余额”代替。输入退款回主入口可能再次扣税，按主入口实收计入；最终付款人实收由主入口结算。原生输入使用 funding receipt 的调用前基线，不能把 `msg.value` 或旧余额当收益。
- 执行锁覆盖收款、协议调用、必要转发、退款和授权清零；报价方法公开且不得消费适配器旧余额/旧授权。只回收本笔涉及资产的增量。已有主入口逐段核算及最终净到账保护继续适用。

### PonsV2CurveAdapter

- EI 读取实际部署版本的储备、卖出上限、协议费和创作者费，按该版本整数运算报价；执行 `buy(quoteIn,minTokensOut,recipient)` 或 `sell(tokensIn,minQuoteOut,recipient)`。新增费用只按已核验部署版本接入，不预设未确认的费项。
- EO 使用对应曲线公式反求必要输入，保守向上取最小单位，再用同一 EI 公式验证目标和预算。执行一次官方 buy/sell，核对净到账，不在正式交易中循环试成交。目标超过 sellable/可支付实储备时明确失败；不能以部分成交作为 EO 成功。
- 买入触及 sellable 上限时，段报价计算预计实支与剩余输入，公开 EI amountIn 保持输入预算语义；实际支出和退款以执行结果为准。官方部分成交的 min 参数可能按价格比例检查，适配器仍须独立保证聚合 EI 最低净到账 / EO 目标，不能直接继承比例检查作为绝对数量保护。
- `phase=1`、`phase=3`、`readyToGraduate=true` 但新池未建立等不能映射为普通可卖曲线。辅助合约返回过渡/不可交易状态；适配器不额外调用 graduate 或改走新池。官方 buy 自带的自动毕业仍正常执行，按本次真实到账与退款结算，随后刷新市场身份。
- 工厂/曲线版本配置按部署证据区分。未知 getter 不返回伪造的零费率；官方版本新增后补解析器，不用 token 地址特例。

### FlapCurveAdapter（普通/Tax 共用）

- 详情优先 `getTokenV8Safe`，兼容配置中明确的 V7 部署；当前 Robinhood 实测 V8 可用。V7 单税率和 V8 分别买卖税统一为同一返回类型。
- EI 使用官方 `quoteExactInput` 及 `swapExactInput`；需要 extensionData 的版本使用固定的 V3 方法。普通币→募集币由聚合普通路线完成，不把 Portal 隐含原生桥接和聚合桥接重复使用。
- EO 没有官方原生方法：读取一次曲线参数和费用状态，在适配器内按已核对的官方整数公式反求必要输入，再以官方 EI 报价校验。舍入修正在本地整数函数内完成，不对官方合约做大量逐次试探。执行时以该预算调用一次 EI，并最终检查净目标/最大输入。
- 官方预估已经包含的协议费/内盘税不得再次扣除。募集资产精度、曲线参数内部精度、平台费和转账扣减分别处理；没有数据的税率是未知，不是 0。
- `buyQuotaOf/maxBuyPerOrigin` 等账户限制通过 Lens 可用字段及实际账户模拟体现。保持真实 tx.origin、协议 msg.sender 和段 recipient 的区别，不把前端传入 account 当取款授权。

正式 EO 公式尚未由现有二分夹具证明。实现时按实际部署版本逐项核对整数除法顺序、分别取整的费用、6/18 位募集币、卖出上限与退款；以官方 EI 为对照验证 `quote(required)>=target`，以及最小输入算法的前一单位不足。本地修正必须有明确迭代界限，不以大额链上二分替代；不借 `UnsupportedMode` 将本轮 EI/EO 目标缩水。EI 公开报价的 amountIn 沿现有输入预算语义，部分成交的实际净支出和退款以执行结果为准。

## 4. 内盘识别与详情辅助合约：统一 ABI

新增 `MarketLens`，承担批量内盘识别、发行平台/阶段判断、募集币和进度等详情读取；所有平台共用下列接口和返回结构。它独立于交易适配器，不做交易金额报价、不交易；独立市价方法见下一节。前端不再各自解析工厂返回 tuple。协议分支放 Lens 的内部解析库；若编译体积超 EIP-170，再拆只读 Reader，前端仍只调用同一 Lens ABI。

```solidity
struct MarketHint { uint32 sourceIndex; bool hasPositionId; uint256 positionId; }
struct MarketRequest { address token; MarketHint[] hints; }
function inspectTokens(MarketRequest[] requests, address account, MarketSource[] sources)
    external view returns (MarketInfo[] results);
function refreshMarkets(MarketRef[] markets, address account)
    external view returns (MarketInfo[] results);
```

`inspectTokens` 在选币时批量识别两端；hints 缺省为空，`sourceIndex` 指向本次 sources；持仓提示只供配置支持的 PositionManager 解析器核验，不能直接认证品牌。`refreshMarkets` 的 MarketRef 保留经核验的来源与持仓提示，避免再次遍历全部平台。`MarketSource` 为支持的解析器种类、工厂/Portal/Airlock/Manager/StateView 等来源地址和版本配置；Pools 解析器另含已核验的 PositionManager 与发行策略/费用归属来源。来源由新模式链级配置传入，不注册每个代币/池，不扫描全市场。两个方法均与输入等长同序返回，单币失败保留其他结果。

发行阶段使用 `launchStage = NotLaunchpad / Raising / Transition / Graduated / Live / Unknown`，与 `executionProtocol = V2 / V3 / V4 / Curve` 分开。Live 表示已确认即时交易且当前没有启用协议毕业流程，不表示曾完成募集。内盘标记取已确认的 Raising，不能取 Curve；是否可交易另由 capability 表达。确认不属于已支持发行来源才返回 NotLaunchpad；未支持、读取失败或阶段口径未确认返回 Unknown。前端按发行阶段展示详情，按执行协议构造交易，不让一个布尔值同时决定两者。

识别失败的边界：已知原生币直接作为普通资产处理；普通 ERC20 缺少 `launchFactory/curve` 等可选方法不是全局失败。可信登记返回“不存在”记 NotMatched；命中来源后的必需读取失败、畸形返回或身份矛盾记 ReadFailed/Conflict，不能当作未登记。发行来源未确认但普通池身份已独立核验时，允许该普通池报价；已确认曲线身份缺失/过渡时不能借 Unknown 改走普通交易。canBuy/canSell 表示读取时的协议方向限制，不保证任意金额、账户都能成交；EO 能力由协议版本与适配器实现共同确定，不从“官方只有 EI 方法”推断不支持 EO。

| MarketInfo 字段组 | 必要内容及口径 |
| --- | --- |
| 结果 | `schemaVersion/readStatus/validFields/diagnostics`；成功、不匹配、读取失败、冲突分别表达，单项失败不回滚整批 |
| 身份 | `token/platformId/protocolVersion/marketId/registry/market`；marketId 包含链和来源，不能仅用平台名 |
| 阶段与能力 | `launchStage/rawStatus/canBuy/canSell/supportsExactInput/supportsExactOutput`；阶段独立于 executionProtocol。布尔字段配 validFields，未知不能作 false 或 0 使用 |
| 币与池 | `quoteToken`（ETH=0）、`executionProtocol/pool/manager/PoolKey/poolId`；V4 pool=0，不能把 Manager 当池地址；adapter 由前端部署映射提供 |
| 详情 | `raisedAmount/targetRaisedAmount/availableAmount/availableToken/progressBps/progressBasis/launchTime`；amount 均为对应币最小单位，progressBps 0–10000；progressBasis 区分募集资产、池子配对本金、销售数量、价格目标等官方口径，未核验公式则字段无效。Pons V1 标明配对本金，不能把池余额/价格进度当累计募集金额 |
| 费用与限制 | `buyTaxBps/sellTaxBps/transferTaxBps/protocolFeeBps/creatorFeeBps` 分开；静态税、Hook 动态交易费不得混同。可选账户 quota/capabilityRevision，未连接钱包时账户字段无效 |
| 刷新身份 | `MarketRef` 保留 token、来源、解析版本、市场地址/PoolKey 和经核验的持仓提示；不包含余额、授权、私钥或可执行任意 calldata |

识别与详情取值：

| 来源 | 识别和字段来源 | 阶段/展示规则 |
| --- | --- | --- |
| Pons V1 | token.launchFactory → 支持来源 → factory.getLaunchedToken.exists/token/pairedToken → token.liquidityPool；校验 V3 factory 和两币。详情取 graduationStatus | 官方 graduated 决定 Raising/Graduated；pairedPrincipal/threshold 给进度。两阶段执行协议均为 V3，不能因此隐藏内盘进度 |
| Pons V2 | token.launchFactory/curve 与工厂登记交叉对应；读取 curve.pairToken、realQuoteReserve、graduationThreshold、sellableTokens | phase=0 为 Raising+Curve；1 为 Transition；2 为 Graduated+V4；3 单列退出/不可交易原因，不冒充普通市场。毕业 V4 key 来自工厂字段和该版本 memeHook |
| Flap | 已配置 Portal 的 getTokenV8Safe(token)，结合状态/版本确认存在；quoteTokenAddress 是实际募集币 | status=0 为此来源不匹配；1 为 Raising+Curve；2 为旧版 Raising 且仅买；3 为 Transition 且 swap 不可用；4 为 Graduated，执行协议核对迁移池；5 为 Transition 且尚未创建。未支持状态保留 rawStatus+Unknown。进度用官方 progress；可售量为 max(阈值-circulation,0)，不能把 circulation 冒充剩余量 |
| Doppler | Airlock.getAssetData(token).poolInitializer → 支持 Initializer → getState(token)；读取 isDopplerHookEnabled(state.dopplerHook) | quoteToken=numeraire，执行 key=getState.poolKey；品牌按业务 Hook/登记识别。当前 Long/Bankr Locked 且 flags=3 映射 Live，协议 progress 无效；保存 flags/rawStatus/farTick。其他版本启用毕业时按其条件解析，不把 tick/farTick 相除当募集比例 |
| Pools Instant | 查询配置允许的少量 native V4 参数并核对初始化/深度；品牌证明如可用则校验官方 PositionManager 的持仓 key、FeeSplitter owner 和来源 | 可靠确认 Instant 来源后为 Live+V4，无协议毕业进度；仅有池形状时品牌/阶段未知。Crowd Launch 是另一发行方式，不复用此规则。不重新全量模板探测热门币 |

Pools 的链上合约不能读取历史事件：仅输入 token 时，如果部署没有 token→发行记录 getter，则无法凭空证明发行策略。允许前端提供已有的 positionId/登记提示后进行链上核对；缺提示不新增强制后端依赖，不猜平台，不造进度。

### 协议进度与 UI 展示进度

已核对 Long 的 [SMURFJIZZ](https://app.long.xyz/tokens/0x6fb6cb6e2e10ffcc9782fe12ed7fa90f115d1e18)/[PROMETHEUS](https://app.long.xyz/tokens/0xfaad5390371067e83af6bdd838c8abe57fb81e18)、Bankr 的 [TILT](https://bankr.bot/terminal/trade?out=0xc2974c1dc1fd083a4dce39e95527dbdbc78f8ba3&chain=robinhood)，以及 Pools 的 [DOPA 内盘分组样本](https://pools.xyz/t/robinhood/0xf9d04d10222aa0e8188f4bd65c219bf7f7da2f17)/[已发射分组样本](https://pools.xyz/t/robinhood/0xb8779f80ee8b6123278d83939da05287b47539ae)。Long 展示底币关联、供应量/市值和费用；Bankr 展示发行者、费用接收人、锁仓及行情；Pools 两页均标 Instant Launch，其说明明确没有毕业门槛。

用户已确认采用独立的 UI 展示进度，允许参考 GMGN，交易阶段仍以官方链上字段为准。直接从 GMGN“即将打满/已开盘”栏目选样并对照官方读取，确认栏目不是官方阶段枚举：

| 平台 | GMGN 栏目对照 | 官方字段与处理 |
| --- | --- | --- |
| Long | ALFRED 即将打满、LAVENDER 已开盘，使用同一种底币 OPENAIx1L | 两者 `getState.status=2 (Locked)`、业务 Hook flags=3、毕业 calldata 为空、farTick=887256；不能按栏目分别映射 Raising/Graduated |
| Bankr | Primitive 即将打满、BEN 已开盘，均配 WETH | 两者仍为 Locked、flags=3、farTick=-887000；`totalTokensOnBondingCurve` 分别为 100B/85B，是初始配置，不是当前已售量或完成标记 |
| Pools Instant | REALMOON 即将打满、ROBINHOOD 已开盘 | 两者官方页面均为 Instant Launch，说明明确无毕业门槛；实际池均为 native ETH、fee=2500、tickSpacing=25、hooks=0 |

Bankr/Pools 的 WETH/ETH 样本数值与“池内配对币数量 ÷ 4.2 ETH”近似吻合，仅作为 UI 公式线索，不写成官方门槛；Long 不同底币样本没有验证出统一分母。“已开盘”样本余额可以低于该推测门槛，因此当前余额不足以复现栏目，尚需确认历史达标或其他分类依据。不把缺少进度栏当成读到 100%，也不把“即将打满”当成当前必然接近 100%。

[GMGN 官方字段文档](https://github.com/GMGNAI/gmgn-skills/blob/main/skills/gmgn-token/SKILL.md) 将 `launchpad_progress` 定义为 0–1 比例，并独立提供 `launchpad_status`（0 未开放、1 live、2 migrated）。`migration_market_cap` 是迁移时的市值，不是已确认的目标募集金额。该文档和本次页面未披露这三个平台的进度分母、历史完成判据；已确认接口契约与页面表现，未确认网站内部请求映射或可本地复算的完整公式。

- Lens 继续返回官方 `launchStage/executionProtocol/progressBps`。前端详情另承载 `displayProgress { rate, stage, source, basis, updatedAt }`；rate 固定为 0–1，stage 使用展示语义，不回写协议阶段、池身份或交易能力。
- 官方有效进度优先用于 Pons/Flap；当前 Long/Bankr/Pools 的展示进度允许独立填充。Live 市场不能仅因没有官方募集阶段就隐藏有效展示进度。缺少数值不伪造 0%，缺少完成状态不根据百分比猜迁池。
- 展示数据随选币详情预取、独立缓存与刷新；不能成为候选查询、金额报价、授权或提交的前置条件。详情失败保留同上下文有效旧值并记录更新时间，不影响交易。
- 如使用外部计算结果，数据进入前端展示层，辅助合约不请求 HTTP。若改为链上自行计算，须明确该平台/版本的分子、目标、币种精度和完成判据；复用 Lens 已读状态，不逐笔模拟交易。不能直接拿 V4 Manager 总余额当某个池的募集额。
- 剩余核验项是数值计算来源：本次未选定生产数据供应方，也未引入 GMGN API 依赖。不能凭几个舍入百分比写死 ETH/META 门槛，不能宣称已实现 GMGN 同值复算；该 UI 数据项与官方识别、交易适配器、市价实现分开验收。公式/数据源未确定期间只显示可验证的平台和行情，不显示伪造进度；实现可以并行推进，但不能把完整进度需求标为完成。

发行阶段未知不自动使已核验的交易协议失效；有效市场身份仍可用于报价，未知详情不伪造。身份本身读取失败则按识别错误处理，不能借阶段 Unknown 跳过来源校验。

源参数必须由项目配置构造；任意陌生合约返回同形 ABI 不构成真实平台证明。Lens 使用受限 staticcall、长度/枚举校验及逐项失败返回；辅助合约不持币、不授权、不执行 swap。

## 5. 市价辅助方法

参考 BSC 的分工：`PoolClassifierV1` 识别市场，`TokenPriceLensV1` 提供独立美元展示价格，`UnifiedTaxSimulatorV1` 模拟扣减。新 MarketLens 合并前两项的部署，但接口、状态和缓存分开；测税仍独立。市价不是 EI/EO 成交价，不叠加池费、Hook 费、代币买卖税、聚合千八或 UI 千八偏移，也不参与当前路线排名。

```solidity
function getTokenPrices(PriceRequest[] requests, PriceSources sources)
    external view returns (PriceResult[] results);
```

- `PriceRequest` 包含已识别 `MarketRef` 和独立的募集币→美元锚定路径；身份/池参数必须与两币匹配。`PriceSources` 由链配置提供可信 Oracle、Manager/StateView 等来源，不注册代币、不接受任意 calldata。
- 复用已识别市场及少量公共锚定池，批量去重读取；不重跑全模板候选、最优路径或真实 swap，不调用 Hook。一次批量价格读取不依赖用户输入金额、余额、授权或钱包连接。
- 美元锚定路径由新模式链级价格配置提供，按实际 quoteToken 查询；目前验证工具只覆盖 ETH/WETH/USDG/META/SPCX，不能当作任意底币自动定价实现。新增 NVDA、OPENAIx1L 等底币时补对应有效锚定路径；未配置/不可读只令美元价不可用，不阻塞原币报价或交易。
- `PriceResult` 返回 token、status、source、quoteToken、`priceUsdMantissa/priceUsdExponent10`、实际价格路径及 diagnostics。科学计数格式沿 BSC/现有 Robinhood Handler；读失败、无有效锚点、普通池零活跃流动性分别返回不可用，不能伪造价格 0。使用全精度乘除和实际 token decimals，不能默认 18 位。

| 市场 | 每枚代币的募集币价格 | 关键处理 |
| --- | --- | --- |
| Pons V1 | V3 `sqrtPriceX96² / 2^192`，按 token0/token1 方向与两币 decimals 换算 | 不拿毕业进度或 pairedPrincipal 当价格；未毕业也能使用真实 V3 spot |
| Pons V2 曲线 | `getReserves()` 的 quoteReserve/tokenReserve，经两币精度归一 | 包含虚拟储备；不能用 realQuoteReserve 代替报价储备。phase=2 后改读迁移 V4 池 |
| Flap/Tax 曲线 | V8 `price / 1e18`，再乘实际 quoteToken 的美元价格 | price 总是 18 位，reserve 是募集币最小单位；本次 ETH/6 位 USDG 样本均与官方曲线公式重算一致。零募集储备仍可能有有效初始价 |
| Flap/Tax 已迁移 | V2 `reserveQuote/reserveToken`，按 decimals 归一 | 不继续使用曲线历史价格；买卖税交测税/交易报价处理 |
| Long、Bankr、Pools Instant、已毕业 Pons V2 | 实际 PoolKey 对应 V4 `slot0.sqrtPriceX96`，按方向与 decimals 换算 | `PoolKey.hooks` 与业务 Doppler Hook 分开；不得用 singleton Manager 的 token 余额充当单池储备 |

美元锚定复用项目已有 Robinhood ETH/USD Oracle `0x78F3556b67E17Df817D51Ef5a990cDaF09E8d3A9` 的校验约束：正 answer、有效 round、非未来 updatedAt、当前最多 86400 秒且精度正确；不复制 BSC 的 BNB/USD 地址。WETH 与 ETH 共用锚价。其他募集币通过已核验普通池折算；本次路径为 `USDG→WETH→ETH/USD`、`META/SPCX→USDG→WETH→ETH/USD`，未假定 USDG 恒等于 1 美元。股票代币使用链上代币价格，不拿股票交易所报价替代。

市价是当前链上现价，可受市场波动和薄池影响，只用于展示；不引入交易合理价格限制。换算池按同币对活跃深度选择，保留来源；没有有效路径则明确不可用。详情识别、价格、测税任一失败不伪造另外两项结果。

本次 26 个样本均得到正市价；3 个 Flap 曲线价与公式一致，14 个 V4 官方微额报价与 3 个 Flap 官方买入报价有效。微额报价包含费用，仅用于核对方向、精度和数量级，不把净成交均价当 spot。逐币数值、池和快照见验证工具报告，价格会变化，不固化为配置。

## 6. 前端接入与现有流程

本次源码核对入口：`domains/quotes/quote-source.ts` 的 `InternalQuoteDetails`，`page/use-internal-details.ts` 的选币预取/刷新，`page/use-internal-mode-init-effect.ts` 的账户初始化，以及 `docs/trading/evm-trade-mode-contract.md`。当前详情 Loader 写死 BSC，不可直接传 Robinhood 地址使用。

### 复用当前 BSC 的分工

| 当前 BSC 依据 | 新模式采用的方式 |
| --- | --- |
| [PoolClassifierV1](../../../ca/unified/bsc/PoolClassifierV1.sol) 批量返回 kind、quoteToken、marketState、diagnostics | Lens 统一识别及详情 ABI，显式区分“普通市场”和“读取失败/冲突”；不把识别失败当作普通币 |
| [详情预取](../../../src/ecosystems/evm/features/swap/page/use-internal-details.ts) 与金额报价分离 | 复用调度、缓存与公共视图；将 Loader 按交易模式注入，保留 BSC 原行为；详情展示刷新不阻塞已有有效身份的报价 |
| [子母币提示](../../../src/ecosystems/evm/domains/unified/versions/single-plan-v7/child-routing-hints.ts) 从 token.v2Routing 取得 routerAddress、additionalBaseAddresses | 普通池的底币关系作为来源/母币候选约束，复用普通池适配器；不把“底池不是 ETH”误判为曲线，不新增子母币交易 ABI |
| [BSC 当前边界](../unified/bsc.md) 的普通/子母币/内盘统一报价和提交 | Robinhood 沿用现有新聚合引擎，补两种曲线边；不复制 BSC 的 V7 plan、仅 EI UI 或 FourMeme 专属 spender 例外 |

Robinhood 的 Long/META、Long/SPCX 是普通 V4 配对关系，可复用上述母币衔接思路。当前样本不证明存在 BSC 那类专属 Router 的子母币协议；如后续提供此类协议，再核对其执行约束，不预造新的交易适配器。两种关系统一供选路使用，但保持语义：普通池可从候选母币中选路；曲线边的募集币必须取官方字段，不能替换。

### 接入步骤

1. 在 `domains/swap-aggregator/` 增加 `market-client.ts/market-types.ts/market-mapper.ts`；链级配置增加 `markets.ts`（来源/版本/品牌身份）和部署生成的 Lens/两个适配器地址。所有平台消费一个 ABI；普通 V3/V4 继续绑定现有适配器。
2. 新模式在选币阶段通过 `inspectTokens([{token:tokenIn,hints:[]},{token:tokenOut,hints:[]}],account,sources)` 预取并缓存结果，存在已获持仓提示时再填 hints；不新增全市场事件扫描。身份/公共详情缓存不绑定 account；账户额度另存，account=0 时无效。切换账户复用市场身份，只刷新账户字段。沿公共调度去重并隔离迟到响应；不在每次改金额时重复探测端点、查链 ID、查区块或收费配置。
3. 增加新模式专属 `aggregatorMarketContext`，区分首端/末端两个市场；不要复用只面向 BSC 的 internalAggregatorIntent。当前新报价源明确排除旧 internalIntent：改为识别自己的市场上下文，保留旧引擎分支。连接/切换账户后完成账户相关初始化才恢复报价，不因上下文暂缺回落普通市场。
4. **只有曲线市场** 生成固定 Internal 首/末腿：买入 `任意币→募集币→内盘币`，卖出反向，两端曲线则连接两个募集币。底币不在常用/热门列表也必须加入本笔候选图。固定腿计入 4 跳；ETH/WETH 转换不计跳。实际 V3/V4 市场作为普通池种子，不能因为发行品牌强制独立内盘 adapter。
5. 复用现有候选批量深度、前端完整路线枚举、批量路径报价和固定重报价。禁止前端逐腿 RPC 报价；纯曲线无需请求普通候选。输入金额变化仍先固定路线发布，再后台正常路径刷新，不恢复已删除的持续批量寻优。
6. Lens 映射到公共 `InternalQuoteDetails`；扩展平台标识，金额/税率仍用现有字段。新模式固定 `progressRate=progressBps/10000`（0–1 比例，与现有 Flap 一致），避免公共 UI 的百分比兼容逻辑把 1% 误显为 100%；`quoteToken→raisedTokenAddress`；`targetRaisedAmount→saleRaisedAmount`。金额转十进制最小单位字符串；对应币的 decimals/symbol 由 metadata 缓存补齐，未取得精度时不套用默认 18 位展示。缺失字段不显示伪造 0%。两端均为曲线时，用按 token 索引的详情集合承载，现有单个 internalDetails 保留兼容投影，不让一端覆盖另一端。原始状态只在高级详情显示，UI 不解析协议 tuple。
7. 详情布局分开消费官方阶段与展示进度：Raising 展示已核验的募集字段；Live 有有效 displayProgress 时也显示进度，不能为展示而切换内盘交易模式。Unknown 不伪装成已毕业。交易适配器与税口径按执行协议及有效费用字段决定，不能由内盘 UI 标签替代。协议已计入报价的税不二次叠加。UI 千八偏移沿现有规则，仅影响显示。
8. 授权对象始终主入口。复用真实账户的 EI/EO 动态税、最终载荷预估 Gas、最低净到账/最大支付和提交锁；不把 BSC 内盘仅 EI 的旧限制带入新模式。错误沿项目统一文案，诊断保留原始 selector/来源。
9. 缓存身份加入部署/ABI版本、marketId、来源版本、币对/方向和 capabilityRevision；账户限制另按 account 隔离。曲线毕业后失效对应固定边，下一轮转普通候选；临时读失败不能标为“非内盘”或擦掉同上下文详情。

必须同步修改的现有边界：

- `route-enumeration.ts`/`amount-route-selection.ts`：Internal 固定边注入上下文并保留于候选；没有 V2/V3/V4 snapshot 的曲线边是“无法本地估量”，不是零流动性。普通部分照常批量询价，纯曲线和同募集币的双曲线也必须形成完整路线。
- `transfer-observations.ts`/`dynamic-tax.ts`/`protection.ts`：增加曲线扣减证据解析；不能继续仅按 V2/V3 地址识别，也不能以 context 是否为空判断官方税是否已包含。模式显式提供已含税基准/有效性，EO 额外输入成本不伪装成买卖税，协议已含税不二次收取。
- `QuoteDetails.tsx` 当前 `Boolean(internalDetails)` 会触发内盘税处理。扩展公共展示契约，将发行详情可见性与税率来源分开；普通 V3/V4 的 Long/Bankr/Pons V1 不因显示进度而改用曲线税规则。保留 BSC 旧投影，UI 不增加按平台名称分支。
- 市场刷新确认 phase/协议/池/能力变化时，同步失效该市场的固定路线、候选种子、可执行报价及旧税率基准，再经正常寻路发布；不能只更新进度。普通 RPC 失败只保留有时间标记的旧详情，不伪造状态切换。官方交易自带的毕业允许完成，不在执行中额外探测或改路。
- 当前只读价格验证不等于接入公共 prices：模式提供独立价格 Loader，接入现有价格刷新/缓存，以链、代币、来源和锚定路径版本隔离；禁止每个金额请求重复找市价。未迁移链保持原 Loader。

错误处理沿 [错误规范](errors.md)：阶段变化/额度/官方拒绝保留底层回退与来源，前端触发一次正常市场刷新而非循环试交易；Lens 的 NotMatched/ReadFailed/Conflict 属于查询结果。数据畸形、超支、少到账、扣减不符分别复用既有自有错误；实现时同步补充错误表的曲线扣减边界说明，保留 V2/V3 原语义，新增错误同步唯一错误表及生成 ABI。

## 7. 实施与验收

- [ ] 固化 MarketLens ABI/枚举/validFields、两种 hopData/context、错误映射，并生成前端类型。
- [ ] 按已核验规则实现阶段映射；验证 Pons V1 的 Raising+V3、Long/Bankr 当前 Live、Instant 无毕业门槛、未知阶段不误判为外盘。第三方展示进度与协议阶段分离。
- [ ] 补齐 Long/Bankr/Pools 的展示进度数据来源和完成判据；分别验证比例格式、缺值、历史完成后的回落、详情超时及 Live 市场展示，确保不会改写实际报价/交易协议。
- [ ] 实现五类只读解析（Pons V1/V2、Flap、Doppler、Pools/普通 V4），测试未知币、不存在记录、错误来源、读取失败、阶段冲突；批量两端查询。
- [ ] 实现两个曲线适配器的完整 EI/EO、必要转发、预算、退款和净到账；不同原始协议共用外部 ABI。
- [ ] 验证曲线 context 从市场映射→完整路线→批量报价→固定重报→真实 EO 模拟保持一致；覆盖首次无扣减提示、证据修正、已含官方税、退款税和账户/收款人切换。
- [ ] 实现独立批量市价入口；覆盖 V2/V3/V4 方向、6/18/0 位精度、科学计数小价格、ETH/USD 失效、锚定池不可用、Flap 零储备初始价和毕业切换；市价请求不新增金额报价的前置依赖。
- [ ] 复用 26 样本，在新合约字节码上验证直接与任意币组合：ETH/USDG 买卖、股票募集币、两个内盘互换、4 跳固定首末边、输入/中间/输出收费及免收分支。
- [ ] 验证零储备可以买不可凭空卖、毕业前后/过渡状态、最大钱包/单区块额度、EO 精度边界、部分成交/退款、过小单位、任意 recipient、转账税、重入、旧余额隔离和额度清理。
- [ ] 完成新模式上下文、详情公共视图、EI/EO 动态税与缓存刷新接入；覆盖 0%、0.01%、1%、100% 进度和 6/18 位募集币、双内盘详情；回归其他 EVM 引擎不变。网络检查区分选币详情预取、金额报价、延迟动态税/固定重报，不新增逐腿轮询。
- [ ] 测量真实来源配置下“两端识别＋失败来源”及批量价格的 Gas/返回大小/耗时；逐项隔离异常，不把查询失败记无池。不为未测量的批量规模承诺固定 Gas 或请求数量。
- [ ] 再核对新适配器与当前主入口/报价合约的 ABI 和资金凭证兼容。优先只部署 Lens+两适配器；若发现共用核心缺陷，明确改动和重新部署范围，不提前宣称核心一定不用改。
- [ ] 扩展现有 compile/generate-frontend/deploy/validate 工具及部署类型，当前生成器仅列七合约；追加 Lens/两适配器和可选 Reader 的构造参数、字节码校验、独立开关及部署清单，不因增加产物自动重部署主入口或覆盖未迁移链配置。
- [ ] 新字节码本地验证通过后整理部署清单及前端开关；部署、发布属于后续执行，本轮仅计划。

## 8. 样本与证据入口

完整地址、原始用户阶段保存于 [launchpad-samples.json](../../../ca/swap/robinhood/test/launchpad-samples.json)。本次验证时间为 2026-09-30（UTC+8）；每份报告保存各自 block，状态会变化。

| 样本 | 用户分组 | 本次实际交易方式 / 状态 |
| --- | --- | --- |
| Pons V1：SEAT `0xbf2ee4…5bfe3a`、TAMAGOTCHI `0xfa336b…21419e` | 内盘 | V3 / graduated=false |
| Pons V1：AAAAA `0x287d99…92a535`、usagino `0x5a08ed…bd663c` | 已发射 | V3 / graduated=false，保留分组差异 |
| Pons V2：SEV `0xb59e83…9926c7`、TWINX `0x4343e6…3b3b85` | 内盘 | ETH 曲线 / phase=0 |
| Pons V2：ROB `0x327a11…7e91e2`、ZOOKR `0x8031df…d574eb` | 已发射 | ETH V4 / phase=2 |
| Flap：Zip `0xa59cd2…b18888` | 内盘 | USDG 曲线 / status=1 |
| Flap：RELAY `0xfc880f…628888` | 已发射 | WETH V2 / status=4 |
| Flap Tax：AIPROTEUS `0x787557…f17777`、ashe `0x822109…867777` | 内盘 | ETH 曲线 / status=1，买卖税各 200 bps |
| Flap Tax：CSTR `0xaa7792…467777`、UHH… `0x3d2882…bb7777` | 已发射 | WETH V2 / status=4，买卖税分别 899 / 300 bps |
| Long：SMURFJIZZ `0x6fb6cb…5d1e18`、EULER `0x9f807f…3b1e18` | 内盘 | META V4 / Locked |
| Long：PROMETHEUS `0xfaad53…81e18`、MINIHARD `0x56e114…711e18` | 已发射 | SPCX V4 / Locked |
| Bankr：TILT `0xc2974c…8f8ba3`、WORLD `0xba67e6…a49ba3` | 内盘 | WETH V4 / Locked |
| Bankr：MIND `0x1faceb…c97ba3`、Boar `0x082235…b36ba3` | 已发射 | WETH V4 / Locked |
| Pools Instant：DOPA `0xf9d04d…da2f17`、JIRO `0xf51ba2…522148` | 内盘 | ETH V4 / 无独立曲线 |
| Pools Instant：DOPA `0xb8779f…7539ae`、MITSUNAKA `0x242b62…6b4815` | 已发射 | ETH V4 / 无独立曲线 |

正式复测命令：

```powershell
node ca/swap/robinhood/scripts/validate-launchpads.mjs
node ca/swap/robinhood/scripts/validate-launchpads.mjs .tmp/launchpad-validation/inventory-prices.json --prices
node --test ca/swap/robinhood/test/launchpad-prices.test.mjs
node ca/swap/robinhood/scripts/validate-launchpad-trades.mjs
node ca/swap/robinhood/scripts/validate-launchpad-curves.mjs
node ca/swap/robinhood/scripts/validate-launchpad-curves.mjs --roundtrip-only
```

报告输出到 `.tmp/launchpad-validation/`；`validate-launchpads.mjs --samples=<JSON路径>` 可指定 `[[platform, declaredStage, tokenAddress], ...]` 样本，默认使用原用户样本。`--prices` 在同一验证快照读取市价与阶段，生成 JSON 原始证据和同名 Markdown 表。此快照仅用于本地可复查验证，不改变前端无强制同区块的约定。普通池验证复用既有 chainFixture/RPC/资金覆盖工具；LaunchpadProbe 是测试夹具，不能部署为生产适配器。当前工具未证明本计划新合约已完成。

关键来源：[Pons V1](https://docs.ponsfamily.com/)、[Pons V2](https://docs.ponsfamily.com/v2)、[Pons 源码](https://github.com/ponsdotdev/pons-labs)、[Flap 详情](https://docs.flap.sh/flap/developers/wallet-and-terminal-and-bot-developers/inspect-a-token)、[Flap 交易](https://docs.flap.sh/flap/developers/wallet-and-terminal-and-bot-developers/trade-tokens)、[Doppler Initializer 状态定义](https://github.com/whetstoneresearch/doppler/blob/main/src/initializers/DopplerHookInitializer.sol)、[Bankr Robinhood 发行说明](https://docs.bankr.bot/faq/token-launching/)、[Pools Instant/Crowd 区别](https://support.uniswap.org/hc/en-us/articles/47943121516685-Launching-and-trading-tokens-on-pools-xyz)、[InstantLaunchStrategy](https://github.com/Uniswap/liquidity-launcher/blob/main/src/strategies/InstantLaunchStrategy.sol)、[Instant 多版本地址](https://github.com/Uniswap/sdks/blob/main/sdks/liquidity-launcher-sdk/src/addresses.ts)。以当前链上返回和已部署版本为准，不能把仓库 main 分支直接视为所有历史部署的源码。
