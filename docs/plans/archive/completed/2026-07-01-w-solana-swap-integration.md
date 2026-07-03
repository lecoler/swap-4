# Solana Swap Integration Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 在当前项目预留的 Solana 生态目录中实现 Solana 代币兑换，并保持首屏 runtime 边界不被 Solana SDK、RPC、钱包和交易逻辑污染。

**Architecture:** Solana 业务独立放在 `src/ecosystems/solana/**`，使用独立 mint/token/wallet/quote/swap 类型，不复用 EVM 中带 `0x` 地址约束的模块。App Shell 仍只负责轻量探测和生态分发，确认进入 Solana 后才动态加载 `SolanaShell` 及 `@solana/*` SDK。Solana v1 复用参考项目 `D:/items/.tmp/musk-swap3.0` 中的 muskcloud 接口，不新增项目后端。

**Tech Stack:** Vite、Preact、TypeScript、`@solana/web3.js`、`@solana/spl-token`、muskcloud Solana quote/swap/token APIs、Vitest、Playwright。

---

## Status

已完成。已在 `feat/solana-swap-integration` 完成任务：

- Task 1：已添加 `@solana/web3.js`、`@solana/spl-token`，并更新 lockfile。
- Task 2：已添加 Solana 配置、地址、金额、fee account、基础类型等领域工具。
- Task 3：已添加 Solana 注入钱包探测、连接/断开、签名发送和 signature status 确认运行时。
- Task 4：已添加 Solana connection、common/custom/default-list placeholder、metadata、token selection、Token2022 owner 检测和余额读取。
- Task 5：已添加 Solana quote URL 构造、Token2022 fee 分支、quote 响应到 trade view data 的映射。
- Task 6：已添加 Solana swap body 构造、浏览器安全 base64 解码、ALT 加载、交易体签名前校验和 swap 执行入口。
- Task 7：已添加 SOL/wSOL wrap/unwrap runtime，包含 WSOL ATA、transfer、sync native、close account、fee payer 和 recent blockhash。
- Task 8：已添加 Solana 风险 runtime 和 TTL/in-flight cache，RugCheck 与 GoPlus 作为对比来源，`tokenSolanaSecurity2` 仅在 RugCheck 请求失败时作为同源 fallback。
- Task 9（第一批）：已抽出 shared shell/basic view foundation（`Button`、`ErrorBanner`、`CopyIconButton`、`TokenAddressLineView`、`WalletDialogView`、`WalletDetailsDialogView`、`AppHeaderView`）和 shared swap core foundation（`SwapPanelView`、`TokenAmountField`），EVM 对应基础组件已改成 re-export/thin adapter；已新增 `SolanaShell` 与 `SolanaSwapPage` 基础壳，覆盖 Solana 连接钱包、钱包详情、网络入口和基础 Swap 面板。
- Task 9（第二批）：已抽出 shared tx view foundation（`TxToastView`、`TradeHistoryDialogView`、`ExplorerIcon`、`src/shared/tx/**`），shared tx view 使用 `txId/signature` 通用交易标识，不再要求 EVM `0x` hash；EVM `TxToast` 与 `TradeHistoryDialog` 已改成 adapter，负责把 `txHash`、BscScan 链接、链图标和 DEX 图标映射为 shared view model。
- Task 9（第三批）：已抽出 shared token dialog foundation（`TokenSelectorDialogView`、`ManageTokensDialogView`、`SettingsIcon`），展示层只接收 token row view、地址行/头像 slot、余额文案、导入预览和回调；EVM `TokenSelector` 与 `ManageTokensDialog` 保留筛选、排序、余额读取、EVM 地址校验和 metadata 解析职责，并改成 shared view adapter。
- Task 9（第四批）：已抽出 shared settings foundation（`SwapSettingsDialogView`、`Tooltip`、`HelpCircleIcon`、`ThemeModeIcons`），设置弹层展示层支持通用交易速度/优先费组选项、滑点、自动滑点、主题切换和可选高级开关；EVM `SwapSettingsDialog` 已改成 adapter，继续把 gas speed、Save Gas、Fast mode 等 EVM 语义作为可选 view model 传入，Solana 后续可只传 slippage/priority fee，不渲染 EVM 专属项。
- Task 9（第五批）：已抽出 shared trade details foundation（`SwapTradeDetailsView`），价格/滑点/展开详情区/进度/详情行/路线详情按钮进入 shared 展示层；EVM `QuoteDetails` 已改成 adapter，继续保留 QuoteResult、RouteFi route、内部池、Handler tax、价格与 token 单位换算等 EVM 领域职责。
- Task 9（第六批）：已抽出 shared risk/chart foundation（`RiskIndicatorView`、`TokenRiskComparisonDialogView`、`SwapChartDialogView`、`src/shared/market/**`），EVM 风险与 K 线改成 adapter，Solana 风险、K 线、交易详情、设置、代币选择、管理代币、路线详情、交易通知和历史记录已接入 shared view。
- Task 10：`AppShell` 已动态加载 `SolanaShell`，动态导入失败时保留 Solana unsupported fallback；BSC/EVM 与 Solana 网络选择可互相切换。
- Task 11：首屏 runtime 边界脚本已加入 Solana SDK、muskcloud Solana endpoint、GeckoTerminal Solana marker 和 source import guard。
- Task 12：已新增 `e2e/solana-swap.spec.ts` 与 `e2e/mocks/solana-wallet.ts`，覆盖 Solana provider、quote、risk、settings、token selector、K 线 lazy 请求、交易提交、toast 和历史记录。
- Task 13：相关状态、复用、runtime boundary、性能预算和计划索引文档已更新。

最终实现说明：Solana Swap v1 已接入真实 `SolanaShell`，默认 `SOL -> USDT`，支持 Solana 钱包连接/详情、common/custom/default-list placeholder 代币选择、base58 mint 导入、余额读取、muskcloud quote/swap、SOL/wSOL wrap/unwrap、RugCheck 风险检测（`tokenSolanaSecurity2` 仅作为 RugCheck fallback）、GoPlus Solana 风险对比、GeckoTerminal Solana K 线、交易通知和按钱包隔离的历史记录。Liquidity、EVM 测税、EVM approve/allowance、Save Gas/Fast mode 不纳入 Solana v1。

## Plan Review Fixes

