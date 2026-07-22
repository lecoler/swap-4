# RouteFi 专家模式与自定义接收地址实施计划

状态：待实施（最终风险修订完成）

创建日期：2026-07-22

最近修订：2026-07-22（明确价格询价与可执行 Quote 边界，补齐可执行报价指纹、Route 会话续接、动态运行时边界、原子地址状态、可序列化恢复快照和强制验证门禁）

适用范围：EVM / BSC Mainnet / RouteFi Swap

目标分支：`feat/routefi-expert-recipient`

> 本文件是用户明确要求保留的待执行计划。功能完成后删除本文件，并把最终规则同步到 `project-rules.md`、`project-status.md`、`routefi-onchain-integration.md` 和 `frontend-reuse-guide.md`。

## 1. 目标与验收口径

在不改变交易付款方和授权主体的前提下，为 RouteFi 交易增加专家模式和自定义输出资产接收地址：

1. EVM 设置页加入“专家模式”开关。
2. 专家模式开启且当前交易走 RouteFi 时，在 Swap 卡片的接收资产区域与交易详情之间展示接收地址输入框。
3. 开启时不弹风险确认、不要求二次确认，也不额外展示风险警告；地址格式错误、零地址和当前模式不支持属于普通表单状态，仍需明确提示。
4. 接收地址不进入价格/路线询价请求或价格缓存 key，只进入最终可执行 Quote、calldata、readiness 和提交上下文 key。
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
- 当前 `SwapPage-*.js` 已接近 `20KB + 640B gzip` 硬门禁，且其静态 import 图禁止出现 `evm-viem`；recipient 校验和视图必须作为 EVM 异步 feature 接入，不能静态回流到 Swap 核心入口。
- 远程交易记录页由 EVM 与 Solana 共用；shared 类型和视图必须保持链无关，EVM checksum 校验不能进入 `src/shared/**`。

## 3. 已确定的产品与技术决策

### 3.1 开关和地址生命周期

- 偏好层只持久化 `expertModeEnabled`；尚未提交的自定义输入只保存在当前页面会话中，避免用户下次打开页面时误用旧地址。交易已提交后，为满足确认和历史展示要求，可以把本次实际 recipient 写入对应 TradeRecord/Pending 记录，但不得回填成下一笔交易的默认输入。
- 开启专家模式时，若当前没有用户编辑值，则以连接钱包的 checksum 地址初始化。
- 关闭专家模式后，有效接收地址立即回到连接钱包，并废弃自定义地址对应的可执行上下文；保留会话内原始输入，重新开启时可恢复，刷新页面后不恢复。
- 钱包切换时：若地址仍是系统自动填入的旧钱包地址，则同步为新钱包；若用户已明确输入其他地址，则保留输入，但所有 sender/account 相关上下文仍因钱包变化而失效。
- 自定义地址只影响 RouteFi。用 `recipientSupportState: 'resolving' | 'supported' | 'unsupported'` 统一判断支持状态：RouteFi 且非 native wrap/unwrap 时为 supported，internal pool 和 native wrap/unwrap 为 unsupported，模式尚未稳定时为 resolving。
- unsupported 时不展示可编辑输入框，但在原接收地址区域显示中性说明“当前交易模式不支持自定义接收地址，将由连接钱包接收”；这不是风险警告。resolving 时禁止生成 executable snapshot，避免输入框闪现后又静默切回钱包地址。

### 3.2 地址状态模型

页面只保留一个原子的 recipient 状态，不允许 `raw`、解析结果和 effective recipient 分散在多个独立 state/ref 中：

```ts
type RecipientState =
  | {
      raw: string;
      status: 'empty' | 'validating' | 'invalidAddress' | 'zeroAddress' | 'moduleError';
      origin: 'system' | 'user';
      inputRevision: number;
    }
  | {
      raw: string;
      address: Address;
      status: 'valid';
      origin: 'system' | 'user';
      inputRevision: number;
    };
```

- `SwapPage` 的 state 与 `latestRecipientStateRef` 必须由同一个原子更新入口同步推进；输入 feature 只提交完整的下一状态，不另存一份权威 raw/normalized 值。
- 输入过程中保留 `raw`，避免每个按键都改写光标；每次用户编辑先递增 `inputRevision`，任何异步模块加载或校验结果只有 revision 仍匹配时才能写回。
- 在 blur、粘贴完整地址或提交前用 `getAddress(raw.trim())` 规范化；创建 submit intent snapshot 前必须对最新 raw 再校验一次，并确认解析结果的 `inputRevision` 等于最新输入 revision。
- `getAddress()` 返回 checksum 地址；非法长度、非法字符和错误的混合大小写 checksum 均按无效处理，不猜测、不修正用户意图。
- 规范化后用 `isAddressEqual(address, zeroAddress)` 拒绝零地址。
- 允许非零合约地址作为接收方，不额外强制 EOA；合约若拒收原生资产，由最终交易的 gas 预估返回具体合约错误。
- 输入框不自动聚焦，设置合理的最大原始输入长度并关闭 autocomplete、autocorrect、autocapitalize 和 spellcheck；移动端使用文本键盘，并保证完整地址可横向查看或换行查看。
- recipient feature 或 viem 校验模块加载失败时进入 `moduleError` 并阻止专家模式交易，只提供国际化重试提示，禁止静默回退为连接钱包地址。

### 3.3 价格询价、可执行 Quote 与执行 key

