# EVM 交易模式与公共 UI 契约

代码入口为 [modes](../../src/ecosystems/evm/features/swap/modes/) 与 [domains/trading](../../src/ecosystems/evm/domains/trading/)。引擎归属仍以链 Profile 和原有报价注册器为准，不因共用 UI 自动切换引擎。

## 注册与执行

- `QuoteSource` 提供报价和 `execution.buildFinalQuote`；原始报价由引擎内部校验和解释。公共金额、Token、PreviewQuote、FinalQuote 类型位于 `domains/trading/types.ts`，不依赖 RouteFi。
- `TradePresentation` 提供普通/内盘/wrap 分类、执行类别、计划修订、明确的 approvalSpender、可选模拟能力与展开时的转账税探针。UI 不从协议 raw 解析 spender、执行器或税率。
- `features/swap/modes/default-quote-source-registry.ts` 是应用装配入口，扩展原有注册器；`registerTradeMode` 注册独立按钮、准备、预热和提交控制器。领域注册器不反向依赖 UI。新来源可使用 `external:*` 身份。
- 按钮复用 `SwapSubmitAction` 的钱包、网络、币对、金额、余额和禁用状态。模式入口组合自己的准备与提交逻辑，并复用 `runOnchainSubmitRuntime`、allowance snapshot、Gas 预检和交易跟踪。按钮不另起报价或账户模拟。
- 已有 `SubmitAttempt` 在点击时建立；`swap-submit-context.ts` 固定主动输入、链、账户、币对、接收地址和已知来源。异步后重新校验；正常报价刷新及被动金额更新不改变交易意图。
- 独立授权完成后复读额度、刷新报价，等待下一次交易点击；授权不足时不等待需要足额 allowance 的账户模拟。批量授权交易继续按钱包与模式能力执行。

## 公共展示与状态

- `SwapTradeDetailsView` 负责价格、滑点、限制金额、路线及内盘进度等固定布局；`SwapTaxDetailsView` 负责总税率、来源及展开明细，只接收展示数据和动作。
- EVM `QuoteDetails` 将标准报价、内盘详情与同一会话的 `tradeState` 投影到公共视图。普通交易显示总税率；内盘保留各方向税费和内盘详情；wrap 不伪造测税信息。
- `use-swap-quote-state` 持有页面会话状态，既有模式 host/控制器负责取得证据；`useTradeSimulation` 共用只读任务和迟到结果隔离，`useTradeSimulationExpiry` 共用到期唤醒。详情不重复账户模拟；补充转账税只在展开时调用模式探针。
- 公共模板不依赖 EVM SDK；Solana 保留独立流程，Liquidity 只复用基础视图。页面仍是各模式 host 的装配处，协议前提和返回值语义仍由各引擎实现。
- `ModeTradeButton` 在同链、币对和模式内保留最近已解析的组件来源，报价因金额/滑点刷新而暂空时不卸载模式按钮、不重新加载模块。表单和授权仍读取当前 props；切换真实交易上下文或来源后重新解析。交易按钮不播放反复位移的入场动画。

## 总税率和自动滑点

- `tax-evidence.ts` 消费原始 bps 和来源；上下文匹配、路线修订与时效由既有证据解析器校验。账户证据优先于基础路线/内盘税率，随后才用第三方。它们不重复相加。
- 自动模式：有效总税率 + 100 bps；否则有效第三方税率 + 100 bps；都不可用则标记自动失败并使用手动值，回退不加缓冲。有效零税得到 100 bps；主动手动模式直接使用手动值。
- UI 总税率不包含市场缓冲，不从最终滑点反推。第三方只标明第三方来源，不能冒充路线或账户实测。
- 超过 8000 bps 返回原始计算值和阻断状态，不截断、不提高上限、不切换低优先级来源绕过；零到账也是明确阻断。
- `useSwapTaxCache` 在页面会话内按链、账户、接收地址、币对、输入方向、模式与执行部署隔离缓存税率。金额、路线和报价刷新先沿用最近有效百分比，`useTradeSimulation` 在模式 host 中静默测量并替换；readiness 不等待这轮后台测税。缓存只保存百分比，不保留旧到账数量、授权决策或交易载荷，也不冒充新金额已完成模拟。
- 仍使用当前金额的可执行报价、真实 allowance 和当前模拟请求身份校验提交；已有税率可用于自动滑点，首次无税率缓存沿原有来源优先级与就绪规则。明确零到账/超上限不能被缓存掩盖。构造和发送期间固定已选税率，后台新值留待结束后生效；手动模式只更新税率展示，不改写用户设置。
- Unified 普通交易的账户模拟保留现有 Exact Input 与 Exact Output 诊断方式；BSC 内盘不强行套普通账户模拟。RouteFi 账户模拟与 Exact Output 边界见 [RouteFi](routefi/README.md#税币-exact-output-与账户保护)。

## 新模式接入约束

在现有交互范围内实现报价/展示/执行适配器、独立按钮和模式控制器，再加入原有注册配置。公共视图和工具不添加针对新模式名称的判断；协议特有交互超出现有字段时扩展明确的能力契约。

`trade-mode-registration.test.tsx`、`swap-submit-runtime.test.ts` 使用仅测试存在的 `external:fixture` 验证注册、标准 UI、公共表单判断、最终构造及模拟钱包边界；`swap-submit-context.test.ts`、`use-trade-simulation.test.tsx` 验证上下文隔离。修改公共工具仍需回归所有使用方，测试模式不注册到生产。