- 计划中的“复用当前项目轻量 UI”不能直接复用 EVM `Token`、`QuoteSource`、`AmountBox` 里假定 EVM 地址的类型；实现时必须新增 Solana 自有类型，再在 UI props 层做最小适配。
- Solana Swap 的交互流程应与 EVM Swap 保持一致：选币、输入金额、debounced quote、展示价格/滑点/路线/风险、连接钱包、确认交易、提交并确认、刷新余额与状态提示。
- 不允许 `src/ecosystems/solana/**` 直接 import `src/ecosystems/evm/**` 业务组件或类型。Solana v1 的 UI 不允许复制 EVM markup；必须先把当前 EVM/BSC 已有界面的链无关展示层抽到 `src/shared/**`，再由 EVM 和 Solana 各自通过 adapter 接入。
- 共享 UI 只能接收链无关 view model，例如 `SwapTokenView`、`SwapRiskView`、`SwapQuoteDetailsView`；EVM `0x` 地址、EVM `Token`、RouteFi `QuoteSource`、allowance/approve 状态、Solana mint、Solana wallet/provider、VersionedTransaction 都必须留在各自生态 runtime 内。
- 参考项目中的 `REFERRAL_KEY` 是公开 referral/fee 派生地址，不是私钥；v1 仅记录在配置中，不默认启用 PDA 派生。实际执行优先复刻静态 `feeAccount` 映射。
- 非 Token2022 quote 阶段传 `platformFeeBps=100`，swap 阶段再传静态白名单 `feeAccount`；这两步必须同时实现，否则手续费无法进入指定账户。
- Token2022 代币不支持当前 fee account 分支；若 input/output mint 任一 owner 是 Token2022 program，必须在 quote 阶段省略 `platformFeeBps`，swap 阶段移除 `feeAccount` 并清理可能存在的 `quoteResponse.platformFee`。
- 当前项目 `package.json` 尚无 Solana SDK；执行实现前需要新增依赖并更新 lockfile。
- 首屏 runtime 检查脚本需要补 Solana forbidden markers，确保 `@solana/web3.js`、`node.muskcloud.club/sol`、`solQuote`、`solSwap` 不进入 App 首屏 chunk。
- 浏览器端不要假设 Node `Buffer` 全局存在；`VersionedTransaction.deserialize` 的 base64 解码应使用显式依赖或浏览器 `atob` 转 `Uint8Array`，并用 Vite build 验证不引入首屏 polyfill。
- `solSwap` 返回的是待用户签名的外部序列化交易；提交前必须做轻量交易体校验，至少确认用户 public key 是签名者/fee payer、quote input/output mint 与当前表单一致、`feeAccount` 只命中静态白名单、没有额外用户签名者，再交给钱包签名，避免盲签。
- `signAndSendTransaction` 不同钱包返回值可能是 string 或 `{ signature }`；`sendSolanaTransaction` 必须统一归一化 signature，并在成功后用匹配交易 blockhash 的确认策略、signature status 轮询或 legacy confirm 做确认/失败提示。
- 外部 `solSwap` 交易确认不能把已提交 signature 和“重新获取的最新 blockhash”强行配对；若 swap API / 解码交易不能提供与交易 `recentBlockhash` 匹配的 `lastValidBlockHeight`，确认逻辑必须退回到 `getSignatureStatuses` 轮询或 legacy `confirmTransaction(signature)`，避免使用错误 blockhash 造成假失败/假成功。
- Versioned transaction 可能使用 Address Lookup Table；交易体校验若需要检查 fee account、program id、账户集合或额外签名者，必须先解析 `message.addressTableLookups` 并用 `message.getAccountKeys({ addressLookupTableAccounts })` 获取完整账户集合。无法解析 lookup table 时，不得声称完成 fee account/账户白名单校验。
- Token2022 fee 处理需要在 quote 前优先识别 owner；若只能在 swap 前识别出 Token2022，必须重新获取不带 `platformFeeBps` 的 quote，避免 quote 与 swap body 金额不一致。
- `SOL_NATIVE_TOKEN_ID` 是原生 SOL UI sentinel，不是可发送给 SPL Token / metadata / ATA API 的真实 mint；所有 RPC、quote、swap、balance 和风险入口必须先转换为 `WSOL_MINT` 或走 native SOL 分支。
- SPL 余额和 ATA 读取不能默认只用 Token Program；实现需先读取 mint owner 或同时覆盖 Token Program / Token2022 Program，否则 Token2022 余额、ATA 和 feeAccount 判断会分叉。
- SOL/wSOL wrap 交易必须补齐 `feePayer`、recent blockhash 和确认流程；unwrap 当前计划是关闭 WSOL ATA，因此 UI 只能做“全部 unwrap”，不能让用户误以为支持部分 unwrap。
- Solana 风险请求必须加 TTL cache 和同 mint in-flight 去重；不要在两个金额框、TokenSelector 导入预览和风险弹层之间重复打 RugCheck / GoPlus / muskcloud fallback 请求。
- Solana 交易通知和历史不能直接复用 EVM `txHash: 0x...` 类型；若复用现有通知/历史 UI，必须先抽到 shared tx 模块并把交易标识泛化为 `txId/signature`，再由 EVM/Solana adapter 填充浏览器链接。
- Shared UI 不能做成一个被 App 壳静态依赖的超大单包。`BaseDialog`、`NetworkSelectionDialog` 这类 App 壳已使用的轻量 shared 组件可以进入首屏；Swap 主面板、TokenSelector、设置、风险、K 线、tx/history 等业务 shared UI 必须通过 EVM/Solana shell 或弹层 lazy path 才加载。
- 不要对整个 `src/shared/**` 做粗粒度 `manualChunks`；这会把 App 壳需要的轻量 shared 组件和 Swap/Chart/Tx 重 UI 绑成同一个首屏依赖。需要手动拆包时，应按 `shared-app-ui`、`shared-swap-core-ui`、`shared-swap-dialog-ui`、`shared-tx-ui`、`shared-chart-ui` 等粒度拆。
- UI 抽离不能把所有样式都塞回全局 `components.css`。首屏全局 CSS 仍要遵守 `docs/performance-budget.md`；重弹层、K 线和生态差异样式应保留 lazy route/chunk CSS 或明确证明进入全局不会突破预算。
- Shared view 不能 import asset manifest 或链配置来拿钱包/链图标；adapter 必须把 icon src、network label、explorer URL、address label 等作为 view model 传入 shared UI，避免 shared UI 被 EVM/Solana 配置污染。

## Shared UI Extraction Contract

Solana v1 需要复用当前 EVM/BSC Swap 的交互骨架和视觉语言，但不能复用 EVM 领域类型。执行 Task 9 时，必须先抽离当前 EVM UI 的链无关展示层，然后让 EVM 与 Solana 同时使用这些 shared view；Solana 不能通过复制 EVM JSX/CSS 来达成视觉一致。

- 抽出链无关基础展示组件到 `src/shared/components/**`，优先覆盖：
  - `AppHeaderView`：品牌、网络按钮、钱包按钮、语言/主题入口。
  - `Button` / `ErrorBanner` / `CopyIconButton` / `TokenAddressLineView`：当前 EVM 组件若不含链领域类型，应迁移或 re-export 到 shared。
  - `WalletDialogView` / `WalletDetailsDialogView`：钱包列表、已连接钱包类型、地址复制、当前网络、断开钱包。
  - `TxToastView` / `TradeHistoryDialogView`：交易状态、复制交易标识、浏览器链接和历史记录行。
- 抽出链无关 Swap 展示组件到 `src/shared/components/swap/**`，覆盖：
  - `SwapPanelView`：面板标题、工具按钮、上下金额框、切换按钮、详情折叠区、主按钮和错误位。
  - `TokenAmountField`：金额输入、余额、USD 文案、风险入口、快捷百分比和 token 选择按钮。
  - `TokenSelectorDialogView`：弹层壳、搜索框、常用 token chips、token row、导入预览、空状态。
  - `ManageTokensDialogView`：自定义代币列表、地址复制、删除入口、空状态。
  - `SwapTradeDetailsView`：价格、滑点、最小接收、价格影响、路线摘要、Token2022 transfer fee/risk 提示。
  - `SwapSettingsDialogView`：手动滑点、自动滑点和优先费/交易速度等设置槽位。
  - `TokenRiskComparisonDialogView`：复用当前 EVM 风险弹层的信息层级，支持多来源风险检查结果并排展示。
  - `SwapChartDialogView`：K 线弹层布局、窗口切换、token 方向切换、chart state 和 SVG 蜡烛图。
- EVM 现有组件必须改成 adapter 或 thin wrapper：
  - `AppHeader` -> `AppHeaderView`
  - `WalletDialog` -> `WalletDialogView`
  - `WalletDetailsDialog` -> `WalletDetailsDialogView`
  - `TxToast` -> `TxToastView`
  - `TradeHistoryDialog` -> `TradeHistoryDialogView`
  - `SwapPanel` / `AmountBox` / `TokenSelector` / `ManageTokensDialog` / `QuoteDetails` / `SwapSettingsDialog` / `TokenRiskDialog` / `SwapChartDialog` -> shared swap views
- Solana 新组件只能做 adapter：把 Solana wallet/token/quote/risk/tx/history/kline 状态映射成 shared view model，再交给 shared view 渲染。
- 若某个 EVM UI 片段暂时无法安全抽离，必须在计划执行时记录原因、风险和替代方案；不能在 Solana 下创建一份长期分叉的同款 UI。
- 共享展示组件 props 使用最小 view model：

```ts
export interface SwapTokenView {
  id: string;
  symbol: string;
  name?: string;
  logoUrl?: string;
  addressLabel?: string;
  chainBadge?: string;
  imported?: boolean;
}

export interface SwapRiskView {
  level: 'unknown' | 'low' | 'medium' | 'high';
  label: string;
  details?: string[];
  loading?: boolean;
  sources?: SwapRiskSourceView[];
}

export interface SwapRiskSourceView {
  source: 'RugCheck' | 'GoPlus';
  level: 'unknown' | 'low' | 'medium' | 'high';
  status: 'success' | 'error' | 'loading';
  risks: { level: 'danger' | 'warn'; name: string; value: string }[];
  totalHolders?: number;
  transferFee?: {
    current: number;
    next: number;
    nextBlock: number;
    showNext: boolean;
  };
  error?: string;
}
```

- EVM 保留自己的 `Token`、`QuoteSource`、allowance、approve、RouteFi/Handler submit runtime；EVM adapter 把现有状态转成 shared view model，不能把 EVM 领域类型塞进 shared props。
- Solana 保留自己的 `SolanaToken`、mint、quote/swap、wallet/provider、Token2022、VersionedTransaction runtime；Solana adapter 把 Solana 状态转成 shared view model，不能 import EVM component/type 来复用 UI。
- `TokenSelectorDialogView` 只负责渲染；EVM/Solana 各自实现搜索校验、metadata 拉取、余额读取、导入 token 和排序逻辑。Solana 搜索必须支持 base58 mint 与 `SOL_NATIVE_TOKEN_ID` sentinel，不能复用 EVM `isHexAddress`。
- `resolveSubmitState` 可以抽成链无关 `resolveSwapSubmitState`，但状态输入必须是通用 UI 状态；EVM 的 approve/batch 状态和 Solana 的 sign/send/confirm 状态通过 adapter 映射，避免把某条链的交易状态泄漏给另一条链。
- Solana 首屏仍只能动态加载 `SolanaShell`；shared UI 可以被 EVM/Solana runtime 复用，但 shared 层不得 import `@solana/*`、EVM ABI、RouteFi/Handler runtime 或 muskcloud Solana endpoint。

## Shared UI Bundle Strategy

采用“内部 UI 公共包 + 生态 UI adapter 包”的加载模型，但公共包必须按首屏/业务/弹层拆细，不能变成一个所有场景都要加载的巨型 UI 包：

