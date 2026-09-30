# Robinhood 内盘与发行平台接入计划

状态：可以开始开发，尚不能直接部署启用。公共详情/税率接口、普通 V2/V3/V4 交易及七个平台图标已具备；生产 MarketLens、PoolClassifier、TokenPriceLens、协议 Reader、两个曲线适配器和对应前端接入尚未实现。部署条件见第 7 节。

范围：Pons V1/V2、Flap/Flap Tax、Long.xyz、Bankr、Pools Instant 的交易/详情接入，以及普通 V2/V3/V4、内盘、已毕业币、原生/包装币共用的独立市价。沿用完整 EI/EO、四跳、跨平台、不拆本金、主路线一次收费及原币退款。独立测税合约、其他链迁移不在本计划内；测税沿用新模式账户动态模拟。

## 1. 实现划分

| 市场 | 交易实现 | 识别与详情实现 |
| --- | --- | --- |
| Pons V1 | 复用 V3，毕业前后均使用实际 V3 池 | Pons V1 Reader |
| Pons V2 曲线 / 已毕业 | 新增 `PonsV2CurveAdapter` / 复用 V4 | Pons V2 Reader |
| Flap、Flap Tax 曲线 / 已迁移 | 共用新增 `FlapCurveAdapter` / 当前已核验迁移池复用 V2 | Flap Reader，按 Portal 版本解析 |
| Long.xyz、Bankr | 复用 V4 | 共用 Doppler Reader，分别核验品牌来源 |
| Pools Instant | 复用 V4，无独立曲线买卖协议 | 官方发行证据与实际 V4 池对应 |

新增部署明确为 **9 个合约**：

| 部署单元 | 数量 | 职责 |
| --- | --- | --- |
| PonsV2CurveAdapter、FlapCurveAdapter | 2 | 曲线 EI/EO 报价与交易 |
| MarketLens | 1 | 调度 Reader、统一发行详情与曲线价格数据 |
| PoolClassifier | 1 | 独立批量识别内盘阶段、执行协议及市场引用 |
| TokenPriceLens | 1 | 普通币和内盘共用的批量原币/美元市价 |
| PonsV1Reader、PonsV2Reader、FlapReader、DopplerReader | 4 | 协议来源识别、状态/详情及价格数据读取 |

接口、类型和内部价格库不单独部署；普通 V2/V3/V4 价格读取编入 TokenPriceLens，Pools Instant 不新增独立交易适配器或品牌 Reader。优先复用当前主入口、候选、两报价合约和 Uni 三适配器，最终以联调结果确认。三辅助入口的多链 ABI、目录与 Reader 分工唯一维护在 [跨链契约](market-lens.md)。

## 2. 验证依据与边界

- 现有工具已读取用户样本的市场、阶段和市价，并以真实协议完成普通池 EI/EO 只读执行及曲线可行性验证；这不代表新生产适配器已完成。样本、工具见第 8 节。
- 曲线测试使用 `eth_call` 注入的 `LaunchpadProbe`，不是主入口统一 ABI 的生产适配器。EO 用二分反算证明可行性，正式整数逆公式仍须实现和对照验证，不能直接部署夹具或把反复外部报价搬进正式交易。
- Flap 零募集储备仍可买入；独立卖出可能因无实际储备失败，先买后卖已有成功证据。普通池零深度规则不适用于曲线。已测必要转发未额外扣减的样本，不代表所有代币/金额均免转账税。
- 新字节码、完整入金/退款路径、双曲线组合及毕业边界尚待验收。不要求穷举所有 Hook 或未来版本；按当前接入来源及关键边界验证。

## 3. 交易适配器

继续使用 [SwapTypes.sol](../../../ca/swap/robinhood/SwapTypes.sol) 的四个报价/执行方法、`getFundingPlan` 与 `getQuoteScope`。不新增第二套内盘交易 ABI 或适配器注册表。报价供总报价合约调用，允许非 view；前端通过完整路线批量报价调用。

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

## 4. 识别、阶段与详情