“价格询价”和“可执行 Quote”必须明确区分。recipient 不影响 QuoteEngine 的价格/路线请求；它只影响最终编码的 calldata、Gas 预估和提交结果。为避免“地址变化导致重新链上询价”“同 Route 返回新金额边界但 key 不变”和“旧 calldata 被复用”，明确拆成三层身份：

1. `pricingQuoteKey`：维持现有链、币对、方向、有效金额、滑点和费用配置语义，不含 recipient；继续用于价格、路线和可复用 quote cache。
2. `quoteSnapshotKey`：由 `pricingQuoteKey + sourceId + RouteFiContracts identity + executableQuoteFingerprint` 组成；`RouteFiContracts identity` 至少覆盖 QuoteEngine、SwapExecutor/ApprovalSpender 和 ABI/config revision。`executableQuoteFingerprint` 对最终构建函数实际消费的 `raw.params`、完整 Route、quote side、amountIn/amountOut、amountOutMin/maxAmountIn、fee 结果和相关 config 进行 BigInt 十进制规范化后生成，`routeHash` 只是其中一项，不能单独代表可执行报价。
3. `executionQuoteKey`：由 `quoteSnapshotKey + normalizedRecipient.toLowerCase()` 组成；用于最终 calldata、`FinalQuote`、`executablePreviewKey`、执行 readiness 和提交异步上下文。

`buildExpectedSwapSubmitQuoteKey()` 继续只派生期望 pricing key；新增纯函数 `buildExecutableQuoteFingerprint()`、`buildQuoteSnapshotKey()` 和 `buildExpectedExecutionQuoteKey()`。不得用 execution key 替换价格缓存 key，也不得因为 recipient 变化调用 QuoteEngine。

相同 polling 请求返回完全相同 fingerprint 时复用现有 snapshot，不制造 readiness 抖动；fingerprint 变化时递增 `quoteSnapshotRevision`。`executionBuildRevision` 仍独立负责相同 execution key 下的重复异步构建，二者不可混用：前者表示可执行报价内容变化，后者表示构建任务新旧。

地址变化时可保留屏幕上的价格与路线，但必须清空或失效：

- `finalQuote`
- `executablePreviewKey`
- readiness precheck 的 in-flight/ref/ready key
- 当前 submit attempt/session
- 所有携带旧 `executionQuoteKey`、旧 quote snapshot revision 或旧 execution build revision 的异步结果

这样满足“接收地址加入可执行 Quote/提交上下文 key”，同时明确 recipient 与价格询价无关，不会污染价格缓存、漏掉同 Route 下的金额边界变化或制造无意义的 RouteFi RPC。

### 3.4 提交期间的编辑规则

- `waitingDependencies` 阶段允许编辑；地址变化会取消旧 attempt，用户需用新地址重新提交。
- 后台 Quote/Route 自动刷新不是用户意图变化：在 `waitingDependencies`、`approveReady`、`approvalPending`、`swapReady` 阶段若 fingerprint/Route 更新，只废弃旧 FinalQuote/readiness，保留同一个 `SubmitAttempt` 并继续等待新执行快照，不能要求用户再次点击。
- 从 `buildingTransaction` 开始到钱包请求结束，接收地址输入框、专家模式开关以及其他会改变 effective recipient 的控件全部冻结，避免钱包弹窗已打开后 UI 看起来还能改变本次交易。
- 每个异步边界返回后、gas 预估前、打开钱包请求前，均再次比较捕获的 `executionQuoteKey` 与最新上下文。
- 钱包请求一旦发出，前端无法撤回已展示的钱包确认；此时确认内容以已经编码进 calldata 的接收地址为准。
- 即使 UI 已冻结，钱包扩展仍可能从外部切换账户或网络；发送前必须重新读取并校验 wallet account、chainId 和 `executionQuoteKey`，不能只依赖 disabled 状态。

### 3.5 分层异步上下文、执行 generation 与提交快照

当前报价请求、readiness 和余额读取复用了 `SwapAsyncContext` 的不同比较方式。recipient 不能直接加入这一共享上下文，否则地址变化会丢弃仍有效的价格报价结果。改为三个明确层次：

```ts
interface SwapPricingAsyncContext {
  pricingQuoteKey: string;
  chainId: number;
  tokenInAddress: string;
  tokenOutAddress: string;
  account: string;
}

interface RouteFiExecutionContext {
  pricingQuoteKey: string;
  quoteSnapshotKey: string;
  quoteSnapshotRevision: number;
  executionQuoteKey: string;
  routeFiContractsIdentity: string;
  chainId: number;
  account: Address;
  recipient: Address;
}

interface ExecutionBuildToken {
  key: string;
  revision: number;
}

interface RouteFiSubmitIntentSnapshot {
  intentKey: string;
  chainId: number;
  account: Address;
  recipient: Address;
  tokenInAddress: Address;
  tokenOutAddress: Address;
  quoteSide: QuoteSide;
  activeAmount: string;
  slippageBps: number;
  feeMode: FeeMode;
  feeConfigVersion?: string;
}

interface RouteFiExecutionSubmissionSnapshot {
  intent: RouteFiSubmitIntentSnapshot;
  execution: RouteFiExecutionContext;
  tokenIn: Token;
  tokenOut: Token;
  quoteResult: QuoteResult;
}
```