- `shared-app-ui`：App 壳已经需要的极轻量 shared UI，例如 `BaseDialog`、`NetworkSelectionDialog`、语言/网络选择基础视图。允许进入 App first-screen chunk，但必须维持现有首屏预算。
- `shared-swap-core-ui`：Swap 主面板、金额输入、按钮状态、交易详情骨架等进入 EVM/Solana swap shell 后必需的链无关 UI。
- `shared-swap-dialog-ui`：TokenSelector、ManageTokens、Settings、Risk、RouteDetails 等打开弹层后才需要的 UI，继续 lazy load。
- `shared-tx-ui`：TxToast、TradeHistory 和中立 tx/history view model，只有出现交易通知、写入交易记录或打开历史时加载。
- `shared-chart-ui`：K 线弹层和 SVG chart view，只有打开 K 线时加载。
- `evm-ui-adapter`：`src/ecosystems/evm/**` 中把 BSC/EVM wallet/token/quote/risk/tx/history/kline 状态映射成 shared view model 的薄适配层。
- `solana-ui-adapter`：`src/ecosystems/solana/**` 中把 Solana wallet/mint/quote/risk/signature/kline 状态映射成 shared view model 的薄适配层。
- 进入 EVM/BSC 时加载：App 壳 + `shared-app-ui` + `shared-swap-core-ui` + `evm-ui-adapter` + EVM runtime 按需 chunk。
- 进入 Solana 时加载：App 壳 + `shared-app-ui` + `shared-swap-core-ui` + `solana-ui-adapter` + Solana runtime 按需 chunk。
- 从 EVM/BSC 切到 Solana 时，浏览器应复用已缓存的 shared app/core/dialog/chart/tx chunk，只增量加载 `solana-ui-adapter` 和 Solana SDK/runtime；从 Solana 切回 EVM/BSC 同理。
- Swap 主面板 shared UI 不应进入 App first-screen chunk；TokenSelector、设置、K 线、风险、tx/history 等 shared UI 还必须保持弹层级 lazy load。
- 优先依赖 Vite/Rollup 对动态 import 共享依赖的自然拆分；若 build 后发现 shared UI 被重复打进 EVM/Solana chunks，或被错误并入 App chunk，再通过 `vite.config.ts` `manualChunks` 精准拆出上述 shared UI groups。禁止用一个 `shared` manual chunk 覆盖整个 `src/shared/**`。
- 验收时必须检查构建产物：shared UI 按 app/core/dialog/tx/chart 维度复用，EVM 与 Solana adapter 不重复打包同一大段 UI，Solana SDK/muskcloud endpoint 不进入 shared UI 或 App chunk。

## EVM Swap Parity Scope

除 Liquidity 外，Solana v1 以“用户体感接近 EVM Swap”为目标。对齐范围按三档执行：

- **必须同等可见**：入口、布局、弹层、状态反馈、交易历史等用户直接感知能力应与 EVM Swap 基本一致。
- **链差异适配**：钱包、签名、gas/priority fee、风险来源、地址格式、原生币处理按 Solana 语义实现，但交互位置和信息层级保持一致。
- **明确不纳入 v1**：Liquidity、EVM 测税、EVM approve/allowance、EVM gas saving / fast swap 原样能力不复制到 Solana。

本计划中提到的 EVM Swap 对齐基准，默认指当前项目已实现且可选的 BSC Swap（`chainId=56`）用户体验；代码层仍保持通用 EVM adapter，不把 Solana runtime 绑定到 BSC 业务类型。

| EVM Swap 能力 | Solana v1 对齐方式 | 范围 |
| --- | --- | --- |
| 应用 Header、网络选择、钱包入口、语言/主题 | 复用 shared header/view pattern 或实现 Solana adapter，视觉与 BSC Swap 一致；Solana Header 允许切回 EVM/BSC，EVM/BSC Header 也允许切到 Solana | 必须同等可见；不直接 import EVM `AppHeader` 类型 |
| 钱包连接与详情 | Solana wallet dialog / wallet details dialog 对齐当前 BSC 钱包详情：已连接钱包类型、钱包地址可复制、当前网络、断开钱包 | 链差异适配；不额外添加最近交易入口或地址浏览器跳转 |
| Swap 主面板、上下金额框、切换按钮、快捷比例、主按钮状态 | 抽到 shared Swap UI，由 EVM/Solana adapter 接入 | 必须同等可见；主按钮状态映射到 Solana connect/sign/send/confirm |
| 常用代币 | 内置 `SOL / USDT / USDC`，以 common token chips 展示 | 必须同等可见；SOL 使用 UI sentinel，API 前转 WSOL |
| 代币列表 | 对齐当前 BSC token selector：常用代币 + 用户自定义代币 + 默认代币列表占位；当前默认代币列表暂未接入时保持空数据源，不伪造来源；选中代币置顶，排序方式跟 BSC 一致 | 必须同等可见；后续若接入远端列表，另补 list loader |
| 导入代币、管理代币 | 复用 TokenSelector/ManageTokens 的 shared 视图，Solana 自己实现 base58 mint 校验、metadata、风险确认、localStorage | 必须同等可见；不复用 EVM `isHexAddress` |
| 余额展示与排序 | 读取 native SOL、SPL Token、Token2022 余额，并在 selector 中显示/排序 | 必须同等可见；使用 cache/in-flight 避免重复 RPC |
| 询价、价格、滑点、路线详情 | 使用 `solQuote` 返回数据展示 quote-derived price、priceImpact、minimum received、routePlan | 必须同等可见；不接入独立 spot price oracle |
| 设置弹层 | 复用设置弹层视觉；Solana 显示手动滑点、自动滑点、priority fee 档位 | 链差异适配；不显示 EVM gas saving / fast swap |
| 风险入口和风险弹层 | 复用 EVM 风险入口/弹层的信息层级，展示 RugCheck 与 GoPlus 对比，`tokenSolanaSecurity2` 仅作为 RugCheck fallback | 链差异适配；不显示 EVM buy/sell tax |
| K 线/图表按钮 | 对齐 EVM 的 K 线按钮、弹层、窗口切换和状态文案，Solana 数据源同样使用 GeckoTerminal Public API | 必须同等可见；打开弹层后才请求 pools/OHLCV |
| 上链 toast | 抽到 shared tx toast 或做 Solana adapter，显示 signing/submitted/success/failed、signature、Solscan 链接 | 必须同等可见；tx id 是 Solana signature，不是 `0x` hash |
| 交易历史 | 抽到 shared history 或做 Solana adapter，保存 swap/wrap/unwrap 状态、金额、token、route、signature、Solscan 链接 | 必须同等可见；localStorage key 按 `chainId=-1 + wallet` 隔离 |
| 提交后刷新 | 成功/失败后刷新余额、quote 状态、history、toast | 必须同等可见；与 EVM post-tx refresh 体感一致 |
| 流动性 | 不实现 | 明确不在 v1 范围 |

### Confirmed Scope Decisions

用户已确认以下对齐口径：

- EVM 对齐基准指当前项目已实现的 BSC Swap。
- Solana 与 EVM/BSC 网络选择必须双向可切换。
- Solana 钱包详情只对齐当前 BSC 钱包详情已有项：钱包类型、可复制地址、当前网络、断开钱包。
- Solana 代币列表对齐 BSC：常用代币 + 用户自定义 + 默认代币列表占位；默认列表暂未接入；选中代币置顶，排序规则一致。
- Solana K 线保持和当前 BSC K 线一致，不额外暴露 pool 切换。

## Solana Price, Tax, And Risk Capability

- 代币价格：按 quote-derived 方案实现。`solQuote` 返回 `inAmount`、`outAmount`、`priceImpactPct`、`swapUsdValue`、`routePlan`，v1 用这些数据展示 1 token 兑换价格、价格影响、最小接收、路线和当前输入金额对应 USD。当前参考项目的 `useCurrencyUsdPrice` 不覆盖 Solana `chainId=-1`，所以 v1 不接入独立 Solana token spot price oracle，也不在 token 列表里承诺常驻 USD 单价；若后续需要常驻行情，再另立计划接入稳定 Solana price API。
- 测税：v1 暂不实现。不要调用 EVM `getTax`、Handler tax simulation，也不要展示 Solana 买税/卖税/转账税模块。Token2022 transfer fee 只作为风险/费用信息展示，不进入测税、自动滑点或 EVM tax UI。
- 风险检测：可实现，并按当前 EVM 风险检测组件的信息层级接入。Solana v1 展示 RugCheck 与 GoPlus 两个风险来源；`tokenSolanaSecurity2` 与 RugCheck 视为同源，仅在 RugCheck 请求失败时作为 fallback 请求并归一化到 RugCheck source report。总风险徽标取可用来源中的更高风险级别；单个来源失败时显示该来源不可用，另一个来源仍可展示。
- 自动滑点：Solana 自动滑点来自 quote 请求的 `dynamicSlippage=true` 与返回的 `slippageBps`，不是 EVM Handler 测税推导。Token2022 transfer fee 只用于风险/费用提示和 feeAccount 分支处理，不参与 EVM 式税率自动滑点计算。
- 验收口径：Solana v1 必须展示 quote-derived price / price impact / swapUsdValue；必须展示 RugCheck 与 GoPlus 的风险对比，`tokenSolanaSecurity2` 仅作为 RugCheck fallback；必须展示 Token2022 transfer fee；不得新增或复用 EVM `getTax`、Handler 测税、GoPlus EVM 风险、EVM buy/sell tax UI。

## External Reference

参考项目路径：

