# RouteFi 专家模式与自定义接收地址实施计划

状态：待实施

创建日期：2026-07-22

适用范围：EVM / BSC Mainnet / RouteFi Swap

目标分支：`feat/routefi-expert-recipient`

> 本文件是用户明确要求保留的待执行计划。功能完成后删除本文件，并把最终规则同步到 `project-rules.md`、`project-status.md`、`routefi-onchain-integration.md` 和 `frontend-reuse-guide.md`。

## 1. 目标与验收口径

在不改变交易付款方和授权主体的前提下，为 RouteFi 交易增加专家模式和自定义输出资产接收地址：

1. EVM 设置页加入“专家模式”开关。
2. 专家模式开启且当前交易走 RouteFi 时，在 Swap 卡片的接收资产区域与交易详情之间展示接收地址输入框。
3. 开启时不弹风险确认、不要求二次确认，也不额外展示风险警告；地址格式错误、零地址和当前模式不支持属于普通表单状态，仍需明确提示。
4. 接收地址进入可执行 Quote、readiness 和提交上下文 key。
5. 接收地址变化立即废弃旧 calldata、旧 readiness 和旧提交尝试，但不强制丢弃仍有效的价格/路线展示。
6. 使用 viem `getAddress()` 校验并规范化为 checksum 地址，使用 `isAddressEqual()` 与 `zeroAddress` 拒绝零地址。
7. readiness 预构建、授权后重建、普通发送和 EIP-5792 批量发送必须使用同一接收地址。
8. 现有成交确认反馈、应用内本地历史和远程交易记录页明确展示实际接收地址。
9. 输入资产、授权 owner、交易 `from` 始终来自连接钱包；只有 RouteFi 最终输出资产发送到自定义接收地址。

## 2. 当前实现依据

- `src/ecosystems/evm/domains/routefi/onchain/abi.ts` 的 exact-input、exact-output 方法均已有 `recipient` 参数。
- `src/ecosystems/evm/domains/routefi/onchain/final-quote.ts` 已支持可选 `recipient`，当前上层未传入时回退到连接账户。
- `src/ecosystems/evm/features/swap/page/swap-final-quote-runtime.ts` 是各报价来源构建最终交易的统一入口，当前 RouteFi 分支未透传 `recipient`。
- 当前 `SwapAsyncContext`、`buildSubmitIntentKey()`、readiness key 和 `executablePreviewKey` 未区分接收地址。
- 当前设置通过 `w.userPreferences.v2` 持久化；`swap` 分区可以向后兼容增加可选的 `expertModeEnabled`，不需要仅为一个可选字段升级 schema。
- 共享设置视图同时服务 EVM 与 Solana，因此专家模式必须作为可选配置由 EVM 包装层注入，不能让 Solana 出现无效开关。
- 当前没有独立“成交确认页”，成交反馈由交易通知/Toast 承担；计划将其作为当前产品里的成交确认载体，不新增路由。
- 远程交易记录接口当前记录只有 hash、时间、输入/输出 symbol 与数量，没有 recipient；前端无法仅凭现有响应可靠展示实际接收地址。

## 3. 已确定的产品与技术决策

### 3.1 开关和地址生命周期

- 只持久化 `expertModeEnabled`，自定义地址只保存在当前页面会话中，避免用户下次打开页面时误用旧地址。
- 开启专家模式时，若当前没有用户编辑值，则以连接钱包的 checksum 地址初始化。
- 关闭专家模式后，有效接收地址立即回到连接钱包，并废弃自定义地址对应的可执行上下文；保留会话内原始输入，重新开启时可恢复，刷新页面后不恢复。
- 钱包切换时：若地址仍是系统自动填入的旧钱包地址，则同步为新钱包；若用户已明确输入其他地址，则保留输入，但所有 sender/account 相关上下文仍因钱包变化而失效。
- 自定义地址只影响 RouteFi。native wrap/unwrap 和 internal pool 仍使用连接钱包；当前模式不支持时不展示可编辑接收地址，也绝不静默把已填写地址应用到不支持的交易。

### 3.2 地址状态模型

新增单一解析函数，例如 `parseSwapRecipient(raw): RecipientState`：

```ts
type RecipientState =
  | { status: 'empty'; raw: string }
  | { status: 'invalid'; raw: string; reason: 'invalidAddress' | 'zeroAddress' }
  | { status: 'valid'; raw: string; address: Address };
```

- 输入过程中保留 `raw`，避免每个按键都改写光标。
- 在 blur、粘贴完整地址或提交前用 `getAddress(raw.trim())` 规范化。
- `getAddress()` 返回 checksum 地址；非法长度、非法字符和错误的混合大小写 checksum 均按无效处理，不猜测、不修正用户意图。
- 规范化后用 `isAddressEqual(address, zeroAddress)` 拒绝零地址。
- 允许非零合约地址作为接收方，不额外强制 EOA；合约若拒收原生资产，由最终交易的 gas 预估返回具体合约错误。
- 输入框不自动聚焦，移动端使用适合地址输入的键盘/自动完成属性，并保证完整地址可横向查看或换行查看。

