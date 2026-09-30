# 市场辅助合约跨链契约设计

状态：待实现。采用 MarketLens、PoolClassifier、TokenPriceLens 三个独立合约，适用于新聚合模式后续支持的全部 EVM 链；Robinhood 是首个接入，协议取值和样本依据见 [Robinhood 内盘计划](launchpad-plan.md)。前端使用已实现的[公共详情与税率接口](../evm-trade-mode-contract.md#发行详情与税率接口)，不因本设计自动切换其他链引擎。

## 合约职责

| 合约 | 职责 | 调用关系 |
| --- | --- | --- |
| MarketLens | 按来源调度 Reader，统一发行详情、阶段、费用、账户字段与曲线原币价格数据 | 固定接口 staticcall Reader；不保存逐币注册表，不计算美元市价 |
| PoolClassifier | 独立批量识别入口，返回发行身份、内盘阶段、执行协议、募集币及 MarketRef | 调用 MarketLens 的轻量来源识别入口，不为分类获取全部详情/美元市价 |
| TokenPriceLens | 普通代币和内盘共用的批量市价入口，计算原币价格及美元价格 | 复用分类快照/市场引用，独立调用缺少这些提示时内部分类；普通池直接读 V2/V3/V4，曲线数据经 MarketLens/Reader 获取 |

Robinhood 首批 Reader 为 PonsV1Reader、PonsV2Reader、FlapReader、DopplerReader；Flap/Tax 共用，Long/Bankr 共用。四个是首批配置数量，不是 MarketLens 硬编码上限。Reader 的轻量识别、完整详情和曲线价格读取分开，三入口复用同一来源配置与 MarketRef，不各自实现一份协议识别。

普通 V2/V3/V4 池读取、原生/包装币和价格换算使用内部库编入 TokenPriceLens，不单独部署普通池 Reader；Pools Instant 品牌证据沿下文流程，市价按普通 V4 处理。接口、类型与内部数学库不单独部署。独立模拟测税合约仍在后续范围。

## 部署与扩展

- 每条链部署自己的 MarketLens、PoolClassifier、TokenPriceLens 及适用 Reader，采用相同版本的外部 ABI 与字段语义；合约只读取所在链，不跨链发 RPC。前端按链选择部署地址，不要求各链地址或字节码相同。
- MarketLens 按协议/版本调度只读 Reader，Reader 用已知 getter 解析具体协议；禁止 delegatecall、任意交易 calldata、持币、授权或执行 swap。同协议跨链复用 Reader 逻辑；新协议新增 Reader 和链配置，不向公共 UI 添加平台分支。
- Reader、Factory、Portal、Airlock、Manager/StateView、协议版本及参数由该链模式配置生成来源数组；不在公共代码写死 BSC/Robinhood 地址，不做逐币/逐池上链注册。来源来自项目配置，不能把任意合约返回的同形 ABI 当作平台证明。
- 链配置包括三辅助入口/Reader 部署及 ABI 版本、原生币/包装币信息、可用来源和价格锚点。ABI 的原生币统一为 `address(0)`，不解释成固定 ETH；用户界面由链元信息显示 ETH/BNB 等名称。所有代币、报价资产、Oracle 精度独立读取/配置，不默认 18 位或稳定币恒等于 1 美元。
- 合约代码放 `ca/swap/shared/market-lens/`（接口、类型、三辅助入口、协议 Reader、内部价格库）；各链目录保存部署、来源配置和该链验证夹具，符合现有 `ca/swap/<chain>/` 划分。编译目标依据各链实际 EVM 能力，不无条件依赖某条链的新操作码；ABI 保持一致。

## 统一外部接口

```solidity
struct MarketHint { uint32 sourceIndex; bool hasPositionId; uint256 positionId; }
struct MarketRequest { address token; MarketHint[] hints; }

// PoolClassifier：无需账户/金额的轻量批量识别。
function classifyTokens(MarketRequest[] requests, MarketSource[] sources)
    external view returns (Classification[] results);

// MarketLens：统一详情；已有识别引用时直接 refreshMarkets，避免重新枚举来源。
function inspectTokens(MarketRequest[] requests, address account, MarketSource[] sources)
    external view returns (MarketInfo[] results);
function refreshMarkets(MarketRef[] markets, address account)
    external view returns (MarketInfo[] results);

// TokenPriceLens：普通币、曲线币、已毕业币始终使用同一方法。
function getTokenPrices(PriceRequest[] requests, PriceSources sources)
    external view returns (PriceResult[] results);
```

`MarketSource` 包含 Reader 地址/版本、来源地址及版本化配置；`sourceIndex` 只定位本次数组，不充当永久平台 ID。`MarketRef` 保存所在链、已核验来源/Reader、来源配置修订、token、市场身份及有效提示，刷新不再遍历全部来源；失效引用返回明确状态，由模式正常重识别。提示不是身份证明，不接受用户任意拼接 calldata。

`Classification` 包含 token、readStatus/validFields、platformId、launchStage/rawStatus、executionProtocol、quoteToken、MarketRef 和 diagnostics。内盘阶段与使用曲线分别表达：Pons V1 的 Raising 仍执行 V3，Long/Bankr 的 Live 不能伪造为已毕业。若提供 isInternal，必须带有效性；Unknown/ReadFailed 不返回有效 false，不以单一布尔决定交易适配器。NotMatched 只表示本次支持来源未匹配，普通池可通过自身身份核验。

Swap 主流程在选币完成时调用 PoolClassifier，再由新模式映射普通/内盘选择并完成必要初始化；不等待金额、详情展开或 TokenPriceLens 顺带识别。具体状态顺序及现有 BSC 参考入口见 [选币与模式切换](launchpad-plan.md#选币即识别识别后切换模式)。分类决定模式/执行上下文，MarketLens/TokenPriceLens 后续读取不各自改写前端模式。

MarketLens 的 Reader 调度接口分别提供轻量来源识别和原币价格观察，供上述两个辅助入口调用；不回调 PoolClassifier/TokenPriceLens，避免依赖环。PoolClassifier 不调用完整 inspectTokens 再丢弃大部分字段。已有 MarketRef 由详情和价格复用，并核对来源、币对与当前阶段；过期引用不能强行沿旧曲线定价。

批量结果与请求等长同序。固定结果包含 `schemaVersion/readStatus/validFields/diagnostics`；区分 Matched、NotMatched、ReadFailed、Conflict、Unsupported，未知布尔/数值不当成 false/0。来源调用隔离失败、检查返回长度并控制每次读取资源；部分失败保留其他项，不能把预算耗尽解释为无市场。实际批量上限与延迟以链上来源测量，不承诺任意规模一次 RPC。

`platformId` 使用稳定标识，平台名称/图标由模式目录映射；新增品牌不扩展公共 UI 的 BSC 枚举。Reader 负责识别，不能因为传入来源上写了某品牌就返回已确认。匹配多个不兼容来源时返回 Conflict，不静默取第一项。

| 字段组 | 统一内容 |
| --- | --- |
| 身份 | `token/platformId/protocolVersion/marketId/registry/market`，以及身份有效性；marketId 包含链和来源 |
| 阶段 | `launchStage = NotLaunchpad / Raising / Transition / Graduated / Live / Unknown`、`rawStatus`，与执行协议分开。NotLaunchpad 仅表示未匹配本次支持的来源，不能证明全市场不存在发行记录 |
| 交易市场与能力 | `executionProtocol = V2 / V3 / V4 / Curve`、`quoteToken/pool/manager/PoolKey/poolId`、`canBuy/canSell` 及 EI/EO 能力；V4 pool=0，不把 Manager 当池地址。适配器由前端部署映射，EI/EO 能力结合适配器版本确定 |
| 详情 | `raisedAmount/targetRaisedAmount/availableAmount/availableToken/progressBps/progressBasis/launchTime`；金额对应资产最小单位，progressBps 为 0–10000。目标减募集额是剩余募集币，不能当作剩余待售代币 |
| 费用 | `buyTaxBps/sellTaxBps/transferTaxBps/protocolFeeBps/creatorFeeBps` 分别保存；保留基数、精度、已含费与有效性，未知不补零。动态 Hook 费不伪装成固定代币税 |
| 账户字段 | 可选 quota/方向限制/capabilityRevision；account=0 时无效，公共详情缓存不能混入特定账户的额度 |

ABI 主结构与固定枚举按版本维护；新增可选字段用明确的有效性约定，改变结构/单位须升级 ABI 并更新部署映射，旧版本不能静默按新结构解码。

## 价格与独立失败

所有代币统一调用 TokenPriceLens.getTokenPrices，允许一批混合普通币、曲线币、已毕业币、原生币和包装币。前端不传入必填的内盘/普通 kind，也不按该类型选择方法或解码器。

`PriceRequest` 包含 token、可选分类快照/MarketRef、已准备的普通池身份/价格路径提示；缺少发行 MarketRef 不会被判定为非法普通币。分类快照携带链、token、部署/来源修订及明确状态，既可复用命中也可复用 NotMatched，未知/失败不得冒充成功快照；它是来源提示，不替代实际池/曲线身份和价格状态核验。`PriceSources` 包含项目配置的来源数组、Oracle、锚定池、协议及配置版本；Reader 和 Helper 依赖来自已核验部署，不接受任意调用 calldata。前端按链统一装配，合约内部解析来源。`PriceResult` 同序返回 token、status/source、quoteToken、原币价及美元价的 mantissa/exponent10、各价格有效性、实际路径与诊断；未知不补零。

| 市场 | 合约内部的价格来源 |
| --- | --- |
| 普通 V2 | 已核验池的储备比例，校正方向和两币精度 |
| 普通 V3/V4 | 已核验池的 sqrtPriceX96、初始化/有效流动性，校正方向和精度；V4 使用真实 Manager/PoolKey |
| Pons V2、Flap/Tax 曲线 | MarketLens 调度 Reader 取得曲线边际价或标准化原币价格观察，再换算募集币美元价 |
| 已毕业币、Pons V1、Long/Bankr/Pools Instant | 使用当前真实普通池；发行品牌和历史曲线不改变价格公式 |
| 原生币/包装币、锚定币 | 本链有效 Oracle/锚定路径；不默认稳定币等于 1 美元 |

普通市场的池/价格路径由新模式已有候选准备能力和独立 market-price 缓存供给，复用已获得的池身份，另按价格刷新周期读状态。合约只处理本次有界池/路径集合，不全量探测模板、扫描发行历史或调用交易寻路报价。没有可用池提示时返回 NoPriceSource，模式正常补充价格来源；统一 ABI 不意味着仅凭任意地址即可无成本发现其全部池。

池选择沿既定同币对活跃深度规则；跨币对使用本链明确的美元锚定路径，不直接比较原始 L。价格上下文独立于当前用户交易金额/路线，不用本次成交均价覆盖市价。批量去重池、Reader 与 Oracle 读取；Swap 选币识别的结果/在途任务由模式统一复用，不让价格 Loader 并发重探。TokenPriceLens 保留无快照独立调用时的内部识别能力，不把它作为 Swap 主流程延迟分类的理由。

Oracle 时效、round、正值与精度按来源校验；缺池/缺锚价、读取失败、阶段变化分别返回，不使原币交易失效。价格只用于展示，不承担成交价、交易合理性或税率保证。任意 Hook 的 slot0 是池状态价格，不当作含 Hook 行为的可执行报价。

## Pools Instant 识别与路线标签

公开 [LiquidityLauncher](https://github.com/Uniswap/liquidity-launcher/blob/main/src/interfaces/ILiquidityLauncher.sol) 有 `TokenDistributed(token,strategy,amount)` 事件，[InstantLaunchStrategy](https://github.com/Uniswap/liquidity-launcher/blob/main/src/strategies/InstantLaunchStrategy.sol) 有携带 token/PoolKey 的 `TokenLaunched` 事件，当前公开策略的 hooks=0。这提供发行来源证据，不等同于只凭 fee/tickSpacing 识别平台，也不证明官网采用哪种索引实现。

识别分两种证据处理：

- 部署存在可信登记 getter 或足够的持仓/来源状态时，Reader 在链上核验后返回有效 platformId。仅池形状、NFT 当前 owner 或外部传入 positionId 不能单独证明官方发行。
- 没有 token→发行记录 getter 时，模式的来源解析器按已配置官方策略地址及 token 主题读取发行日志，取得实际 PoolKey，并绑定该版本 Manager；来源配置保存部署起始块。复用已有发行交易/缓存证据；首次查询按 RPC 支持的区间有界读取和续查，不能在每次金额报价前扫描历史或承诺恒定一次请求。不新增强制后端依赖，不由 Lens 读取历史日志，也不把日志提示冒充 Lens 已链上验证的身份。

日志证据在模式侧核对发出地址、token、PoolKey、链及确认状态，缓存保留交易/blockHash；撤销或身份冲突时失效标签。候选读取与 TokenPriceLens 分别核验实际池和价格状态；日志身份不冒充 PoolClassifier 已链上证实。识别未完成或无可靠证据时先显示 `Uniswap V4`，已核验交易不等待品牌标识。

模式把确认的 `(chainId, manager, poolId)` 映射为现有路线字段 `protocolLabel = Pools Instant（Uniswap V4）`，路线摘要同步采用。执行类型仍是 V4，适配器、费用、Hook、报价和 calldata 不变；不把发行身份扩散到同 token 的其他池。池身份来源中 Manager 必须取该段真实适配器配置，不能只按 poolId 跨 Manager 匹配。公共 UI 不新增平台判断或展示行。

当前尚未完成用户四个样本逐一对应官方发行日志的核验；该项是标签启用的验证条件，不写成已完成的全量识别。