- Solana 常量：`D:/items/.tmp/musk-swap3.0/apps/web/src/config/solana.ts`
- 钱包 Provider：`D:/items/.tmp/musk-swap3.0/apps/web/src/components/Solana/WalletProvider.tsx`
- 钱包按钮：`D:/items/.tmp/musk-swap3.0/apps/web/src/components/Solana/WalletButton.tsx`
- 询价：`D:/items/.tmp/musk-swap3.0/apps/web/src/views/Solana/hooks/useBestTrade.ts`
- 交易构造和 fee account：`D:/items/.tmp/musk-swap3.0/apps/web/src/views/Solana/hooks/useConfirmModalState.ts`
- SOL/wSOL 包装：`D:/items/.tmp/musk-swap3.0/apps/web/src/views/Solana/hooks/useWrapCallback.ts`
- 代币和余额：`D:/items/.tmp/musk-swap3.0/apps/web/src/views/Solana/hooks/useToken.ts`
- 风险：`D:/items/.tmp/musk-swap3.0/apps/web/src/components/AccessRisk/utils/fetchTokenRisk.ts`
- GeckoTerminal API：`https://api.geckoterminal.com/docs/index.html`
- GeckoTerminal API Guide：`https://apiguide.geckoterminal.com/`

## Data Contract

### Solana Constants

```ts
export const SOLANA_CHAIN_ID = -1;
export const SOL_NATIVE_TOKEN_ID = 'sol-native';
export const WSOL_MINT = 'So11111111111111111111111111111111111111112';
export const SOLANA_RPC_URL = 'https://node.muskcloud.club/sol';
export const SOLANA_QUOTE_URL = 'https://node.muskcloud.club/solQuote';
export const SOLANA_SWAP_URL = 'https://node.muskcloud.club/solSwap';
export const SOLANA_METADATA_BASE_URL = 'https://app.muskcloud.club';
export const SOLANA_EXPLORER_URL = 'https://solscan.io';
export const SOLANA_GECKO_NETWORK = 'solana';
export const GECKOTERMINAL_BASE_URL = 'https://api.geckoterminal.com/api/v2';
export const SOLANA_PLATFORM_FEE_BPS = 100;
export const SOLANA_REFERRAL_KEY = '3jsvUKwbUuXGKs2MSgZAojebEUBfBXKFJpUSkjTxqMiN';
export const SOLANA_TOKEN_2022_PROGRAM = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
```

### Fee Account Mapping

```ts
export const SOLANA_FEE_ACCOUNTS_BY_MINT: Record<string, string> = {
  [WSOL_MINT]: '3SSMePURbA8cHp88kSz73JwzmuDKJd7aZGHSVtrGzJPy',
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: 'B43ou6fkY34TYZki8GUk4QmZMTo7Rfx2Vug4P9ndeAjN',
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: '7oPjmSosdUYQv8fKMYtBh6Agqzvi5f3owq8dSpZKFyqQ',
};
```

规则：

- `resolveSolanaFeeAccount(inputMint, outputMint)` 先查 `inputMint`，再查 `outputMint`，没有命中返回 `undefined`。
- 非 Token2022 quote 请求传 `platformFeeBps=100`；Token2022 quote 请求不传平台费参数。
- swap 请求只有在 fee account 命中且非 Token2022 时传 `feeAccount`。
- Token2022 命中时移除 `feeAccount` 并清理 `quoteResponse.platformFee`，避免 swap API 使用平台费账户。

### Solana Token Model

```ts
export interface SolanaToken {
  chainId: -1;
  mint: string;
  symbol: string;
  name?: string;
  decimals: number;
  logoUrl?: string;
  imported?: boolean;
  importedAt?: number;
}
```

规则：

- `mint` 默认必须是 Solana public key 字符串，不使用 EVM `Address` 类型；唯一例外是原生 SOL 的 UI sentinel。
- 原生 SOL 使用 `SOL_NATIVE_TOKEN_ID` 作为 UI sentinel；除 native balance 分支外，报价、交易、metadata、risk、ATA 和 SPL token balance API 必须先替换为 `WSOL_MINT` 或直接跳过，禁止把该 sentinel 传给 `PublicKey` 校验。
- 常用代币内置 `SOL / USDT / USDC`。

### Solana GeckoTerminal K-Line

GeckoTerminal Public API 当前用于 EVM K 线，Solana v1 也使用同一第三方来源，但实现放在 Solana runtime：

- Network id: `solana`.
- Pool discovery:

```txt
GET ${GECKOTERMINAL_BASE_URL}/networks/solana/tokens/<mint>/pools
  ?include=base_token,quote_token
  &order=h24_volume_usd_desc
  &page=1
```

- OHLCV:

```txt
GET ${GECKOTERMINAL_BASE_URL}/networks/solana/pools/<poolAddress>/ohlcv/<minute|hour|day>
  ?token=<base|quote>
  &aggregate=<5|15|1|4>
  &limit=100
  &currency=token
```

Rules:

- K-line code must be lazy-loaded only when the chart dialog opens; it must not enter App first-screen chunk or Solana swap initial render chunk unless the dialog is opened.
- `SOL_NATIVE_TOKEN_ID` maps to `WSOL_MINT` before GeckoTerminal requests.
- Pool discovery should query both selected mints, merge the first two pages at most, dedupe pool addresses, then pick the first pool whose base/quote token ids match the selected pair. GeckoTerminal token relationship ids are not EVM-only; parsing must support Solana base58 token addresses after the final `_`.
- Reuse EVM K-line windows: `5m / 15m / 1h / 4h / 1D`.
- Preserve EVM chart states: loading, not-found, rate-limited, failed, empty and ready.
- Match current BSC behavior: do not expose pool switching in the K-line dialog.
- GeckoTerminal 429 must trigger a short cooldown, matching the existing EVM K-line behavior.
- K-line data is display-only and must not feed quote, minimum received, slippage, risk, or transaction construction.

### Quote Request

GET `https://node.muskcloud.club/solQuote` with:

```txt
inputMint=<WSOL or SPL mint>
outputMint=<WSOL or SPL mint>
amount=<raw amount>
platformFeeBps=100   # only when neither side is Token2022
slippageBps=<manual bps>
```

自动滑点时不传 `slippageBps`，改传：

```txt
dynamicSlippage=true
```

Token2022 输入或输出时不传 `platformFeeBps`；如果 Token2022 是 swap 前才识别出来，必须先重新 quote。

### Swap Request

POST `https://node.muskcloud.club/solSwap`:

```ts
{
  quoteResponse,
  userPublicKey: account,
  dynamicComputeUnitLimit: true,
  prioritizationFeeLamports: {
    priorityLevelWithMaxLamports: {
      maxLamports: 10000000,
      priorityLevel: 'medium' | 'high' | 'veryHigh'
    }
  },
  feeAccount?: string,
  dynamicSlippage?: true
}
```

返回：

```ts
{
  swapTransaction: string;
  simulationError?: {
    error: string;
    errorCode: string;
  };
}
```

## Task 1: Add Dependencies

**Files:**

- Modify: `package.json`
- Modify: `pnpm-lock.yaml`

**Steps:**

1. Run `pnpm add @solana/web3.js @solana/spl-token`.
2. Confirm dependencies are added to `dependencies`, not `devDependencies`.
3. Do not add `@jup-ag/wallet-adapter` in v1.
4. Run `pnpm run test:unit -- tests/unit/injected-network-probe.test.ts tests/unit/app-shell.test.tsx` if available, otherwise run `pnpm run test:unit -- tests/unit/app-shell.test.tsx`.

**Acceptance:**

- Lockfile updates cleanly.
- Existing app shell tests still pass.

## Task 2: Add Solana Domain Config And Pure Helpers

**Files:**

- Create: `src/ecosystems/solana/domains/config.ts`
- Create: `src/ecosystems/solana/domains/types.ts`
- Create: `src/ecosystems/solana/domains/address.ts`
- Create: `src/ecosystems/solana/domains/fee.ts`
- Test: `tests/unit/solana-fee.test.ts`
- Test: `tests/unit/solana-address.test.ts`

**Implementation:**

- `config.ts` exports constants from the Data Contract.
- `types.ts` exports `SolanaToken`, `SolanaQuoteResponse`, `SolanaTrade`, `SolanaPriorityLevel`.
- `address.ts` exports:
  - `isValidSolanaAddress(address: string): boolean`
  - `normalizeSolanaAddress(address: string): string | undefined`
  - `isNativeSolanaToken(mint?: string): boolean`
  - `toQuoteMint(mint: string): string`
- `fee.ts` exports:
  - `resolveSolanaFeeAccount(inputMint: string, outputMint: string): string | undefined`
  - `cloneQuoteWithoutPlatformFeeForToken2022<T extends { platformFee?: unknown }>(quote: T): T`

**Tests:**

- Valid public keys pass and invalid strings fail.
- `SOL_NATIVE_TOKEN_ID` maps to `WSOL_MINT` for quote.
- `resolveSolanaFeeAccount(WSOL, unknown)` returns WSOL fee account.
- `resolveSolanaFeeAccount(unknown, USDT)` returns USDT fee account.
- Unknown pair returns `undefined`.

## Task 3: Add Solana Wallet Runtime

**Files:**

- Create: `src/ecosystems/solana/domains/wallet.ts`
- Test: `tests/unit/solana-wallet.test.ts`

**Implementation:**

- Detect providers in priority order:
  - `window.phantom?.solana`
  - `window.solana`
  - `window.backpack`
  - `window.solflare`
- Export:
  - `getInjectedSolanaProvider(win?: Window): SolanaInjectedProvider | undefined`
  - `getSolanaProviderLabel(provider, source): string`
  - `connectSolanaWallet(provider): Promise<{ address: string; publicKey: PublicKey }>`
  - `disconnectSolanaWallet(provider): Promise<void>`
  - `sendSolanaTransaction(provider, connection, transaction): Promise<string>`
