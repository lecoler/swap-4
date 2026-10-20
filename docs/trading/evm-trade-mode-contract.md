# EVM 交易模式与公共 UI 契约

代码入口为 [modes](../../src/ecosystems/evm/features/swap/modes/) 与 [domains/trading](../../src/ecosystems/evm/domains/trading/)。引擎归属仍以链 Profile 和原有报价注册器为准，不因共用 UI 自动切换引擎。

## 注册与执行

- `QuoteSource` 提供报价和 `execution.buildFinalQuote`；原始报价由引擎内部校验和解释。公共金额、Token、PreviewQuote、FinalQuote 类型位于 `domains/trading/types.ts`，不依赖 RouteFi。
- `TradePresentation` 提供普通/内盘/wrap 分类、执行类别、计划修订、明确的 approvalSpender、recipientPolicy、可选模拟能力与税率探针。UI 不从协议 raw 解析 spender、执行器或税率；接收策略为 payer 时清理自定义地址，模式最终载荷再次核对。
- `features/swap/modes/default-quote-source-registry.ts` 是应用装配入口，`modes/quote-registry.ts` 持有应用注册表；`registerTradeMode` 注册独立按钮、保护策略、准备、预热、提交与错误解释。领域注册器不反向依赖 UI。新来源可使用 `external:*` 身份。
- 按钮复用 `SwapSubmitAction` 的钱包、网络、币对、金额、余额和禁用状态。模式入口组合自己的准备与提交逻辑，并复用 `runOnchainSubmitRuntime`、allowance snapshot、Gas 预检和交易跟踪。按钮不另起报价或账户模拟。
- 已有 `SubmitAttempt` 在点击时建立；`swap-submit-context.ts` 固定主动输入、链、账户、币对、接收地址和已知来源。异步后重新校验；正常报价刷新及被动金额更新不改变交易意图。
- 独立授权完成后复读额度、刷新报价，等待下一次交易点击；授权不足时不等待需要足额 allowance 的账户模拟。批量授权交易继续按钱包与模式能力执行。
- 模式只接收 `modes/preparation.ts` 的依赖等待能力、`modes/execution.ts` 的交易事实与公共执行回调；不得引用 page 私有输入类型、setter 或其他模式实现。协议提交和证据解析分别在模式自己的 `submit.ts`、`protection.ts` 中维护。
- 选币任务能力与 Native MAX 来源映射由 `modes/standard-mode-policy.ts` 提供；尚无报价时的 spender 预读由 `modes/approval-spender.ts` 解析，实际提交仍使用当前报价的 `approvalSpender`。待确认交易命名空间由 `modes/submission-tracking.ts` 装配，保留旧部署记录的恢复；公共运行器只调度这些标准能力。
- 模式可声明 `selectionSource` 并由同一注册 `QuoteSource.selection` 提供 `readRate/warmup`：选币识别就绪且尚无金额时预询价，返回标准 `QuoteRate` 供现有本地比例估算。控制器传入取消信号，切换后不回写；模式内部复用候选、路线及在途任务。预询价不生成公共可执行状态，实际金额仍须真实报价；已有金额时不另发种子报价，既有模式保持原流程。
- 错误解释通过 `describeError` 返回展示文本与有限恢复动作。通用 Solidity/ERC20/DEX 错误遍历与脱敏在 `domains/trading/contract-error.ts`；新聚合合约由 `domains/swap-aggregator/contract-error.ts` 提供 ABI 和错误映射。旧 RouteFi/Unified 专属错误解码不进入当前流程。公共钱包错误位于 `domains/wallet/execution-errors.ts`，使用 `EVM_*` 前缀；产生端和识别端同步维护，不保留旧 `ROUTEFI_*` 别名。

## 公共展示与状态

