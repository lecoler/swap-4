# RouteFi 专家模式与自定义接收地址实施计划

状态：待实施（最小范围确认）

创建日期：2026-07-22

最近修订：2026-07-22（仅为现有 RouteFi Swap 增加自定义接收地址）

适用范围：EVM / BSC Mainnet / RouteFi Swap；附加 EVM/Solana 风险检测入口文案统一

目标分支：`feat/routefi-expert-recipient`

## 1. 目标

1. 仅在 Swap 设置弹层增加“专家模式”开关；Liquidity 和 Solana 设置不显示。
2. 专家模式开启且当前交易模式为 RouteFi 时，在接收资产区域与交易详情之间显示接收地址输入框。
3. 输入框标题右侧提供“使用当前钱包”文本按钮，点击后填入当前连接钱包的完整地址。
4. 专家模式下接收地址为空、格式非法或为零地址时显示表单错误，并由现有交易按钮状态模型显示“请输入有效接收地址”且禁止提交。
5. 使用 viem `getAddress()` 校验并规范化地址；输入资产、授权 owner 和交易 `from` 仍为连接钱包，只有最终输出资产发送至自定义地址。
6. readiness 预构建、授权后重建、普通发送和 EIP-5792 批量发送必须使用同一接收地址。
7. 地址变化后废弃旧 FinalQuote/calldata，不重新询价。
8. RouteFi 成交通知和本地交易历史展示实际接收地址。
9. 将 EVM/Solana 可点击风险检测入口的等级文案统一显示为“风险检测”，风险颜色、等级数据和详情内容保持不变。

## 2. 明确不改的范围

- `expertModeEnabled` 缺失或为 `false` 时必须走当前原始路径：不加载 recipient feature、不增加表单拦截、不改变任何 key 字符串、不向 FinalQuote 显式传 recipient，最终继续由现有逻辑使用连接钱包。
- 不修改合约或 ABI；现有 exact-input、exact-output 方法已经包含 `recipient` 参数。
- 不修改 QuoteEngine 请求、价格缓存、Route 发现、报价轮询和 `pricingQuoteKey`。
- 不修改滑点、Handler 测税、fee mode/config、deadline、Gas 策略或原生币 MAX 逻辑。
- 不重构现有 SubmitAttempt、readiness、授权和发送状态机，只补充必要的 recipient 输入与身份校验。
- 不把“请输入有效接收地址”嵌入 `onSubmit`、提交 controller、发送 runtime、`setError` 或 `quoteBlockingMessage`；它属于和“请输入有效金额”同级的交易前表单拦截。
- 不修改已抽离的交易按钮组件及其事件分发，只给现有 `resolveSwapAction()` 增加一个可选的 recipient 表单条件。
- 不新增报价 fingerprint、完整提交快照、恢复 DTO 或新的 recipient 状态架构。
- 不增加风险弹窗、二次确认、地址链上查询、EOA 限制或接收方余额轮询。
- 不修改远程交易记录接口和后端契约；远程记录展示接收地址如有需要，另行立项。

## 3. 当前实现依据

- `src/ecosystems/evm/domains/routefi/onchain/abi.ts` 的两个 RouteFi Swap 方法已有 `recipient` 参数。
- `src/ecosystems/evm/domains/routefi/onchain/final-quote.ts` 已支持可选 `recipient`，未传入时回退到连接钱包。
- `src/ecosystems/evm/features/swap/page/swap-final-quote-runtime.ts` 是上层 FinalQuote 构建入口，目前没有透传 recipient。
- 当前 readiness key、`buildSubmitIntentKey()`、`routeFiSubmitContextKey()` 和提交输入未区分 recipient。
- 当前“请输入有效金额”等交易前按钮状态统一由 `swap-action-model.ts` 的 `resolveSwapAction()` 派生，recipient 提示应复用该入口。
- 当前设置保存在 `w.userPreferences.v2`，可在 `swap` 分区向后兼容增加 `expertModeEnabled?: boolean`。
- `SwapSettingsDialog` 同时被 Swap 和 Liquidity 使用，专家模式配置必须为可选 prop，并且只由 `SwapPage` 传入。
- `SwapPage` 受首屏体积门禁约束，viem 地址校验与输入视图继续使用现有异步加载模式。

## 4. 产品行为

### 4.1 专家模式开关