### 3.3 两层 Quote key

为避免“地址变化导致重新链上询价”和“旧 calldata 被复用”这两个相反问题，明确拆成两层 key：

1. `pricingQuoteKey`：维持现有链、币对、方向、有效金额、滑点和费用配置语义，不含 recipient；继续用于价格、路线和可复用 quote cache。
2. `executionQuoteKey`：由 `pricingQuoteKey + normalizedRecipient.toLowerCase()` 组成；用于最终 calldata、`FinalQuote`、`executablePreviewKey`、readiness、提交异步上下文和提交 intent。

地址变化时可保留屏幕上的价格与路线，但必须清空或失效：

- `finalQuote`
- `executablePreviewKey`
- readiness precheck 的 in-flight/ref/ready key
- 当前 submit attempt/session
- 所有携带旧 `executionQuoteKey` 的异步结果

这样满足“接收地址加入 Quote/提交上下文 key”，同时不会污染纯价格缓存或制造无意义的 RouteFi 询价。

### 3.4 提交期间的编辑规则

- `waitingDependencies` 阶段允许编辑；地址变化会取消旧 attempt，用户需用新地址重新提交。
- 从 `buildingTransaction` 开始到钱包请求结束，接收地址输入框、专家模式开关以及其他会改变 effective recipient 的控件全部冻结，避免钱包弹窗已打开后 UI 看起来还能改变本次交易。
- 每个异步边界返回后、gas 预估前、打开钱包请求前，均再次比较捕获的 `executionQuoteKey` 与最新上下文。
- 钱包请求一旦发出，前端无法撤回已展示的钱包确认；此时确认内容以已经编码进 calldata 的接收地址为准。

## 4. 实施步骤

### 阶段 A：偏好、国际化和设置 UI

1. 在 `src/shared/preferences/user-preferences.ts` 的 `swap` 分区增加可选 `expertModeEnabled?: boolean`，默认 `false`。
2. 为 `SwapSettingsDialogView` 增加可选通用 toggle 配置，不写入 EVM 业务判断。
3. 由 `src/ecosystems/evm/components/SwapSettingsDialog.tsx` 传入专家模式配置；Solana 不传，保持现状。
4. 在 `en-US`、`zh-CN`、`zh-TW` 同步增加开关、字段、placeholder、格式错误、零地址、不支持状态和接收地址展示文案。
5. 不增加专家模式风险弹窗、二次确认或红色风险提示。

### 阶段 B：接收地址输入与页面状态

1. 新增 EVM 专用 `SwapRecipientField` 及 `recipient-address.ts`，负责原始值、解析结果、checksum 展示、错误提示和复制/粘贴行为。
2. 在共享 `SwapPanelView` 增加可选 `recipientField?: ComponentChildren` 插槽，位置固定为接收资产输入区之后、交易详情之前。
3. 该插槽不放进随金额折叠的详情动画，专家模式下即使尚未输入金额也能稳定编辑地址。
4. `SwapPage.tsx` 维护：开关、raw 地址、是否由系统初始化、解析结果、effective recipient 和可编辑/冻结状态。
5. CTA 增加独立的 recipient readiness：钱包未连接仍优先显示连接钱包；币对/金额完整后，专家模式地址无效则阻止交易并展示具体表单原因。

### 阶段 C：上下文与失效机制

1. 新增 `buildExecutionQuoteKey(pricingQuoteKey, recipient)`，不要直接改变价格 quote registry 的 cache key。
2. 给 `SwapAsyncContext` 增加规范化 recipient 或直接增加 `executionQuoteKey`；完整交易上下文比较必须包含它。
3. `sameSwapTokenAccountContext()` 继续只服务连接钱包余额读取，不能因 recipient 变化重复读取 sender 余额。
4. `buildSubmitIntentKey()` 增加 normalized recipient。
5. readiness、`buildExpectedSwapSubmitQuoteKey()`、`executablePreviewKey` 和最终交易快照全部改用 `executionQuoteKey`。
6. 地址/专家模式变化的同步 effect 立即清理旧 final quote、readiness 和 submit attempt；异步任务必须用 captured context 丢弃迟到结果。

### 阶段 D：最终交易构建与发送链路