- `SwapTradeDetailsView` 负责价格、滑点、限制金额、路线及内盘进度等固定布局；`SwapTaxDetailsView` 负责总税率、来源及展开明细，只接收展示数据和动作。
- 交易详情信息框在输入有效金额后加载显示，不受报价优先等待窗口限制；价格、路线、税率等字段独立更新，未就绪项使用既有加载状态，不等待完整报价或全部数据。
- 链级 `tokenPrices` Provider 可选提供 `subscribePriceChanges(chainId,tokens,listener)`，只通知定价来源变化。公共 Swap 调度器收到通知后运行现有市价任务，保留并发合并、隐藏页与卸载隔离；公共视图不解析候选或平台协议。
- 高级路线由报价源生成 `preview.route.advancedDetails`，公共弹层只渲染标准字段和复制动作，不加载链配置或解码协议 raw。RouteFi、Unified 与新聚合来源均在各自报价构造阶段完成映射。
- UI 千八偏移由 `modes/amount-display.ts` 提供展示策略，页面只格式化返回值；常用币对豁免及各模式 EI/EO 显示口径保持兼容。展示值不回写原始报价、最低到账、最大支付或 calldata。
- `QuoteDetails` 接收标准发行详情、公共控制器已解析的两端税率及同一会话的 `tradeState`，不读取 BSC Loader、解析平台 tuple 或通过有无详情切换税率规则；wrap 不伪造测税信息。
- `use-swap-quote-state` 通过 reducer 维护报价会话，运行器调用 `request/confirm/inputChanged/clear/prepareExecution` 等业务动作，不持有原始报价 setter。缓存预览不能直接成为可执行报价；`confirm` 只接受当前请求身份，原子更新预览与可执行键。提交阶段仍由 `SubmitAttempt` 管理。
- `provisional` 仅表示后台寻路未完成；真实当前金额报价可声明 `amountQuoteConfirmed`，公共层核对请求身份、币对、方向、主动金额和有效期后继续计算价格影响。本地估算不得声明，过期或错位结果不得沿用告警。
- 模式可通过 `measurementRequiredForSubmit` 声明测量是否为提交前置条件；Unified 内盘声明为否，先消费官方税率，测量结果后台更新；已知危险结果仍生效。
- `useTradeProtection` 管理模式保护会话的测量、取消和到期唤醒；`createProtectionSession` 维护只读证据状态。模式策略构造和解释协议请求，公共页面只消费标准保护视图。详情不重复账户模拟；补充转账税只在展开时调用模式探针。
- 公共模板不依赖 EVM SDK；Solana 保留独立流程，Liquidity 只复用基础视图。`SwapAllowanceLifecycleHost` 仅维护授权快照和授权交易跟踪。模式首次加载完成前不构造缺少保护策略的临时预检。
- `ModeTradeButton` 在同链、币对和模式内保留最近已解析的组件来源，报价因金额/滑点刷新而暂空时不卸载模式按钮、不重新加载模块。表单和授权仍读取当前 props；切换真实交易上下文或来源后重新解析。交易按钮不播放反复位移的入场动画。
- 模式模块加载失败必须显示错误与重试入口，并忽略旧来源的迟到结果；自动补试有上限，不能一直禁用“准备交易中”或持续请求。加载恢复不自动提交交易。
- 已确认内盘的币对在连接/切换账户后，必须等待该账户的内盘初始化完成再询价；缺少内盘 intent 不能被解释为普通市场交易，也不能绕过初始化中的交易限制。

## 发行详情与税率接口

事实源为 `domains/trading/market-details.ts`、`market-tax.ts`；公共生命周期为 `page/use-market-details.ts`、`use-market-taxes.ts`。`MarketDetailsEffectHost` 随选币延迟加载读取控制器，避免扩大 Swap 首屏核心包。

