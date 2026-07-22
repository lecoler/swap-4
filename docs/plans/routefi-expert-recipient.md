# RouteFi 专家模式与自定义接收地址实施计划

状态：待实施（精简方案确认）

创建日期：2026-07-22

最近修订：2026-07-22（收敛为 recipient 功能，不改造现有询价、滑点、费用、Route、deadline 或提交状态机）

适用范围：EVM / BSC Mainnet / RouteFi Swap

目标分支：`feat/routefi-expert-recipient`

> 本文件是用户明确要求保留的待执行计划。功能完成后删除本文件，并把最终规则同步到 `project-rules.md`、`project-status.md`、`routefi-onchain-integration.md`、`frontend-reuse-guide.md`；远程交易记录接口约定同步到 `docs/backend/` 正式交付文档。

## 1. 目标与验收口径

1. 仅在 Swap 设置弹层加入“专家模式”开关；Liquidity 和 Solana 设置不显示。
2. 专家模式开启且当前模式是 RouteFi 时，在接收资产区域与交易详情之间显示接收地址输入框。
3. 不增加风险弹窗、二次确认或额外风险警告；非法地址、零地址和不支持状态作为普通表单错误提示。
4. 使用 viem `getAddress()` 校验并规范化接收地址，使用 `isAddressEqual()` 与 `zeroAddress` 禁止零地址。
5. 接收地址不进入 QuoteEngine 价格/路线询价，不改变价格缓存；只进入 FinalQuote/calldata、readiness 和提交上下文。
6. 接收地址变化后立即废弃旧 FinalQuote、旧 calldata 和旧 recipient readiness，不重新询价。
7. readiness 预构建、授权后重建、普通发送和 EIP-5792 批量发送使用同一个规范化接收地址。
8. 成交通知、本地交易历史和远程交易记录明确展示实际接收地址。
9. 输入资产、授权 owner 和交易 `from` 始终是连接钱包；只有 RouteFi 最终输出资产发送到自定义地址。

## 2. 明确不做的改动

本功能不得借机重构以下现有机制：

- 不修改 `pricingQuoteKey`、Quote registry/cache、QuoteEngine 请求参数或 Route 发现/刷新策略。
- 不新增可执行报价 fingerprint、quote snapshot key/revision 或 RouteFiContracts identity 层。
- 不改变自动滑点、手动滑点、Handler 测税、fee mode/config 或一次点击提交规则。
- 不改变 FinalQuote deadline 的现有生成和刷新机制。
- 不重构现有 `SubmitAttempt` 状态机，只给它补充 recipient 身份。
- 不引入完整 submission snapshot、PostTxRefreshSnapshot 或新的 pending DTO 架构；只在现有对象上增加必要的可选 recipient 字段。
- 不增加新的链上读取、接收方余额轮询或合约地址 EOA 限制。

## 3. 当前实现依据

- `src/ecosystems/evm/domains/routefi/onchain/abi.ts` 的 exact-input、exact-output 方法已有 `recipient` 参数。
- `src/ecosystems/evm/domains/routefi/onchain/final-quote.ts` 已支持可选 `recipient`，当前上层未传时回退到连接钱包。
- `src/ecosystems/evm/features/swap/page/swap-final-quote-runtime.ts` 是 RouteFi FinalQuote 构建入口，需要透传 recipient。
- 当前 `buildSubmitIntentKey()`、FinalQuote readiness 和提交输入未区分 recipient。
- 当前设置保存在 `w.userPreferences.v2`；`swap` 分区可向后兼容增加 `expertModeEnabled?: boolean`。
- `SwapSettingsDialog` 同时被 Swap 与 Liquidity 使用，因此专家模式配置必须是可选 prop，并且只能由 `SwapPage` 传入。
- 当前没有独立成交确认页，交易通知/Toast 是现有成交确认载体。
- 远程交易记录接口 `/swap/getAddressSwapData` 当前没有 recipient 字段。
- `SwapPage` 体积接近硬门禁，viem 地址校验和输入视图必须保持异步加载。

## 4. 已确定的产品与技术决策

### 4.1 开关与输入生命周期