- 旧偏好中没有 `expertModeEnabled` 时按 `false` 处理，不迁移、不改写其他偏好。
- 只持久化 `expertModeEnabled`，不持久化用户输入的接收地址。
- 开启专家模式后不自动填入钱包地址；输入框为空时显示字段错误。用户尚未输入有效金额时，按钮仍优先显示现有金额提示；金额有效后，按钮显示“请输入有效接收地址”并保持禁用。
- 关闭专家模式后，RouteFi recipient 立即恢复为当前连接钱包；会话内输入值可以保留，但不参与交易。
- 专家模式只影响 RouteFi。internal pool 和 native wrap/unwrap 不展示输入框，也不使用自定义地址。
- shared 设置和 Swap 面板的可选 prop/slot 未提供时不得渲染占位 wrapper、额外间距或新样式类，避免改变 Liquidity、Solana 和普通 Swap 布局。
- 不增加明确风险警告或额外确认步骤。

### 4.2 接收地址输入框

- 位置：接收资产输入区域之后、交易详情之前。
- 标题左侧显示“接收地址”，右侧显示“使用当前钱包”文本按钮。
- 点击“使用当前钱包”时：
  1. 钱包已连接：将当前完整钱包地址写入输入框，执行与手动输入相同的校验和失效流程。
  2. 钱包未连接：按钮禁用，不写入空值或伪造地址。
- 输入框不得自动聚焦；设置 `maxLength={64}`、`autoComplete="off"`、`autoCorrect="off"`、`autoCapitalize="off"`、`spellcheck={false}`、`aria-invalid` 及错误说明关联。最终有效地址仍必须是完整的 42 字符地址；额外长度只用于允许粘贴后执行 `trim()` 并给出明确错误。
- 地址完整显示并允许复制；移动端在容器内处理溢出，不得产生页面级横向滚动。
- 用户切换钱包时不覆盖已手动输入的地址；“使用当前钱包”始终取最新连接钱包地址。

### 4.3 校验规则

- 空字符串：错误 `required`，展示“请输入有效接收地址”。
- `getAddress(raw.trim())` 失败：错误 `invalidAddress`，展示地址格式错误。
- 规范化地址等于 `zeroAddress`：错误 `zeroAddress`，禁止使用零地址。
- 校验成功后保存完整 checksum 地址作为 effective recipient。
- 不支持 ENS 或其他名称；不猜测、补全或静默替换用户输入。
- 允许合法的非零 EOA 和合约地址，不额外调用 `getCode`。
- 异步 recipient feature 加载失败时显示国际化错误并阻止专家模式提交，不能回退到连接钱包继续发送。
- 空值、格式错误、零地址和模块加载失败统一使 `recipientReady=false`；输入框可以显示具体错误，交易按钮只显示通用的“请输入有效接收地址”。

页面仅需维护：

```ts
interface SwapRecipientInputState {
  raw: string;
  normalized?: Address;
  error?: 'required' | 'invalidAddress' | 'zeroAddress' | 'moduleError';
}
```

另使用一个递增的 `recipientRequestId` 拦截旧 FinalQuote/readiness 异步结果；不再引入 `RouteFiRecipientContext`、多组 revision 或额外 FinalQuote identity 层。

## 5. 执行链路

### 5.1 不影响询价

- recipient 不进入 QuoteEngine request、价格缓存或 Route 缓存。
- 修改地址时保留当前价格、兑换路径和被动侧金额，不设置价格 `previewLoading`，不发送新的 Quote RPC。
- recipient 只参与 FinalQuote/calldata、readiness 和提交上下文。

### 5.2 地址变化与旧 calldata 失效

专家模式的 raw 输入、开关或 normalized recipient 变化时：

1. 递增 `recipientRequestId`。
2. 清空当前 `finalQuote` 和 recipient 对应的 readiness ready/in-flight 标记。
3. 空地址或非法地址保持 readiness 不可用并禁止提交。
4. 专家 RouteFi 地址有效时，在现有 readiness precheck key 中追加 normalized recipient 和 request ID，让现有流程用当前 QuoteResult 重建 FinalQuote。
5. readiness 构建返回时同时比较 key、request ID 和 normalized recipient；不匹配的迟到结果不得写回。

现有 `pricingQuoteKey`、`currentQuoteKey`、`previewKey` 和 executable quote 判断保持不变。

