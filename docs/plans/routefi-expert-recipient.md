# RouteFi 专家模式与自定义接收地址实施计划

状态：待实施（风险修订完成）

创建日期：2026-07-22

最近修订：2026-07-22（纳入风险处置、余额刷新边界与发布门禁）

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

- 偏好层只持久化 `expertModeEnabled`；尚未提交的自定义输入只保存在当前页面会话中，避免用户下次打开页面时误用旧地址。交易已提交后，为满足确认和历史展示要求，可以把本次实际 recipient 写入对应 TradeRecord/Pending 记录，但不得回填成下一笔交易的默认输入。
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
- 即使 UI 已冻结，钱包扩展仍可能从外部切换账户或网络；发送前必须重新读取并校验 wallet account、chainId 和 `executionQuoteKey`，不能只依赖 disabled 状态。

### 3.5 单一执行上下文与提交快照

避免各流程分别从 UI state 读取 recipient，新增明确的单一事实源：

```ts
interface RouteFiExecutionContext {
  pricingQuoteKey: string;
  executionQuoteKey: string;
  chainId: number;
  account: Address;
  recipient: Address;
}
```

- readiness 使用当前有效的 `RouteFiExecutionContext`；只有 key 完全一致的预构建结果才能标记 ready。
- 用户点击提交且表单校验通过后，复制出不可变的 submission snapshot；首次构建、授权后重建、普通发送、batch、通知、历史和交易后刷新只能读取该快照。
- key 内使用小写 recipient 保证稳定比较，calldata、UI 和持久化展示使用 `getAddress()` 返回的 checksum recipient。
- 不允许在异步回调中通过 `recipientRaw`、最新组件 state 或当前钱包地址“重新推断”本次接收地址。
- 已经广播或已经交给钱包确认的交易不因后续 UI 变化改写；后续提交必须创建新 snapshot。

## 4. 实施步骤

### 阶段 0：先固定边界和测试夹具

1. 先落地 `RouteFiExecutionContext`、两层 key 和 recipient parser 的纯函数测试，再改 UI 和发送链路。
2. 为 exact input、exact output、普通授权后重建和 EIP-5792 准备固定 quote/final calldata 夹具，测试直接解码 recipient。
3. 固定远程接口扩展契约：`/swap/getAddressSwapData` 每条 row 增加可选 `recipient`，语义是最终输出资产接收地址，而不是查询地址或付款地址。
4. 后端字段允许历史数据缺失；新数据必须是合法、非零 EVM 地址。后端可返回小写或 checksum，前端统一用 `getAddress()` 规范化。
5. 前端对缺失或格式异常的可选 recipient 仅忽略该字段，不让一条旧/脏记录导致整页交易记录失败；同时禁止回退成连接钱包地址。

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
2. 给 `SwapAsyncContext` 增加 `executionQuoteKey`，由 `RouteFiExecutionContext` 统一生成；避免同时保存 recipient 和 key 后出现双重状态。
3. `sameSwapTokenAccountContext()` 继续只服务连接钱包余额读取，不能因 recipient 变化重复读取 sender 余额。
4. `buildSubmitIntentKey()` 增加 normalized recipient。
5. readiness、`buildExpectedSwapSubmitQuoteKey()`、`executablePreviewKey` 和最终交易快照全部改用 `executionQuoteKey`。
6. 地址/专家模式变化的同步 effect 立即清理旧 final quote、readiness 和 submit attempt；异步任务必须用 captured context 丢弃迟到结果。
7. chain/account 从钱包扩展外部变化时执行同等级失效；即使控件冻结也不能继续提交旧 snapshot。

### 阶段 D：最终交易构建与发送链路