- 只持久化 `expertModeEnabled`，不持久化尚未提交的自定义地址。
- 开启专家模式且用户尚未编辑时，以连接钱包地址初始化。
- 关闭专家模式时 effective recipient 立即回到连接钱包；会话内 raw 输入可以保留，刷新页面后不恢复。
- 钱包切换时，系统自动填入的地址跟随新钱包；用户主动输入的地址保留，但现有 wallet/submit 上下文按当前规则失效。
- 专家模式开关只由 `SwapPage` 传给 EVM `SwapSettingsDialog`；`LiquidityPage` 和 Solana 均不传。

### 4.2 地址状态与校验

使用一个简单原子状态，不分别维护多份 raw/normalized 地址：

```ts
interface RecipientState {
  raw: string;
  normalized?: Address;
  error?: 'invalidAddress' | 'zeroAddress' | 'moduleError';
  origin: 'system' | 'user';
  revision: number;
}
```

- 新增 EVM 异步 `recipient-feature`，包含 `SwapRecipientField` 和同步 `parseSwapRecipient()`；viem runtime 与相关样式不得静态进入 `SwapPage`。
- `getAddress(raw.trim())` 成功后保存 checksum 地址；错误混合大小写、非法长度、非法字符均拒绝，不猜测或自动修正。
- 使用 `isAddressEqual(address, zeroAddress)` 拒绝零地址。
- 允许非零 EOA 和合约地址；不额外执行 `getCode`，最终 calldata 的 Gas 预估负责暴露接收限制。
- 不支持 ENS 或其他名称解析。
- 输入框不自动聚焦；设置 `maxLength`、`autocomplete="off"`、`autocorrect="off"`、`autocapitalize="off"`、`spellcheck={false}`、`aria-invalid` 和错误说明关联。
- 完整 checksum 地址在输入、通知和记录中可查看/复制；移动端不得产生页面级横向溢出。
- feature 加载失败时阻止专家模式交易并显示国际化重试提示，不能静默回退到连接钱包。

### 4.3 展示与模式支持

- `activeSwapMode === 'routefi'` 且不是 native wrap/unwrap 时显示输入框，不依赖 QuoteResult/final source 是否已经返回。
- 没有输入金额时仍允许稳定编辑地址。
- internal pool、native wrap/unwrap 不展示可编辑输入，显示中性说明“当前交易模式由连接钱包接收”。
- 模式未确定时保留稳定占位，不清空用户 raw 输入；确定为不支持后只切换展示，不把自定义地址传入该模式。

### 4.4 保持询价不变，只增加 recipient 执行身份

- 现有 `pricingQuoteKey`、`currentQuoteKey`、`previewKey`、QuoteEngine `user=连接钱包` 和轮询逻辑全部保持不变。
- 不把 recipient 加入价格请求或价格缓存。
- 新增轻量 recipient 执行身份：

```ts
interface RouteFiRecipientContext {
  account: Address;
  recipient: Address;
  recipientKey: string;
  revision: number;
}
```

- `recipientKey` 使用 normalized recipient 的小写形式；`revision` 在专家模式 raw 输入、开关、系统默认地址或 effective recipient 变化时单调递增，用于立即废弃旧结果，并拒绝 A → B → A 场景中的旧异步写回。
- `buildSubmitIntentKey()` 只在现有字段上增加 normalized recipient，不增加滑点、fee config、Route 或被动预估金额。
- 保留现有 executable quote 判断，另加 `finalQuoteRecipientKey`/等价字段验证 FinalQuote 是否属于当前 recipient。
- readiness key 在现有语义上追加 recipient key/revision；raw allowance、余额、wallet capability 和 Gas Price 缓存仍使用原上下文，不因 recipient 改变重新读取。

recipient 变化时只执行：

1. 清空 `finalQuote` 和 `finalQuoteRecipientKey`。
2. 清空 recipient 对应的 readiness ready/in-flight 标记。
3. 递增 recipient revision，取消旧 SubmitAttempt。
4. 拒绝携带旧 recipient key/revision 的迟到构建结果。
5. 使用当前已有 QuoteResult 调度 FinalQuote 本地重建。
6. 不清空价格/路线展示，不设置价格 `previewLoading`，不请求 QuoteEngine。

### 4.5 提交期间的 recipient 一致性

