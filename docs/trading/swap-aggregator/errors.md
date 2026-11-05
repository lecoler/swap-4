# 新聚合 Swap：错误规范

本页固定自有错误名称、参数及处理语义；Solidity 定义见 [SwapErrors.sol](../../../ca/swap/robinhood/SwapErrors.sol)，前端 ABI 从编译产物生成。功能见 [方案](README.md)，验收见 [验证约定](validation.md)；平台/Hook 原始错误不在此穷举。

## 公共规则

- 交易与固定路线预估失败 `revert`；交易整笔资金/费用回滚，不正常返回错误码或依赖失败事件。候选发现/路径搜索允许返回查询状态及分支诊断，不能将其当作成功交易。自有错误集中生成 ABI，前端负责提示文案。
- 交易/报价对外抛出的底层回退 bytes 原样透传；V2 `Pair.swap` 执行失败新增 `LegExecutionFailed` 外层身份，原始 bytes 完整保存在 `reason` 中，前端解码该字段。捕获报价分支失败时仍保留原始 bytes。候选 `readV2Depths/readV3Depths/readV4Depths` 为有界读取接口，仅返回状态 3 表示不可读，不复制任意长度的外部回退，前端保留池身份及读取失败诊断。不为分类重复探测池或注册；空回退和 RPC 故障单独处理。
- 外部合约可伪造同名错误，解码不能作为来源认证、结算或放宽限额的依据。[Solidity ABI 错误规范](https://docs.soliditylang.org/en/latest/abi-spec.html#errors)

参数约定：金额均为对应代币最小单位的 `uint256`；`routeKind` 为 `0=主路线`；`segmentIndex` 为路线内段序号，`legIndex` 为将各段展开后的路线内跳序号，均从零开始，不把段号当跳号；`mode` 为 `0=EI、1=EO`，不新增统一交易模式入参。`selector`/`operation` 为实际被调用方法的 `bytes4`。

`field` 使用 `bytes32` ASCII 字段名、右侧补零，不使用哈希或临时数字编号。地址字段使用 `recipient/adapter/tokenIn/tokenOut/feeRecipient/owner/executor/factory/router/quoter/poolManager/stateView/wrappedNative`；数值字段使用 `amountIn/amountOut/amountInMax/amountOutMin/maxHops`；费用计划字段使用 `feeNode/feeTokens/feeAmount/routePool`。新增字段须同步本表与前端映射。

## 请求、路线与费用计划

| 错误签名 | 触发条件与抛出层 | 前端提示方向 |
| --- | --- | --- |
| `InvalidAddress(bytes32 field,address value)` | 主入口/适配器发现必需地址非法，例如零收款人、零适配器。合法原生币标识不能套用零地址禁用规则 | 对应地址参数错误 |
| `InvalidContract(address target)` | 即将调用且必须具有合约代码的目标无代码，例如适配器或 ERC20；不用于检查普通用户地址 | 目标合约无效 |
| `InvalidAmount(bytes32 field,uint256 value)` | 本方法要求正数的输入量、目标输出或输入上限为零，或违反该字段的明确约束；不擅自禁止合法的零输出下限 | 数量参数错误 |
| `InvalidNativeValue(uint256 expected,uint256 actual)` | 主入口发现 `msg.value` 与本笔原生币预算不符，或 ERC20 输入携带无关原生币；预算算法遵循最终资金接口 | 原生币金额不匹配 |
| `EmptyRoute(uint8 routeKind)` | 主路线为空 | 缺少必要交易路线 |
| `EmptySegment(uint8 routeKind,uint256 segmentIndex)` | 主入口/固定路线预估发现已有路线中的某段没有跳，即 `tokens.length < 2` 或 `hopData.length == 0` | 交易段缺少路径 |
| `RouteEndpointMismatch(uint8 routeKind,address expectedIn,address actualIn,address expectedOut,address actualOut)` | 主入口/固定路线预估发现首尾币与本次请求不符 | 路线起止币不匹配 |
| `RouteTokenMismatch(uint8 routeKind,uint256 legIndex,address expectedToken,address actualToken)` | 展开后第 `legIndex` 跳输入与前跳输出不衔接，包括段间端点不一致；仅按已定义的原生币/包装转换规则比较 | 路线资产不衔接 |
| `InvalidFeePlan(bytes32 field)` | 主入口发现收费节点不符配置、必要收费点未拆段或豁免却扣费；数量预估发现主路线重池。主入口不重复池判重 | 收费计划不符合当前规则 |

同一缺陷优先报告具体错误：主路线为空用 `EmptyRoute(0)`，路线存在但某段为空用 `EmptySegment`；非空段数组长度不配套用 `InvalidAdapterData`；首尾不符用 `RouteEndpointMismatch`，其余费用策略冲突用 `InvalidFeePlan`。是否有收费节点由主入口按真实端点/路径和配置判断；向下取整为零时节点仍保留，但不收款。

主路线不重池由报价层用候选来源/池身份判断，主入口不重复逐池判重。

## 权限与回调

| 错误签名 | 触发条件与抛出层 | 前端提示方向 |
| --- | --- | --- |
| `UnauthorizedCaller(address caller)` | 主入口管理方法或内部自调用方法的调用者不符合该方法权限 | 调用权限不足 |
| `OnlyExecutor(address caller)` | 自有适配器执行方法被允许主入口以外的地址调用；不用于限制公开报价方法 | 执行方法只能由主入口调用 |
| `ReentrantCall()` | 受保护入口在交易未结束时被重入，包括取款、付款和退款回调阶段 | 交易调用冲突 |
| `InvalidCallback(address caller)` | 主入口付款回调非当前活动适配器、未处于允许付款阶段，或适配器收到的协议回调不属于预期池/PoolManager、活动跳或付款次序，或重复请求已结清债务；不将协议必需多跳回调一概当重入拒绝 | 协议回调校验失败 |

## 执行数量与结算

| 错误签名 | 触发条件与抛出层 | 前端提示方向 |
| --- | --- | --- |
| `InputLimitExceeded(uint256 amount,uint256 maximum)` | 主入口/适配器发现所需输入或实际支出超过整笔/本段上限，包括多跳回调累计超支；`amount` 为当前比较的输入量 | 所需输入超过上限 |
| `InsufficientOutput(uint256 actual,uint256 minimum)` | 段 `recipient` 净到账不足，或最终净到账低于 EI 下限/EO 目标；段末直付与主入口转付均适用 | 实际到账不足 |
| `InvalidBalanceDelta(address token,uint256 beforeBalance,uint256 afterBalance)` | 当前步骤余额变化方向与记账约定矛盾，无法得到合法支出或到账；正常税币少到账不直接归入此错 | 资产余额变化异常 |
| `AdapterResultMismatch(address adapter,address token,uint256 reported,uint256 measured)` | 段返回的净支出或段接收地址到账与主入口独立核算不一致；须按同一资金边界比较，输入退款不能二次抵扣 | 适配器结果不一致 |
| `AssetBalanceMismatch(address token,uint256 expected,uint256 actual)` | 最终结算仍有本次未退资产，或既有余额被消耗，未恢复约定基线；不得借此扫走交易前余额 | 资产未正确结清 |
| `FeeExceedsAmount(address token,uint256 amount,uint256 fee)` | 非豁免收费耗尽或超过该节点可用金额，无法继续完成正数量交易 | 金额不足以支付费用 |
| `InsufficientFeeReceived(address token,uint256 actual,uint256 minimum)` | 费用收款地址实际到账低于适用下限，仅检查计算值大于零的费用；豁免/零费率/向下取整为零不检查正费用到账 | 手续费结算不足 |
| `ERC20OperationFailed(address token,bytes4 operation)` | 代币调用未回滚但返回 false 或非法成功返回值，或安全转账工具明确检测失败；兼容已支持的无返回值 ERC20。有原始回退数据时透传该数据 | 代币转账或授权失败 |
| `NativeTransferFailed(address recipient,uint256 amount)` | 主入口/适配器发送原生币失败，包括最终付款及退款；整笔回滚，不能显示交易成功但退款待领取 | 原生币付款或退款失败 |

余额/授权不足由代币调用报告，不额外预读钱包；清零、包装/解包失败同样优先透传底层错误。

## 适配器与段报价

| 错误签名 | 触发条件与抛出层 | 前端提示方向 |
| --- | --- | --- |
| `InvalidAdapterData()` | 公共路径与 hopData 长度不配套；适配器发现空段、跳数据/PoolKey/方向/币对/收款人不符或混用不兼容来源。主入口不解析协议 bytes，也不根据适配器返回的退款列表划定资金范围 | 协议参数错误 |
| `UnsupportedMode(uint8 mode)` | 已知本段池/Hook/协议组合不能完成请求的 EI/EO；单跳支持不代表该多跳段支持，临时失败不直接判永久不支持 | 当前组合不支持该模式 |
| `UnsupportedAsset(address token)` | 适配器已明确不能正确处理该资产行为，例如未支持的余额重基机制；不能据此一律拒绝税币 | 当前适配器不支持该资产 |
| `QuoteUnavailable(address tokenIn,address tokenOut,uint8 mode)` | 自有段报价无法得出有效结果且无更具体底层错误，币种为该段端点；长度一同样适用，不以零数量冒充成功 | 本次数量无法报价 |
| `TransferAmountMismatch(address adapter,bytes32 segmentId,uint8 boundary,uint256 hop,address token,uint256 sent,uint256 received)` | EO 实际扣减超过上下文；V2/V3 边界 0 为 V2 入金、1 为池输出、2 为 V3 首池付款；曲线只报告 0 入金或 1 额外交付扣减，hop=0。段标识为 `keccak256(abi.encode(tokens,hopData))`。返回原始实测量并整笔回滚，不增加测税转账 | 动态税刷新同一路线，仍需完整 EO 模拟成功 |
| `InvalidReturnData(address target,bytes4 selector)` | 外部调用报告成功，但返回数据不满足该方法必需 ABI；无返回值 ERC20 的兼容转账不适用此条 | 合约返回格式不匹配 |

`InvalidAdapterData` 仅覆盖主动检查；编译器解码/越界回退按原始数据处理。hookData 是否允许为空由 Hook 决定。

## 市场识别、详情与市价

三辅助入口返回逐项状态，不把部分读取失败当作整批交易失败。`ReadStatus` 为 NotMatched/Matched/ReadFailed/Conflict/Unsupported；validFields 指定哪些数据有效，未知不补零。Reader 的 `ReadFailed(address,bytes4)`、`InvalidMarket()` 和异常 ABI 由 MarketLens 隔离为状态，保留 diagnostics。PriceStatus 与价格有效位见 [辅助契约](market-lens.md#价格与独立失败)。

前端的 MARKET_SELECTION_REQUIRED/市场来源缺失阻止报价准备；MARKET_V3_FEE_UNCONFIGURED 表示配置中没有能计算得到已识别池地址的 fee，不能退回默认费率。Flap payer 接收能力由模式和最终载荷处理，不改变主入口开放 recipient 的接口。平台迁移或报价失败保留官方回退，不能通过反复重探身份掩盖错误。

## 失败腿定位与恢复

六链当前产品已接入后端 v3，由后端在本轮批量逐腿寻优中检测并筛选失败项。`serverQuote` 报价及其固定刷新跳过前端临时排除和预检失败后的自动恢复寻优，保留正常错误提示、固定刷新和提交前 Gas 预检。职责边界见[前端接入说明](backend-candidate-service-plan.md#前端失败检测与重新报价机制的移除)；静态站点发布单独核对。

下述 60 秒临时排除只适用于未使用 `serverQuote` 的本地流程及显式对照工具，不能据此给 v3 产品恢复重复检测或重新报价。

`LegExecutionFailed(address adapter,address pool,address tokenIn,address tokenOut,bytes reason)` 包装 V2 适配器实际 `Pair.swap` 的回滚，继续兼容已部署的 BSC Pancake V2。

已部署的统一适配器版本另用 `SwapLegFailed(address adapter,bytes32 hopId,address tokenIn,address tokenOut,bytes reason)`；`hopId=keccak256(hopData)`，包含完整池身份、Hook/扩展数据及配套方向。V3/Pancake V3/Algebra 定位实际失败的池，EO 递归回调保留内层失败身份；V4/Infinity 的单池段、Metric 和内盘定位本次协议调用。V4/Infinity 多池 Router 段继续透传通用回滚，不猜测失败池；后端逐腿执行探测可单独定位。升级范围与发布边界见[适配器失败腿升级](adapter-failure-upgrade.md)。

后端 `LegFailure` 同时识别两种错误，只有适配器、完整单腿数据、方向均匹配才排除本轮该腿。供款、授权、余额、回调校验、数量限额、空回滚及 Gas 不足不作为坏池证据；`CallbackPaymentFailed(bytes)` 仅隔离适配器回调付款失败，在最外层还原原始错误。每个探测项均回滚，不改主入口、余额或授权。标准 Router 的 `ExecutionFailed(uint256,bytes)` 检查内层原因。

前端仅在用户点击交易后、对交易主入口的 Gas 预检捕获该错误，且 adapter、池、方向均匹配提交计划时，临时排除该腿 60 秒。范围包含链、部署版本、账户、收款人、交易币对、EI/EO 和本次数量；不持久化为全局黑名单。不接受空回退，也不因授权、余额、限流、拒签或后台测税失败触发排除。

提示展示本次提交的真实币序，例如 `USDT→WBNB→代币交易路径无法交易，已临时排除，正在寻找其他可用路径。请等待并确认新报价后再发起交易。` 新报价成功后清除此提示；其他交易错误不随后台刷新清除。币符使用已加载元数据，未知币显示缩略地址，不额外请求 RPC。实际排除仍以定位到的有向失败腿为单位，防止新路径再次包含该腿。

快报、缓存路线、普通路线和 Layered DAG 均服从排除；同一池反向交易及其他池保留。已收齐且仍在 60 秒内的同上下文候选图可直接复用，仅重新报价；否则沿原候选流程获取。迟到结果不能恢复失败腿。本地池图排除后无路线的 `AGGREGATOR_NO_SOURCE_ROUTE` 作为空候选阶段继续等待后续来源，不直接展示，也不覆盖真实 RPC 故障。候选完整比较后无替代路线时提示“已临时排除无法交易的路径，暂未找到其他可用路径。请稍后重试或调整兑换数量。”，清除旧报价、被动金额和可执行交易，禁用交易按钮；来源未完成或 RPC 失败仍按报价未完成/网络错误处理，不当作确定无路，也不触发立即循环重查。换路结束本次提交意图，只触发报价刷新，用户须确认新报价并再次点击，不自动重发交易。

代码入口：`LegProbeQuoter.sol`、`LegFailure.sol`、后端 `probe-client.ts`、`quote-service.ts`；本地恢复为 `failed-legs.ts`、模式 `index.tsx`、`quote-source.ts`。BSC Pancake V2 继续复用[原核验地址](bsc.md#v2-有效入金)，其他 36 个适配器的当前地址见[七链升级清单](adapter-failure-upgrade.md)。后端已发布，前端配置已同步；静态站点需另行发布。PGP 保持本地 V2 和既有临时排除，不接入后端 v3。

## 外部错误与非合约失败

| 情况 | 统一处理 |
| --- | --- |
| 代币余额或授权不足 | 解码支持的原始错误，例如 `ERC20InsufficientBalance(address,uint256,uint256)`、`ERC20InsufficientAllowance(address,uint256,uint256)`；其他代币的字符串/自定义错误也须兼容，不假定全部代币采用同一标准。[ERC-6093](https://eips.ethereum.org/EIPS/eip-6093) |
| 池不存在、未初始化、流动性不足、价格限制触发 | 已明确的候选发现结果按候选状态返回；报价/交易中由协议或 Quoter 抛出的错误原样透传，不重复探测池来翻译错误 |
| Hook 拒绝、签名/白名单条件不符、hookData 缺失或过期 | 保留 Hook/Router 回退，由对应适配器前端编码模块提供解释；未知 Hook 错误显示原始失败，不猜测数据 |
| 内盘结束/迁移、募集上限、买卖方向受限 | 保留市场合约错误；不为统一错误在主入口重复检测内盘 |
| `Error(string)`、`Panic(uint256)` | 按标准格式解析；`Panic` 用于诊断实现或数值异常，不伪装成滑点或无池 |
| 非空但无法解码的回退 | 显示“交易/报价失败，原因未识别”，保留原始 bytes、链与调用目标供排查；不自动改路或放宽限额 |
| 空回退 `0x` | 显示“执行失败，未返回原因”；不能仅凭空数据认定 Gas 不足、无流动性或不支持 EO |
| RPC 超时/限流、节点裁剪历史、调用 Gas 上限 | 属于调用层故障，保留 RPC 信息；不伪造本表合约错误，也不把候选失败当成功报价 |
| 钱包拒签、错链、余额不足以支付 Gas、交易未广播 | 属于钱包/提交层状态，不定义对应 Solidity 错误；不得显示为已发生链上资产损失 |

批量报价另记已知候选、适配器、段/跳位置；未知位置不填 0，不凭 selector 猜来源，不为定位改写回退。Gas 耗尽或超大返回无法取得完整原因时显示未知失败。

## 候选与报价查询状态

以下是查询结果字段，不是交易错误码；最终枚举编码与共享 ABI 一次生成。

| 字段/结果 | 语义 |
| --- | --- |
| 深度批次 `states[]` | 0=不存在/未初始化，1=正深度，2=零深度，3=读取失败；与输入及 `depths[]` 等长同序。RPC 整批失败直接抛出，不能补成状态 0；状态 3 不伪造底层错误 bytes |
| 候选 `hasRoute` | 已知结果中存在符合端点/固定腿/跳数的结构连接；纯内盘或显式转换可在普通池数组为空时为 true，不代表本次金额可交易 |
| 候选 `discoveryComplete` | 本次请求的必要读取均完成；任何来源读取失败则为 false。`hasRoute=false` 且读取不完整不能宣称确定无池 |
| 固定腿状态 | 区分有效、确定不存在/未初始化、读取失败；身份/端点参数畸形直接用请求错误。内盘依据描述参与连接，不以不存在独立池地址判无效 |
| 路径 `SUCCESS` | 至少一条路线完成完整计量，返回已评估范围内最佳计划；同时返回 `prunedByK`、`liquidityFiltered`、`depthFiltered`、`evaluationComplete` 和失败记录，不能暗示全量最优 |
| 路径 `NO_ROUTE` | 在传入范围内无满足结构约束的路线；来源缺失/读取不完整必须同时呈现，不扩展成全链无池 |
| 路径 `ALL_QUOTES_FAILED` | 有结构路线，实际尝试的完整报价均失败；保留池/适配器/跳位置及原始原因，不能填零金额伪装成功 |
| 路径 `INCOMPLETE` | 尚无有效报价且部分评估未完成，例如缺少必需上下文或状态评估能力；与完整报价已明确失败区分 |

`prunedByK` 表示主动分层剪枝；`liquidityFiltered` 表示自动筛选排除了无 Hook 且活跃流动性为零的 V4 池；`depthFiltered` 表示自动筛选舍弃了同币对深度前三以外的池。固定首末池可覆盖自动筛选，三个标志不表示固定池被替换。`evaluationComplete` 表示筛选后计划是否已完成评估，失败原因已取得也属于完成。RPC 中断或整次调用 Gas 耗尽由调用层报告，不能保证合约还能返回状态。固定预估不重新筛池，失败按原始回退抛出。

## 报价聚合与职责边界

- 搜索可捕获段失败继续其他候选，失败段全部回滚；固定路线预估不换路或重分段。批量状态区分无连接、均报价失败和 RPC/预算未完成，不永久拉黑池。
- 固定首末池的请求不得因指定池失败而退回自由选路；路径报价可更换未固定部分，不能替换指定池。
- 内盘无独立池地址不是无池错误；依据募集币对描述参与连接，普通候选为空但整条内盘路线成立时不能报告无路线。缺少内盘描述的必要字段属于请求问题，内盘实际报价失败保留适配器/协议原因，不以零报价替代。
- 主入口不检查报价有效期或限制业务费率上限，不定义对应错误。只按实际金额触发输入/输出限额及费用耗尽错误；底层协议/Hook 自身的时效条件仍按外部回退处理。
- 不增加暂停状态、适配器未注册、旧适配器报价过时、跳数超过固定产品上限、公允价格异常等错误。
- 平台错误 ABI 由适配器/前端维护；新增自有错误先更新本页，部署后不静默改义。

## 开发验收

实际启用的错误覆盖对应失败路径、完整参数及原子回滚；检查 selector 冲突、解码兼容、底层 bytes 透传和未知/畸形返回。

### 分批寻路续跑

`SearchSessionChanged()`：新批量路线入口的费用哈希与主入口配置不一致；旧 Batch 入口也用于请求/游标不匹配。重新开始报价，不代表主入口因报价过期而拒绝交易。前端游标另行绑定请求、金额、方向、适配器及上下文，错配不发 RPC。`retryRequired` 表示未完成评估，保留待报价路线；RPC 失败保留最后已确认位置。公共无可用路线仍展示项目现有“流动性不足”，技术原因留在诊断中。