- `sendSolanaTransaction` priority:
  - If provider has `signAndSendTransaction`, use it.
  - Else if provider has `signTransaction`, send via `connection.sendRawTransaction`.
  - Normalize wallet results from either `string` or `{ signature: string }` to a signature string.
  - Confirm submitted signatures with the matching blockhash strategy only when the transaction's `recentBlockhash` and matching `lastValidBlockHeight` are available.
  - For externally serialized swap transactions where the matching `lastValidBlockHeight` is unavailable, use `getSignatureStatuses` polling or legacy `confirmTransaction(signature)` instead of pairing the signature with a newly fetched blockhash.
  - Surface confirmation failure separately from user rejection.
  - Throw user-facing error if neither exists.

**Tests:**

- Provider priority is deterministic.
- Phantom/Backpack/Solflare labels resolve correctly.
- connect returns base58 address.
- send path chooses `signAndSendTransaction` before `signTransaction`.
- send path normalizes string and object signature return values.
- confirmation failure produces a normalized error without marking the swap as successful.
- external swap confirmation does not use a newly fetched blockhash for an older serialized transaction.

## Task 4: Add Solana Client, Tokens, Metadata, And Balances

**Files:**

- Create: `src/ecosystems/solana/domains/client.ts`
- Create: `src/ecosystems/solana/domains/tokens.ts`
- Create: `src/ecosystems/solana/domains/token-list.ts`
- Create: `src/ecosystems/solana/domains/custom-tokens.ts`
- Create: `src/ecosystems/solana/domains/token-selection.ts`
- Create: `src/ecosystems/solana/domains/balances.ts`
- Test: `tests/unit/solana-tokens.test.ts`
- Test: `tests/unit/solana-balances.test.ts`

**Implementation:**

- `client.ts` exports `createSolanaConnection(endpoint = SOLANA_RPC_URL)`.
- `tokens.ts` exports:
  - `getSolanaCommonTokens()`
  - `findSolanaCommonToken(mint)`
  - `fetchSolanaTokenMetadata(mint, fetcher = fetch)`
  - `mergeSolanaTokens(base, imported)`
  - `getSolanaTokenList(imported, resolvedMetadata)`
  - `loadSolanaDefaultTokenList()`
  - `validateSolanaTokenImport(mint)`
  - `readSolanaCustomTokens(storage, account)`
  - `writeSolanaCustomTokens(storage, account, tokens)`
  - `sortSolanaTokenSelectorRows(tokens, selectedToken, balances, query)`
  - `resolveSolanaTokenSelection(query, state)`
  - `readSolanaMintProgramOwner(connection, mint)`
  - `isSolanaToken2022Mint(connection, mint)`
- Metadata endpoint: `GET ${SOLANA_METADATA_BASE_URL}/api/getSolanaToken?address=${mint}`.
- Token list v1 follows current BSC selector structure: common tokens + user custom tokens + default token list source. Because the Solana default token list is not connected yet, `loadSolanaDefaultTokenList()` returns an empty list with an explicit TODO and must not fabricate remote-list data.
- Custom/imported tokens persist in localStorage by wallet account and `SOLANA_CHAIN_ID`, isolated from EVM token storage.
- Token selection state should support BSC-parity UX: common token chips, selected token pinned first, same row sorting behavior as BSC, search by symbol/name/mint, import preview, import confirmation, manage imported tokens, and stable selected pay/receive pair.
- `balances.ts` exports:
  - `readSolanaNativeBalance(connection, publicKey)`
  - `readSolanaTokenBalances(connection, publicKey, tokens)`
  - `formatSolanaUnits(raw, decimals)`
  - Balance reads must skip `SOL_NATIVE_TOKEN_ID` sentinel for SPL calls and cover both Token Program and Token2022 accounts.

**Tests:**

- Common tokens include SOL/USDT/USDC.
- Metadata response maps `address/logoURI` to `mint/logoUrl`.
- Token list merges common, imported, default-list placeholder and metadata-resolved tokens without duplicates.
- Token selector pins the selected token first and keeps Solana sorting equivalent to the current BSC selector.
- Custom tokens persist by wallet and do not leak into EVM localStorage keys.
- Token import rejects invalid base58 mints and `SOL_NATIVE_TOKEN_ID` as a custom SPL mint.
- Token selection can restore a stored SOL/USDT pair and can swap pay/receive selections.
- Native balance returns raw lamports as string.
- SPL balance handles existing ATA.
- SPL balance returns `0` when ATA missing and fallback scan finds nothing.
- Token2022 mint owner selects Token2022 token account reads instead of the default Token Program only.

## Task 5: Add Solana Quote Runtime

**Files:**

- Create: `src/ecosystems/solana/domains/quote.ts`
- Test: `tests/unit/solana-quote.test.ts`

**Implementation:**

- Export:
  - `buildSolanaQuoteUrl(request): string`
  - `fetchSolanaQuote(request, options): Promise<SolanaTrade>`
- Request fields:
  - `inputMint`
  - `outputMint`
  - `rawAmount`
  - `slippageBps`
  - `dynamicSlippage`
  - `inputToken`
  - `outputToken`
  - `hasToken2022`
- `SOL_NATIVE_TOKEN_ID` must be replaced by `WSOL_MINT` in the URL.
- `platformFeeBps=100` is included only when `hasToken2022 !== true`.
- Quote response maps to:
  - `inputAmount`
  - `outputAmount`
  - `minimumAmount`
  - `priceImpactPct`
  - `swapUsdValue`
  - `routePlan`
  - `quoteResponse`

**Tests:**

- Non-Token2022 URL includes `platformFeeBps=100`.
- Token2022 quote URL omits `platformFeeBps`.
- Manual slippage includes `slippageBps`.
- Dynamic slippage includes `dynamicSlippage=true` and omits `slippageBps`.
- Quote error throws a normalized error.
- SOL input/output are converted to WSOL for API while UI tokens remain SOL.

## Task 6: Add Solana Swap Runtime

**Files:**

- Create: `src/ecosystems/solana/domains/swap.ts`
- Test: `tests/unit/solana-swap.test.ts`

**Implementation:**

- Export:
  - `isSolanaToken2022(connection, inputMint, outputMint): Promise<boolean>`
  - `loadSolanaAddressLookupTables(connection, transaction): Promise<AddressLookupTableAccount[]>`
  - `buildSolanaSwapBody(params): Record<string, unknown>`
  - `decodeSolanaSwapTransaction(base64): VersionedTransaction`
  - `verifySolanaSwapTransaction(transaction, expected): void`
  - `executeSolanaSwap(params): Promise<string>`
- `buildSolanaSwapBody` must:
  - Include `dynamicComputeUnitLimit: true`.
  - Include priority fee `{ maxLamports: 10000000, priorityLevel }`.
  - Include `dynamicSlippage: true` when enabled.
  - Include `feeAccount` only when resolved and not Token2022.
  - Clone quote response before setting `platformFee = null`.
- `executeSolanaSwap`:
  - POSTs to `SOLANA_SWAP_URL`.
  - Throws on `simulationError`.
  - Deserializes `swapTransaction` with a browser-safe base64 decoder that returns `Uint8Array`; do not rely on a global Node `Buffer`.
  - Loads Address Lookup Tables for v0 transactions before account verification.
  - Verifies the transaction before wallet signing: current wallet must be a required signer, the expected fee payer / account keys must match the quote context as far as the serialized message allows, and any platform fee account must be in `SOLANA_FEE_ACCOUNTS_BY_MINT`.
  - Rejects or surfaces a blocking verification error if lookup tables required for account validation cannot be loaded.
  - Sends through `sendSolanaTransaction`.

**Tests:**

- Fee account selection uses input priority.
- Token2022 branch removes platform fee.
- Priority fee body matches reference project.
- Simulation error becomes user-facing error.
- Browser-safe base64 decoder works when `globalThis.Buffer` is undefined.
- Transaction verification rejects wrong signer or unknown fee account.
- Transaction verification covers account keys loaded from Address Lookup Tables.
- Transaction verification fails closed when required lookup tables cannot be resolved.
- Versioned transaction is passed to wallet send function.

## Task 7: Add SOL/wSOL Wrap Runtime

**Files:**

- Create: `src/ecosystems/solana/domains/wrap.ts`
- Test: `tests/unit/solana-wrap.test.ts`

**Implementation:**

- Export:
  - `createWrapSolTransaction(connection, owner, lamports)`
  - `createUnwrapSolTransaction(connection, owner)`
  - `isSolanaWrapPair(inputMint, outputMint)`
- Wrap:
  - Compute WSOL ATA with `getAssociatedTokenAddress`.
  - If ATA missing, add `createAssociatedTokenAccountInstruction`.
  - Add `SystemProgram.transfer`.
  - Add `createSyncNativeInstruction`.
  - Set fee payer and recent blockhash before handing the transaction to the wallet.
- Unwrap:
  - Only supports closing the full WSOL ATA.
  - Add `createCloseAccountInstruction`.
  - Set fee payer and recent blockhash before handing the transaction to the wallet.

**Tests:**

- SOL -> WSOL pair is detected.
- WSOL -> SOL pair is detected.
- Wrap with missing ATA includes create ATA before transfer and sync.
- Unwrap creates close account instruction.
- Wrap/unwrap transactions include fee payer and recent blockhash.

## Task 8: Add Solana Risk Comparison Runtime

**Files:**