1. 给 `BuildFinalQuoteForSourceInput` 增加 `recipient`，仅在 RouteFi 分支传给 `buildRouteFiOnchainFinalQuote()`。
2. readiness 预构建使用当前 effective recipient，并把结果标记为对应 `executionQuoteKey`。
3. 首次提交构建、已有授权恢复、授权完成后的重建都从同一 submission snapshot 读取 recipient，不从可变化的 UI 字符串临时读取。
4. 普通发送保持：连接钱包是 `account/from`，授权 owner 是连接钱包，RouteFi calldata 的 recipient 是快照地址。
5. EIP-5792 批量路径保持 approve + swap 的顺序；approve owner 仍为连接钱包，第二个 swap call 必须是包含相同 recipient 的已验证 calldata。
6. gas 预估仍针对最终 calldata，因此接收方黑名单、合约拒收、native transfer 失败等地址相关确定性错误会进入现有统一合约错误解析，不做泛化 fallback。
7. 地址变化后可复用已经上链的 allowance，因为授权与 recipient 无关；但必须重新构建 swap calldata，禁止复用旧 `FinalQuote`。
8. 页面重载后的 pending approval 只恢复审批状态、通知和 allowance，不自动发送后续 swap；用户重新提交时按当前表单创建新 snapshot，避免历史 recipient 在无确认情况下继续交易。

### 阶段 E：成交确认、历史与恢复

1. 给 `TxNotification` / `TxNotificationView`、`TradeRecord` / `TradeHistoryRecordView` 增加可选 `recipient`。
2. RouteFi 提交记录保存实际 checksum recipient；审批记录无需伪装成输出接收记录。
3. 现有 TxToast（当前成交确认反馈）和本地交易历史显示“接收地址”，展示完整 checksum 地址并提供复制能力；移动端布局不得造成页面级横向溢出。
4. `PendingRouteFiSubmission` 的 approval context 增加可选 recipient 与 execution key，仅用于校验原提交意图；approval 的通知和 TradeRecord 不展示“接收地址”，因为授权本身没有输出接收方。batch pending 与实际 swap TradeRecord 保存并展示 recipient，解析器兼容旧数据；approval 恢复不得自动续发 swap。
5. 远程交易记录 `RemoteTransactionRecord` 增加可选 recipient，前端先兼容后端逐步发布；接口返回时展示完整 checksum 地址，缺失或异常时不编造。
6. 当前远程记录会按相同完整时间戳合并；`TransactionRecordRowView` 必须保存该分组内去重后的 `recipients: Address[]`，逐个完整展示，不能只取第一条地址，也不能为了 recipient 擅自破坏既有分组规则。
7. 远程接口仍按连接钱包查询，成交量/积分归属仍以付款钱包为准，不因输出 recipient 改变。
8. `PostTxRefreshSnapshot`、`triggerPostTxRefresh()` 和 pending batch 恢复链路携带 submission recipient。交易完成后始终刷新连接钱包的输入资产；仅当 recipient 等于连接钱包时读取并更新其输出余额。
9. 同时修正即时 `onForceBalanceRefresh` 与延迟 aggregate refresh 两条余额路径：自定义 recipient 时都不得请求连接钱包的 tokenOut 余额；tokenOut 价格刷新仍保留，不能因跳过余额而停止行情更新。
10. 默认不额外轮询第三方 recipient 的余额，避免增加 RPC 请求和把第三方余额误写进当前连接钱包的余额 UI。

### 阶段 F：文档、验证与发布

1. 更新长期文档：`project-rules.md`、`project-status.md`、`routefi-onchain-integration.md`、`frontend-reuse-guide.md`。
2. 执行 `pnpm run lint`、目标单测、`pnpm run check:i18n`、`pnpm run build`；最终执行范围按改动风险决定是否升级为 `pnpm run check`。
3. 使用浏览器完成桌面与移动端 UI 验收；用 mock wallet 覆盖普通与 EIP-5792 流程。
4. 真实 BSC 交易只在用户另行授权后执行，不在自动化验证中广播资产交易。
5. 功能完成后删除本计划文件，并将最终事实保留到有效文档。