- Quote 请求、Route 发现与价格写回只比较 `SwapPricingAsyncContext`；recipient 变化不得丢弃或重发纯价格请求。
- FinalQuote/readiness/提交只比较 `RouteFiExecutionContext`。余额继续使用 chain/token/account 上下文，不包含 recipient。
- quote snapshot identity（fingerprint 或 RouteFiContracts identity）变化时递增 `quoteSnapshotRevision`；地址、链、账户或执行来源变化，以及同 key 新构建开始时递增 `executionBuildRevision`。readiness 只有同时匹配 execution key、quote snapshot revision 和 build revision 才能标记 ready。
- 用户点击且表单校验通过后先创建不可变的 `RouteFiSubmitIntentSnapshot`，固定 sender、recipient、用户主动金额、币对、方向、滑点和费用设置，但不冻结尚会后台刷新的 QuoteResult/Route。非构建阶段的 SubmitAttempt 始终携带该 intent。
- 真正进入 `buildingTransaction` 或 batch 构建、认领最新匹配的 executable snapshot 时，再创建不可变的 `RouteFiExecutionSubmissionSnapshot`。普通发送/batch/通知/历史/交易后刷新只读取实际广播使用的 execution snapshot。
- approval 确认期间报价继续刷新；确认后由同一 SubmitAttempt 和同一 intent recipient 认领最新匹配报价，创建新的 execution snapshot 重建 swap，不修改或复用授权前的旧 FinalQuote。
- key 内使用小写 recipient 保证稳定比较，calldata、UI 和持久化展示使用 `getAddress()` 返回的 checksum recipient。
- 不允许在异步回调中通过 `recipientRaw`、最新组件 state 或当前钱包地址“重新推断”本次接收地址。
- 已经广播或已经交给钱包确认的交易不因后续 UI 变化改写；后续提交必须创建新 snapshot。
- `RouteFiExecutionSubmissionSnapshot` 是仅存在内存的运行时对象，可以引用 `QuoteResult`/Token；禁止直接写入 localStorage。持久化 pending 数据必须使用单独的 JSON-safe DTO，不能包含 BigInt、Provider、Token 实例或 `QuoteResult.raw`。

## 4. 实施步骤

### 阶段 0：先固定边界和测试夹具

1. 先落地 `SwapPricingAsyncContext`、`RouteFiExecutionContext`、可执行报价 fingerprint、三层 key、quote snapshot/execution build 双 revision 和 recipient parser 的纯函数测试，再改 UI 和发送链路。
2. 为 exact input、exact output、普通授权后重建和 EIP-5792 准备固定 quote/final calldata 夹具，测试直接解码 recipient。
3. 固定远程接口扩展契约：`/swap/getAddressSwapData` 每条 row 增加可选 `recipient`，语义是最终输出资产接收地址，而不是查询地址或付款地址。
4. 后端字段允许历史数据缺失；新数据必须是合法、非零 EVM 地址。后端可返回小写或 checksum，前端统一用 `getAddress()` 规范化。
5. 前端对缺失或格式异常的可选 recipient 仅忽略该字段，不让一条旧/脏记录导致整页交易记录失败；同时禁止回退成连接钱包地址。
6. 固定运行时边界夹具：`SwapPage` 静态依赖图不得出现 recipient feature/`evm-viem`，`src/shared/**` 不得导入 EVM 地址运行时；修改 UI 前先为这两条边界准备可执行断言。

### 阶段 A：偏好、国际化和设置 UI

1. 在 `src/shared/preferences/user-preferences.ts` 的 `swap` 分区增加可选 `expertModeEnabled?: boolean`，默认 `false`。
2. 为 `SwapSettingsDialogView` 增加可选通用 toggle 配置，不写入 EVM 业务判断。
3. 由 `src/ecosystems/evm/components/SwapSettingsDialog.tsx` 传入专家模式配置；Solana 不传，保持现状。
4. 在 `en-US`、`zh-CN`、`zh-TW` 同步增加开关、字段、placeholder、格式错误、零地址、不支持状态和接收地址展示文案。
5. 不增加专家模式风险弹窗、二次确认或红色风险提示。

### 阶段 B：接收地址输入与页面状态

1. 新增 EVM 专用异步入口 `recipient-feature`，内部导出 `SwapRecipientField`、`parseSwapRecipient()` 和预加载/重试能力；`getAddress()`、`isAddressEqual()`、`zeroAddress` 及 recipient 专用样式只能留在该异步 chunk。
2. 在共享 `SwapPanelView` 增加可选 `recipientField?: ComponentChildren` 插槽，位置固定为接收资产输入区之后、交易详情之前。
3. 该插槽不放进随金额折叠的详情动画，专家模式下即使尚未输入金额也能稳定编辑地址。
4. 复用项目现有 dynamic import/`useLazyComponent` 模式，仅在专家模式开启、持久化开关已开启或用户打开相关设置时加载/预取 recipient feature；禁止从 `SwapPage` 静态导入 viem runtime。
5. `SwapPage.tsx` 只维护一个 `RecipientState`、对应 latest ref、effective recipient 和冻结状态；`raw`、address、origin、status 与 input revision 通过同一入口原子更新，不维护第二份解析结果。
6. recipient feature 未就绪时使用稳定占位，避免布局跳动；加载失败进入可重试阻断状态，不能把连接钱包当作专家模式的隐式 fallback。
7. CTA 增加独立的 recipient readiness：钱包未连接仍优先显示连接钱包；币对/金额完整后，专家模式地址无效或校验模块不可用则阻止交易并展示具体表单原因。
8. 用 token pair、`activeSwapMode` 与最终 source 共同派生 `recipientSupportState`；unsupported 显示中性接收说明，resolving 不生成执行快照，避免 native wrap/internal 模式静默忽略自定义地址。

### 阶段 C：上下文与失效机制

