# EVM 交易模式与公共 UI 契约

代码入口为 [modes](../../src/ecosystems/evm/features/swap/modes/) 与 [domains/trading](../../src/ecosystems/evm/domains/trading/)。引擎归属仍以链 Profile 和原有报价注册器为准，不因共用 UI 自动切换引擎。

## 注册与执行

- `QuoteSource` 提供报价和 `execution.buildFinalQuote`；原始报价由引擎内部校验和解释。公共金额、Token、PreviewQuote、FinalQuote 类型位于 `domains/trading/types.ts`，不依赖 RouteFi。
- `TradePresentation` 提供普通/内盘/wrap 分类、执行类别、计划修订、明确的 approvalSpender、可选模拟能力与展开时的转账税探针。UI 不从协议 raw 解析 spender、执行器或税率。
- `features/swap/modes/default-quote-source-registry.ts` 是应用装配入口，`modes/quote-registry.ts` 持有应用注册表；`registerTradeMode` 注册独立按钮、保护策略、准备、预热、提交与错误解释。领域注册器不反向依赖 UI。新来源可使用 `external:*` 身份。
- 按钮复用 `SwapSubmitAction` 的钱包、网络、币对、金额、余额和禁用状态。模式入口组合自己的准备与提交逻辑，并复用 `runOnchainSubmitRuntime`、allowance snapshot、Gas 预检和交易跟踪。按钮不另起报价或账户模拟。
- 已有 `SubmitAttempt` 在点击时建立；`swap-submit-context.ts` 固定主动输入、链、账户、币对、接收地址和已知来源。异步后重新校验；正常报价刷新及被动金额更新不改变交易意图。
- 独立授权完成后复读额度、刷新报价，等待下一次交易点击；授权不足时不等待需要足额 allowance 的账户模拟。批量授权交易继续按钱包与模式能力执行。
- 模式只接收 `modes/preparation.ts` 的依赖等待能力、`modes/execution.ts` 的交易事实与公共执行回调；不得引用 page 私有输入类型、setter 或其他模式实现。协议提交和证据解析分别在模式自己的 `submit.ts`、`protection.ts` 中维护。
- 错误解释通过 `describeError` 返回展示文本与有限恢复动作。通用合约错误遍历/解码在 `domains/trading/contract-error.ts`；RouteFi 与 Unified 分别提供自己的 ABI、错误目录和特殊解释。公共钱包错误位于 `domains/wallet/execution-errors.ts`，不能从某个协议错误模块反向引入另一个协议。

## 公共展示与状态

- `SwapTradeDetailsView` 负责价格、滑点、限制金额、路线及内盘进度等固定布局；`SwapTaxDetailsView` 负责总税率、来源及展开明细，只接收展示数据和动作。
- EVM `QuoteDetails` 将标准报价、内盘详情与同一会话的 `tradeState` 投影到公共视图。普通和内盘共用总税率面板；内盘隐藏基础交易税行，主币买卖税取官方详情，募集/结算侧代币取有效第三方数据，不调用普通转账税探针；wrap 不伪造测税信息。
- `use-swap-quote-state` 通过 reducer 维护报价会话，运行器调用 `request/confirm/inputChanged/clear/prepareExecution` 等业务动作，不持有原始报价 setter。缓存预览不能直接成为可执行报价；`confirm` 只接受当前请求身份，原子更新预览与可执行键。提交阶段仍由 `SubmitAttempt` 管理。
- 模式可通过 `measurementRequiredForSubmit` 声明测量是否为提交前置条件；Unified 内盘声明为否，先消费官方税率，测量结果后台更新；已知危险结果仍生效。
- `useTradeProtection` 管理模式保护会话的测量、取消和到期唤醒；`createProtectionSession` 维护只读证据状态。模式策略构造和解释协议请求，公共页面只消费标准保护视图。详情不重复账户模拟；补充转账税只在展开时调用模式探针。
- 公共模板不依赖 EVM SDK；Solana 保留独立流程，Liquidity 只复用基础视图。`SwapAllowanceLifecycleHost` 仅维护授权快照和授权交易跟踪。模式首次加载完成前不构造缺少保护策略的临时预检。
- `ModeTradeButton` 在同链、币对和模式内保留最近已解析的组件来源，报价因金额/滑点刷新而暂空时不卸载模式按钮、不重新加载模块。表单和授权仍读取当前 props；切换真实交易上下文或来源后重新解析。交易按钮不播放反复位移的入场动画。
- 模式模块加载失败必须显示错误与重试入口，并忽略旧来源的迟到结果；自动补试有上限，不能一直禁用“准备交易中”或持续请求。加载恢复不自动提交交易。
- 已确认内盘的币对在连接/切换账户后，必须等待该账户的内盘初始化完成再询价；缺少内盘 intent 不能被解释为普通市场交易，也不能绕过初始化中的交易限制。