### 发布门禁

1. 两层 key、parser 和 calldata 解码测试通过后，才允许接入 UI。
2. 普通发送、授权后重建、pending 恢复和 EIP-5792 的 recipient 一致性测试全部通过后，才允许进入浏览器验收。
3. 外部账户/网络切换、地址竞态和余额刷新测试通过后，才允许部署前端。
4. 远程接口没有交付 recipient 时，可以发布交易和本地确认能力，但必须标记为“远程记录展示未完成”，不得关闭本计划或宣称全部验收通过。

## 5. 关键失效矩阵

| 变化 | 价格/路线展示 | FinalQuote/calldata | Readiness | Submit attempt | Sender 余额读取 |
| --- | --- | --- | --- | --- | --- |
| recipient 变化 | 保留 | 立即失效并重建 | 立即失效 | 取消旧 session | 不重复读取 |
| 专家模式关闭 | 保留 | 切回钱包 recipient 后失效 | 立即失效 | 取消旧 session | 不重复读取 |
| 钱包账户变化 | 失效/按现有规则重取 | 失效 | 失效 | 取消 | 按新钱包读取 |
| 金额/方向/币对/滑点变化 | 按现有规则失效 | 失效 | 失效 | 取消 | 币对变化时读取 |
| 授权交易确认 | 保留同一报价快照 | 必须用同一 recipient 重建 | 重算 | 同一 session 继续 | 按现有脏标记刷新 |
| 已打开钱包确认弹窗 | UI 冻结 | 不再改变本次 calldata | 不适用 | 等待钱包结果 | 不适用 |
| 钱包扩展外部切换账户/网络 | 失效 | 失效；发送前强制拦截 | 失效 | 取消；已发出钱包请求无法撤回 | 按新上下文读取 |

## 6. 测试清单

### 单元测试

- 地址：空值、小写合法地址转 checksum、正确 checksum、错误混合大小写、非法字符、长度错误、零地址。
- 偏好：默认关闭、开关持久化、旧 `w.userPreferences.v2` 数据兼容。
- key：相同价格条件但 recipient 不同，`pricingQuoteKey` 相同、`executionQuoteKey` 与 submit intent 不同。
- 上下文：recipient 变化使完整交易上下文不相等，但不影响 token/account 余额上下文。
- calldata：exact input 和 exact output 解码后 recipient 均等于 normalized recipient。
- 授权：approve owner/交易 sender 始终是连接钱包；授权后重建仍使用提交快照 recipient。
- 批量：EIP-5792 第二个 call 的 calldata 包含同一 recipient。
- pending：approval context 可保存 recipient 但不作为已成交接收方展示；batch/swap 记录展示 recipient；旧记录无 recipient 仍能读取。
- pending approval：页面重载后只恢复审批状态和 allowance，不自动提交 swap。
- 余额：自定义 recipient 成功后，即时和延迟刷新都不读取/声明连接钱包的输出余额已到账，但继续刷新 tokenOut 价格。
- 远程分组：同时间戳多条记录保留全部去重 recipient；缺失/异常 recipient 不导致整页解析失败。

### 组件与集成测试