1. 保留现有价格 quote registry/cache key；新增 `buildExecutableQuoteFingerprint()`、`buildRouteFiContractsIdentity()`、`buildQuoteSnapshotKey()` 和 `buildExecutionQuoteKey(quoteSnapshotKey, recipient)`。
2. 将现有 `SwapAsyncContext` 明确为 pricing context，Quote/Route 写回只比较 pricing context；新增独立 `latestRouteFiExecutionContextRef` 和 execution build token。
3. `sameSwapTokenAccountContext()` 继续只服务连接钱包余额读取，不能因 recipient 变化重复读取 sender 余额。
4. `buildSubmitIntentKey()` 增加 normalized recipient；它仍绑定用户主动金额、方向、币对、账户和链，不依赖尚未返回的 Route snapshot。
5. `buildExpectedSwapSubmitQuoteKey()` 保持 pricing 语义；新增 `buildExpectedExecutionQuoteKey()`。`previewKey/currentQuoteKey` 比较 pricing key，`executablePreviewKey` 比较 execution key；QuoteEngine 请求的 `user` 继续是连接钱包 account，永远不是 recipient。
6. 拆分 `isPricingPreviewFresh` 与 `hasExecutableSnapshot`：recipient 变化后继续展示有效价格/路线，但 CTA 等待新 calldata readiness。
7. 新增 `invalidateExecutableRecipient()`：同步清理 final quote、executable key、readiness 和 submit attempt，并递增 execution build revision；不得设置价格 `previewLoading`，也不得发起 QuoteEngine RPC。
8. 现有 `requestExecutableQuoteRefresh()` 重命名/收窄为价格或 Route 刷新入口；recipient 变化由现有 `quoteResult` 直接触发 FinalQuote 预构建调度，不发 QuoteEngine RPC。
9. `readinessPrecheckKey` 组合 `executionQuoteKey + requiredInput/approvalAmount + allowanceReadinessKey`；submission readiness 再消费已经准备的 balance、wallet capability 与 Gas Price 状态，不能只用 execution key 覆盖现有 readiness 语义。
10. 每次接受 QuoteResult 时先计算 fingerprint：与当前相同则不重启 readiness；不同时更新 quote snapshot key/revision、废弃旧 FinalQuote/readiness，并让非构建阶段的同一 SubmitAttempt 自动等待新快照。
11. 所有 FinalQuote/readiness 写回必须同时比较 execution key、quote snapshot revision 和 build revision；仅依赖 key 不足以拒绝相同 key 的旧任务。
12. QuoteEngine、SwapExecutor/ApprovalSpender 或 ABI/config revision 任一变化都按 RouteFiContracts identity 变化处理，原子失效 quote snapshot、allowance spender readiness、FinalQuote 和 calldata。
13. chain/account 从钱包扩展外部变化时执行同等级失效；即使控件冻结也不能继续提交旧 snapshot。

### 阶段 D：最终交易构建与发送链路

1. 给 `BuildFinalQuoteForSourceInput` 增加 `recipient`，仅在 RouteFi 分支传给 `buildRouteFiOnchainFinalQuote()`。
2. readiness 预构建使用当前 effective recipient，并把结果标记为对应 `{ executionQuoteKey, quoteSnapshotRevision, buildRevision }`；fingerprint、RouteFiContracts identity 或任一 revision 不匹配的结果禁止写回。
3. 首次提交构建、已有授权恢复、授权完成后的重建都从同一 `RouteFiSubmitIntentSnapshot` 读取 recipient，不从可变化的 UI 字符串临时读取；每次真正广播前再认领当时最新匹配的 executable snapshot，形成不可变 execution snapshot。
4. 普通发送保持：连接钱包是 `account/from`，授权 owner 是连接钱包，RouteFi calldata 的 recipient 是快照地址。
5. EIP-5792 批量路径保持 approve + swap 的顺序；approve owner 仍为连接钱包，第二个 swap call 必须是包含相同 recipient 的已验证 calldata。
6. gas 预估仍针对最终 calldata，因此接收方黑名单、合约拒收、native transfer 失败等地址相关确定性错误会进入现有统一合约错误解析，不做泛化 fallback。
7. 地址变化后可复用已经上链的 allowance，因为授权与 recipient 无关；但必须重新构建 swap calldata，禁止复用旧 `FinalQuote`。
8. 页面重载后的 pending approval 只恢复审批状态、通知和 allowance，不自动发送后续 swap；用户重新提交时按当前表单创建新 snapshot，避免历史 recipient 在无确认情况下继续交易。
9. pending approval 的查找/复用身份继续由 chain、wallet、token/spender 和 approve calldata 决定；其 recipient/execution key 仅用于审计原意图，不参与 allowance 复用匹配。复用旧 approval 后，后续 swap 必须按当前活跃 SubmitAttempt 的 immutable intent recipient 和最新匹配的可执行报价创建新 execution snapshot。
10. `buildingTransaction` 前的后台 Quote/Route 更新由同一个 SubmitAttempt 续接；只有 `buildingTransaction`、`approving`、`batchSubmitting`、`swapSubmitting` 暂停报价并冻结本次 quote snapshot、Route、sender 和 recipient。approve 广播完成进入 `approvalPending` 后恢复报价刷新，确认后按同一 intent recipient 认领最新执行快照。

### 阶段 E：成交确认、历史与恢复