1. 给 `BuildFinalQuoteForSourceInput` 增加 `recipient`，仅在 RouteFi 分支传给 `buildRouteFiOnchainFinalQuote()`。
2. readiness 预构建使用当前 effective recipient，并把结果标记为对应 `executionQuoteKey`。
3. 首次提交构建、已有授权恢复、授权完成后的重建都从同一提交快照读取 recipient，不从可变化的 UI 字符串临时读取。
4. 普通发送保持：连接钱包是 `account/from`，授权 owner 是连接钱包，RouteFi calldata 的 recipient 是快照地址。
5. EIP-5792 批量路径保持 approve + swap 的顺序；approve owner 仍为连接钱包，第二个 swap call 必须是包含相同 recipient 的已验证 calldata。
6. gas 预估仍针对最终 calldata，因此接收方黑名单、合约拒收、native transfer 失败等地址相关确定性错误会进入现有统一合约错误解析，不做泛化 fallback。
7. 地址变化后可复用已经上链的 allowance，因为授权与 recipient 无关；但必须重新构建 swap calldata，禁止复用旧 `FinalQuote`。

### 阶段 E：成交确认、历史与恢复

1. 给 `TxNotification` / `TxNotificationView`、`TradeRecord` / `TradeHistoryRecordView` 增加可选 `recipient`。
2. RouteFi 提交记录保存实际 checksum recipient；审批记录无需伪装成输出接收记录。
3. 现有 TxToast（当前成交确认反馈）和本地交易历史显示“接收地址”，展示完整 checksum 地址并提供复制能力；移动端布局不得造成页面级横向溢出。
4. `PendingRouteFiSubmission` 的 approval/batch 记录增加可选 recipient，解析器兼容旧数据；恢复通知和恢复后的交易记录继续展示同一地址。
5. 远程交易记录 `RemoteTransactionRecord` 增加可选 recipient，前端先兼容后端逐步发布；接口返回时展示完整 checksum 地址，缺失时不编造。
6. 远程接口仍按连接钱包查询，成交量/积分归属仍以付款钱包为准，不因输出 recipient 改变。
7. 交易完成后的余额刷新：始终刷新连接钱包的输入资产；仅当 recipient 等于连接钱包时期待并刷新其输出资产。自定义接收时不把连接钱包输出余额当作到账依据，也不默认额外轮询第三方地址余额。

### 阶段 F：文档、验证与发布

1. 更新长期文档：`project-rules.md`、`project-status.md`、`routefi-onchain-integration.md`、`frontend-reuse-guide.md`。
2. 执行 `pnpm run lint`、目标单测、`pnpm run check:i18n`、`pnpm run build`；最终执行范围按改动风险决定是否升级为 `pnpm run check`。
3. 使用浏览器完成桌面与移动端 UI 验收；用 mock wallet 覆盖普通与 EIP-5792 流程。
4. 真实 BSC 交易只在用户另行授权后执行，不在自动化验证中广播资产交易。
5. 功能完成后删除本计划文件，并将最终事实保留到有效文档。

## 5. 关键失效矩阵

| 变化 | 价格/路线展示 | FinalQuote/calldata | Readiness | Submit attempt | Sender 余额读取 |
| --- | --- | --- | --- | --- | --- |
| recipient 变化 | 保留 | 立即失效并重建 | 立即失效 | 取消旧 session | 不重复读取 |
| 专家模式关闭 | 保留 | 切回钱包 recipient 后失效 | 立即失效 | 取消旧 session | 不重复读取 |
| 钱包账户变化 | 失效/按现有规则重取 | 失效 | 失效 | 取消 | 按新钱包读取 |
| 金额/方向/币对/滑点变化 | 按现有规则失效 | 失效 | 失效 | 取消 | 币对变化时读取 |
| 授权交易确认 | 保留同一报价快照 | 必须用同一 recipient 重建 | 重算 | 同一 session 继续 | 按现有脏标记刷新 |
| 已打开钱包确认弹窗 | UI 冻结 | 不再改变本次 calldata | 不适用 | 等待钱包结果 | 不适用 |

## 6. 测试清单

### 单元测试

- 地址：空值、小写合法地址转 checksum、正确 checksum、错误混合大小写、非法字符、长度错误、零地址。
- 偏好：默认关闭、开关持久化、旧 `w.userPreferences.v2` 数据兼容。
- key：相同价格条件但 recipient 不同，`pricingQuoteKey` 相同、`executionQuoteKey` 与 submit intent 不同。
- 上下文：recipient 变化使完整交易上下文不相等，但不影响 token/account 余额上下文。
- calldata：exact input 和 exact output 解码后 recipient 均等于 normalized recipient。
- 授权：approve owner/交易 sender 始终是连接钱包；授权后重建仍使用提交快照 recipient。
- 批量：EIP-5792 第二个 call 的 calldata 包含同一 recipient。
- pending：新记录保存 recipient，旧记录无 recipient 仍能读取，恢复时不篡改。
- 余额：自定义 recipient 成功后不错误刷新/声明连接钱包的输出余额已到账。

