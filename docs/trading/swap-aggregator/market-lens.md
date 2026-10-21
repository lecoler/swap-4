# 市场辅助合约跨链契约

MarketLens、PoolClassifier、TokenPriceLens 及四 Reader 已实现并部署到 Robinhood，当前公开地址见 [markets v3](../../../ca/swap/robinhood/deployments/robinhood-markets-v3.json)，实际平台见 [发行平台接入](launchpads.md)。七个读取合约复用 v2，两种曲线适配器已重新绑定正式主入口。共享源码位于 `ca/swap/shared/market-lens/`，前端使用[公共详情与税率接口](../evm-trade-mode-contract.md#发行详情与税率接口)；[Ethereum](ethereum.md)、[Base](base.md) 已部署三个 Lens/Classifier，使用空发行来源配置及本链普通币市价。

## 合约职责

| 合约 | 职责 | 调用关系 |
| --- | --- | --- |
| MarketLens | 按来源调度 Reader，统一发行详情、阶段、费用、账户字段与曲线原币价格数据 | 固定接口 staticcall Reader；不保存逐币注册表，不计算美元市价 |
| PoolClassifier | 独立批量识别入口，返回发行身份、内盘阶段、执行协议、募集币及 MarketRef | 调用 MarketLens 的轻量来源识别入口，不为分类获取全部详情/美元市价 |
| TokenPriceLens | 普通代币和内盘共用的批量市价入口，计算原币价格及美元价格 | 复用分类快照/市场引用，独立调用缺少这些提示时内部分类；普通池直接读 V2/V3/V4，曲线数据经 MarketLens/Reader 获取 |

Robinhood 首批 Reader 为 PonsV1Reader、PonsV2Reader、FlapReader、DopplerReader；Flap/Tax 共用，Long/Bankr 共用。四个是首批配置数量，不是 MarketLens 硬编码上限。Reader 的轻量识别、完整详情和曲线价格读取分开，三入口复用同一来源配置与 MarketRef，不各自实现一份协议识别。

普通 V2/V3/V4 池读取、原生/包装币和价格换算使用内部库编入 TokenPriceLens，不单独部署普通池 Reader；Pools Instant 品牌证据沿下文流程，市价按普通 V4 处理。接口、类型与内部数学库不单独部署。独立模拟测税另见 [TaxSimulator](tax-simulator.md)，不并入只读市场合约。

## 部署与扩展

- 每条链部署自己的 MarketLens、PoolClassifier、TokenPriceLens 及适用 Reader，采用相同版本的外部 ABI 与字段语义；合约只读取所在链，不跨链发 RPC。这些辅助合约使用 `PRIVATE_KEY` 部署，不要求跨链地址一致；钱包分工见[正式部署计划](production-deployment.md)。链级配置、启用状态与代码核验仍独立。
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

上例名称对应 `MarketTypes.sol` 的 Source/Request/Ref 等结构。Source 包含 Reader 地址/版本、registry 及版本化配置；Ref 保存链、token、完整 Source/sourceRevision、marketId、stage/protocol/market。refreshMarkets 不再遍历全部来源，会返回当前核验后的阶段/市场。Request.hints 保留扩展接口，当前 Reader 不依赖 positionId；提示不是身份证明，不接受任意 calldata。

`Classification` 包含 token、readStatus/validFields、platformId、launchStage/rawStatus、executionProtocol、quoteToken、MarketRef 和 diagnostics。内盘阶段与使用曲线分别表达：Pons V1 的 Raising 仍执行 V3，Long/Bankr 的 Live 不能伪造为已毕业。若提供 isInternal，必须带有效性；Unknown/ReadFailed 不返回有效 false，不以单一布尔决定交易适配器。NotMatched 只表示本次支持来源未匹配，普通池可通过自身身份核验。

Swap 主流程在选币完成时调用 PoolClassifier，再由新模式映射普通/内盘选择；不等待金额、详情展开或 TokenPriceLens 顺带识别。具体状态顺序见 [选币与模式切换](launchpads.md#选币与模式切换)。详情刷新同步更新市场缓存，报价准备读取最新身份，不由公共 UI 解析阶段。

MarketLens 的 Reader 调度接口分别提供轻量来源识别和原币价格观察，供上述两个辅助入口调用；不回调 PoolClassifier/TokenPriceLens，避免依赖环。PoolClassifier 不调用完整 inspectTokens 再丢弃大部分字段。已有 MarketRef 由详情和价格复用，并核对来源、币对与当前阶段；过期引用不能强行沿旧曲线定价。

批量结果与请求等长同序。固定结果包含 `schemaVersion/readStatus/validFields/diagnostics`；区分 Matched、NotMatched、ReadFailed、Conflict、Unsupported，未知布尔/数值不当成 false/0。来源调用隔离失败、检查返回长度并控制每次读取资源；部分失败保留其他项，不能把预算耗尽解释为无市场。实际批量上限与延迟以链上来源测量，不承诺任意规模一次 RPC。

`platformId` 使用稳定标识，平台名称/图标由模式目录映射；新增品牌不扩展公共 UI 的 BSC 枚举。Reader 负责识别，不能因为传入来源上写了某品牌就返回已确认。匹配多个不兼容来源时返回 Conflict，不静默取第一项。

| 字段组 | 统一内容 |
| --- | --- |
| 身份 | `token/platformId/marketRef`，Ref 的 source 含版本与 registry；marketId 包含链和来源 |
| 阶段 | `launchStage = NotLaunchpad / Raising / Transition / Graduated / Live / Unknown`、`rawStatus`，与执行协议分开。NotLaunchpad 仅表示未匹配本次支持的来源，不能证明全市场不存在发行记录 |
| 交易市场与能力 | `executionProtocol = None / V2 / V3 / V4 / Curve`、quoteToken、Pool、canBuy/canSell/supportsRecipient；Pool 包含 factory/pool/manager/stateView/key。V4 pool=0，PoolId 本地计算；V2/V3 以实际池地址标识，图币对和 V3 fee 由模式补齐。EI/EO 能力由适配器版本确定 |
| 详情 | `raisedAmount/targetRaisedAmount/availableAmount/availableToken/progressBps/progressBasis`；金额对应资产最小单位，progressBps 为 0–10000。目标减募集额是剩余募集币，不能当作剩余待售代币 |
| 费用 | `buyTaxBps/sellTaxBps/transferTaxBps/protocolFeeBps/creatorFeeBps` 分别保存；保留基数、精度、已含费与有效性，未知不补零。动态 Hook 费不伪装成固定代币税 |
| 账户字段 | 可选 quota/方向限制/capabilityRevision；account=0 时无效，公共详情缓存不能混入特定账户的额度 |

ABI 主结构与固定枚举按版本维护；新增可选字段用明确的有效性约定，改变结构/单位须升级 ABI 并更新部署映射，旧版本不能静默按新结构解码。

已部署 PonsV2Reader 的毕业详情缺少 Hook 费用，模式的 `market-fees.ts` 按协议补读已识别 Hook 的 `launches(PoolId)`，与 `MarketLens.refreshMarkets` 合并一次 Multicall。核对注册状态、币对及刷新后的市场身份，再提供池范围限定的买卖费与 EO 估值基准；协议份额不重复计费，转账税不由 Hook 费推断。失败保持未知，不用默认费率补齐。此补充不改变合约 ABI，公共层只消费标准税率策略。

## 价格与独立失败

所有代币统一调用 TokenPriceLens.getTokenPrices，允许一批混合普通币、曲线币、已毕业币、原生币和包装币。前端不传入必填的内盘/普通 kind，也不按该类型选择方法或解码器。

`PriceRequest` 包含 token、Snapshot、Pool[] path。Snapshot 包含 provided/chainId/lens/sourcesRevision/Classification，可复用 Matched 或 NotMatched；未知/失败不冒充成功。它不替代实际池/曲线状态核验。`PriceSources` 包含 markets、wrappedNative/nativeDecimals、Oracle anchors 及 anchorsPath。`PriceResult` 同序返回 token/status/quoteToken、quotePrice/usdPrice 的 mantissa/exponent10、quoteValid/usdValid、poolIds/diagnostics；未知不补零。状态枚举为 Unavailable、Ready、NoPriceSource、ReadFailed、StageChanged、NoUsdAnchor。

| 市场 | 合约内部的价格来源 |
| --- | --- |
| 普通 V2 | 已核验池的储备比例，校正方向和两币精度 |
| Metric（BSC / Ethereum / Robinhood） | 官方 PriceProvider 的整币 Q64.64 referencePrice，验证工厂、池和提供器币对；不使用库存比。部署与读取边界见 [Metric](metric.md#市价与模拟辅助合约) |
| 普通 V3/V4 | 已核验池的 sqrtPriceX96、初始化/有效流动性，校正方向和精度；V4 使用真实 Manager/PoolKey |
| Pons V2、Flap/Tax 曲线 | MarketLens 调度 Reader 取得曲线边际价或标准化原币价格观察，再换算募集币美元价 |
| 已毕业币、Pons V1、Long/Bankr/Pools Instant | 使用当前真实普通池；发行品牌和历史曲线不改变价格公式 |
| 原生币/包装币、锚定币 | 本链有效 Oracle/锚定路径；不默认稳定币等于 1 美元 |

Swap 页保留目标代币在当前有效报价中的市场池；没有输入金额时使用选币预报价的池。`quote-price-path.ts` 从真实计划解码 V2/V3/V4/Infinity 身份，并按链配置核对 Factory、Manager、PoolKey 和 CREATE2 地址。该市场池之后的美元参考桥优先复用已读候选深度，缺少独立桥时沿已核验报价路径换算；参考桥可以与执行桥不同，不改变报价数量、计划或用户金额限制。未知或解码失败的交易腿不能以其他池冒充目标市场池。

价格上下文通过 `HandlerTokenPriceClient` 和链级价格 Provider 传递，预报价上下文仅用于市价展示，不进入交易提交。报价换路时同步切换页面价格键和模式缓存键，并立即重读池状态；旧路线在途请求不能回填当前页面或新路线缓存。同一路线仍按市价周期及选中池状态更新。TokenPriceLens 批量去重池、Reader 与 Oracle 读取，保留无快照独立调用时的内部识别能力；价格读取不重新发起交易寻路。

不提供报价上下文的其他价格调用，以及美元参考桥，按链/部署修订复用候选及已有价格快照。优先保留 PoolClassifier 确认的市场；四跳内无环参考桥比较整条连接的瓶颈，避免首池很大、后续美元池很小。候选组美元流动性数据完整时比较路径最小值，否则按各跳储备折算到起始币后比较最小值；没有快照时保留身份提示回退。预扫描和评分扫描各最多 4096 次有效展开，达到预算只返回已探索结果；仅限制市价计算，不裁剪交易候选。子母币两端共享已知母币的美元基准；桥排除已访问币，缺桥补读去重在途任务，不重复交易寻路。该规则不能覆盖 Swap 页已选中的目标市场池。V3/V4 虚拟储备不当作真实 TVL，第三方元数据不能恢复已确认零深度的池。

BSC 同时配置 BNB/USD 和 USDT/USD 锚，USDT 及以其计价的路径无需再绕经 BNB 小池。USDT 使用 [Chainlink 官方 BNB Chain 目录](https://docs.chain.link/data-feeds/price-feeds/addresses?network=bnb-chain)的代理 `0xb97ad0e74fa7d920791e90258a6e2085088b4320`，heartbeat 900 秒、允许数据年龄 1800 秒；实际值、精度和 round 由 TokenPriceLens 核验，不硬编码为 1 美元。

随路线缓存保留的 `pricePools` 只是候选价格桥身份提示；Swap 定价池以当前报价计划为准。恢复提示不复用旧价格、不覆盖近期已读深度，实际价格由 TokenPriceLens 核验并读取。路线、分类或选中池状态改变时更新受影响市价；无关池及相同快照不触发额外读取。相同路线的 Lens 在途期间池状态变化会合并补读，连续三轮变化则本次失败并由正常调度重试。页面切换路线时移除不属于新路线的旧价格，读取失败不将其冒充新路线价格。

Oracle 时效、round、正值与精度按来源校验；缺池/缺锚价、读取失败、阶段变化分别返回，不使原币交易失效。价格只用于展示，不承担成交价、交易合理性或税率保证。任意 Hook 的 slot0 是池状态价格，不当作含 Hook 行为的可执行报价。

价格 Provider 的 `subscribePriceChanges` 按当前报价上下文订阅选中池状态；路线变化由页面上下文键直接触发刷新。曲线币的 `PriceRequest.path` 从募集币开始，曲线原币价由 Lens 读取，募集币后续换算优先沿当前报价的普通池。

内盘募集池不能仅因活跃流动性为零而丢弃。候选阶段保留已指定的固定内盘边；市价路径固定为已识别募集池→募集币锚定路径。TokenPriceLens 对零活跃流动性的 V3/V4 募集池，重新核验配置来源、当前 Raising 阶段、市场身份及币对后读取已初始化的 sqrtPriceX96；该豁免仅属于本次内盘请求，不传播给普通池或锚定路径。普通零深度过滤保持原规则，曲线币仍直接读取曲线价格。

## Pools Instant 识别与路线标签

公开 [LiquidityLauncher](https://github.com/Uniswap/liquidity-launcher/blob/main/src/interfaces/ILiquidityLauncher.sol) 有 `TokenDistributed(token,strategy,amount)` 事件，[InstantLaunchStrategy](https://github.com/Uniswap/liquidity-launcher/blob/main/src/strategies/InstantLaunchStrategy.sol) 有携带 token/PoolKey 的 `TokenLaunched` 事件，当前公开策略的 hooks=0。这提供发行来源证据，不等同于只凭 fee/tickSpacing 识别平台，也不证明官网采用哪种索引实现。

识别分两种证据处理：

- 部署存在可信登记 getter 或足够的持仓/来源状态时，Reader 在链上核验后返回有效 platformId。仅池形状、NFT 当前 owner 或外部传入 positionId 不能单独证明官方发行。
- 当前没有 token→发行记录 getter，模式按已配置官方策略地址、token/PoolId 主题读取日志并绑定该版本 Manager。来源的 fromBlock=0 是保守搜索下界，不冒充已核验部署块；每次后台刷新最多两页、每页最多千万块，保留游标，等待至少 12 块确认并核对成功回执。复用证据/在途请求，30 秒内不重探；标签不阻塞报价。正缓存保留 blockHash 并在后续刷新核对重组，不新增后端依赖，不由 Lens 读取日志。

日志证据在模式侧核对发出地址、token、PoolKey、链及确认状态，缓存保留交易/blockHash；撤销或身份冲突时失效标签。候选读取与 TokenPriceLens 分别核验实际池和价格状态；日志身份不冒充 PoolClassifier 已链上证实。识别未完成或无可靠证据时先显示 `Uniswap V4`，已核验交易不等待品牌标识。

模式把确认的 `(chainId, manager, poolId)` 映射为现有路线字段 `protocolLabel = Pools Instant（Uniswap V4）`，路线摘要同步采用。执行类型仍是 V4，适配器、费用、Hook、报价和 calldata 不变；不把发行身份扩散到同 token 的其他池。池身份来源中 Manager 必须取该段真实适配器配置，不能只按 poolId 跨 Manager 匹配。公共 UI 不新增平台判断或展示行。

用户提供的四个样本均已对应官方发行日志和成功回执；正式入口为 `validate-launchpads.mjs --instant-only`。这不是全市场索引：未命中、RPC 失败或历史续查未完成时保留普通 V4 标签。