专家模式关闭或当前不是 RouteFi 时，不追加 recipient/request ID，readiness key 必须与改动前完全一致。

### 5.3 交易前按钮拦截

- `SwapPage` 只负责根据“专家模式 + RouteFi + normalized recipient”派生 `recipientReady`，不在点击事件中设置地址错误。
- `SwapPanelProps`、`SwapActionInput` 增加可选 `recipientReady?: boolean`，普通模式、internal 和 native wrap/unwrap 保持 `undefined`，不受影响。
- `SwapActionText` 增加 `invalidRecipient`，由 `SwapPanel` 提供国际化文案“请输入有效接收地址”。
- `resolveSwapAction()` 保持正在执行的交易阶段（准备、授权中、批量提交中、Swap 提交中等）优先展示；不存在执行中阶段时，表单按选择代币、有效金额、有效 recipient、余额的顺序判断，然后才进入 Quote/readiness 判断。
- `approveReady`、`swapReady` 属于可点击的就绪状态，不得绕过表单校验；只有表单有效时才继续显示授权或确认按钮。
- 当 `recipientReady === false` 时返回现有 `blocked` action；继续复用 `BlockedSwapButton`，不新增按钮类型、按钮组件或点击事件。
- 不把 recipient 错误写入 `quoteAction`、`quoteBlockingMessage` 或页面交易错误；不进入 `runSwapSubmit()` 后再提示用户。
- `recipientReady === undefined` 时，`resolveSwapAction()` 对全部既有输入必须返回与改动前相同的 action、label、disabled、warning 和 loading 状态。

### 5.4 FinalQuote 与提交一致性

- 给 `BuildFinalQuoteForSourceInput` 增加可选 recipient；只有专家 RouteFi 才显式传给现有 `buildRouteFiOnchainFinalQuote()`，普通 RouteFi 继续不传并沿用 `recipient ?? account`。
- `buildSubmitIntentKey()` 和 `routeFiSubmitContextKey()` 接收可选 normalized recipient；只有专家 RouteFi 有值时才追加字段，未提供时必须生成与改动前完全相同的 key。
- 给 `UseSwapSubmitInput` 增加可选的当前有效 recipient；普通 RouteFi、internal 和 native wrap/unwrap 不传。
- 用户点击 CTA 时捕获 normalized recipient；Gas 预估和钱包请求前确认 account、chainId 和 recipient 仍与本次点击一致。
- FinalQuote 构建边界保留非展示型断言：专家 RouteFi 缺少有效 recipient 时停止构建，禁止静默回退到连接钱包；该断言只用于防御不可能状态，不承担按钮文案或表单提示。
- 普通发送：`account/from` 为连接钱包，calldata recipient 为捕获地址。
- ERC-20 授权：owner/from 为连接钱包，spender 和 allowance 复用规则保持不变，recipient 不参与授权查找。
- 授权后重建：继续使用本次点击捕获的 recipient；如用户之后修改地址，旧 FinalQuote 立即失效。
- EIP-5792：approve call 保持不变，swap call 使用包含同一 recipient 的 FinalQuote。

### 5.5 提交期间冻结

- 不给 `useSwapSubmit()` 增加新的提交事件状态；直接复用现有 `SubmitAttempt` phase 和 `isSubmitAttemptLoading()` 语义。
- 仅在 `waitingDependencies`、`buildingTransaction`、`approving`、`approvalPending`、`batchSubmitting`、`swapSubmitting` 等现有执行阶段禁用专家模式开关、接收地址输入框和“使用当前钱包”按钮。
- 后台 readiness 产生的 `approveReady`、`swapReady` 不锁定输入；如果用户修改地址，现有 submit intent key 和 FinalQuote/readiness 失效流程负责回到正确状态。
- 钱包扩展外部切换账户或网络时沿用现有中止规则。

## 6. 通知与本地交易历史

- 给现有 `TxNotification`、`TxNotificationView` 和 `TradeRecord` 增加可选 `recipient?: string`。
- 只有专家模式 RouteFi swap 和 batch 保存、展示完整 checksum recipient，并提供现有地址复制能力；普通 RouteFi 的通知和本地记录渲染保持不变。
- approval 通知和 approval 记录不展示 recipient。
- 旧 localStorage 记录缺少 recipient 时继续正常读取。
- 不扩展远程 `/swap/getAddressSwapData` 接口，不让后端工作阻塞本功能。

## 7. 实施步骤