### 组件与集成测试

- EVM 设置显示专家模式；Solana 设置不显示。
- 开启/关闭、钱包切换、RouteFi 与 native/internal 模式切换符合状态规则。
- 输入框不自动聚焦；移动端键盘弹起后输入框仍可见。
- 无效地址和零地址阻止提交；不出现风险确认或二次确认。
- 地址变化立即清空旧可执行快照；旧 async 构建、旧 gas 预估返回后不能继续发送。
- `waitingDependencies` 改地址取消旧 session；钱包确认阶段输入框冻结。
- Toast、本地历史、pending 恢复展示完整 checksum recipient 和复制按钮。
- 远程记录有 recipient 时展示，没有字段时兼容旧接口且不显示虚假地址。

### 人工验收

- 连接钱包作为接收方的专家模式交易与普通模式行为一致。
- 自定义 EOA 接收 exact input、exact output 各一条，付款和授权来自连接钱包，输出到目标地址。
- 自定义合约地址如拒收，确认 gas 预估展示具体合约错误。
- 普通发送与 EIP-5792 批量发送在钱包确认数据中使用同一 recipient。
- 成交反馈、应用内历史、远程记录（后端支持后）三处地址一致。

## 7. 计划复核：隐患与处置

| 级别 | 隐患 | 处置/结论 |
| --- | --- | --- |
| 高 | 直接把 recipient 加进现有 quote key 会造成价格缓存碎片和多余链上询价；不加又会复用旧 calldata | 拆分 `pricingQuoteKey` 与 `executionQuoteKey`，只让可执行层包含 recipient |
| 高 | 地址变化与异步 readiness、授权、gas 预估存在竞态，迟到结果可能发送旧 calldata | intent/session + captured execution context 双重校验；地址变化同步清理；钱包请求前最后校验 |
| 高 | 钱包确认弹窗打开后，UI 地址变化无法撤回钱包请求 | 从 `buildingTransaction` 起冻结所有 recipient 变更入口；确认弹窗数据以已编码 calldata 为准 |
| 高 | 远程交易记录接口无 recipient，前端无法可靠恢复实际地址 | 后端增加可选 recipient 是发布依赖；前端兼容缺失字段，禁止猜测或按 hash 做 N+1 链上解码 |
| 中 | approval 与 swap 生命周期不同，错误地复用整份 FinalQuote 会带回旧 recipient | allowance 可复用；swap calldata 和 readiness 必须按当前提交快照重建 |
| 中 | EIP-5792 批量路径可能绕过普通路径的 recipient 校验 | 两条路径共用同一 normalized snapshot 和最终构建函数；测试解码 batch 第二个 call |
| 中 | 把自定义地址持久化会导致刷新后误收款 | 只持久化开关，地址保持会话级；默认回填当前钱包 |
| 中 | native/internal 不支持 recipient，却可能让用户以为已应用 | 明确限定 RouteFi；不支持模式不展示输入，也不静默应用；模式变化废弃旧执行上下文 |
| 中 | 自定义接收后仍刷新连接钱包输出余额，会形成“未到账”假象 | 输出余额刷新以 recipient 是否等于钱包为条件，不默认读取第三方余额 |
| 中 | 合约接收方可能因 payable、黑名单或代币限制在执行时回退 | 不禁止合约地址；最终 calldata gas 预估作为真实可执行性判断，并使用统一合约错误国际化 |
| 低 | 完整地址在 Toast/移动端历史中破坏布局 | 地址组件支持复制与容器内换行/滚动，禁止页面级横向溢出 |
| 低 | pending/local history 新字段破坏旧 localStorage 数据 | recipient 采用可选字段，解析器向后兼容，不迁移/删除旧记录 |
| 低 | 用户把自定义地址误认为付款账户 | UI 字段命名固定为“接收地址”；授权、sender、积分/记录查询始终沿用连接钱包 |

复核结论：前端与 RouteFi 合约链路本身具备实施条件。唯一外部依赖是远程交易记录接口增加 `recipient`；这不阻塞交易与本地确认功能开发，但会阻塞“远程交易记录明确展示实际接收地址”的完整验收。实施时应先确认后端字段名、checksum/小写格式和历史数据回填策略。

## 8. 完成定义

- 上述 9 项需求全部有自动化或人工验收证据。
- 任意地址变化都无法导致旧 calldata 被提交。
- 普通、授权后重建、pending 恢复和 EIP-5792 使用同一接收地址来源。
- 页面不展示笼统或错误的接收地址状态，所有新增文案完成三语国际化。
- 后端提供 recipient 后，远程记录页完成显示；若后端尚未交付，功能不得宣称全部完成。
- 代码、测试与当前有效文档一致，计划文件按文档治理规则删除。