所有平台共用 [PoolClassifier 识别和 MarketLens 详情 ABI](market-lens.md#统一外部接口)。分类只读取阶段/市场所需字段，详情消费识别返回的 MarketRef。阶段、品牌与交易协议独立；已确认曲线身份缺失/过渡时不得回落普通交易。阶段未知或缺少展示字段，不影响另已核验的普通池；身份读取失败仍须明确返回。来源来自链配置，不以任意合约的同形返回认定平台。

| 来源 | 识别及详情字段 | 阶段规则 |
| --- | --- | --- |
| Pons V1 | token.launchFactory → 支持工厂 → getLaunchedToken.exists/token/pairedToken；token.liquidityPool 校验 V3 factory/币对；graduationStatus 提供 graduated、pairedPrincipal、threshold | graduated 决定 Raising/Graduated，两阶段均 V3；进度使用已核验本金/阈值口径，不冒充累计募集。配置包含样本新工厂 `0xF4fC0CD27fC8EcF17E55eE4c3f7201897dF3eb75` |
| Pons V2 | token.launchFactory/curve 与工厂登记交叉核对；pairToken、realQuoteReserve、graduationThreshold、sellableTokens；毕业 key 取工厂及该版本 memeHook | phase 0=Raising+Curve；1=Transition；2=Graduated+V4；3=退出/不可交易，不冒充普通市场 |
| Flap / Tax | 已配置 Portal 的 getTokenV8Safe；quoteTokenAddress、官方 progress、费用；可售量 max(阈值-circulation,0) | status 0=NotMatched；1=Raising+Curve；2=旧版 Raising/仅买；3=Transition/不可 swap；4=Graduated 并核对实际迁移池；5=尚未创建的 Transition；其他保留 rawStatus+Unknown |
| Long / Bankr | Airlock.getAssetData.poolInitializer → 支持 Initializer.getState；numeraire、poolKey、业务 dopplerHook、isDopplerHookEnabled | 已核验来源的 Locked(2)、flags=3 映射 Live，不含毕业位 4；保留 flags/rawStatus/farTick。其他版本按实际条件解析，不以 tick/farTick 相除代替进度 |
| Pools Instant | 官方发行记录/可信登记与实际 Manager/PoolKey 对应，证据流程见 [来源识别](market-lens.md#pools-instant-识别与路线标签) | 已确认来源为 Live+V4，无毕业门槛；池形状/NFT 当前 owner 不足以认定品牌。未确认时仍显示和交易 Uniswap V4；Crowd Launch 不复用此规则 |

Pons V1、Long、Bankr 有官方链上 getter；Pools Instant 当前核验策略无 token→完整发行详情 getter，品牌取官方发行证据，池状态取 V4。用户标注阶段只作样本输入，以来源版本和当时链上状态为准。

进度只显示已核验值：当前 Long、Bankr、Pools Instant 不显示、不补 0/100、不接 GMGN。`targetRaisedAmount-raisedAmount` 是剩余募集币，不能填成待售代币。详情缺值、冲突、部分读取失败及 validFields 遵循统一 ABI。

## 5. 独立市价

TokenPriceLens 独立部署，通过同一 `getTokenPrices` 批量处理普通币、内盘币和已毕业币；前端不按类型切换市价方法。返回统一的原币价格、美元价格及有效状态，接口、普通池来源准备和错误语义见 [价格契约](market-lens.md#价格与独立失败)。市价不用于成交金额、路线排名或合理价格限制，不叠加交易费/税和 UI 偏移。

| 市场 | 价格来源 | 换算要求 |
| --- | --- | --- |
| 任意已支持普通 V2 代币 | 已核验池的 reserveQuote/reserveToken | 与发行平台无关，校正币对方向/decimals；缺有效储备返回不可用 |
| 任意已支持普通 V3/V4 代币 | 已核验池的 sqrtPriceX96 | 校验初始化、流动性和来源，按方向/精度换算；V4 使用实际 Manager/PoolKey |
| 原生币/包装币 | 本链 Oracle 或有效锚定路径 | 使用链级配置，不写死 ETH/WETH 名称或 18 位精度 |
| Pons V1 | V3 sqrtPriceX96 | 平方后按 token0/1 方向及 decimals 换算 |
| Pons V2 曲线 | getReserves 的 quoteReserve/tokenReserve | 使用含虚拟储备的报价储备；毕业后换实际 V4 池 |
| Flap / Tax 曲线 | V8 price/1e18 | price 固定 18 位，reserve 使用募集币精度；零真实募集储备可能仍有初始价 |
| Flap / Tax 已迁移 | 实际 V2 reserveQuote/reserveToken | 按币对方向和精度，不用旧曲线价 |
| Long、Bankr、Pools Instant、已毕业 Pons V2 | 实际 V4 PoolKey 的 slot0.sqrtPriceX96 | 同 V3 换算；不使用 singleton Manager 总余额 |

Robinhood 复用 ETH/USD Oracle `0x78F3556b67E17Df817D51Ef5a990cDaF09E8d3A9`：校验正值、有效 round、非未来更新时间、最多 86400 秒与精度。WETH 共用锚价；当前已核验锚定路径为 USDG→WETH→Oracle、META/SPCX→USDG→WETH→Oracle，不假定 USDG=1 美元。股票代币使用链上代币价格。

普通币与其他募集币均需有效池/锚定来源；没有锚价只返回美元价不可用。换算池按同币对活跃深度选择并保留来源，不重跑全市场寻路。统一价格 Loader 传入代币、可选市场引用和已有普通池/价格路径；缺引用时市价合约内部识别，不要求前端先判断内外盘。复用独立价格刷新/缓存，以链、代币、来源及锚定版本隔离；金额变化不重复查询市价，未迁移链保持原 Loader。

## 6. 前端接入与现有流程

使用已实现的 [公共详情与税率接口](../evm-trade-mode-contract.md#发行详情与税率接口) 和模式注册入口；协议解析、状态、税费与来源选择均留在新模式，不增加公共 UI 平台分支或展示行，其他链引擎保持原行为。

### 选币即识别、识别后切换模式

沿 BSC 的选币调度顺序：**选币完成 → PoolClassifier 批量识别 → 切换普通/内盘模式 → 初始化市场上下文 → 按当前金额报价**。识别不是详情展开、金额报价或市价查询的附带步骤。

| 环节 | 新模式必须执行的行为 |
| --- | --- |
| 选币完成 | 输入/输出币已确定即调度两端 classifyTokens，去重批量读取；用户主动选择立即进入现有交互调度，不等金额、钱包连接或详情展开。恢复历史币对沿既有首屏调度，纯 Native Wrap 保留本地识别 |
| 分类进行中 | 当前选择标记 detecting；缺少有效分类时不先发布普通模式可执行报价。切币/切链废弃旧选择的执行上下文；取消和迟到响应不能切回旧模式 |
| 命中内盘 | 切入新聚合内盘模式 `swap-aggregator-internal`，保存两端市场、募集币与阶段；只要任一端命中便进入，双端均保留。使用新聚合报价源和主入口，不切换旧 BSC 引擎 |
| 未命中内盘 | 有效普通/已毕业结果进入 `swap-aggregator`；已经核验为普通 V3/V4 执行的 Live 市场保留其真实协议和发行信息。Transition/ReadFailed/Conflict 不伪装成普通可交易市场 |
| 内盘初始化 | 按分类 MarketRef 准备实际协议、募集币衔接、适配器、费用基准和接收能力；账户相关额度/执行准备另隔离，连接或切换账户后完成必要初始化再报价。保留用户原输入/输出，不自动换成募集币 |
| 金额报价 | 分类及必要初始化 ready 后，金额有效立即走该模式报价；若识别期间已经输入金额，完成后主动触发当前金额。金额变化不重新分类；未连接时仍可完成公共识别/详情，账户能力不足不当作普通模式 |

内盘模式是前端交易流程选择，不等于必须使用曲线：Pons V1 的 Raising 可进入内盘模式并继续执行 V3；只有 `executionProtocol=Curve` 形成固定 Internal 边。内盘进度、品牌名称或 UI 详情对象都不能替代分类结果。

### 接入位置与读取复用

- 参考 [BSC 选币能力](../../../src/ecosystems/evm/features/swap/orchestration/chain-capabilities/bsc-selection-capability.ts)、[模式选择](../../../src/ecosystems/evm/features/swap/orchestration/swap-mode-orchestrator.ts)及[选币调度](../../../src/ecosystems/evm/features/swap/page/use-selection-orchestrator-effect.ts)。Robinhood 当前注册 `poolDetection=false`，selection loader 指向无识别能力；部署就绪后在链注册启用新模式的 selection capability，不能只新增合约地址。
- 分类装配/解码/模式映射及内盘初始化放在 `features/swap/modes/swap-aggregator/`；读取/类型在 `domains/swap-aggregator/market-client.ts/market-types.ts/market-mapper.ts`，来源配置在链级 `markets.ts`。扩展既有 selection 结果以携带模式及私有上下文；公共调度只提交结果和 ready 状态，不添加 Pons/Flap 平台判断或另建调度器。现有异常时默认回普通模式的分支须消费模式提供的失败策略，不能把新内盘检测失败标成普通已就绪；BSC 原策略保持兼容。
- `aggregatorMarketContext` 保留两端，独立于 BSC internalIntent/internalAggregatorIntent。当前新报价源只支持普通上下文，须同步接入新内盘状态、QuoteRequest/缓存和 readiness；旧 BSC 初始化器、单端 match、内盘 EI-only 和接收框只读规则不套用。新内盘仍支持 EI/EO，UI 按模式能力渲染。
- 分类快照按链、代币、部署/来源版本缓存，不含金额或账户；每次选币进入同一识别流程，有效结果与在途请求可复用。MarketLens 用已有 MarketRef 刷新详情；TokenPriceLens 使用已有分类快照/市场引用统一查价，普通 NotMatched 结果也可复用，避免再做一次全来源探测。账户额度另隔离，account=0 时无效；详情和美元价读取不额外阻塞已有有效身份的报价。

### 报价、交易与刷新

- 曲线按官方募集币连接固定首/末边：任意币→募集币→内盘币，卖出反向，双曲线连接两募集币。募集币即使不在常用名单也必须加入；固定腿计入四跳，包装不计。实际 V3/V4 市场使用普通池种子。
- 复用候选批量深度→前端完整路线枚举/预筛→批量路径报价→固定重报，曲线 context 按第 3 节绑定。曲线不读普通深度或因缺 snapshot 被剔除，纯曲线跳过普通候选。已有 WithInternal 方法继续兼容，正式流程不退回链上全量枚举或逐腿 RPC。
- 授权仍给主入口；复用真实账户 EI/EO 动态税、最终载荷估算、金额保护和提交锁。金额变化先发布固定数量、后台正常路径刷新，不重新分类，不恢复持续批量寻优，不新增链 ID/区块/收费配置请求。
- 路线缓存包含普通/内盘模式、部署/ABI、来源、两端 marketId、方向及 capabilityRevision。确认毕业/协议/池/能力变化时，同步切换模式并失效候选、可执行路线与税率基准，再正常寻路；普通读失败保留带时间的旧详情，不伪造模式切换。

### 详情与税率映射

- `progressRate=progressBps/10000`；有效募集字段映射 `quoteToken→raisedTokenAddress`、`targetRaisedAmount→saleRaisedAmount`。`availableAmount` 的资产为待售币；Pons V1 本金不填累计募集字段。保留双端数据，复用既有单详情视图投影，不新增卡片。
- 费用统一投影现有买/卖/转：买卖按方向包含实际协议费/创作者费，转账项只填独立转账税，未知不补零。Pons V2 两费同基数分别取整，展示比例为 feeBps+creatorTaxBps，执行仍按原始费用公式。
- 官方已含费基准与 additional 扣减遵循公共税率契约；不重复合入聚合千八、UI 千八偏移或 EO 输入成本。UI 千八显示规则保持原样；详情存在与否不决定税率分支，不复用 BSC 的单端解析器。

### 接收地址与路线图标

- 含无官方 recipient 的曲线段时，模式声明 `payer-only`，关闭自定义接收地址，清理旧地址；模拟、保护及最终载荷统一使用发起钱包。当前 Flap/Flap Tax 曲线适用，能力按已核验版本配置，不额外探测 ABI；已迁移普通池不因品牌被禁用。
- 公共层只消费通用接收能力；切换/毕业后按路线重算，恢复支持时沿专家设置开放，不恢复失效地址。主入口仍支持其他路线任意 recipient，段间交付照常。关闭自定义地址不能省掉 Flap 必要转发。
- 曲线买入标末边、卖出标首边、双曲线标两端，普通桥接保留实际协议。品牌绑定曲线来源，或 V2/V3 的链+池，或 V4 的链+Manager+poolId；未知身份显示实际 V2/V3/V4，不给同 token 的其他池误标。
- 模式提供既有 `protocols`、`protocolLabel`、`advancedDetails.legs[].protocolIconSrc`。七个平台图标已保存到 `public/assets/pools/`，通过 [资源清单](../../../src/ecosystems/evm/assets/pool-asset-manifest.ts) 使用；Robinhood Flap 与 BSC 图标独立，UI 布局不变。资源就绪不表示识别/交易已启用。

错误沿 [错误规范](errors.md)：复用金额、扣减和协议回退错误，保留原始来源/selector；阶段变化触发一次正常市场刷新，不循环试交易。Lens 查询状态与执行错误分开；新增错误或曲线扣减边界统一更新错误表及生成 ABI。

## 7. 执行顺序与部署条件

| 顺序 | 必须完成的工作 | 当前代码缺口与完成条件 |
| --- | --- | --- |
| 1. 固化接口与来源 | 实现三辅助入口的共享类型、枚举、validFields、Reader 接口及链配置；复用现有适配器 ABI | 现为设计文档；统一批量分类/详情/价格解码、错误表及两端 Provider 映射完成，读取失败/未知不补零 |
| 2. 生产合约 | 实现 MarketLens、PoolClassifier、TokenPriceLens、四 Reader，以及两个曲线适配器完整 EI/EO | 当前只有 LaunchpadProbe 测试夹具；正式 EO 逆公式、资金凭证和净到账需通过下表验收 |
| 3. 模式接入 | 选币分类驱动普通/内盘模式及初始化，再接入曲线边、扣减、动态税、详情/价格和接收能力 | 当前 Robinhood 未启用 poolDetection，selection 结果/初始化仍围绕旧 BSC 类型，新报价源未接内盘上下文；须逐项接入。Internal context 与扣减识别同步扩展，普通币和其他链回归 |
| 4. 部署工具 | 扩展 compile、validate、generate-frontend、deploy 与部署类型 | 当前只列旧七合约，编译仅收集 Robinhood 目录；纳入新增九合约和共享代码，明确构造依赖、按 Reader→MarketLens→PoolClassifier→TokenPriceLens 部署；两适配器绑定现有主入口，以当前 v7 清单为复用基线 |
| 5. 验证、部署与启用 | 新字节码本地及真实协议模拟通过后，生成部署清单，部署并验证回执/runtime/依赖，再生成地址/ABI 并完成前端联调 | 复用核心逐项核对兼容及字节码；不因全量 sourceHash 改变自动重部署核心。前端启用依赖已核验部署，生产发布单独核对 |

部署前必验：

| 范围 | 验收要求 |
| --- | --- |
| 曲线 EI/EO | 官方 EI 对照正式逆公式；6/18 位募集币、最小单位、费用分别取整、sellable/实储备、部分成交/退款和最大输入/净输出；零储备可买、先买后卖、不可凭空卖 |
| 资金与安全 | 原生/代币入金、输出/退款税、实际资金凭证、授权清零、旧余额隔离、重入/回调预算；Flap 必要转发及 payer-only、Pons 支持任意 recipient |
| 完整路线 | 用户样本的 ETH/USDG 买卖、股票募集币、普通桥接、双曲线、四跳固定首末边；输入/中间/输出收费及免收，context 在批量/固定重报/EO 模拟全程一致 |
| 状态与展示 | 来源/阶段/版本错误、额度与单区块限制、自动毕业及过渡、部分读取失败；进度缺失隐藏、0/100% 与精度正确，市价缺失不阻塞交易，价格方向与 Oracle 失效正确处理 |
| 统一市价 | 同一批次混合普通 V2/V3/V4、曲线、已毕业及原生/包装币；含无发行记录的普通币、无 MarketRef 首读、已有引用复用、双向/多跳锚定、6/18/0 位精度和极小价格；缺池/缺锚价/读取失败不返回有效零，无前端内外盘方法分支 |
| 选币与模式 | 未输入金额/未连接钱包选币即分类；任一端/双端命中进入新内盘模式，普通/毕业正确切回；检测中输入金额在 ready 后自动报价；账户切换不重探公共身份但重建账户准备；切币迟到、读取失败不误入普通模式，纯 Native Wrap 保持原流程 |
| 前端边界 | 公共 UI 无平台判断；内盘 EI/EO、自定义地址清理/换向/毕业恢复、原任意币对不被替换、两端详情与税率及同币其他池不误标；分类/详情/价格复用结果，金额变化无额外分类 RPC；缓存/取消/后台刷新及其他引擎回归 |
| 性能与发布 | 按真实来源测两端识别、批量价格和完整 EI/EO 的 Gas/耗时/返回大小；检查体积、来源依赖与生成 ABI/地址一致，不以夹具成功代替新产物验收 |

当前关键部署条件是生产实现及上述验证，业务方案可以直接进入开发。Pools Instant 样本的发行证据仍需补验，仅影响该品牌标签启用；缺少进度或美元锚价不阻塞已核验市场交易。若联调发现当前核心接口确有缺陷，再明确修改和重部署范围，不预先要求整套重部署。

## 8. 样本与证据入口

地址和用户原始分组统一保存在 [launchpad-samples.json](../../../ca/swap/robinhood/test/launchpad-samples.json)，不在本计划重复。报告记录各自区块和来源版本；历史状态不代替本次验证。

```powershell
node ca/swap/robinhood/scripts/validate-launchpads.mjs
node ca/swap/robinhood/scripts/validate-launchpads.mjs .tmp/launchpad-validation/inventory-prices.json --prices
node --test ca/swap/robinhood/test/launchpad-prices.test.mjs
node ca/swap/robinhood/scripts/validate-launchpad-trades.mjs
node ca/swap/robinhood/scripts/validate-launchpad-curves.mjs
node ca/swap/robinhood/scripts/validate-launchpad-curves.mjs --roundtrip-only
```

`validate-launchpads.mjs --samples=<JSON路径>` 接受 `[[platform, declaredStage, tokenAddress], ...]`；`--prices` 扩展状态和市价核验。工具只读 RPC/eth_call/estimateGas，不签名广播，报告写 `.tmp/launchpad-validation/`；固定快照仅用于验证，不改变产品 latest 调用规则。新增生产实现后扩展这些入口，不重复创建验证脚本。

协议依据：[Pons V1](https://docs.ponsfamily.com/)、[Pons V2](https://docs.ponsfamily.com/v2)、[Pons 源码](https://github.com/ponsdotdev/pons-labs)、[Flap 详情](https://docs.flap.sh/flap/developers/wallet-and-terminal-and-bot-developers/inspect-a-token)、[Flap 交易](https://docs.flap.sh/flap/developers/wallet-and-terminal-and-bot-developers/trade-tokens)、[Doppler Initializer 状态定义](https://github.com/whetstoneresearch/doppler/blob/main/src/initializers/DopplerHookInitializer.sol)、[Bankr Robinhood 发行说明](https://docs.bankr.bot/faq/token-launching/)、[Pools Instant/Crowd 区别](https://support.uniswap.org/hc/en-us/articles/47943121516685-Launching-and-trading-tokens-on-pools-xyz)、[InstantLaunchStrategy](https://github.com/Uniswap/liquidity-launcher/blob/main/src/strategies/InstantLaunchStrategy.sol)、[Instant 多版本地址](https://github.com/Uniswap/sdks/blob/main/sdks/liquidity-launcher-sdk/src/addresses.ts)。以当前链上返回和已部署版本为准，不能把仓库 main 分支直接视为所有历史部署的源码。