- EVM 设置显示专家模式；Solana 设置不显示。
- 开启/关闭、钱包切换、RouteFi 与 native/internal 模式切换符合状态规则。
- 输入框不自动聚焦；移动端键盘弹起后输入框仍可见。
- 无效地址和零地址阻止提交；不出现风险确认或二次确认。
- 地址变化立即清空旧可执行快照；旧 async 构建、旧 gas 预估返回后不能继续发送。
- `waitingDependencies` 改地址取消旧 session；钱包确认阶段输入框冻结。
- 构建期间从钱包扩展切换账户或网络会中止提交，不依赖 UI 控件冻结。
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
| 高 | 控件冻结不能阻止钱包扩展从外部切换账户或网络 | 钱包请求前重读 account/chainId 并比较 execution context；不把 disabled 当安全边界 |
| 高 | 远程交易记录接口无 recipient，前端无法可靠恢复实际地址 | 后端增加可选 recipient 是发布依赖；前端兼容缺失字段，禁止猜测或按 hash 做 N+1 链上解码 |
| 中 | approval 与 swap 生命周期不同，错误地复用整份 FinalQuote 会带回旧 recipient | allowance 可复用；swap calldata 和 readiness 必须按当前提交快照重建 |
| 中 | EIP-5792 批量路径可能绕过普通路径的 recipient 校验 | 两条路径共用同一 normalized snapshot 和最终构建函数；测试解码 batch 第二个 call |
| 中 | 把自定义地址持久化会导致刷新后误收款 | 只持久化开关，地址保持会话级；默认回填当前钱包 |
| 中 | 为历史展示持久化 recipient 与“不持久化输入”语义混淆，可能把旧成交地址回填到新交易 | 未提交输入保持会话级；已提交 recipient 只存在交易/恢复记录，严禁作为下一笔表单默认值 |
| 中 | native/internal 不支持 recipient，却可能让用户以为已应用 | 明确限定 RouteFi；不支持模式不展示输入，也不静默应用；模式变化废弃旧执行上下文 |
| 中 | 自定义接收后仍刷新连接钱包输出余额，会形成“未到账”假象 | 输出余额刷新以 recipient 是否等于钱包为条件，不默认读取第三方余额 |
| 中 | 当前即时刷新和延迟 aggregate refresh 是两条链路，只改一处仍会错误读取 tokenOut | recipient 进入 PostTxRefreshSnapshot，两条刷新路径共同按快照裁剪余额 token；价格刷新保持独立 |
| 中 | 合约接收方可能因 payable、黑名单或代币限制在执行时回退 | 不禁止合约地址；最终 calldata gas 预估作为真实可执行性判断，并使用统一合约错误国际化 |
| 中 | 远程记录按时间戳合并，多笔交易可能有多个 recipient | 行模型保存去重地址数组并全部展示，不取第一条、不改变既有时间戳分组 |
| 低 | 完整地址在 Toast/移动端历史中破坏布局 | 地址组件支持复制与容器内换行/滚动，禁止页面级横向溢出 |
| 低 | pending/local history 新字段破坏旧 localStorage 数据 | recipient 采用可选字段，解析器向后兼容，不迁移/删除旧记录 |
| 低 | approval 记录展示 recipient 会让用户误以为输出资产已发送 | approval context 可携带意图地址用于校验，但审批通知/历史不展示成交接收地址；仅 swap/batch 展示 |
| 低 | 用户把自定义地址误认为付款账户 | UI 字段命名固定为“接收地址”；授权、sender、积分/记录查询始终沿用连接钱包 |

复核结论：前端与 RouteFi 合约链路本身具备实施条件。高风险项已转化为单一 execution context、不可变 submission snapshot、外部钱包状态复核、两条余额刷新链路约束和发布门禁。唯一外部依赖是远程交易记录接口增加 `recipient`；这不阻塞交易与本地确认功能开发，但会阻塞“远程交易记录明确展示实际接收地址”的完整验收。接口约定为可选 `recipient`，后端仍需确认上线时间和历史数据回填策略。

## 8. 完成定义

- 上述 9 项需求全部有自动化或人工验收证据。
- 任意地址变化都无法导致旧 calldata 被提交。
- 普通、授权后重建、pending 恢复和 EIP-5792 使用同一接收地址来源。
- 即时、延迟和 pending batch 恢复后的余额刷新均遵守 recipient 语义。
- 页面不展示笼统或错误的接收地址状态，所有新增文案完成三语国际化。
- 后端提供 recipient 后，远程记录页完成显示；若后端尚未交付，功能不得宣称全部完成。
- 代码、测试与当前有效文档一致，计划文件按文档治理规则删除。