- Create: `src/ecosystems/solana/domains/risk.ts`
- Create: `src/ecosystems/solana/domains/risk-cache.ts`
- Test: `tests/unit/solana-risk.test.ts`

**Implementation:**

- Export:
  - `fetchSolanaRiskSourceReports(mint, fetcher = fetch)`
  - `fetchSolanaTokenRiskComparison(mint, fetcher = fetch)`
  - `summarizeSolanaRiskSource(report)`
  - `summarizeSolanaRiskComparison(comparison)`
- `risk-cache.ts` exports Solana risk TTL cache and same-mint in-flight dedupe helpers, modeled after the EVM risk cache but keyed by Solana mint and source set.
- Request both sources independently with `Promise.allSettled`:
  - RugCheck: `https://api.rugcheck.xyz/v1/tokens/${mint}/report`
  - muskcloud: `https://app.muskcloud.club/swap/tokenSolanaSecurity2?contractAddresses=${mint}`
- Do not treat muskcloud as only a fallback; the UI needs both source reports for comparison.
- Normalize each source report:
  - `source: 'rugcheck' | 'goplus'`；`tokenSolanaSecurity2` fallback 成功时也归一化为 `rugcheck`
  - `status: 'success' | 'error'`
  - `risks: { level: 'danger' | 'warn'; name: string; value: string }[]`
  - `totalHolders`
  - `transferFee.current`
  - `transferFee.next`
  - `transferFee.nextBlock`
  - `transferFee.showNext`
- Derive each source risk summary:
  - any `danger` risk => high risk
  - any `warn` risk => medium risk
  - no risks => low risk
  - failed/unknown response => unknown risk
- Derive the combined risk badge from the highest severity across successful sources; if both fail, use unknown.
- Skip `SOL_NATIVE_TOKEN_ID` and native SOL; do not call risk APIs with the native UI sentinel.
- Do not implement EVM-style buy/sell/transfer tax simulation for Solana. Token2022 transfer fee is the only v1 fee-like Solana signal and must be displayed separately from EVM tax wording.
- TokenSelector import preview, amount field risk badge and risk dialog must share the same cache/in-flight request for a mint.

**Tests:**

- RugCheck success maps into a RugCheck source report.
- muskcloud fallback success maps into the RugCheck source report when the RugCheck primary request fails.
- RugCheck failure still returns the muskcloud source report if muskcloud succeeds.
- muskcloud failure still returns the RugCheck source report if RugCheck succeeds.
- Both failures produce an unknown combined summary and per-source errors.
- Transfer fee config is normalized.
- Risk cache dedupes concurrent same-mint requests and expires by TTL.
- Native SOL is skipped.
- Source and combined risk level mapping handles danger/warn/empty/failed payloads.

## Task 9: Add SolanaShell And Swap UI

**Files:**

- Create or move: `src/shared/components/Button.tsx`
- Create or move: `src/shared/components/ErrorBanner.tsx`
- Create or move: `src/shared/components/CopyIconButton.tsx`
- Create: `src/shared/components/TokenAddressLineView.tsx`
- Create: `src/shared/components/AppHeaderView.tsx`
- Create: `src/shared/components/WalletDialogView.tsx`
- Create: `src/shared/components/WalletDetailsDialogView.tsx`
- Create: `src/shared/components/TxToastView.tsx`
- Create: `src/shared/components/TradeHistoryDialogView.tsx`
- Create: `src/shared/components/swap/SwapPanelView.tsx`
- Create: `src/shared/components/swap/TokenAmountField.tsx`
- Create: `src/shared/components/swap/TokenSelectorDialogView.tsx`
- Create: `src/shared/components/swap/SwapTradeDetailsView.tsx`
- Create: `src/shared/components/swap/SwapSettingsDialogView.tsx`
- Create: `src/shared/components/swap/TokenRiskComparisonDialogView.tsx`
- Create: `src/shared/components/swap/ManageTokensDialogView.tsx`
- Create: `src/shared/components/swap/SwapChartDialogView.tsx`
- Create: `src/shared/components/swap/types.ts`
- Create or modify: `src/shared/tx/tx-notifications.ts`
- Create or modify: `src/shared/tx/trade-history.ts`
- Create or modify: `src/shared/market/kline.ts`
- Modify: `src/ecosystems/evm/layout/AppHeader.tsx`
- Modify: `src/ecosystems/evm/components/Button.tsx`
- Modify: `src/ecosystems/evm/components/ErrorBanner.tsx`
- Modify: `src/ecosystems/evm/components/CopyIconButton.tsx`
- Modify: `src/ecosystems/evm/components/TokenAddressLine.tsx`
- Modify: `src/ecosystems/evm/components/WalletDialog.tsx`
- Modify: `src/ecosystems/evm/components/WalletDetailsDialog.tsx`
- Modify: `src/ecosystems/evm/components/TxToast.tsx`
- Modify: `src/ecosystems/evm/components/TradeHistoryDialog.tsx`
- Modify: `src/ecosystems/evm/features/swap/components/SwapPanel.tsx`
- Modify: `src/ecosystems/evm/components/AmountBox.tsx`
- Modify: `src/ecosystems/evm/components/TokenSelector.tsx`
- Modify: `src/ecosystems/evm/components/ManageTokensDialog.tsx`
- Modify: `src/ecosystems/evm/components/QuoteDetails.tsx`
- Modify: `src/ecosystems/evm/components/RouteFiAdvancedRouteDialog.tsx`
- Modify: `src/ecosystems/evm/components/TokenRiskDialog.tsx`
- Modify: `src/ecosystems/evm/components/SwapSettingsDialog.tsx`
- Modify: `src/ecosystems/evm/components/SwapChartDialog.tsx`
- Modify: `src/ecosystems/evm/domains/market/kline.ts`
- Modify: `src/ecosystems/evm/domains/market/use-kline-data.ts`
- Create: `src/ecosystems/solana/SolanaShell.tsx`
- Create: `src/ecosystems/solana/pages/SolanaSwapPage.tsx`
- Create: `src/ecosystems/solana/layout/SolanaHeader.tsx`
- Create: `src/ecosystems/solana/domains/market/kline.ts`
- Create: `src/ecosystems/solana/domains/market/use-kline-data.ts`
- Create: `src/ecosystems/solana/components/SolanaSwapPanel.tsx`
- Create: `src/ecosystems/solana/components/SolanaTokenSelector.tsx`
- Create: `src/ecosystems/solana/components/SolanaManageTokensDialog.tsx`
- Create: `src/ecosystems/solana/components/SolanaTradeDetails.tsx`
- Create: `src/ecosystems/solana/components/SolanaSettingsDialog.tsx`
- Create: `src/ecosystems/solana/components/SolanaSwapChartDialog.tsx`
- Create: `src/ecosystems/solana/components/SolanaWalletDialog.tsx`
- Create: `src/ecosystems/solana/components/SolanaWalletDetailsDialog.tsx`
- Create: `src/ecosystems/solana/components/SolanaTxToast.tsx`
- Create: `src/ecosystems/solana/components/SolanaTradeHistoryDialog.tsx`
- Create: `src/ecosystems/solana/components/SolanaRouteDetailsDialog.tsx`
- Create: `src/ecosystems/solana/solana.css`
- Test: `tests/unit/solana-shell.test.tsx`
- Test: `tests/unit/solana-swap-panel.test.tsx`
- Test: `tests/unit/solana-kline.test.ts`
- Test: `tests/unit/solana-swap-chart-dialog.test.tsx`
- Test: `tests/unit/shared-shell-ui.test.tsx`
- Test: `tests/unit/shared-tx-ui.test.tsx`
- Test: `tests/unit/shared-swap-ui.test.tsx`

**Implementation:**

- Shared UI extraction:
  - Extraction is mandatory before Solana UI implementation. Do not build Solana-only copies of EVM JSX/CSS for swap, wallet, tx toast/history, settings, risk, chart or token selector UI.
  - Extract only presentational layout and interactions that are chain-neutral.
  - Shared components accept `SwapTokenView`, `SwapRiskView`, transaction view models, wallet view models, plain strings/numbers, callbacks and render slots.
  - Shared components must not import `src/ecosystems/evm/**`, `src/ecosystems/solana/**`, EVM ABI, RouteFi/Handler runtime, Solana SDK or Solana endpoints.
  - EVM components must become thin adapters over shared views and preserve current BSC behavior.
  - Solana components must become thin adapters over shared views and Solana domain state.
  - EVM and Solana adapters should be the only places that know about EVM `0x` addresses, Solana base58 mints, EVM tx hash shape, Solana signature shape, chain-specific wallet providers, explorer URL construction and chain-specific settings.
  - EVM and Solana adapters pass icon URLs, network labels, wallet labels, explorer URLs and copy labels into shared views; shared views must not import EVM asset manifest, Solana config or chain config.
  - Shared CSS classes should preserve the current BSC visual result, but heavy dialog/chart styles must remain lazy or be measured before moving to global CSS; Solana-specific CSS may only cover runtime-only differences, not duplicate whole component styles.
  - Organize imports so shared UI behaves like an internal UI package: EVM/BSC and Solana import shared views from stable shared entrypoints, while shared views never import either adapter.
  - Keep ecosystem adapters small enough that switching networks mostly loads the target adapter/runtime; shared UI chunks should be cache-reused across EVM and Solana sessions without pulling every dialog into the initial swap shell.
  - Risk UI follows the existing EVM pattern: amount field shows a compact risk badge, clicking it opens a detailed risk dialog. Solana dialog uses the shared `TokenRiskComparisonDialogView` to show RugCheck and GoPlus side by side; `tokenSolanaSecurity2` is only a RugCheck fallback.
  - K-line UI follows the existing EVM pattern: panel chart icon opens a lazy dialog, supports token-side switch and `5m / 15m / 1h / 4h / 1D` windows, and shows the same loading/not-found/rate-limited/error/empty states.
  - Chart UI extraction is required: put chart rendering/window controls/state layout in shared components; keep GeckoTerminal network, token address normalization and fetch logic in EVM/Solana domain adapters.