## 总税率和自动滑点

- `tax-evidence.ts` 消费原始 bps 和来源；上下文匹配、路线修订与时效由既有证据解析器校验。账户证据优先于基础路线/内盘税率，随后才用第三方。它们不重复相加。
- 自动模式：有效总税率 + 100 bps；否则有效第三方税率 + 100 bps；都不可用则标记自动失败并使用手动值，回退不加缓冲。有效零税得到 100 bps；主动手动模式直接使用手动值。
- UI 总税率不包含市场缓冲，不从最终滑点反推。第三方只标明第三方来源，不能冒充路线或账户实测。
- 真实 EO 模式可提供 `inputCostBps`：相同路线和净输出目标相对基准报价增加的实际输入成本；是否同区块由该模式约定，latest 跨调用可能包含价格变化。有效时优先以该成本加市场缓冲计算自动保护，单独显示“额外输入成本”；不当作买卖税或总税率，不与 EI 输出扣减相加。旧模式继续使用原证据。
- 内盘官方税率按本次买卖方向解析，缺失不能借用主币第三方税率；OpenFour 直接读取官方买卖税 getter，不读取综合费率 estimate。募集/结算侧的方向税取有效第三方报告，既有常用币零税规则继续适用。各段独立扣减按剩余比例合成，而非直接相加。
- 账户快照的 `taxBasis: additional` 表示相对于已扣费报价的额外扣减。只有基准税率完整时才合成总税率并用于自动滑点；基准未知时不能把额外扣减当作完整总税率。普通账户证据仍按原有完整扣减解释，不与基础路线税重复相加。
- 超过 8000 bps 返回原始计算值和阻断状态，不截断、不提高上限、不切换低优先级来源绕过；零到账也是明确阻断。
- `useSwapTaxCache` 在页面会话内按链、账户、接收地址、币对、输入方向、模式与执行部署隔离缓存税率。金额、路线和报价刷新先沿用最近有效百分比，`useTradeProtection` 在模式会话中静默测量并替换；readiness 不等待这轮后台测税。缓存只保存百分比，不保留旧到账数量、授权决策或交易载荷，也不冒充新金额已完成模拟。
- 仍使用当前金额的可执行报价、真实 allowance 和当前模拟请求身份校验提交；已有税率可用于自动滑点，首次无税率缓存沿原有来源优先级与就绪规则。明确零到账/超上限不能被缓存掩盖。构造和发送期间固定已选税率，后台新值留待结束后生效；手动模式只更新税率展示，不改写用户设置。
- `useTaxBreakdownCache` 的总税率和附加税按交易方向隔离；买/卖/转明细按代币地址保存，上下币互换只调整展示位置，不清空或交换买卖含义。两类缓存均隔离链、账户、接收地址、币对、市场和执行部署；金额、报价数量或路线变化不清空展示。展开后的转账税按统一 dynamicTax 周期静默更新，失败保留已知值；旧会话请求不能回写，互换中的有效探针结果仍按代币地址归属。
- Unified 普通交易保留 Exact Input 与 Exact Output 诊断方式；BSC 内盘只接受 Exact Input，使用 `quoteCachedInternalExactInputV7` 在原内盘路线重报价后进行账户只读模拟。RouteFi 账户模拟与 Exact Output 边界见 [RouteFi](routefi/README.md#税币-exact-output-与账户保护)。

## 新模式接入约束

在现有交互范围内实现报价/展示/执行适配器、独立按钮和模式控制器，再加入原有注册配置。公共视图和工具不添加针对新模式名称的判断；协议特有交互超出现有字段时扩展明确的能力契约。

`trade-mode-page.test.tsx` 从真实 SwapPage 接入仅测试存在的 `external:fixture`：原生币与 ERC20 路径覆盖报价、税率/滑点、独立授权、重新点击交易及模拟钱包提交，并检查账户切换后的迟到报价。`trade-mode-boundaries.test.ts` 守护模式依赖方向；`swap-quote-session.test.ts`、`trade-protection-session.test.tsx` 与 `swap-submit-context.test.ts` 守护会话不变量。注册器和运行器的独立测试继续保留。修改公共工具仍需回归所有使用方，测试模式不注册到生产。