- CTA 点击时捕获当前 `RouteFiRecipientContext`；由这次点击触发且尚未完成的提交会话期间禁用接收地址输入和专家模式开关，直到成功、失败或取消。后台 readiness 预构建形成的 `approveReady`/`swapReady` 状态本身不得锁定输入。
- readiness 预构建和点击后的首次构建都传入捕获的 recipient。
- 普通发送：`account/from` 是连接钱包，calldata recipient 是捕获地址。
- ERC-20 授权：owner/from 是连接钱包，spender 保持现有 SwapExecutor；recipient 不参与 allowance 查询或 pending approval 复用。
- 授权完成后：沿用现有 Quote/滑点/提交流程重建 FinalQuote，但 recipient 必须继续取自同一个捕获上下文，不能读取可变化的 UI raw 字符串。
- EIP-5792：approve call 保持现状，第二个 swap call 必须来自包含相同 recipient 的 FinalQuote。
- 每个异步构建返回后、Gas 预估前和打开钱包请求前比较 account、chainId、recipient key/revision；不匹配则中止。
- 钱包扩展外部切换账户或网络时按现有规则中止；已交给钱包确认的 calldata 无法撤回，UI 保持冻结直到该请求结束。

### 4.6 原生币 100% MAX

- 记录当前 payAmount 是否由原生币 100% MAX 生成。
- effective recipient 变化时递增现有 native MAX request id 并清空旧 snapshot。
- 如果当前金额来自 BNB 100% MAX，则清空金额和本地估算，提示用户重新点击 MAX；普通手输金额和 ERC-20 MAX 不受影响。
- 不重构现有 Gas profile、观测 GasLimit 或 Gas Price 逻辑。

### 4.7 通知、历史与远程记录

- `TxNotification`/`TxNotificationView`、`TradeRecord`/`TradeHistoryRecordView` 增加可选 `recipient?: string`。
- RouteFi swap/batch 保存实际 checksum recipient；approval 通知和 approval 记录不展示 recipient。
- `PendingRouteFiSubmission` 在现有 approval/batch 条目上增加可选 recipient；approval 中仅用于审计，不参与查找/复用，也不得自动续发 swap。
- 现有交易后余额刷新入口追加 recipient：始终刷新连接钱包输入资产；仅当 recipient 等于连接钱包时刷新其输出余额；不查询第三方 recipient 余额。
- 不新建完整恢复 DTO；如现有 pending batch 恢复需要 recipient，只给当前 entry/parser 增加可选字符串并兼容旧数据。
- shared `RemoteTransactionRecord` 只增加 `recipient?: string`，不得 import viem/EVM `Address`。
- EVM 交易记录异步入口用 adapter/client decorator 对后端 recipient 执行 `getAddress()`，得到 checksum string 后交给 shared 页面；Solana 继续加载 shared 页面且不注入 recipient 展示能力。
- 远程记录继续按连接钱包查询，成交量/积分仍归付款钱包；相同时间戳分组时 recipient 必须和具体 hash/金额组绑定，不能只取第一条地址。
- 在 `docs/backend/` 新增正式接口交付文档并更新 README：每条 `/swap/getAddressSwapData` row 增加可选 `recipient`，语义为最终输出资产接收地址；历史数据允许缺失，异常字段前端忽略且不伪造。

## 5. 实施步骤

### 阶段 A：测试夹具和设置范围

1. 为地址解析、零地址、recipient key/revision、旧构建拒绝和 calldata 解码建立纯函数测试。
2. 在 `w.userPreferences.v2.swap` 增加可选 `expertModeEnabled?: boolean`。
3. 为 shared `SwapSettingsDialogView` 增加可选通用 toggle 配置；EVM `SwapSettingsDialog` 接收可选 expert 配置。
4. 只有 `SwapPage` 传入 expert 配置；Liquidity 和 Solana 不传，并增加回归测试。
5. 三语补充开关、输入、placeholder、格式错误、零地址、加载失败、不支持模式和接收地址展示文案。

### 阶段 B：输入 UI 与失效

1. 实现异步 `recipient-feature`，复用现有 dynamic import/`useLazyComponent` 模式。
2. 给 shared `SwapPanelView` 增加可选 `recipientField?: ComponentChildren` 插槽，位置在接收资产区之后、交易详情之前。
3. `SwapPage` 增加最小 RecipientState、effective recipient、recipient key/revision 和冻结状态。
4. 地址变化按 4.4 清理并用现有 QuoteResult 重建 FinalQuote，不触发 Quote RPC。
5. recipient 变化时处理原生币 100% MAX 失效。