1. 给 `TxNotification` / `TxNotificationView`、`TradeRecord` / `TradeHistoryRecordView` 增加可选 `recipient`。
2. RouteFi 提交记录保存实际 checksum recipient；审批记录无需伪装成输出接收记录。
3. 现有 TxToast（当前成交确认反馈）和本地交易历史显示“接收地址”，展示完整 checksum 地址并复用 `CopyIconButton`；移动端布局不得造成页面级横向溢出。
4. `PendingRouteFiSubmission` 的 approval context 增加可选 recipient 与 execution key，仅用于审计原提交意图，不能作为 approval 查找或复用条件；approval 的通知和 TradeRecord 不展示“接收地址”，因为授权本身没有输出接收方。batch pending 与实际 swap TradeRecord 保存并展示 recipient，解析器兼容旧数据；approval 恢复不得自动续发 swap。
5. 共享 `RemoteTransactionRecord` 只增加链无关的可选 `recipient?: string`，不得导入 viem/EVM `Address`。EVM 专用 adapter 在交易记录异步路由中使用 `getAddress()` 校验并转换为 checksum string，再把纯字符串 view model 交给 shared 页面；Solana 不传 adapter、不展示空 recipient UI。
6. 当前远程记录按相同完整时间戳合并。保留外层时间分组，但把行模型改为 `transactions: Array<{ hash; recipient?; amounts }>`，recipient 与具体 hash/金额组绑定；不得只保存去重地址数组、只取第一条地址或为了 recipient 破坏既有时间分组规则。
7. 远程接口仍按连接钱包查询，成交量/积分归属仍以付款钱包为准，不因输出 recipient 改变。
8. `PostTxRefreshSnapshot` 必须从实际广播使用的 immutable execution snapshot 创建，至少携带 wallet、tokenIn、tokenOut、recipient、sourceId 和 quote/pool context；`triggerPostTxRefresh()` 接收该完整快照，禁止从 hook 的 latest 页面 state 重新读取本次交易币对。
9. 定义独立 `SerializablePendingSwapContext` 并带 `schemaVersion`，只保存 chainId、wallet、tokenIn/tokenOut address、checksum recipient、sourceId、route hash/label 等 JSON-safe string/number；禁止持久化 `QuoteResult`、`raw`、BigInt、Token 实例、Provider/client 或函数。恢复时从 pending DTO 重建刷新快照，禁止使用用户当前页面选择。
10. 同时修正即时 `onForceBalanceRefresh` 与延迟 aggregate refresh 两条余额路径：自定义 recipient 时都不得请求连接钱包的 tokenOut 余额；tokenOut 价格刷新仍保留，不能因跳过余额而停止行情更新。
11. 默认不额外轮询第三方 recipient 的余额，避免增加 RPC 请求和把第三方余额误写进当前连接钱包的余额 UI。
12. 交易完成后始终刷新连接钱包的输入资产；仅当 recipient 等于连接钱包时读取并更新其输出余额。pending DTO 解析失败或版本未知时只停止自动恢复并显示可重试状态，不能回退到当前页面币对或钱包 recipient。

### 阶段 F：文档、验证与发布

1. 更新长期文档：`project-rules.md`、`project-status.md`、`routefi-onchain-integration.md`、`frontend-reuse-guide.md`。
2. 开发中执行目标单测、`pnpm run lint`、`pnpm run check:i18n` 和 `pnpm run build`；合并前强制执行 `pnpm run check`，发布前强制执行 `pnpm run check:full`，不得按主观风险降级。
3. 使用浏览器完成桌面与移动端 UI 验收；用 mock wallet 覆盖普通与 EIP-5792 流程。
4. 真实 BSC 交易只在用户另行授权后执行，不在自动化验证中广播资产交易。
5. 因新增 dynamic import、recipient CSS 和 shared slot，执行 `pnpm run measure:first-screen` 并保存对比；`SwapPage` 必须继续满足 `20KB + 640B gzip`，静态图不得包含 `evm-viem`，不得通过提高预算绕过回归。
6. 功能完成后删除本计划文件，并将最终事实保留到有效文档。

### 发布门禁

1. 三层 key、可执行 fingerprint、RouteFiContracts identity、pricing/execution context 隔离、双 revision、原子 parser 状态和 calldata 解码测试通过后，才允许接入 UI。
2. 普通发送、授权后重建、pending 恢复和 EIP-5792 的 recipient 一致性测试全部通过后，才允许进入浏览器验收。
3. 外部账户/网络切换、地址/模块加载竞态、Route 自动刷新续接、JSON-safe pending 恢复和余额刷新测试通过后，才允许部署前端。
4. 远程接口没有交付 recipient 时，可以发布交易和本地确认能力，但必须标记为“远程记录展示未完成”，不得关闭本计划或宣称全部验收通过。
5. `pnpm run check`、首屏体积/静态图断言和 EVM/Solana shared 边界通过后才允许合并；`pnpm run check:full` 与桌面/移动端人工验收通过后才允许发布。

## 5. 关键失效矩阵