- Shared tx notification/history extraction:
  - Move the chain-neutral notification/history store and UI view to `src/shared/tx/**` / `src/shared/components/**`; do not create a Solana-only duplicate notification/history UI.
  - Shared tx records must use `txId: string` / `explorerUrl?: string` instead of EVM-only ``txHash: `0x${string}```.
  - EVM adapter keeps current EVM behavior and maps `0x` hash to `txId`.
  - Solana adapter maps Solana signature to `txId` and builds Solscan URL with `SOLANA_EXPLORER_URL`.
  - Solana transaction history records swap/wrap/unwrap type, input/output tokens, raw/display amounts, route label, status, created/updated timestamps, signature and explorer URL.
  - Solana history storage key must include `SOLANA_CHAIN_ID` and wallet public key so EVM histories and different Solana wallets cannot collide.
- `SolanaShell`:
  - Creates connection.
  - Detects provider.
  - Holds wallet/account state.
  - Holds theme, locale, wallet dialog, wallet details, tx toast and trade history dialog state using the same visible shell behavior as EVM where practical.
  - Network selector must support switching from Solana back to the selectable EVM/BSC network, and the EVM/BSC selector must continue to support switching into Solana.
  - Wallet details dialog shows only the current BSC-parity fields: connected wallet type, copyable wallet address, current network and disconnect wallet.
  - Uses shared transaction notification/history primitives only after they are generalized to non-`0x` transaction ids; otherwise keeps Solana-specific notification/history inside `src/ecosystems/solana/**`.
  - Renders app brand shell, network/wallet/header actions and Solana swap page with EVM-parity spacing, density and modal behavior.
  - Imports `solana.css` inside Solana runtime only.
- `SolanaSwapPage`:
  - Defaults to `SOL -> USDT`.
  - Exposes handlers for token selector, manage tokens, settings, risk dialog, route details, transaction history, wallet connection and wallet details.
  - Maintains pay/receive amount, selected tokens, balances, quote, quote loading/error, swap status.
  - Debounces quote after positive input.
  - Loads common tokens first, then merges imported tokens, default-token-list placeholder results and metadata-resolved search results.
  - Shows `SOL / USDT / USDC` as common token chips and keeps token selector/list/import/manage interactions visually aligned with BSC.
  - Pins the currently selected token at the top of the selector and follows the current BSC selector sorting rules for the remaining rows.
  - Uses direct wrap runtime for SOL/wSOL pair.
  - Uses muskcloud quote/swap for all other pairs.
  - Maps Solana token/risk/quote state to shared UI view models without converting Solana mints into EVM addresses.
  - Shows quote-derived price, `swapUsdValue`, `priceImpactPct`, minimum received and route summary when available.
  - Shows route detail dialog from `routePlan` when available.
  - Shows K-line chart dialog from GeckoTerminal for the current selected token pair; chart requests are triggered only after the chart dialog opens, and behavior matches current BSC K-line without adding pool switching.
  - Shows RugCheck and GoPlus risk comparison in the risk dialog, with `tokenSolanaSecurity2` only used as RugCheck fallback.
  - Shows Token2022 transfer fee as a source-specific fee hint, not as EVM buy/sell tax.
  - Shows signing/submitted/success/failed toast states and writes a trade history record after swap/wrap/unwrap status changes.
  - On success or terminal failure, refresh balances, invalidate or refresh quote state, and update tx toast/history so post-transaction behavior feels consistent with EVM.
- UI:
  - Follow current app primitives and CSS tokens.
  - Reuse shared Swap UI components instead of cloning EVM markup into Solana-only components.
  - Do not copy Pancake styled-components.
  - Avoid route-level marketing page; first screen is usable swap.
  - Keep Solana-specific CSS in `solana.css` only for runtime-only differences; shared layout uses existing CSS tokens/primitives.

**Tests:**

- Disconnected wallet shows connect action.
- Connected wallet shows shortened address and disconnect action.
- Wallet details dialog shows connected wallet type, copyable address, current network and disconnect action only.
- Solana network selector can switch back to the selectable EVM/BSC network, and the EVM/BSC network selector can switch into Solana.
- Input amount triggers quote loading state.
- Quote error appears on primary button or error banner.
- Insufficient balance disables submit.
- Shared shell UI renders header, wallet dialog and wallet details from both EVM/BSC and Solana adapter fixtures.
- Shared tx UI renders toast and history from both EVM/BSC tx-hash and Solana signature adapter fixtures.
- Shared Swap UI renders the same amount-field, submit-state, settings, token selector, risk, chart and detail slots for EVM/BSC adapter and Solana adapter fixtures.
- EVM/BSC components import shared views and remain thin adapters; snapshot/behavior tests confirm current EVM UI behavior is unchanged.
- Solana components import shared views and do not contain copied EVM markup for shared UI surfaces.
- Solana UI does not import EVM `Token`, EVM `QuoteSource`, EVM `resolveSubmitState`, or EVM token selector domain helpers.
- Solana risk dialog displays RugCheck and GoPlus source columns; when RugCheck fails and `tokenSolanaSecurity2` succeeds, fallback data is shown under RugCheck.
- Token selector shows common token chips, selected token pinned first, default-list placeholder behavior, base58 mint import preview, persisted imported tokens, and manage-token removal updates the list.
- Settings dialog shows Solana slippage and priority fee controls, and does not render EVM gas saving / fast swap options.
- Route details dialog renders mocked `routePlan` and is hidden/disabled when no route data exists.
- Chart dialog opens lazily, requests GeckoTerminal Solana pools/OHLCV only after open, maps `SOL_NATIVE_TOKEN_ID` to `WSOL_MINT`, and preserves the current BSC chart state UX without adding pool switching.
- Tx toast renders Solana signature/Solscan link and does not require a `0x` hash.
- Trade history records mocked swap/wrap/unwrap actions and opens Solscan links.
- Post-transaction refresh calls balance reload and quote invalidation/update hooks.

## Task 10: Wire AppShell To SolanaShell

**Files:**

- Modify: `src/app/layout/AppShell.tsx`
- Modify: `src/app/layout/NetworkPendingShell.tsx` only if the shared network chooser copy needs to change
- Test: `tests/unit/app-shell.test.tsx`

**Implementation:**

- Replace `loadSolanaUnsupportedState()` with `loadSolanaShell()`.
- Keep `SolanaUnsupportedState` available as a catch fallback if dynamic import fails.
- Do not statically import any `src/ecosystems/solana/**` runtime from app shell.
- Ensure choosing Solana stores `networkKind = solana` and renders Solana runtime.

**Tests:**

- Solana-only provider renders SolanaShell after dynamic load.
- EVM-only path still renders EvmShell.
- Both wallets still show chooser when no stored kind exists.
- Choosing Solana does not trigger EVM shell import.

## Task 11: Add Runtime Boundary Checks

**Files:**

- Modify: `scripts/assert-first-screen-runtime-boundary.mjs`
- Modify: `vite.config.ts` only if Rollup duplicates shared UI or inlines shared Swap UI into App/EVM/Solana chunks incorrectly
- Test: existing `pnpm run check:first-screen-runtime`

**Implementation:**

- Add forbidden App chunk markers:
  - `@solana/web3.js`
  - `@solana/spl-token`
  - `node.muskcloud.club/sol`
  - `solQuote`
  - `solSwap`
  - `getSolanaToken`
  - `TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb`
  - Solana-specific GeckoTerminal literals if they are introduced outside shared/lazy chart chunks:
    - `networks/solana`
    - `/ohlcv/`
    - `/tokens/`
- Keep Node compatibility shims such as `buffer` out of the App chunk; if a polyfill is required, it must live only in Solana runtime chunks.
- Allow Solana SDK/muskcloud markers only in Solana chunks. Allow GeckoTerminal K-line markers only in lazy chart chunks, matching current EVM K-line behavior.
- Add source scan guard so `src/app/**` cannot statically import `src/ecosystems/solana/**`, except dynamic import in `AppShell`.
- Add source scan guard so `src/ecosystems/solana/**` cannot import `src/ecosystems/evm/**`.
- Add source scan guard so `src/shared/components/**`, `src/shared/tx/**` and `src/shared/market/**` cannot import any ecosystem runtime.
- Add source scan guard or focused tests so Solana UI components use shared view modules for shared surfaces instead of maintaining copied EVM JSX/CSS.
- Add build-output inspection for the shared UI package model:
  - App first-screen chunk must not contain shared Swap UI, Solana SDK, muskcloud Solana endpoints or GeckoTerminal K-line runtime.
  - Shared UI chunk(s) must not contain EVM ABI/runtime, Solana SDK/runtime or ecosystem endpoint literals.
  - EVM and Solana adapter chunks should not each contain duplicated shared view code; if duplication appears, add precise `manualChunks` entries for shared UI groups.
  - A broad `manualChunks` rule that captures all `src/shared/**` is forbidden unless build analysis proves it does not pull Swap/dialog/chart UI into App first-screen.
  - `index-*.css` / first-screen CSS must stay within `docs/performance-budget.md`; if shared extraction increases global CSS materially, move heavy shared dialog/chart CSS behind lazy ecosystem/dialog CSS imports or record an explicit measured exception.