### 阶段 C：FinalQuote 与发送链路

1. 给 `BuildFinalQuoteForSourceInput` 增加 recipient，仅 RouteFi 分支传给 `buildRouteFiOnchainFinalQuote()`。
2. readiness 构建结果绑定 recipient key/revision；现有报价、allowance 和 balance 上下文保持不变。
3. `buildSubmitIntentKey()` 增加 normalized recipient。
4. 普通发送、已有 approval 等待、授权后重建和 EIP-5792 batch 全部使用捕获的同一 recipient。
5. Gas 预估继续针对最终 calldata，地址相关合约错误进入现有统一错误解析。

### 阶段 D：通知、历史与接口

1. 扩展 TxNotification、TradeRecord 和 PendingRouteFiSubmission 的可选 recipient 字段，兼容旧 localStorage。
2. Toast 和本地历史显示完整 checksum 地址与复制按钮；approval 不显示。
3. 扩展 shared 远程记录 string 类型和 hash 级分组，EVM adapter 校验，Solana 保持现状。
4. 给现有余额刷新入口传 recipient，避免把第三方收款误判为连接钱包未到账。
5. 新增并交付后端 recipient 接口文档。

### 阶段 E：验证、文档与发布

1. 更新 `project-rules.md`、`project-status.md`、`routefi-onchain-integration.md` 和 `frontend-reuse-guide.md`，只记录本功能新增规则。
2. 开发中执行目标单测、`pnpm run lint`、`pnpm run check:i18n` 和 `pnpm run build`。
3. 合并前执行 `pnpm run check`；发布前执行 `pnpm run check:full`。
4. 因新增 dynamic import/CSS，执行 `pnpm run measure:first-screen`；`SwapPage` 继续满足 `20KB + 640B gzip` 且静态图不含 `evm-viem`。如超限，只拆分本功能或相邻可独立逻辑，不提高预算、不改造询价体系。
5. 使用浏览器完成桌面和移动端验收；真实 BSC 资产交易只在用户另行授权后执行。
6. 功能完成后删除本计划文件，保留长期规则和正式后端交付文档。

## 6. 关键状态矩阵

| 变化 | 价格/路线 | FinalQuote/calldata | Recipient readiness | SubmitAttempt | BNB 100% MAX |
| --- | --- | --- | --- | --- | --- |
| recipient 变化 | 保留，不发 Quote RPC | 立即失效并用现有 QuoteResult 重建 | key/revision 失效 | 取消旧 attempt | 若由 MAX 生成则清空 |
| 专家模式关闭 | 保留 | 切回钱包 recipient 后重建 | 失效 | 取消旧 attempt | 若 effective recipient 变化则清空 |
| Quote/Route 按现有逻辑更新 | 完全沿用现有行为 | 沿用现有构建流程并附带当前 recipient | 比较当前 recipient key/revision | 沿用现有一次点击规则 | 沿用现有规则 |
| 自动/手动滑点或 fee config 变化 | 完全沿用现有行为 | 沿用现有 expected quote 校验 | recipient 身份不变 | 不新增取消规则 | 沿用现有规则 |
| 钱包账户/网络变化 | 按现有规则失效 | 失效 | 失效 | 中止 | 清空/重算 |
| 活跃 SubmitAttempt | 继续按现有阶段刷新或暂停 | recipient 冻结 | recipient 冻结 | 等待现有结果 | 不允许地址变化 |
| native wrap/internal | 使用各模式现有报价 | 不传自定义 recipient | 不启用 | 沿用现有规则 | 沿用现有规则 |

## 7. 测试清单

### 单元测试

