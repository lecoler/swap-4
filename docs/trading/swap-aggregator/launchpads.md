# Robinhood 发行平台与内盘接入

Robinhood 首批九个市场合约的回执与代码哈希见 [markets v3 清单](../../../ca/swap/robinhood/deployments/robinhood-markets-v3.json)，七个读取合约复用 v2，两个曲线适配器绑定正式主入口。前端已启用选币识别、曲线交易、发行详情和统一市价；后续市价替换见 [Metric 辅助合约](metric.md#市价与模拟辅助合约)，当前地址按部署映射及对应清单核对。静态站点版本独立核验。只读模拟的资金覆盖及验证范围见 [验证约定](validation.md#发行平台验证)。

## 合约与平台

新增部署为 `PonsV2CurveAdapter`、`FlapCurveAdapter`、`MarketLens`、`PoolClassifier`、`TokenPriceLens`，以及 `PonsV1Reader`、`PonsV2Reader`、`FlapReader`、`DopplerReader`。共享辅助 ABI 见 [市场辅助契约](market-lens.md)；独立测税见 [TaxSimulator](tax-simulator.md)，其他链市场配置见各链文档；本页仅定义 Robinhood 发行平台。

| 平台 | 交易协议 | 识别、阶段与详情 |
| --- | --- | --- |
| Pons V1 | 毕业前后均为 V3 | token 的 launchFactory、工厂登记及实际币对交叉核验；graduationStatus 决定 Raising/Graduated；进度为 pairedPrincipal/threshold，不填成累计募集额 |
| Pons V2 | 曲线 / 毕业后 V4 | 工厂、curve、pairToken 核验；phase 0 为曲线，1/3 为过渡或退出，2 为毕业；返回实储备、门槛、剩余待售币和实际毕业 PoolKey |
| Flap / Flap Tax | 共用 Flap 曲线适配器 / 迁移后 V2 | 配置的 Portal V8/V7；status 1 为曲线、2 为仅买、4 为毕业并核验迁移池、3/5 为过渡；官方进度、募集币、可售量与买卖费分别标有效性 |
| Long.xyz / Bankr | V4 | Airlock→支持的 Initializer→业务 Doppler Hook；保留实际 PoolKey，当前已核验状态为 Live，不虚构毕业或募集进度 |
| Pools Instant | V4 | 官方 TokenLaunched 事件绑定 Manager/PoolKey；不走曲线、不虚构进度。标签异步确认，未确认时显示 Uniswap V4，交易照常 |

来源地址、版本、Portal 参数、Oracle 与锚定池唯一配置于 [markets.ts](../../../src/ecosystems/evm/domains/swap-aggregator/config/robinhood/markets.ts)。Pools Instant 来源位于模式的 `config/instant-launch.ts`，事件与回执验证见 `instant-launch-evidence.ts`。来源身份不是币尾缀、池参数相似或用户提供的阶段标签。

## 选币与模式切换

**选币完成 → PoolClassifier 批量识别 → 普通/内盘模式及能力就绪 → 当前金额报价。** 不等钱包连接、金额输入或详情展开；Native Wrap 保留既有本地流程。

- Robinhood 注册启用 `poolDetection`，selection loader 加载新模式 [selection.ts](../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/selection.ts)。任一端 Raising 进入 `swap-aggregator-internal`，两端身份均保存；普通、毕业、Live 进入 `swap-aggregator`，仍可展示发行身份。检测中、失败、冲突、过渡或方向不可用时不发布可执行普通报价。
- 新模式在 build 阶段启动批量分类，公共选币调度接收 mode、executionReady、recipientPolicy；迟到选择不能覆盖新选择。分类按链、token、部署/来源修订缓存并合并在途请求，不含账户或金额。带金额选币/换向的报价准备等待同一分类请求，不以识别尚未完成报错；取消的准备不能抢占后续报价。详情刷新得到的新阶段同步更新市场缓存；后续报价使用最新身份和缓存修订。
- 曲线买入固定末边、卖出固定首边；任意代币先通过普通路线换成募集币，双曲线连接两侧募集币。固定边计入四跳，包装不计；用户原始端点不变。曲线没有普通池深度，不进行零深度筛除。纯曲线可无普通候选。
- Pons V1 的 Raising 固定真实 V3 池。Reader 的 V2/V3 市场以池地址标识，前端补齐币对，并用已配置 fee/initCodeHash 计算地址核对 V3 fee；不把仅供 V4 的空 PoolKey 用作 V3 边，不新增读取。
- 已有候选批量读取、前端枚举、批量 EI/EO、固定重报和正常后台路径刷新继续复用。内盘上下文及来源修订纳入缓存；金额变化不重新分类。不恢复持续批量寻优，不在前端读取收费配置。

## 曲线适配器契约

复用 [SwapTypes.sol](../../../ca/swap/robinhood/SwapTypes.sol) 的四个报价/交易方法、`getFundingPlan` 和 `getQuoteScope`，不建立第二套内盘 ABI。每个曲线段为单市场：`tokens.length=2`、`hopData.length=1`；双曲线是两个段，普通协议仍支持多跳段。

| 项目 | 当前约定 |
| --- | --- |
| 数据 | Pons hop 为 `(uint8 version,address factory,address curve,address token,address quoteToken)`；Flap 为 `(uint8 version,address portal,address token,address quoteToken,bytes extensionData)`；当前版本为 1，selector 固定 |
| 入金 | Native 向适配器提供本次预算；ERC20 由活动段 Callback 请求主入口付款。只请求必要输入，精确授权官方协议并清零，不消费旧余额 |
| 交付 | Pons 用官方 recipient 直接交段接收人；Flap Portal 无 recipient，先付适配器，再作一次必要转发。最终段不再经主入口重复转发 |
| 限额与退款 | 核对资金来源实支、协议余额变化和段接收人净到账；余款仅本笔增量退主入口，再由主入口原币退付款人；退款税按实收处理 |
| 收费 | 主入口沿主路线收一次；适配器不另收聚合费。无收费币免收，收费币端点间豁免、向下取整为零免收保持原规则 |
| 身份与锁 | 执行仅允许绑定主入口；市场/币对/版本校验，执行锁覆盖付款、协议调用、交付、退款和授权清理。scope 包含链、适配器、协议市场和币对；报价公开但不能消耗适配器库存 |

Pons EI 按已核验部署的曲线及分别向下取整的协议费/创作者费计算；EO 使用整数逆公式并检查相邻最小输入。买入碰到 sellable 上限按实际成交和退款结算；EO 不能把部分成交当达标。

Flap EI 使用官方报价；EO 读取一次曲线参数，本地反算并作有界舍入修正，再以官方 EI 校验必要输入。买入合并费用取整、卖出协议费与税分别取整，不能交换运算顺序。执行只调用一次 EI swap，再检查净目标和输入上限。账户 quota 无可靠 getter 时不返回有效零，真实账户模拟继续校验官方限制。

`context` 为 `abi.encode(SwapTypes.TransferLoss)`，payment/output 数组长度均为 1。只传官方报价之外的 funding/payment/output 额外扣减，不重复计算协议费/内盘税。动态税使用真实 EI/EO，当前曲线可识别的 `TransferAmountMismatch` 边界为 0（入金）和 1（额外交付扣减），hop=0；不把未测出的协议付款损耗伪造为边界 2 证据。修正后仍须同路线完整模拟通过，不能扩大用户上限。

## 公共详情、接收能力与市价

- 模式 Provider 使用 MarketLens 的既有 MarketRef 刷新详情；只向公共 UI 提供标准快照、独立税率策略和现有路线字段。Raising 的实际代币/募集币通过快照 `pairTokens` 接入现有选币“币对”tab；双端合并去重，毕业后不保留内盘币对。双端详情保留，公共组件沿既有单详情投影，不添加平台分支或布局。
- 仅 Raising 向公共 UI 提供募集进度/金额详情；其他阶段即使 Reader 仍返回历史进度，也清空详情，官方税率与发行身份独立保留。`progressRate=progressBps/10000`；raised/target 使用募集币单位，target 映射 `saleRaisedAmount`；available 使用待售币单位。无可信进度则隐藏，缺字段不补 0/100。
- 买/卖/转沿现有公共栏位：买卖含有效协议费、创作者费或内盘税，转账只填独立转账税。官方已含费和额外测量分开，不混入聚合千八或 UI 千八偏移。
- Flap 曲线的接收策略为 `payer`，公共层关闭自定义接收并清理旧地址，最终载荷也校验 recipient=account。迁移后普通池及 Pons 的 `custom` 能力恢复按专家设置使用。关闭接收地址不会消除 Flap 的必要转发。
- 路线图标绑定实际首末市场：V2/V3 为池地址，V4 为链+Manager+PoolId，曲线为适配器+市场+方向。七个图标保存在 `public/assets/pools/`，不误标同 token 的其他池。
- Robinhood 的 tokenPrices loader 统一调用 TokenPriceLens，普通/内盘不分方法。优先复用候选身份，缺普通池时按金额无关的有限来源补查；价格、分类与详情共享缓存/在途结果。市价使用独立刷新周期，不用本次交易均价，不参与成交限额或最优路线判断。缺市价不阻塞交易。

## 代码与维护

- 共享辅助合约：`ca/swap/shared/market-lens/`；曲线：`ca/swap/robinhood/adapters/`。
- 前端读取/类型/映射：`domains/swap-aggregator/market-*.ts`；模式装配、详情、价格、识别：`features/swap/modes/swap-aggregator/`。
- 部署按 Reader→MarketLens→PoolClassifier/TokenPriceLens，加两适配器绑定现有主入口。`deploy.mjs --markets-only` 支持预览、带预览哈希执行和只读验证；`generate-frontend.mjs --markets-only --enable-markets` 仅生成市场 ABI/映射，启用必须基于已验证清单。
- 样本唯一入口 [launchpad-samples.json](../../../ca/swap/robinhood/test/launchpad-samples.json)，正式验证命令与能力边界见 [验证约定](validation.md#发行平台验证)。当前未发布生产前端、未代用户发送测试 Swap。