| 变化 | 价格/路线展示 | FinalQuote/calldata | Readiness | Submit attempt | Sender 余额读取 |
| --- | --- | --- | --- | --- | --- |
| recipient 变化 | 保留，不重发 Quote RPC | 立即失效；revision +1 后用现有 Route 重建 | 立即失效 | 取消旧 session | 不重复读取 |
| 专家模式关闭 | 保留 | 切回钱包 recipient 后失效 | 立即失效 | 取消旧 session | 不重复读取 |
| 钱包账户变化 | 失效/按现有规则重取 | 失效 | 失效 | 取消 | 按新钱包读取 |
| 金额/方向/币对/滑点变化 | 按现有规则失效 | 失效 | 失效 | 取消 | 币对变化时读取 |
| 相同 pricing key 下 executable fingerprint 变化（含 Route/金额边界） | 更新价格/路线展示 | quote snapshot、execution key 与 snapshot revision 全部更新 | 失效并重建 | 非构建阶段保留同一 session 并自动等待 | 不重复读取 |
| polling 返回完全相同 fingerprint | 保留 | 保留 | 不重启 | 保持当前 session | 不重复读取 |
| QuoteEngine / SwapExecutor / ABI/config identity 变化 | pricing key 按现有配置规则更新或失效 | quote snapshot、allowance spender、calldata 全部原子失效 | 失效并重建 | 非构建阶段继续等待新配置快照；构建阶段按上下文变化中止 | 按现有账户/币对规则读取 |
| 相同 execution key 发生重复构建 | 保留 | 只接受最新 build revision | 只接受最新 build revision | 保持当前 session | 不重复读取 |
| 授权交易确认 | 继续接受同 pricing context 的最新报价 | 废弃授权前 FinalQuote；用同一 intent recipient 和最新报价创建新 execution snapshot | 重算 | 同一 session 继续 | 按现有脏标记刷新 |
| 已打开钱包确认弹窗 | UI 冻结 | 不再改变本次 calldata | 不适用 | 等待钱包结果 | 不适用 |
| 钱包扩展外部切换账户/网络 | 失效 | 失效；发送前强制拦截 | 失效 | 取消；已发出钱包请求无法撤回 | 按新上下文读取 |
| 切换到 native wrap/internal | 保留各模式自身报价 | RouteFi execution 失效；显示钱包接收说明 | RouteFi readiness 失效 | 取消 RouteFi session | 按连接钱包读取 |

## 6. 测试清单

### 单元测试

- 地址：空值、小写合法地址转 checksum、正确 checksum、错误混合大小写、非法字符、长度错误、超长输入、零地址和校验模块失败。
- 地址竞态：输入 A 后立即改为 B，A 的迟到解析结果不能覆盖 B；提交前 raw、normalized address 与 input revision 必须属于同一次原子状态。
- 偏好：默认关闭、开关持久化、旧 `w.userPreferences.v2` 数据兼容。
- key：相同价格条件但 recipient 不同，`pricingQuoteKey`、`quoteSnapshotKey` 相同，`executionQuoteKey` 与 submit intent 不同。
- 询价隔离：recipient 变化不改变 QuoteEngine request/user，不增加 Quote RPC，`user` 始终为连接钱包。
- fingerprint：相同 pricing key/route hash 但 amountOut、amountOutMin、maxAmountIn、fee 或完整 Route 字段变化时，`quoteSnapshotKey` 与 `executionQuoteKey` 必须变化；完全相同的 polling 结果不得重启 readiness。
- 合约身份：QuoteEngine、SwapExecutor/ApprovalSpender 或 ABI/config revision 任一变化时，quote snapshot、allowance readiness 和 calldata 都必须原子失效。
- 上下文：recipient 变化不改变 pricing context，也不影响 token/account 余额上下文，但 execution context 必须不同。
- generation：quote snapshot revision 与 execution build revision 分离；相同 execution key 的两个并发构建只允许最新 build revision 写回。
- calldata：exact input 和 exact output 解码后 recipient 均等于 normalized recipient。
- 授权：approve owner/交易 sender 始终是连接钱包；授权后从同一 intent 读取 recipient，并用最新可执行报价创建新的 execution snapshot。
- 批量：EIP-5792 第二个 call 的 calldata 包含同一 recipient。
- pending：approval context 可保存 recipient 但不参与 approval 查找/allowance 复用，也不作为已成交接收方展示；batch/swap 记录展示 recipient；旧记录无 recipient 仍能读取。
- pending approval：页面重载后只恢复审批状态和 allowance，不自动提交 swap。
- pending 序列化：JSON-safe DTO 可 round-trip；包含 BigInt/QuoteResult/raw/runtime 对象的输入不得进入存储；未知 schema 或脏数据不能回退使用当前页面上下文。
- 余额：实际广播使用的 execution snapshot 固定 tokenIn/tokenOut/recipient；自定义 recipient 成功后，即时和延迟刷新都不读取/声明连接钱包的输出余额已到账，但继续刷新 tokenOut 价格。
- pending batch：用户恢复前已切换页面币对时，仍按 pending 快照刷新提交时的输入资产，不读取当前页面币对。
- 远程分组：同时间戳多条记录按 hash 保留各自 recipient 与金额映射；缺失/异常 recipient 不导致整页解析失败。
- shared 边界：共享交易记录类型只保留 string，不 import EVM/viem；Solana 入口不显示 recipient UI，EVM adapter 校验失败只忽略对应字段。

### 组件与集成测试