- 模式通过 `registerTradeMode(source, loader, details?)` 注册可选 `MarketDetailsProvider`。`bind({chainId, tokenIn, tokenOut})` 只选择读取能力、不发 RPC，未支持的上下文返回 `undefined`；注册器按优先级选择，不调用金额报价或 `supports`。BSC 沿现有初始化结果提供同型 binding，保留原有执行准备约束。
- Binding 包含 `id/chainId/sourceId/revision/tokenAddresses`、可选 `initial` 和 `load(context, signal)`；部署、来源或市场身份变化必须更新修订。公开读取不接受账户、金额，账户额度另行初始化；完整且新鲜的 ready 初值直接复用，缺少字段的首读只补充必要查询。
- `MarketDetailsSnapshot` 返回链、来源、修订、币对、更新时间、ready/unavailable、按 token 保存的 `details`，可独立携带 `taxPolicy`。可选 `pairTokens` 提供当前内盘代币及募集币元数据，公共选币列表直接复用“币对”tab；普通/毕业市场返回空数组。`QuoteResult.marketDetails` 可携带相同标准快照，`TradePresentation.taxPolicy` 可直接声明税率策略。失败抛错保留同身份旧快照；成功确认字段已不适用返回空/缺省字段，替换旧值。
- 详情只有 `tokenAddress/progressRate/availableAmount/availableTokenAddress/raisedAmount/raisedTokenAddress/saleRaisedAmount`。进度固定为 0–1，金额为对应币最小单位字符串；格式化使用当前 token 元信息，不默认 18 位。有效零值保留，未知字段省略；缺元信息隐藏金额。单卡优先输出端，其次输入端，两端原始结果仍保留。
- 税率策略独立提供 `id/showPathTax/probeTransferTax/tokens`。token 键为小写地址，各端提供 `source=official|third-party`、可选买/卖/转 bps，以及与报价对齐的 `buyBasisBps/sellBasisBps`；缺失不补零。`id` 隔离来源、部署和语义修订，确认来源/有效性改变须更新。价格展示字段不决定税率策略。
- 池限定费用可提供不透明 `routeScope`，模式通过 `TradePresentation.taxScopes[token]` 声明实际路线范围；匹配时才使用该官方费用，不匹配沿普通风险来源。EO 可提供 `buyExactOutBasisBps/sellExactOutBasisBps` 表达输入加费的等价价值损耗，展示买卖率不变。公共层不解析池/Hook 或平台 ABI；报价刷新空档保留同币对范围，确认新路线或换链换币后替换。
- `resolveMarketTaxes` 统一选择方向来源和合成基准；页面自动滑点、估值及详情消费同一结果。未声明税率策略沿普通模式现有规则；官方方向缺失不借主币第三方报告补全。买卖展示费率与额外损耗基准分开，转账税只使用独立转账字段或模式探针。没有进度也能提供税率，有发行详情也能保留普通 V3/V4 的测税能力。
- 缓存按链、来源/部署修订和无向币对隔离，不含账户、金额；换向按 token 重新投影。账户重新初始化期间可保留同身份公开详情，不能复用账户额度或执行身份。公共调度沿 `internalDetails` 刷新周期，去重在途读取，取消并隔离迟到响应；不新增逐腿轮询。金额重报暂空时保留来源策略，明确移除策略、切链/切币后立即替换。
- BSC 的 `bsc-market-details.ts` 负责旧详情映射、进度单位、官方方向税和首读复用；`InternalQuoteDetails` 仅供旧领域消费者，不再进入公共详情组件。FourMeme/OpenFour/Cheese 百分比在此除以 100，Flap 保留比例；确认能力变化清理旧详情，报价身份仍由既有模式流程失效。
- 公共 JSX、文案、显示时机保持原有交互：选币后可预取，金额激活后展开。详情失败不阻塞已有效身份的报价，详情不能充当可执行计划、最低到账、最大支付或已完成账户模拟。

新聚合 [辅助合约跨链契约](swap-aggregator/market-lens.md) 的 MarketLens/Reader、PoolClassifier 与统一 TokenPriceLens 已部署到 Robinhood，模式提供标准公共数据，具体接入见[发行平台](swap-aggregator/launchpads.md)。选币能力可返回 mode/executionReady/recipientPolicy，并通过 failurePolicy 声明检测失败是否阻止交易；公共层不解析平台身份。其他链保留现有初始化与交易引擎。

选币控制器由 `SelectionOrchestratorEffectHost` 延迟加载，加载期间保持未就绪；用户在加载期间选择代币仍按交互优先级调度。读取失败策略及历史汇率恢复放在 selection runtime，不能为了新增模式把协议读取/失败解析放回首屏视图。

## 总税率和自动滑点