- 地址：空值、合法小写、正确 checksum、错误混合大小写、非法字符、非法长度、超长输入和零地址。
- key：相同报价上下文下 recipient 不同，现有 pricing key 不变，recipient key/submit intent 不同。
- revision：A → B → A 时，第一次 A 的迟到 FinalQuote/readiness 不能写回。
- 询价隔离：recipient 变化不改变 QuoteEngine request/user，不增加 Quote RPC。
- calldata：exact input、exact output 解码后 recipient 等于捕获的 normalized recipient。
- 授权：owner/from 是连接钱包；pending approval 查找不受 recipient 影响；授权后重建使用捕获地址。
- batch：EIP-5792 第二个 call 使用同一 recipient。
- MAX：BNB 100% MAX 后修改 recipient 会清空金额；手输金额和 ERC-20 MAX 不清空。
- 存储：旧 TradeRecord/PendingRouteFiSubmission 无 recipient 仍可读取；swap/batch 新记录可保存 checksum recipient。
- 余额：自定义 recipient 时不刷新/声明连接钱包的输出余额，输入余额仍刷新。
- 远程记录：recipient 与具体 hash/金额组绑定；缺失或异常 recipient 不导致整页失败。

### 组件与集成测试

- Swap 设置显示专家模式；Liquidity 和 Solana 设置不显示。
- 专家模式关闭时不加载 recipient feature；开启后加载失败显示可重试错误且阻止提交。
- RouteFi 无金额时仍可编辑；internal/native wrap 显示连接钱包接收说明。
- 输入框不自动聚焦；移动端键盘弹起后输入仍可见；错误具备可访问性关联。
- recipient 变化保留价格/路线且不发 Quote RPC，只废弃并重建 FinalQuote/readiness。
- 点击后输入与专家开关冻结；钱包外部切换账户/网络会中止。
- 普通、授权后和 EIP-5792 路径在钱包请求中使用同一 recipient。
- Toast、本地历史和远程记录显示完整 checksum 地址；approval 不显示。
- Solana 交易记录没有 EVM/viem runtime 回流。
- 生产构建通过 SwapPage gzip 和静态依赖门禁。

### 人工验收

- 默认 recipient 为连接钱包时，专家模式和普通模式的交易结果一致。
- 自定义 EOA 的 exact input、exact output 各验证一次：付款/授权来自连接钱包，输出到目标地址。
- 自定义合约地址拒收时，Gas 预估展示现有统一合约错误。
- 普通发送与 EIP-5792 在钱包确认数据中编码同一 recipient。
- 成交通知、本地历史和后端支持后的远程记录地址一致。

## 8. 风险与处置

| 风险 | 处置 |
| --- | --- |
| recipient 变化后旧异步构建迟到 | recipient key + 单调 revision；每次写回和发送前比较 |
| recipient 被错误加入询价导致重复 RPC | pricing key/request 保持不变；测试统计 Quote RPC 次数 |
| 授权复用带回旧 recipient | allowance/pending approval 仍按 wallet/token/spender 复用；swap FinalQuote 按捕获 recipient 重建 |
| EIP-5792 绕过 recipient 校验 | 普通和 batch 共用 FinalQuote 构建；测试解码第二个 call |
| BNB MAX 按旧 recipient Gas 预算生成 | recipient 变化时清空由 100% MAX 生成的金额 |
| 专家开关出现在 Liquidity/Solana | expert prop 只由 SwapPage 传入并做组件回归测试 |
| viem 回流 SwapPage 首屏 | recipient feature 异步加载；严格构建和体积门禁 |
| shared 交易记录引入 EVM runtime | shared 只存 string；viem 校验留在 EVM 异步 adapter |
| 远程接口无 recipient | 正式后端文档要求增加可选字段；未交付前不伪造、不宣称远程记录验收完成 |
| 完整地址破坏移动布局 | 容器内换行/滚动和复制，不产生页面级横向溢出 |

## 9. 完成定义

- 专家模式只出现在 Swap 设置弹层。
- recipient 经过 viem 校验、checksum 规范化且禁止零地址。
- recipient 不影响询价、滑点、费用、Route、deadline 和现有一次点击规则。
- 地址变化后旧 calldata/readiness 无法写回或发送，也不会增加 Quote RPC。
- readiness、普通发送、授权后重建和 EIP-5792 使用同一捕获 recipient。
- sender/from/approval owner 始终是连接钱包。
- BNB 100% MAX 不会在 recipient 改变后继续沿用旧金额。
- Toast、本地历史、pending 和远程记录按要求展示实际 recipient，approval 不误展示。
- Liquidity、Solana 和 shared runtime 边界不受影响。
- 三语、类型、单测、构建、首屏体积和浏览器验收通过。
- 后端未提供 recipient 时，远程记录能力明确标记未完成。