**Acceptance:**

- `pnpm run check:first-screen-runtime` passes.
- If a future static Solana import leaks into App chunk, the check fails.
- If Solana imports EVM runtime, or shared UI/tx/market imports an ecosystem runtime, the check fails.
- If a shared UI surface is implemented as a Solana-only copy instead of shared view + adapter, the focused test/source guard fails.
- Build output shows reusable shared UI chunks split by app/core/dialog/tx/chart plus ecosystem-specific adapter/runtime chunks, not duplicated EVM/Solana UI copies and not one oversized first-screen shared chunk.

## Task 12: Add E2E Coverage

**Files:**

- Create: `e2e/solana-swap.spec.ts`
- Create or extend: `e2e/mocks/solana-wallet.ts`
- Extend: `playwright.config.ts` only if needed

**Implementation:**

- Inject mock Solana provider before page load.
- Mock:
  - `GET https://node.muskcloud.club/solQuote*`
  - `POST https://node.muskcloud.club/solSwap`
  - `GET https://api.rugcheck.xyz/v1/tokens/*/report`
  - `GET https://app.muskcloud.club/swap/tokenSolanaSecurity2*`
  - RPC calls needed for balances and Token2022 detection.
- Happy path:
  - Solana wallet detected.
  - Connect wallet.
  - Enter amount.
  - Quote returns output.
  - Submit swap.
  - Verify `platformFeeBps=100` in non-Token2022 quote URL.
  - Verify swap POST contains expected `feeAccount`.
  - Verify serialized transaction validation rejects a mismatched signer or unknown fee account before invoking wallet signing.
  - Verify serialized transaction validation resolves Address Lookup Tables for account checks, and fails closed when a required lookup table mock is missing.
  - Verify external swap confirmation does not use a newly fetched unrelated blockhash.
  - Verify Token2022 mock omits `platformFeeBps` and triggers a re-quote if Token2022 is detected after an earlier fee quote.
  - Verify Solana risk dialog shows RugCheck and GoPlus source results, and does not show `tokenSolanaSecurity2` as a separate column.
  - Verify token selector shows SOL/USDT/USDC common tokens, pins selected token first, preserves BSC-equivalent sorting for remaining rows, keeps default-list placeholder empty, and supports custom mint import/manage flow.
  - Verify settings modal shows priority fee controls and not EVM gas saving / fast swap controls.
  - Verify route details opens from the quote route summary.
  - Verify chart dialog opens from the panel chart action, then requests `networks/solana/.../pools` and `/ohlcv/...` from GeckoTerminal.
  - Verify chart dialog does not request GeckoTerminal before open.
  - Verify chart dialog maps native SOL to WSOL, handles not-found / 429 / empty OHLCV states, and does not expose pool switching.
  - Verify Solana Header can switch back to EVM/BSC and EVM/BSC Header can switch into Solana.
  - Verify Solana wallet details dialog contains the same field set as current BSC wallet details: wallet type, copyable address, current network and disconnect.
  - Verify submitted swap shows signing/submitted/success toast states with a Solscan link.
  - Verify successful swap writes a Solana trade history row scoped to the connected wallet.
  - Verify swap completion refreshes balances and quote-visible state.

**Acceptance:**

- `pnpm run test:e2e -- e2e/solana-swap.spec.ts` passes in mock mode.

## Task 13: Update Documentation

**Files:**

- Modify: `docs/plans/README.md`
- Modify: `docs/project-status.md`
- Modify: `docs/frontend-reuse-guide.md`
- Modify: `docs/ecosystem-runtime-boundary.md`
- Modify: `docs/performance-budget.md`
- Optional: `docs/todo.md`

**Implementation:**

- `docs/project-status.md`:
  - Record Solana Swap v1 status after implementation.
  - Note Solana liquidity is not implemented.
  - Note Solana uses muskcloud quote/swap endpoints.
- `docs/frontend-reuse-guide.md`:
  - Update `src/ecosystems/solana/**` from placeholder to independent Solana swap runtime.
  - Record no EVM domain type reuse for Solana mint/token/quote/wallet.
  - Record the internal shared UI package model: shared view components live in `src/shared/**`, while EVM and Solana own only adapters and runtime state.
- `docs/ecosystem-runtime-boundary.md`:
  - Update Solana section to describe dynamic SolanaShell.
  - Record SDK/API forbidden markers in first-screen chunk.
- `docs/performance-budget.md`:
  - Record resulting `ui-shared` / EVM adapter / Solana adapter chunk sizes after implementation.
  - Confirm switching EVM/BSC <-> Solana reuses the shared UI chunk and only loads the target ecosystem adapter/runtime.
- `docs/plans/README.md`:
  - Move this plan from current pending to completed only after implementation and verification.

## Final Verification

Run:

```bash
pnpm run test:unit
pnpm run build
pnpm run check:first-screen-runtime
```

If dependencies and time allow, also run:

```bash
pnpm run test:e2e -- e2e/solana-swap.spec.ts
```

Expected:

- Unit tests pass.
- Build passes.
- Runtime boundary check confirms Solana SDK and muskcloud Solana endpoints do not enter App first-screen chunk.
- Build output confirms shared UI is cache-reusable across EVM and Solana, split by app/core/dialog/tx/chart where needed, with ecosystem adapters/runtime loaded separately.
- E2E mock validates Solana swap fee parameters.

## Final Acceptance Checklist

- Solana-only wallet environment no longer shows “Solana is not supported yet”; it opens Solana swap.
- EVM path behavior is unchanged.
- Current BSC/EVM UI surfaces have been extracted into shared view components and are reused by both EVM and Solana adapters.
- EVM/BSC components are thin adapters over shared views where they overlap with Solana; no EVM domain type leaks into shared props.
- Solana UI does not copy EVM JSX/CSS for shared surfaces and does not import `src/ecosystems/evm/**`.
- Chunking follows the internal UI package model without creating one oversized shared chunk: app/core/dialog/tx/chart shared UI chunks are reused when switching between EVM/BSC and Solana, and only the target ecosystem adapter/runtime loads incrementally.
- Shared extraction does not increase first-screen JS/CSS beyond the documented performance budget.
- Solana app header, network/wallet entry, theme/locale actions, wallet dialogs and swap panel visually match the existing BSC swap shell where chain differences allow.
- Solana and EVM/BSC network selectors support switching between each other.
- Solana wallet details only shows connected wallet type, copyable wallet address, current network and disconnect wallet.
- Solana SDK is loaded only through Solana runtime chunk.
- Solana token selector supports common tokens, default-token-list placeholder, base58 mint search/import, manage imported tokens, selected token pinning, BSC-equivalent sorting, selected pair restore and balance-aware rows.
- Non-Token2022 quote request includes `platformFeeBps=100`.
- Token2022 quote request omits platform fee; late Token2022 detection triggers a re-quote without `platformFeeBps`.
- Swap request includes correct static `feeAccount` for WSOL/USDT/USDC when applicable.
- Token2022 branch clears platform fee and omits fee account.
- Serialized swap transactions are decoded without relying on global `Buffer` and are checked for expected signer / fee account before wallet signing.
- Versioned transaction verification resolves Address Lookup Tables or fails closed before wallet signing.
- Submitted signatures are normalized across wallet providers and confirmed before showing success.
- Externally serialized swap transaction confirmation does not pair the signature with an unrelated newly fetched blockhash.
- Solana tx toast shows signing/submitted/success/failed states with signature and Solscan link.
- Solana trade history stores swap/wrap/unwrap records by wallet and opens Solscan links.
- Solana post-transaction flow refreshes balances, quote state, toast and history.
- SOL/wSOL direct wrap and 100% unwrap work without muskcloud quote.
- Unknown Solana token metadata is fetched from `getSolanaToken`.
- Solana risk requests RugCheck first and only requests `tokenSolanaSecurity2` as RugCheck fallback; the dialog shows RugCheck and GoPlus, not a separate `tokenSolanaSecurity2` column.
- Solana risk uses TTL cache and in-flight dedupe for same-mint requests.
- Solana shows quote-derived price, price impact and swap USD value when `solQuote` returns them.
- Solana route details render from `routePlan`.
- Solana K-line button, lazy chart dialog, token-side switch, window controls and state copy match current BSC Swap.
- Solana K-line uses GeckoTerminal `networks/solana` pool discovery and OHLCV after the chart dialog opens, maps native SOL to WSOL, does not expose pool switching, and does not affect quote/swap logic.
- Solana shows Token2022 transfer fee as transfer fee / Token2022 fee, not as EVM buy/sell tax.
- Solana does not call EVM `getTax`, Handler tax simulation, GoPlus EVM risk APIs, or EVM buy/sell tax UI.
- Shared UI contains no EVM domain imports, Solana SDK imports, Solana endpoint literals, or EVM ABI/runtime imports.
- Shared tx notification/history accepts Solana signatures and does not require EVM `0x` hashes.
- `REFERRAL_KEY` is recorded as public referral config, not treated as a secret.
- No Solana liquidity UI or adapter is added in v1.