### 阶段 A：设置与输入 UI

1. 在 `UserPreferences.swap` 增加 `expertModeEnabled?: boolean` 及读写方法。
2. 为 shared `SwapSettingsDialogView` 增加可选通用 toggle；只有 EVM `SwapPage` 传入专家模式配置。
3. 增加异步 `recipient-feature` 和 `SwapPanelView` 的可选 `recipientField` 插槽。
   - feature 只在专家 RouteFi 启用后加载；关闭专家模式时不产生网络请求。
   - slot 未提供时 `SwapPanelView` 输出结构与当前版本一致；新增 CSS 使用功能命名空间，不覆盖现有通用选择器。
4. 实现空值、格式和零地址校验，以及“使用当前钱包”按钮。
5. 将 `recipientReady` 接入 `resolveSwapAction()` 的现有表单拦截区，复用 `BlockedSwapButton`。
6. 增加简中、繁中和英文文案。

### 阶段 B：FinalQuote 与发送链路

1. 将 normalized recipient 透传到 RouteFi FinalQuote 构建入口。
2. 将 recipient/request ID 加入现有 readiness precheck，并拒绝迟到结果。
3. 将 recipient 加入 submit intent 和 RouteFi submit context。
4. 普通发送、授权后重建与 EIP-5792 batch 统一使用 CTA 捕获的 recipient。
5. 复用现有 SubmitAttempt 执行阶段冻结开关和输入，不新增提交事件状态。

### 阶段 C：通知、历史与验证

1. 给 RouteFi 成交通知和本地 TradeRecord 增加 recipient 展示，保持旧记录兼容。
2. 更新 `project-rules.md`、`project-status.md` 和 `routefi-onchain-integration.md` 的长期规则。
3. 功能完成后删除本计划文件。

## 8. 测试清单

### 单元测试

- 空地址返回 `required`；提交不可用且提示“请输入有效接收地址”。
- 合法小写地址和合法 checksum 地址均由 `getAddress()` 规范化为 checksum 地址。
- 错误混合大小写、非法长度、非法字符、超长地址和零地址均被拒绝。
- 点击“使用当前钱包”写入当前完整钱包地址并清除错误；未连接钱包时按钮禁用。
- recipient 改变不改变 QuoteEngine request/key，也不增加 Quote RPC。
- recipient A → B → A 时，第一次 A 的迟到 readiness/FinalQuote 不能写回。
- exact input、exact output calldata 解码后的 recipient 等于 CTA 捕获地址。
- allowance owner、approve from 和 swap from 仍为连接钱包。
- EIP-5792 的 swap call 使用同一 recipient。
- 旧 TradeRecord 无 recipient 时仍能读取。
- `resolveSwapAction()` 在没有执行中交易时，金额为空或非法优先返回现有金额提示；金额有效且 `recipientReady=false` 时返回禁用的“请输入有效接收地址”。
- `approveReady`、`swapReady` 遇到无效 recipient 时同样返回表单拦截；正在执行的 loading phase 继续显示原交易进度，不被表单文案覆盖。
- recipient 拦截继续返回现有 `blocked` action，不产生新的 action kind。
- 对当前 `swap-action-model.test.ts` 的全部既有用例补充兼容断言：`recipientReady=undefined` 与未传该字段的结果完全一致。
- `buildSubmitIntentKey()`、`routeFiSubmitContextKey()` 和 readiness key 在 recipient 未提供时与改动前字符串完全一致。
- 普通 RouteFi FinalQuote 不传 recipient 时，calldata recipient 仍为连接钱包。

### 组件与集成测试

- 专家模式只出现在 Swap 设置弹层，Liquidity 和 Solana 不显示。
- 开启专家模式后输入框为空并显示错误，不自动填入或自动聚焦。
- 输入框标题右侧显示“使用当前钱包”，点击后完整地址可见。
- RouteFi 无输入金额时仍可编辑接收地址；internal/native wrap 不展示且不使用自定义地址。
- 非法地址阻止提交，不静默回退到连接钱包。
- recipient 无效时不调用 `onSubmit`，不写入 `quoteBlockingMessage`、页面交易错误或提交 runtime 错误。
- 地址变化保留当前报价和 Route，只触发 FinalQuote/readiness 重建。
- 现有 SubmitAttempt 执行阶段会禁用开关、输入和快捷按钮；后台 `approveReady`/`swapReady` 不锁定。
- 普通发送、授权后重建和 EIP-5792 钱包请求使用相同 recipient。
- RouteFi Toast 和本地历史展示完整 recipient，approval 不展示。
- 桌面端和移动端无自动聚焦、键盘遮挡或页面级横向溢出。
- 专家模式关闭时不加载 recipient feature，Swap DOM、按钮状态、Quote 请求次数和 readiness 行为与当前版本一致。
- 专家模式关闭时覆盖普通 RouteFi 无授权、需要授权、授权后确认和 EIP-5792 batch 四条回归路径。
- internal、native wrap/unwrap、Liquidity 和 Solana 的现有组件与交易测试全部保持通过。