- 模式可提供 `pathTaxProbe={key,measure(signal)}`，返回有效 `path-simulation` bps 或未知。模式负责固定路线和部署语义，key 必须隔离路线、部署、账户与输入方向；公共控制器负责首报后延迟测量、dynamicTax 周期刷新、取消及旧结果隔离，短暂报价空档不清空展示。没有此能力的模式沿用原测税流程；转账税仍通过展开时的 `probeTransferTax` 调用。基础样本不替代当前金额和账户的提交预检。
- `tax-evidence.ts` 消费原始 bps 和来源；上下文匹配、路线修订与时效由既有证据解析器校验。账户证据优先于基础路线/内盘税率，随后才用第三方。它们不重复相加。
- 自动模式：有效总税率 + 100 bps；否则有效第三方税率 + 100 bps；都不可用则标记自动失败并使用手动值，回退不加缓冲。有效零税得到 100 bps；主动手动模式直接使用手动值。
- UI 总税率不包含市场缓冲，不从最终滑点反推。第三方只标明第三方来源，不能冒充路线或账户实测。
- 真实 EO 模式可提供 `inputCostBps`：相同路线和净输出目标相对基准报价增加的实际输入成本；是否同区块由该模式约定，latest 跨调用可能包含价格变化。有效时优先以该成本加市场缓冲计算自动保护，沿用既有滑点和金额限制展示，不增加专属行；不当作买卖税或总税率，不与 EI 输出扣减相加。旧模式继续使用原证据。
- 现有 BSC 内盘官方税率按本次买卖方向解析，缺失不能借用主币第三方税率；OpenFour 直接读取官方买卖税 getter，不读取综合费率 estimate。募集/结算侧的方向税取有效第三方报告，既有常用币零税规则继续适用。其他模式显式提供各自税率来源与基准，不由发行详情推断。各段独立扣减按剩余比例合成，而非直接相加。
- 账户快照的 `taxBasis: additional` 表示相对于已扣费报价的额外扣减。只有基准税率完整时才合成总税率并用于自动滑点；基准未知时不能把额外扣减当作完整总税率。普通账户证据仍按原有完整扣减解释，不与基础路线税重复相加。
- 超过 8000 bps 返回原始计算值和阻断状态，不截断、不提高上限、不切换低优先级来源绕过；零到账也是明确阻断。
- `useSwapTaxCache` 在页面会话内按链、账户、接收地址、币对、输入方向、模式与执行部署隔离缓存税率。金额、路线和报价刷新先沿用最近有效百分比，`useTradeProtection` 在模式会话中静默测量并替换；readiness 不等待这轮后台测税。缓存只保存百分比，不保留旧到账数量、授权决策或交易载荷，也不冒充新金额已完成模拟。
- 仍使用当前金额的可执行报价、真实 allowance 和当前模拟请求身份校验提交；已有税率可用于自动滑点，首次无税率缓存沿原有来源优先级与就绪规则。明确零到账/超上限不能被缓存掩盖。构造和发送期间固定已选税率，后台新值留待结束后生效；手动模式只更新税率展示，不改写用户设置。
- `useTaxBreakdownCache` 的总税率和附加税按交易方向隔离；买/卖/转明细按代币地址保存，上下币互换只调整展示位置，不清空或交换买卖含义。两类缓存均隔离链、账户、接收地址、币对、市场和执行部署；金额、报价数量或路线变化不清空展示。展开后的转账税按统一 dynamicTax 周期静默更新，失败保留已知值；旧会话请求不能回写，互换中的有效探针结果仍按代币地址归属。
- Unified 普通交易保留 Exact Input 与 Exact Output 诊断方式；BSC 内盘只接受 Exact Input，使用 `quoteCachedInternalExactInputV7` 在原内盘路线重报价后进行账户只读模拟。RouteFi 账户模拟与 Exact Output 边界见 [RouteFi](routefi/README.md#税币-exact-output-与账户保护)。

## 新模式接入约束

在现有交互范围内实现报价/展示/执行适配器、独立按钮和模式控制器，再加入原有注册配置。公共视图和工具不添加针对新模式名称的判断；协议特有交互超出现有字段时扩展明确的能力契约。

新增交易模式不授权修改公共 UI 的布局、文案、字段行或交互。模式负责读取、解码、计算和映射标准数据；公共视图只渲染既有契约。已有数据接口不能表达的情况，先列明缺口，不能用页面中的模式名分支、协议 raw 解码或新增专属展示行绕过。必要的通用数据契约调整与可见 UI 改动分开评审；兼容接线不能顺带重做界面。

`trade-mode-page.test.tsx` 从真实 SwapPage 接入仅测试存在的 `external:fixture`：原生币与 ERC20 路径覆盖报价、税率/滑点、独立授权、重新点击交易及模拟钱包提交，并检查账户切换后的迟到报价。`trade-mode-boundaries.test.ts` 守护模式依赖方向及公共视图不解码协议的边界，`trade-mode-policy.test.ts` 守护授权预读身份和装配兼容；`swap-quote-session.test.ts`、`trade-protection-session.test.tsx` 与 `swap-submit-context.test.ts` 守护会话不变量。注册器和运行器的独立测试继续保留。修改公共工具仍需回归所有使用方，测试模式不注册到生产。

`use-market-details.test.tsx`、`market-tax.test.ts` 与 `bsc-market-details.test.ts` 覆盖多链详情生命周期、双端税率、BSC 映射及首读复用；真实页面的非 BSC Provider 用例确认选币读取与金额报价相互独立。