- EVM 设置显示专家模式；Solana 设置不显示。
- 开启/关闭、钱包切换、RouteFi 与 native/internal 模式切换符合状态规则。
- 输入框不自动聚焦；移动端键盘弹起后输入框仍可见。
- 无效地址和零地址阻止提交；不出现风险确认或二次确认。
- 地址变化立即清空旧可执行快照；旧 async 构建、旧 gas 预估返回后不能继续发送。
- 地址变化保留价格展示且不新增 QuoteEngine 请求，只重新编码/预构建 execution snapshot。
- 后台 executable fingerprint 变化时，即使 pricing key/route hash 相同，也不能接受旧报价的 FinalQuote/readiness；`waitingDependencies` 等非构建阶段保留同一次点击并自动续接，不要求第二次点击。
- `waitingDependencies` 改地址取消旧 session；钱包确认阶段输入框冻结。
- 构建期间从钱包扩展切换账户或网络会中止提交，不依赖 UI 控件冻结。
- Toast、本地历史、pending 恢复展示完整 checksum recipient 和复制按钮。
- 远程记录有 recipient 时按具体交易 hash 展示，没有字段时兼容旧接口且不显示虚假地址。
- native wrap/internal 模式显示连接钱包接收的中性说明，不闪现可编辑 recipient，也不静默忽略用户地址。
- recipient feature 动态加载失败时 CTA 进入可重试阻断态；关闭专家模式后普通交易恢复，专家模式内不得静默发送给钱包地址。
- 生产构建的 `SwapPage` 静态图不含 recipient feature/`evm-viem`，gzip 继续低于既有硬门禁；shared 交易记录没有 EVM runtime 回流。

### 人工验收

- 连接钱包作为接收方的专家模式交易与普通模式行为一致。
- 自定义 EOA 接收 exact input、exact output 各一条，付款和授权来自连接钱包，输出到目标地址。
- 自定义合约地址如拒收，确认 gas 预估展示具体合约错误。
- 普通发送与 EIP-5792 批量发送在钱包确认数据中使用同一 recipient。
- 成交反馈、应用内历史、远程记录（后端支持后）三处地址一致。

## 7. 计划复核：隐患与处置

| 级别 | 隐患 | 处置/结论 |
| --- | --- | --- |
| 高 | 直接把 recipient 加进现有 pricing key 会造成缓存碎片；直接加进共享 `SwapAsyncContext` 又会把仍有效的价格结果误判为过期 | 拆分 pricing、execution 和 token/account 三类异步上下文；recipient 只进入 execution context |
| 高 | 只用 route hash 标识可执行报价时，同 Route 的 amountOut/min/max/fee 更新仍可能复用旧 calldata | 对最终构建消费的 raw params、完整 Route、金额边界、fee 与 config 建立规范化 fingerprint；quote snapshot key 绑定 fingerprint，完全相同 polling 不制造抖动 |
| 高 | quote snapshot 只有 QuoteEngine 身份，SwapExecutor/ApprovalSpender 或 ABI/config 切换后仍可能复用旧 spender/calldata | 使用包含 QuoteEngine、SwapExecutor 和 ABI/config revision 的 RouteFiContracts identity，原子失效 quote、allowance readiness 与 calldata |
| 高 | 把后台 Route/Quote 刷新当作用户意图变化取消 SubmitAttempt，会违反一次点击提交并要求用户二次点击 | 非构建阶段只失效执行快照，保留同一 SubmitAttempt 自动等待；只有 recipient/金额/币对/钱包等用户意图变化才取消 |
| 高 | 地址变化与异步 readiness、授权、gas 预估存在竞态，迟到结果可能发送旧 calldata | intent/session + captured execution context 双重校验；地址变化同步清理；钱包请求前最后校验 |
| 高 | raw、解析结果和 effective recipient 分散保存，或 lazy parser 迟到写回，会出现 UI 显示 B 但 calldata 仍使用 A | 单一原子 RecipientState + inputRevision + latest ref；submit intent snapshot 前重新校验最新 raw/revision |
| 高 | 相同 execution key 的重复预构建无法仅靠 key 判断新旧，旧 deadline/allowance 结果可能覆盖新结果 | 区分 quote snapshot revision 与 execution build revision，写回必须同时匹配 key 和两类 revision |
| 高 | 在 SwapPage 静态导入 viem/recipient view 会突破极小的 gzip 余量并让 `evm-viem` 回流首屏 | recipient 作为 EVM 异步 feature，复用现有 lazy 模式；失败显式阻断且运行严格首屏图/体积门禁 |
| 高 | 共享交易记录同时服务 EVM/Solana，在 shared 中使用 viem/Address 会破坏生态边界 | shared 只保存 string/view model；EVM 异步 adapter 负责 checksum，Solana 不注入 recipient 展示能力 |
| 高 | 钱包确认弹窗打开后，UI 地址变化无法撤回钱包请求 | 从 `buildingTransaction` 起冻结所有 recipient 变更入口；确认弹窗数据以已编码 calldata 为准 |
| 高 | 控件冻结不能阻止钱包扩展从外部切换账户或网络 | 钱包请求前重读 account/chainId 并比较 execution context；不把 disabled 当安全边界 |
| 高 | 远程交易记录接口无 recipient，前端无法可靠恢复实际地址 | 后端增加可选 recipient 是发布依赖；前端兼容缺失字段，禁止猜测或按 hash 做 N+1 链上解码 |
| 中 | approval 与 swap 生命周期不同，若 recipient 参与 approval 查找或复用整份 FinalQuote，会重复授权或带回旧 recipient | approval 仍按 wallet/token/spender/calldata 复用，recipient 仅审计；swap calldata/readiness 按当前 SubmitAttempt 快照重建 |
| 中 | EIP-5792 批量路径可能绕过普通路径的 recipient 校验 | 两条路径共用同一 normalized snapshot 和最终构建函数；测试解码 batch 第二个 call |
| 中 | 把自定义地址持久化会导致刷新后误收款 | 只持久化开关，地址保持会话级；默认回填当前钱包 |
| 中 | 为历史展示持久化 recipient 与“不持久化输入”语义混淆，可能把旧成交地址回填到新交易 | 未提交输入保持会话级；已提交 recipient 只存在交易/恢复记录，严禁作为下一笔表单默认值 |
| 中 | native/internal 不支持 recipient，却可能让用户以为已应用 | 明确限定 RouteFi；不支持模式不展示输入，也不静默应用；模式变化废弃旧执行上下文 |
| 中 | 只清空 executable 状态却复用现有价格调度入口，会把 recipient 变化错误升级成重新询价 | 拆分 pricing freshness 与 executable readiness；recipient 变化只用当前 quoteResult 重建 calldata |
| 中 | 用 execution key 替换 readiness key 会丢失 required input/allowance 等既有语义 | readiness key 在 execution key 上继续组合 approvalAmount 与 allowance readiness，其他依赖仍由 submission readiness 消费 |
| 中 | 自定义接收后仍刷新连接钱包输出余额，会形成“未到账”假象 | 输出余额刷新以 recipient 是否等于钱包为条件，不默认读取第三方余额 |
| 中 | 当前即时刷新和延迟 aggregate refresh 是两条链路，只改一处仍会错误读取 tokenOut | recipient 进入 PostTxRefreshSnapshot，两条刷新路径共同按快照裁剪余额 token；价格刷新保持独立 |
| 中 | 合约接收方可能因 payable、黑名单或代币限制在执行时回退 | 不禁止合约地址；最终 calldata gas 预估作为真实可执行性判断，并使用统一合约错误国际化 |
| 中 | 交易后刷新从 hook 的 latest state 取币对，用户切换页面后会刷新错误资产 | trigger/pending 恢复接收实际广播的 immutable execution snapshot/JSON-safe pending DTO，不从当前页面重新推断 |
| 中 | 远程记录按时间戳合并，多笔交易可能有多个 recipient，单纯去重数组会丢失交易映射 | 保留时间外层分组，内部按 hash 保存 recipient 与 amounts 的对应关系 |
| 中 | 把内存 `RouteFiExecutionSubmissionSnapshot` 直接 JSON 持久化会因 BigInt 失败，或在恢复时带入不可用 runtime 对象 | 使用带 schemaVersion 的 JSON-safe pending DTO，只保存必要 string/number；脏数据和未知版本不回退当前页面上下文 |
| 中 | 把 `pnpm run check` 视为可选会漏掉 unit、生产日志、首屏 runtime 和 E2E 回归 | 合并强制 `pnpm run check`，发布强制 `pnpm run check:full`；dynamic import/CSS 另跑首屏测量 |
| 低 | 完整地址在 Toast/移动端历史中破坏布局 | 地址组件支持复制与容器内换行/滚动，禁止页面级横向溢出 |
| 低 | pending/local history 新字段破坏旧 localStorage 数据 | recipient 采用可选字段，解析器向后兼容，不迁移/删除旧记录 |
| 低 | approval 记录展示 recipient 会让用户误以为输出资产已发送 | approval context 可携带意图地址用于校验，但审批通知/历史不展示成交接收地址；仅 swap/batch 展示 |
| 低 | 用户把自定义地址误认为付款账户 | UI 字段命名固定为“接收地址”；授权、sender、积分/记录查询始终沿用连接钱包 |