### 质量门禁

- 开发中运行目标单测、`pnpm run lint`、`pnpm run check:i18n` 和 `pnpm run build`。
- 合并前运行 `pnpm run check`，发布前运行 `pnpm run check:full`。
- 执行 `pnpm run measure:first-screen`，确认 `SwapPage` 继续满足现有 gzip 和静态依赖门禁。
- 真实 BSC 交易只在用户另行明确授权后进行人工验证。

## 9. 完成定义

- 专家模式只存在于 Swap 设置弹层。
- 专家模式 RouteFi 输入框为空时明确提示并禁止提交。
- “请输入有效接收地址”由 `resolveSwapAction()` 在交易前派生，与现有金额校验同级，不进入提交事件链路。
- “使用当前钱包”能填入最新连接钱包的完整地址。
- recipient 经 viem 校验、checksum 规范化并禁止零地址。
- recipient 不影响询价、Route、滑点、费用、deadline、Gas/MAX 和授权规则。
- 地址变化后旧 calldata/readiness 不能写回或发送，也不会增加 Quote RPC。
- readiness、普通发送、授权后重建和 EIP-5792 使用同一 CTA 捕获地址。
- sender/from/approval owner 始终为连接钱包。
- RouteFi Toast 和本地历史展示实际 recipient，旧记录保持兼容。
- 专家模式关闭时，普通 RouteFi、internal、native wrap/unwrap、Liquidity 和 Solana 的 key、按钮、报价、授权、发送与记录行为保持不变。
- 三语、类型、单测、构建、首屏体积和桌面/移动端验收通过。

## 10. 附加修改：风险检测入口文案统一

### 10.1 范围与行为

- EVM Swap 和 Solana Swap 代币金额区域的可点击风险入口，无论当前为 loading、unknown、low、medium、high 或 critical，按钮可见文案统一显示 `t('Risk Check')`，对应中文为“风险检测”、繁中为“風險檢測”。
- 如旧版 EVM `RiskIndicator` 仍存在可到达入口，同步使用同一文案，避免不同页面再次出现“低风险”“注意”“高风险”“未检测”“检测中”等入口文字。
- `level`、`loading` 和现有 CSS class 保持原值，因此绿色、黄色、红色、未知态和加载态的颜色/动画不变。
- 按钮 `aria-label` 与可见文案保持一致为“风险检测”；点击行为和打开的风险详情弹层保持不变。
- 风险详情弹层内部的总体等级、各检测源等级和具体风险项继续展示真实等级文案，不统一替换；本项只修改打开详情之前的入口文字。

### 10.2 实现边界

- 在 EVM `SwapPanel`、当前 Solana Swap adapter 和旧版 EVM `RiskIndicator` 等入口 adapter 层传入统一 label。
- 不全局修改 `RiskIndicatorView` 的等级 fallback，因为该共享组件也用于风险详情弹层内部；避免误伤详情中的真实等级显示。
- 不修改风险请求、聚合、severity 映射、颜色判断、交易 warning、自动滑点、税率判断或提交逻辑。
- 复用现有 `Risk Check` 国际化 key，不新增同义 key；三语一致性继续由 `pnpm run check:i18n` 校验。

### 10.3 验证

- EVM 与 Solana 的 low、medium、high、unknown 和 loading 入口均显示“风险检测”，但保留各自原有颜色/加载效果。
- 点击入口仍打开对应代币的风险详情，弹层内部继续显示真实等级和检测结果。
- existing `RiskIndicatorView` 详情场景测试保持通过，证明没有全局覆盖内部等级文案。
- 风险文案调整不得改变 Quote 请求、风险请求次数、交易按钮、授权或发送行为。
