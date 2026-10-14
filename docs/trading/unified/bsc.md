# BSC Unified 兼容参考

本页保留旧 Unified 的部署和接口约束；当前分支 BSC 已切换[新聚合 Swap](../swap-aggregator/bsc.md)。旧配置供历史授权、待确认交易和回归工具使用，不作为新报价入口。

## 当前事实源

- 引擎：[chain-engine.ts](../../../src/ecosystems/evm/domains/unified/core/chain-engine.ts)，新聚合已启用时不选择 Unified。
- 部署与辅助合约：[BSC profile](../../../src/ecosystems/evm/domains/unified/chains/bsc/profile.ts)。
- 适配器与业务实现：[single-plan-v7](../../../src/ecosystems/evm/domains/unified/versions/single-plan-v7/)。
- 完整 ABI 与错误映射：[版本化参考](references/bsc-single-plan-v7/README.md)，用于对照和测试，不运行时加载完整 ABI。

当前 revision 为 `bsc-single-plan-v7-20260831-v26`。V26 继续使用 V7 方法与 tuple schema，目录名 V7 不代表还在旧部署。
QuoteFacade、Executor、spender、缓存 revision 及辅助合约必须原子匹配，具体值只查 Profile。
报价 eth_call 上限和 plan 内 attemptGasLimit 不等于最终钱包外层 Gas。

## 产品能力与执行身份

- 普通币、子母币支持 Exact Input/Output；FourMeme、OpenFour、Flap、Cheese 接收框只读，只开放 Exact Input，即使 ABI 保留内盘 Exact Output。
- 所有当前路径使用同一部署 lane；不回退旧 V9/RouteFi/子币 Router。
- 四类内盘的报价与交易均由 Unified 完成；官方读取仅用于内盘详情、阶段和展示费率，不是备用报价源。详情模块仍位于旧 internal/aggregator 目录不代表旧报价引擎仍在使用；官方综合费率 estimate 已移除。
- 交易 target 为当前 Executor，默认 spender 也是 Executor；FourMeme 受限代币卖出按路线使用官方 TokenManager spender。target 与 spender 必须分别传递和缓存。
- 历史 spender 只服务授权管理撤销，不能成为新交易 target。
- Exact Input 展示 plan 的 expectedUserAmountOut；Exact Output 展示 requiredAmountIn。按现有适配器透传 plan，不再次扣除已建模费用/税。
- 内盘分类还需检查 OpenFour tokenPhase：已迁移或无法确认阶段时不能只凭残留注册信息继续按内盘交易。
- 内盘募集币、阶段和税率由对应协议能力解析，不按单币硬编码。

## Quote 生命周期

- Route key 隔离链、Profile/adapter revision、QuoteFacade/Executor、mode、quote side 和有向币对。
- 金额稳定后按既有策略触发完整 discovery；已有 Route 时并行按当前金额重报价。相同 request key 的有效缓存结果可先接管，最新 discovery 完成后替换。
- 有可用缓存时保持界面静默，仅无可用缓存时显示寻路；缓存 Route 按当前金额确认后立即结束前台加载提示，不能等待后台 discovery。旧金额的 estimate 只供展示，不直接用于提交。
- 同金额在既有重发现窗口内优先缓存重报价；错误/迟到结果受 generation、AbortSignal 和 writer 约束，不删除新 Route。
- 不反向推导 Route，不跨币对借用；cached quote 返回的合法新 plan 可直接更新 Route，不因 hash 变化强制另开 discovery。
- PriceLens 路线只填空缓存或自己的来源，不覆盖交易来源；交易使用前须按当前金额重报价。
- 具体时长和保留上限查 quote source/cache policy，不在多篇文档复制常量。
- BSC `bsc-market-details.ts` 将初始化已读字段与旧详情映射为标准 binding，交 `use-market-details.ts` 预取和刷新；缓存独立于账户、金额及方向。统一接口见 [公共契约](../evm-trade-mode-contract.md#发行详情与税率接口)，Unified 报价不等待详情网络请求。

## 税率、价格与保护

- PoolClassifier、TokenPriceLens、UnifiedTaxSimulator 各司分类、展示估值、模拟；不替代交易 QuoteFacade/Executor。
- 普通/子母币和内盘账户动态模拟独立于 RouteFi；手动/自动滑点下都可建立展示证据，只有自动模式消费为滑点。内盘使用专用缓存报价方法，禁止改走普通寻路；同样检查当前金额、余额、spender/allowance、账户、接收地址和 routeHash。
- Simulator 只消费 Exact Input seed plan；Exact Output 先按当前 required input 构造对应种子，不能把 Exact Output plan 直接当 seed。
- 同账户/币对/金额/routeHash 的模拟单飞；周期报价仅改变预估数量时不取消并重启已有 Simulator。
- 内盘动态税是后台测量，不作为报价展示或提交前置条件；先按官方方向税率计算自动滑点，测量完成后更新。已知零到账/超上限仍按现有规则阻止交易。
- 展示总税率与执行保护分离；内盘原始方向税率用于既有计算，Flap 展示基础费用不能再次叠加到结算。
- 内盘共用总税率面板并隐藏基础路径税；主币行展示官方买卖税，不显示转账税，募集/结算币使用第三方来源。OpenFour 代币税读取 `buyFeeRate`/`sellFeeRate`（bps），不能用含平台等费用的 `estimate.totalFee` 代替。Flap 主币行同样保留官方原始税率，不把展示基础费用填入代币税。内盘模拟只测报价之后的额外扣减，以 `taxBasis: additional` 交给公共税率规则，不把已在报价中的官方税再当作账户新增税。
- USD 市价使用 PriceLens 独立采样，不能用用户金额对应的交易 Route 反推覆盖；小额交易可能选中偏离主市场的浅池。市价路线使用独立的 `market-price` 缓存身份，定期重新寻路；只允许单向填充空的交易缓存，已有交易路线仍受保护。OpenFour helper 必须按真实 ABI 字段顺序解码。

## 关键回归

优先查已有 `unified-v7*.test.ts`、`unified-dynamic-slippage*.test.*`、
`unified-tax*.test.*`、`bsc-unified-internal-intent.test.ts` 与报价边界测试。
验证普通币、子母币、四类内盘的方向、授权 spender、状态失效、错误映射与旧缓存隔离。

不能用旧部署的样例错误判定当前部署能力；需要时以当前 Profile、实际样例及当前只读结果核对。
旧内盘聚合报价、执行、路由缓存及专用 ABI 已退役。`domains/quotes/internal` 仍提供四类内盘的官方详情、阶段、税率和意图；这些是 Unified 的当前依赖，不负责官方报价或交易执行。