最终复核结论：计划已明确 recipient 与价格询价无关，只绑定可执行 Quote/calldata/提交；并已把同 Route 金额边界变化、RouteFiContracts 原子身份、一次点击 Route 续接、原子地址状态、异步 viem 边界、EVM/Solana shared 隔离、approval 独立复用、JSON-safe pending DTO 和强制验证命令写成实施门禁。按本计划先完成阶段 0 的纯函数、边界和序列化测试后，可以进入实现。唯一外部依赖仍是远程交易记录接口增加可选 `recipient`；它不阻塞交易与本地确认开发，但会阻塞“远程交易记录明确展示实际接收地址”的完整验收，后端仍需确认上线时间和历史数据回填策略。

## 8. 完成定义

- 上述 9 项需求全部有自动化或人工验收证据。
- 任意地址变化都无法导致旧 calldata 被提交。
- 价格报价不因 recipient 变化被丢弃或重发；QuoteEngine request 的 user 始终是连接钱包；可执行 fingerprint 或 RouteFiContracts identity 变化必然废弃旧执行结果。
- 后台 Quote/Route 更新不会取消非构建阶段的有效 SubmitAttempt；一次点击可自动等待并消费最新执行快照。
- 普通、授权后重建、pending 恢复和 EIP-5792 始终使用同一 immutable intent recipient；每笔实际广播只使用自己认领并冻结的 execution snapshot。
- raw、checksum recipient 与 input revision 始终来自同一个原子状态；校验 feature 失败时不会静默回退 recipient。
- 相同 execution key 的并发构建只能由最新 quote snapshot/build revision 写回。
- pending 恢复数据全部 JSON-safe、带 schemaVersion，不能持久化 BigInt/QuoteResult/runtime 对象或借用当前页面上下文。
- 即时、延迟和 pending batch 恢复后的余额刷新均遵守 recipient 语义。
- 页面不展示笼统或错误的接收地址状态，所有新增文案完成三语国际化。
- `SwapPage` 继续通过既有 gzip/静态依赖门禁，shared 交易记录保持 EVM/Solana 运行时隔离。
- 后端提供 recipient 后，远程记录页完成显示；若后端尚未交付，功能不得宣称全部完成。
- `pnpm run check`、`pnpm run check:full`、首屏测量和桌面/移动端验收全部达到对应合并/发布门禁。
- 代码、测试与当前有效文档一致，计划文件按文档治理规则删除。
