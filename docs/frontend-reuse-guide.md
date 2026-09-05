# 前端复用指南

更新时间：2026-09-06

本文档是当前共享组件、领域能力和业务流程的入口索引。它只记录稳定边界和推荐入口；具体参数与行为以 TypeScript 类型、单元测试和同目录实现为准。

## 基本原则

- `src/app/**` 只负责轻量壳、主题/语言、网络探测和生态分发；BSC/Base/Ethereum 共用的 EVM runtime 与 Solana runtime 必须动态加载。
- EVM 闭环放在 `src/ecosystems/evm/**`，Solana 闭环放在 `src/ecosystems/solana/**`；跨生态 view model 和纯展示放在 `src/shared/**`。
- 页面只做编排；钱包、RPC、报价、交易、风险、静态数据、调度和弹层基础设施不得在页面内重写。
- 新增布局优先复用 `src/styles/primitives.css` 的 `w-*` 类；业务 CSS 只表达业务差异。
- 所有 JSX `<input>` 显式设置 `autoComplete="off"`；金额/搜索输入同时关闭自动纠错、自动大写和拼写检查。
- 移动端通过入口 HTML 的 viewport 策略禁用页面缩放；不得增加全局键盘、滚轮或手势事件拦截，以免影响桌面端浏览器缩放与组件交互。
- 首屏边界必须通过 `pnpm run check:first-screen-runtime`。

## 维护入口

| 修改内容 | 唯一入口与边界 |
| --- | --- |
| 选择 EVM 交易引擎 | `domains/unified/core/chain-engine.ts` 按链决定 BSC Unified、其他 EVM RouteFi；`domains/quotes/default-quote-source-registry.ts` 注册生产报价源。测试环境不得隐式改变选择。Native Wrap 保留独立优先级，显式配置的非 BSC V2 子币能力保持原有门禁。旧 BSC 内盘直接报价源只进入显式历史测试 fixture，不再注册到生产报价入口 |
| 报价缓存与持久化 | `domains/quotes/cache/**` 维护 RouteFi/V2/历史内盘的缓存与共享 IndexedDB 连接；Unified 私有缓存仍位于 `domains/unified/core/**`。数据库名、store、schema、身份键和过期规则保持兼容，页面与引擎复用同一实例 |
| 报价估算与诊断 | `domains/quotes/quote-estimate.ts` 只提供展示用估算，`domains/quotes/quote-timing.ts` 提供开发计时；估算不得转成交易保护值。展示投影仍留在 `features/swap/quote/**` |
| 按需加载 | `src/shared/async/lazy-module.ts` 的 `createLazyModuleLoader` 统一首次意图加载、并发去重、成功复用和失败后重试。工厂创建不执行工作，调用处使用 pure 注解允许移除未使用的 loader；有额外生命周期或按链缓存的 loader 保留自己的逻辑 |
| 兑换弹窗 | EVM/Solana 共用 `src/shared/hooks/use-swap-dialog.ts` 的单一可辨识状态。`open` 原子替换当前弹窗，`close` 关闭；设置与授权管理切换不释放 blocking 状态，卸载统一释放。生态页面负责数据与展示投影，交易执行仍各自独立 |
| 金额编辑 | `src/shared/components/swap/TokenAmountField.tsx` 在校验模块按需加载时保留最新输入草稿；余额等无关更新不能覆盖草稿，切币、精度变化、只读或外部金额变化则使草稿失效。EVM 切币清空金额在选择事件内完成，不通过延迟 effect 再次清空用户新输入 |
| EVM 报价优先窗口 | `features/swap/page/use-quote-critical-window.ts` 统一当前报价身份、终止错误、等待超时与卸载通知；页面及壳层用其结果暂停可选后台任务，不另外增加报价优先计时器 |
| EVM 金额草稿 | `features/swap/page/use-swap-amounts.ts` 管理主动编辑侧、金额及输入校验。用户编辑、清空、方向交换使用命名操作；报价回填只写被动金额，不改主动编辑侧。方向交换必须使用点击时快照，避免同一批次的旧报价失效动作清掉待交换金额 |
| EVM 报价请求 | `features/swap/page/use-swap-quote-request.ts` 统一输入身份、可执行报价失效、防抖、历史展示报价恢复及调度器唤醒；刷新请求经返回的 `requestExecutableQuoteRefresh` 发起。页面继续组合展示快照，金额草稿和提交会话分别由各自控制器管理，不另建独立刷新计时器 |
| EVM 报价刷新阶段 | `swap-refresh-runtime.ts` 保留当前上下文检查、成功写回与错误策略；`routefi-quote-refresh-runtime.ts` 只处理 RouteFi 固定路线刷新，`legacy-internal-quote-refresh-runtime.ts` 隔离旧内盘兼容逻辑。BSC Unified 继续经生产 registry 选源；首次输入并行预载所需引擎，普通 Unified 报价不能静态引入旧内盘详情读取器 |
| EVM 预检与价格刷新 | `swap-readiness-runtime.ts` 管理余额 dirty 读取、FinalQuote 和账户保护预检；`swap-price-refresh-runtime.ts` 管理展示价格与授权周期核对。按阶段加载，不让其模块下载成为报价的前置依赖；金额、币对、账户身份与失效检查继续生效，相同余额/价格保留对象引用 |
| 排行榜渲染 | `src/shared/token-ranking/TokenRankingPanel.tsx` 按 items/locale 缓存卡片子树，购买回调通过 ref 读取当前页面上下文。行情或金额更新不重算整榜，数据和语言变化必须立即更新；不得通过忽略 onBuy 变化的自定义 props 比较捕获旧网络回调 |
| Solana 报价生命周期 | `src/ecosystems/solana/pages/use-solana-quote.ts` 管理防抖、报价刷新、旧上下文失效与加载状态；页面负责币对、金额和交易提交。`solana-refresh-task.ts` 复用全局调度器，支持 runtime 加载完成前卸载取消 |
| 首屏分包 | `vite.config.ts` 将两套 Swap 已共同需要的纯展示组件放入 `trade-core-views`，BSC Unified 配置与该链已有配置放入 `evm-profile-bsc`。新增成员必须复核依赖闭包和副作用，不能将 RPC、SDK、可选弹窗或其他链配置混入 |
| 页面入口 | EVM 直接加载 `features/swap/page/SwapPage.tsx`、`features/liquidity/page/LiquidityPage.tsx`；共享交易记录直接加载 `src/shared/transaction-records/TransactionRecordsPage.tsx`，不新增仅透传导出的 page 文件 |

`tests/unit/production-swap-engines.test.ts` 使用真实默认注册表覆盖七链选择；
`tests/unit/evm-domain-boundary.test.ts` 阻止领域模块反向依赖 features/pages。
历史适配器回归需要在对应测试文件显式引入 `tests/fixtures/legacy-evm-engine.ts`；
该 fixture 不得进入全局 setup，也不得用于声称已覆盖当前 BSC 生产流程。

## 代码质量

- WebStorm 当前代码格式是项目格式事实源；`eslint.config.js` 只固化与现有格式一致且不会冲突的空格、分号、尾逗号、JSX 引号等规则，不使用 ESLint 重排 WebStorm 的续行缩进或统一业务文案引号。
- `pnpm run lint` 检查全项目 JavaScript、TypeScript 与 TSX；`pnpm run lint:fix` 仅修复 ESLint 可安全处理的格式问题。
- `pnpm run check` 已包含 lint，新增代码不得通过禁用整类规则绕过检查。
- 新功能必须与单元/组件测试一同交付，缺陷修复必须补充对应回归用例；浏览器交互、响应式布局和跨页面流程按风险追加 E2E。`pnpm run build` 会先执行完整 `test:unit`，因此任何既有功能回归都会在生产构建前阻断。

## 目录边界

| 目录 | 职责 |
| --- | --- |
| `src/app` | App Shell、网络探测、主题/语言、生态入口动态分发 |
| `src/config` | 全局网络选择配置；`networks.ts` 是可选网络唯一入口 |
| `src/shared/components` | 无生态依赖的 Header、导航、弹层、按钮、选择器、钱包/交易 view |
| `src/shared/components/swap` | EVM/Solana 共用 Swap 展示面 |
| `src/shared/static-data` | Manifest、资源下载、schema、hash 与 last-known-good 缓存 |
| `src/shared/announcements` | 跨生态公告控制器、阅读状态、铃铛入口和后置时间线弹层 |
| `src/shared/token-ranking` | 跨生态代币榜单、卡片和详情弹层 |
| `src/shared/transaction-records` | 跨生态交易记录 client、解析、格式化与类型 |
| `src/ecosystems/evm/features` | EVM 页面级 Swap/Liquidity 业务闭环 |
| `src/ecosystems/evm/domains` | EVM wallet/token/rpc/routefi/handler/risk/history 等领域能力 |
| `src/ecosystems/solana` | Solana runtime、adapter、wallet/token/quote/swap/risk/market/history |
| `tests/unit` | Vitest 单元测试；测试不要放回 `src` |

`features/*` 之间不要互相 import；跨 feature 能力上移到 EVM domain 或 shared。shared view 不得 import EVM ABI、Solana SDK、生态 endpoint 或 runtime state。

## 共享 UI 入口

| 能力 | 入口 | 复用要求 |
| --- | --- | --- |
| App Header | `AppHeaderView.tsx`、`ThemeModeControl.tsx` | EVM/Solana 只传 view model；主题按钮与设置弹层共用 Shell 状态；App pending/品牌 Loading Header 也必须复用同一主题控件和 `w.userPreferences.v2` 状态 |
| 移动导航 | `MobileBottomNav.tsx`、`RouteNavContent.tsx` | 导航必须与 `.topbar` 同级，固定底部；Shell 预留高度和 safe area，dialog backdrop 层级更高 |
| 基础弹层 | `BaseDialog.tsx` | 统一标题、关闭、焦点、滚动锁、可视视口和 mobile motion；首帧绘制前按 owner 引用计数完成根节点/body 滚动锁与 `visualViewport` 同步，后续 viewport resize/scroll 通过动画帧合并且只写变化值。变量长内容可显式选择 `compact`、`standard` 或 `tall` 固定高度档位，固定内容则传入按业务结构设计的像素高度，数据项场景由调用方先做简单算术封顶；数值只能来自固定区块或数据项数量，不能来自 DOM 测量。bottom 由 `.dialog-motion-frame` 以 200ms linear 从 `height: 0` 展开到目标像素高度，内部 panel 从首帧起保持相同 `height/max-height` 并被 frame 裁切，center 则使用固定中央高度和透明度渐入。Base 不读取内容高度、不使用 transform/margin 入场，也不使用 CSS Grid。panel 继续采用纵向 flex，header/footer 固定，`.dialog-body` 以 `flex: 1 1 auto`、`min-height: 0`、纵向 overflow、`touch-action: pan-y` 和旧 WebKit 惯性滚动承担长内容；`.no-flex-gap` 不再覆盖 dialog 几何。任一实例卸载不能解除其他弹层的锁，只有最后一个 owner 关闭时恢复页面滚动与触发点焦点；程序化聚焦使用 `preventScroll`，隐藏视觉标题时仍提供可访问名称 |
| Swap 选币流程 | `swap/TokenDialogShell.tsx`、`TokenSelectorDialogView.tsx`、`ManageTokensDialogView.tsx` | `TokenDialogShell` 是复用现有 `BaseDialog` 的生命周期壳，不是第二套弹层。EVM/Solana Swap 在点击时同步挂载该基础弹层，lazy selector/manage 内容未就绪时在同一 body 显示品牌 Loading；两种模式以单一状态互切、复用 panel/backdrop/body 节点并归零 body `scrollTop`，因此只在整次打开首帧播放一次 Base 的 `tall` 固定高度入场且根滚动锁不断开。壳层宽度和 padding 属于首帧基础样式，不能等待异步 `dialog-extras`；不得再增加选币专用 transform、margin、两帧状态或动画 class。生态 adapter 在该流程传 `embedded`，不得再嵌套 BaseDialog；Liquidity 等独立入口继续使用 view 的 standalone 模式，但仍由 BaseDialog 承载 |
| 网络选择 | `NetworkSelectionDialog.tsx`、`NetworkWarningIcon.tsx` | App pending、EVM、Solana 共享；可选项来自 `src/config/networks.ts`；生态层通过 `onPreload` 复用 hover/focus/pointer down 意图预加载。钱包环境探测期间列表虽然禁用，仍立即展示全部本地链 Logo；图片必须保留 32×32 内在尺寸、eager 加载和异步解码，不得退回空白占位。EVM 钱包当前链必须置顶；不受支持时传入 `unsupportedCurrentNetwork`，使用共享感叹号图标、真实 Chain ID、钱包可读名称或 `???`，并保持禁用；当前项的选中态必须直接使用静态主题 token。弹层面板保持纵向 flex 收缩，长列表只由 `.network-selection-body` 触摸滚动，标题和关闭按钮固定，不得让列表按内容高度撑出移动视口 |
| 基础控件 | `Button.tsx`、`BrandLoader.tsx`、`LoadingInline.tsx`、`SelectControl.tsx`、`Tooltip.tsx`、`tooltip-portal.ts`、`CopyIconButton.tsx` | 整块空白等待区域使用无可见文案的 `BrandLoader`，按容器传入 `size` 和场景化 `ariaLabel`，小尺寸默认隐藏进度条；品牌 runtime loader 必须作为 pending shell 的同级 fixed 层，以 `left/top: 50%` 和传统 transform 相对视口中心定位，不能嵌在带 filter 的主卡/壳层中或依赖旧 WebView 的 fixed stretch + flex 居中。按钮、输入框、字段值、余额和单项来源继续使用 `LoadingInline`/spinner，结构化列表继续使用骨架屏，不建立第二套 loading；金额框标签旁的 `.input-spinner` 与钱包 Logo 外侧的 `.amount-wallet-action-spinner` 必须由真实固定尺寸 `border-box` 元素自身绘制和旋转，不得恢复绝对定位空伪元素。生态层直接引用 shared 入口，不增加透传 re-export 文件。Swap 主 CTA 的可交互态使用主题强调色或警告色，所有 disabled 态统一使用 `--line` / `--muted` 灰阶；loading 同时保持 `disabled`、`aria-busy`、旋转反馈和 wait 光标，警告色不得覆盖 loading/disabled 视觉。Tooltip trigger/定位状态可随调用方加载，共享 portal renderer 只在首次 Tooltip hover/focus/touch 或榜单详情打开意图后动态加载；不要直接 `import('preact/compat')` 暴露完整 namespace |
| 网站 Footer | `SiteFooter.tsx`、`site-footer.css`、`release/site-version.ts`、`public/version.json` | EVM/Solana 壳层动态加载同一 Footer；EVM 在主内容后 1600ms idle、Solana 在主内容后 2000ms idle 加载，并统一由 `.site-footer-slot` 预留布局。动态版权年份与社区入口只维护在 shared，节点状态由 EVM runtime 传入展示模型。网站版本只在首次 hover/focus/touch 节点详情时以 `cache: no-store` 读取 `/version.json`，读取失败不影响节点信息 |
| 钱包与交易 view | `WalletDialogView.tsx`、`WalletDetailsDialogView.tsx`、`TxToastView.tsx`、`TradeHistoryDialogView.tsx` | 只接收链无关 txId/explorerUrl/chainIcon view model；钱包选择标题栏通过 `onReselectNetwork` 切换到网络选择弹层；交易 toast 只显示状态、主标题和交易标识，不渲染 description 小标题。`TxToastView` 统一维护每条提示的 5 秒显示期及 hover/focus 暂停；生态 store 的关闭只隐藏通知，EVM 后续终态更新负责重新显示，不能让 view timer 接管 receipt 或历史生命周期 |
| Swap 展示 | `src/shared/components/swap/**` | EVM 与 Solana 都复用 `SwapPanelView`、金额框、选币、设置、风险、交易详情、K 线和 Banner view；生态层只负责 view model adapter。金额余额操作统一通过 `TokenBalanceView` / `TokenBalanceActionView` 投影，EVM 可传当前钱包 Logo 添加代币动作，Solana 不传时保持原结构；Logo 必须位于既有余额图标左侧。EVM `evm-v2-child` 必须继续复用 RouteFi 当前使用的 `QuoteDetails`、`SwapTradeDetailsView`、`RoutePath`、展开交互、响应式和样式，只通过公共展示投影提供价格、显示滑点、方向保护、税率占位与路径；V2 提交专用的 `V2ChildQuoteDetails` 不得直接进入展示组件，也不得复制详情 DOM/CSS。V2 路径协议值继续保持中性的 `V2`，当前只在 `pool-asset-manifest.ts` 的视觉映射层临时复用 PancakeSwap V2 图标，`title` / `aria-label` 不得改成具体品牌，也不得据此改变 Router、报价或交易逻辑。Solana 兑换路径继续复用 EVM 的 `route-path-with-hops` 单行轨道、长箭头和横向 viewport 契约，但协议 badge 与 mint/token 解析留在 Solana adapter，禁止跨生态 import |
| 代币榜单 | `src/shared/token-ranking/**` | EVM/Solana 共用同一榜单，标题统一显示“Musk节目单”，标题栏右侧刷新按钮复用页面既有 `onRetry` 数据重载入口，点击后立即复用当前 Manifest entry 请求对应链的 token-ranking JSON，加载期禁用、旋转；组件、基础样式与全部响应式覆盖共同保存在异步 `token-ranking.css`，移动端规则必须排列在基础规则之后，不能拆回更早加载的全局 CSS；远程图由 `DeferredTokenImage` 在接近视口时赋值、固定尺寸并最多并发 2 张；移动端整卡详情命中层使用显式 `width/height: 100%`、物理 `top/left`、appearance 清理与 `touch-action: manipulation`，并以更高层级保留购买和复制按钮。详情直接复用 `BaseDialog`，桌面最大宽度和移动可视视口全宽均继承基础弹层，`token-ranking.css` 不得另设 panel `max-width`；移动目标高度按 `230px + 信息行数 × 48px` 计算并以 `600px` 封顶，信息卡和说明块使用普通 block 流保持自然高度。首次点击立即渲染，并在一次打开期间固定就地或 portal 渲染目标；若 renderer 尚未就绪，本次始终保留与榜单 panel 同级的就地兼容展示，避开 panel 的低层叠上下文，成功后从下一次打开起直接挂到 `document.body`。chunk 失败也不得让点击无反馈，不得在动效期间迁移节点或把 `preact/compat` 回流首屏 |
| 公告 | `src/shared/announcements/AnnouncementBellButton.tsx`、`use-announcement-controller.ts`、`AnnouncementDialog.tsx` | Header 只静态引用轻量铃铛；内嵌 SVG mask 必须同时声明标准 `mask` 与旧 WebKit 内核使用的 `-webkit-mask`，不新增图片请求或首屏组件节点；EVM/Solana Shell 在首屏主要内容完成后的第二级 idle 动态加载 controller host，用户点击铃铛可提前加载。远端失败且 last-known-good 非空时静默展示缓存，不显示缓存来源提示；只有缓存为空时才显示加载失败和重试。弹层最大高度为 `60vh/60dvh`；标题主题色竖线与时间线节点中心对齐，并用固定 8px 物理 margin 与标题分隔，不依赖无法覆盖伪元素的 flex-gap fallback。时间线复用主题 token 绘制低对比度连续轨道、16×16px 空心节点和 12px 字号、`3px 6px` 内边距、无最小高度的日期胶囊。最新节点、最新日期及最新节点到第二节点的首段轨道使用主题强调色，其他节点、日期与轨道使用低对比度边线/面板色；单条公告不绘制额外首段。内容区使用 `6px 0` 内边距，桌面/移动端轨道列分别为 24px/20px、正文左间距分别为 12px/4px，条目间距 16px，正文使用常规主题文本色、1.1 行高并保持原始换行。长内容由共享 `.dialog-body` 独立滚动且标题固定；阅读记录只通过 `announcement-read-state.ts` 更新统一用户偏好；桌面/移动端都保持中央弹层且遮罩点击不关闭；不得从 Header、App 或生态壳静态导入公告 parser、resource、dialog 或 CSS |
| 交易记录 | `src/shared/transaction-records/TransactionRecordsPage.tsx`、`src/shared/transaction-records/**` | Shell 只传 chainId、address 和连接回调；请求、分页、分组、格式化不在生态层复制 |

## 样式与响应式约束

- 首屏全局样式顺序为 `tokens.css`、`base.css`、`primitives.css`、`components.css`、`utilities.css`。`index.html` 只在布局能力检测失败时加载 `src/styles/flex-gap-fallback.css`；Vite 开发环境使用带 `?direct` 的原始 CSS URL，生产构建按内容 SHA-256 输出带 hash 的独立 CSS 并替换入口占位符。不要把它重新并入首屏 CSS，也不要在 `public` 恢复无 hash 副本。
- 弹层、Toast、K 线、风险和选择器扩展样式保留在异步 `dialog-extras.css`，不要并回首屏 CSS。只有 `BaseDialog` 可视边界、固定高度目标、共享 height 入场和 panel flex 结构，以及稳定选币壳在异步样式前绘制所必需的宽度与 padding 可留在基础 CSS；业务异步样式不得覆盖共享动画或移动 panel 高度。
- Header 使用 `/logo.webp` + 文本 wordmark；桌面不设固定最大宽度，PC/移动端均保持 sticky。
- 根横向裁切只声明在 `html`，先用 `overflow-x: hidden` 兼容旧内核、再用 `clip` 渐进增强；`body` / `#app` 不得声明横向 overflow，避免产生会破坏 sticky/fixed 的非视口滚动容器。
- 移动端底部导航主体高度固定为 49px，并额外叠加 `safe-area-inset-bottom`；导航项保留 44px 触控高度，选中态只改变文字和图标颜色，不显示背景或边框；页面内容 padding 必须计入导航和安全区，所有底部 sheet 和 modal 位于导航之上。
- 所有移动端弹层由共享 `BaseDialog` 在首帧前同步 `visualViewport.height/width/offsetTop/offsetLeft`，后续事件按动画帧合并且跳过相同值；遮罩按真实可视视口定位。bottom 调用从 `compact`、`standard`、`tall` 或业务固定数值中选择目标高度，统一由外层 frame 以 200ms linear 的 height 动画从 0 展开，内部 panel 不执行 transform、margin 或自身 height 入场动画；公告只通过 `mobilePlacement="center"` 使用固定中央高度和淡入。一般业务弹层不得测量真实内容高度或复制动画/视口计算；唯一的榜单详情例外通过 shared `MobileDragExpandableBaseDialog` 派生自 `BaseDialog`，入场结束后只测一次 body overflow，把 `min(完整内容高度, 600px, H - 8px)` 写为展开上限但不改变当前高度，用户向上拖动时才由共享控制器按帧增加高度，达到上限后恢复 body 滚动。`SwapSettingsDialogView` 固定声明 600px 移动目标，并仅在键盘改变可视视口、且聚焦的自定义滑点输入框实际越出可视边界时按帧滚动到 `.dialog-body` 中部。
- 移动端网络、代币、风险等长弹层必须保持 `BaseDialog` 的纵向 flex 面板结构，header/footer 不收缩，共享 `.dialog-body` 显式增长/收缩、`min-height: 0`、纵向 overflow、`touch-action: pan-y` 和旧 WebKit 惯性滚动。Chrome/WebView 80–83 命中的 `.no-flex-gap` 只处理 gap 子项间距，不再改变 dialog 的 flex/height。360×568 短视口下目标高度必须受 `H - 8px` 限制，最后一项仍可在 body 内滚动到可见区域；短内容按所选档位保留稳定空间，不再按内容高度收缩。
- 设置档位必须用 `aria-pressed`、开关必须用 `aria-checked` 驱动基础选中态；背景、描边、滑块和位移直接使用基础 CSS 与主题 token。触摸/鼠标输入由启动脚本添加 `.pointer-input`，关闭弹层恢复焦点时清除旧 WebView 的矩形 outline；键盘事件会移除该状态并保留基础焦点提示。全站禁止 `color-mix()` 等高版本颜色函数，透明度使用 `rgba(var(--*-rgb), alpha)`，主题混合色在全局 `tokens.css` 或对应异步功能 CSS 中成对维护 `--legacy-mix-*` 静态令牌。flex 容器新增或覆盖 `gap` 时必须同步维护两项 `--legacy-flex-*-gap` 并登记旧内核 fallback；`:focus-visible` 必须独立成规则，不能与 hover/选中态共用选择器列表。
- 榜单 PC/移动端均为三列；移动端隐藏摘要和详情文案，由整卡透明语义按钮打开详情。购买按钮使用 panel/白色背景、主色文字和描边。调整榜单 CSS 异步边界时必须同时迁移对应 media query，并用 CSS 顺序回归测试保护移动端覆盖优先级。
- 交易记录的长金额只允许单元格内部横向滚动，不产生页面级横向溢出；浅色主题正文对比度保持至少 4.5:1。

## 全局基础设施

| 能力 | 唯一入口 | 禁止事项 |
| --- | --- | --- |
| 开发日志 | `src/shared/debug/dev-event-log.ts` | 不在业务代码散落 console logger |
| 发布打包与 Telegram 分发 | `scripts/package-build.ps1`、`scripts/update-release-version.mjs`、`scripts/distribute-release-telegram.mjs`、`scripts/lib/telegram-release.mjs` | `package:zip` 先校验本机 `.env.development` 的非 `VITE_` Bot 配置，再递增版本、构建、校验/移动 `视频-<版本>.zip` 并通过 `sendDocument` 上传；Git 增量范围只以上次成功检查点为准，caption 按日志倒序展示非 `docs` / `doc` / `文档` 类型提交，普通正文出现 docs 不过滤；成功返回 message ID 后仍以完整当前 HEAD 原子推进检查点。不得在 Vite 代码、命令参数、日志、ZIP 或检查点中暴露 Bot Token，也不得在上传失败时删除 ZIP 或推进检查点 |
| 周期调度 | `src/shared/scheduler/global-refresh-scheduler.ts` | 业务页面不得新增 setInterval/循环 timeout。`AppShell` 的首屏注入探测是壳层轻量例外：只能读取公开 provider/网络提示，以 1500ms 单一 interval 重试，并在当前生态 provider 探测成功、双生态选择已确认、用户手动选网或卸载时清理；仅有钱包缓存不算探测成功，不得借此启动生态业务轮询 |
| 空闲调度 | `src/shared/scheduler/idle-timing.ts` | 不散落 requestIdleCallback fallback |
| 首屏次要 runtime 门禁 | `src/shared/hooks/use-first-screen-idle-ready.ts` | `useFirstScreenIdleReady(enabled, minDelayMs)` 统一 idle/fallback 与最短延迟；EVM 依次在 800/1200/1600/2000/2400/2800ms 调度 token list、Seed、榜单、Banner 远端 revalidate/公告、余额预取和 full RPC，明确用户意图可提前加载；同文件提供接近视口门禁供 Solana Banner/榜单使用 |
| 首屏主路由预加载 | `AppShell.tsx`、`evm-route-bootstrap.ts`、`EvmShell.primeInitialEvmRoute()`、`useLazyComponent(..., initialComponent)` | App 同时启动 EvmShell、当前路由页面和当前链 Profile；bootstrap 返回的组件先写入壳层缓存，再作为 lazy hook 初始值同步挂载。提示性生态预加载只热身页面，不抢跑未确认链的 Profile |
| Banner 占位/Feature | `src/shared/components/swap/SwapBannerPlaceholder.tsx`、`src/shared/components/swap/banner-feature.ts` | 品牌 Loading 不预取 Banner feature、Manifest 或远端 payload；EVM Swap 核心挂载后动态加载 feature 并读取 last-known-good 缓存，Solana 还要等 Banner 接近视口。空缓存、远端回填以及图片全部失效期间必须保留与 Banner 相同 `43/12` 比例的不可见槽位，不能让 Swap 主卡先上移再下移。缓存图片加载成功、失败或确认无缓存后释放主要内容 ready，随后经过与公告一致的 2000ms delayed idle，复用同一 client 已加载的 Manifest entry 比较缓存 hash，仅在无缓存或 hash 变化时请求 banners JSON。所有有效 Banner 按 payload 数组顺序每 5 秒轮播并提供圆点直达，不能只消费第一项。feature 只合并正在进行的请求，成功 Promise 不得永久缓存 |
| 普通链上读取 | `read-multicall.ts`、`aggregate-read-plan.ts` | 单 item 直接 `eth_call` 并设置 viem `batch: false`，多 item 才使用 Multicall3；不为同类读取自建队列 |
| 带 value 测税 | `value-multicall.ts` | 普通读取不要进入 aggregate3Value |
| 添加代币到钱包 | `use-wallet-watch-asset.ts`、`watch-asset-validation.ts`、`watch-asset-runtime.ts`、`getWalletAsset()` | 只在用户 hover/focus/pointer down/click 后加载 runtime；当前钱包同一时间最多一个 `watchAsset` 请求。前置与 runtime 共用 metadata 校验：symbol 非空、无首尾空白且最多 64 个 Unicode 字符，长于 11 字符仍必须完整传给钱包，禁止截断；若钱包拒绝则使用既有 `invalid-params` 反馈。先用公共 RPC 验证 ERC-20 合约代码，再向当前钱包 provider 请求；不自动切链、不重试、不持久化“已添加”状态，不把反馈写入交易 toast/历史，也不为该入口新建 Logo |
| Public RPC | `src/ecosystems/evm/config/rpc-nodes.json`、`src/ecosystems/evm/config/rpc-nodes.internal.local.json`、`pnpm rpc:add`、`startQuickRpcSelection()`、`startRpcSelection()`、`rpc-health-store.ts`、`rpc-footer-status-runtime.ts`、`createPublicReadClient()` | 所有供应商统一录入完整自定义 HTTP/WSS URL，每个 endpoint 的 `disabled` 默认 `false`，禁用后不参与运行时选点；Origin 白名单节点只通过 `rpc:add --origin` 传入本次验证 Origin，禁止持久化；ID 统一由脚本生成 `h|s + chainId + 域名前缀/路径末4位` 短格式并处理碰撞，业务代码不得另造 ID；内部节点只由 Vite dev 注入且不得进入生产产物；Chain ID/HTTP Batch 只在开发期验证；品牌 Loading 最多等待1400ms quick selection，quick 只探测健康顺序前2个 endpoint，全部 endpoint 仍保留为 fallback；全节点4样本完整测速在首张 Banner settled 后至少 2800ms 再进入后台 idle，异常时8秒兜底；区块差使用 `AppChain.expectedBlockTimeMs` 与本轮观测时差动态计算1–5块容差，容差内必须按RTT而非绝对区块号排序；RouteFi 非空 direct quote 响应通过 `rpc-health-store.ts` 记录对应 endpoint 最近5次实际成功耗时的仅内存中位数，并与 active endpoint 原子驱动 Footer，不增加探测、持久化或改变排名；公共读取与钱包 client 使用 `createClient` + 所需 `viem/actions`，不得恢复完整 decorated actions；钱包 provider 不参与公共读取，业务模块不自建节点配置/测速/会话缓存 |
| 国际化 | `src/shared/i18n/**`、`src/shared/preferences/user-preferences.ts`、`scripts/assert-i18n-english-keys.mjs` | 当前支持 `zh-CN/zh-TW/en-US/ko-KR/ja-JP`；非英文 app、EVM、EVM deferred、Solana、Liquidity 模块只能沿现有 loader 动态加载，所有模块 key 必须通过 `check:i18n` 与英文源一致。语言继续写入 `w.userPreferences.v2`，不得另建 storage key |
| 用户偏好 | `src/shared/preferences/user-preferences.ts`、`src/ecosystems/evm/domains/wallet/use-gas-speed-settings.ts` | 主题、语言、网络、交易设置、榜单显示、钱包类型提示和公告最新已读 ID 只更新 `w.userPreferences.v2` 的对应字段；不要新增零散配置 key。配额不足时保持当前会话最新值并动态加载共享恢复模块，恢复写回前只投影 schema 已知且有界的值，不得把 `QuotaExceededError` 抛到 UI。交易速度的选择状态只随链或显式存储源变化恢复；钱包、账户、Provider、默认 Gas 与 baseFee 生命周期不得重读或覆盖同一链的当前选择 |
| 静态数据 | `src/shared/static-data/**`、`src/shared/static-data/persistent-cache.ts`、`src/shared/storage/local-storage-*-keys.ts`、`src/shared/storage/local-storage-cache-recovery.ts`、`tests/fixtures/static-data/**`、`pnpm run check:static-assets` | 不绕过 URL、字节、UTF-8、字段、SHA-256 和缓存校验；请求超时、外部 abort 合并与可取消重试统一复用 `request-runtime.ts`，不得在 Banner/公告资源中各自维护第二份。Token List、榜单和公告使用独立 IndexedDB `w.staticDataCache.v1/resources`，内存热层按 client 隔离，持久化 key 不包含数据源 URL；token list/榜单按链各一条，公告以一个快照记录承载最多 30 项内容，新网络结果不得回写 localStorage。`resourceMetadata` 只保存 key、近似字节数和 `lastUsedAt`，Token List/Ranking 各限 16 条链、公告限一个快照记录、三类合计 32 MiB；超限事务先删 Manifest 外记录，再按 LRU 删除非当前链整份快照，禁止截断 payload 内部项，且必须保护当前链 list/ranking 与本次写入 key。旧数据库记录先用各资源请求上限回填保守元数据，读取后才校准，禁止为升级同步序列化全部 payload。旧 `w.staticData.tokenList.v2:*`、`w.staticData.tokenRanking.v2:*`、`w.staticData.announcements.v1` 仅保留三个稳定版本的读迁移，必须先完成 schema 校验和 IndexedDB 事务再删除；移除时按 `STATIC-DATA-IDB-V1-LOCALSTORAGE-MIGRATION` 待办执行。IndexedDB 不可用时只回退会话内存和网络。Banner 继续在 localStorage 全局一条。当前 localStorage 精确 key 与动态格式分别登记在 `local-storage-keys.ts`、`local-storage-evm-keys.ts` 和 `local-storage-solana-keys.ts`；首屏启动时并行删除所有不匹配当前项目白名单的同源 key 并做写入探测，配额恢复只回收迁移静态缓存、Banner、token metadata 和代币选择，禁止删除自定义代币、交易历史、pending 数据或用户偏好；新增 key 必须通过 `pnpm run check:storage-keys`。用户偏好写失败时保留会话最新值并只写当前有界 schema；钱包连接 UI 不等待持久化，自定义代币导入必须消费显式写入结果。Token List `schemaVersion` 是可选正整数元数据，不做版本准入；核心字段按实际结构严格校验。任意 EVM 链的 `v2Routing` 都必须完成字段、地址、去重和同列表母币引用校验并原样持久化，实际启用再由链级新 Handler 配置和合约返回决定。首屏 `client.ts`/`schema.ts` 只保留 Manifest/Banner 能力，token list/榜单 parser、IndexedDB cache 与 resource 通过后置边界加载，但必须共享同一个 Manifest in-flight/60 秒快照；传给后置 resource 的 `fetch` 必须通过无 receiver 的包装函数调用，禁止以 context method 形式调用浏览器原生 `window.fetch`，否则会触发 `Illegal invocation` 并静默回退旧缓存。Manifest 由首屏完成后的首个静态数据模块加载，品牌阶段不预取。Banner 和 EVM token list 每次 revalidate 都先比较缓存 entry hash，hash 相同不得请求内容 JSON，变化后下载、校验并覆盖缓存；只有 EVM/Solana 榜单刷新按钮继续显式重取当前 token-ranking JSON。生产 base 固定为根相对 `/` 并由 `resolveStaticDataUrl()` 结合当前 `location.origin` 解析，`index.html` 不再为同源数据输出冗余 `preconnect`；`VITE_STATIC_DATA_BASE_URL` 只保留为开发服务器显式覆盖。开发服务器只读映射 `/testResources/**` 仅供测试和本地联调，测试 Fixture 不得放入 `public` 或进入生产构建，前端图片必须通过尺寸/字节预算 |
| 静态国际化正文 | `src/shared/static-data/localized-text.ts`、`token-schema.ts`、`announcement-schema.ts` | Ranking/Announcements 按各自 `schemaVersion` 兼容 v1/v2；渲染统一复用 resolver 执行“当前 locale → `en-US` → `''`”，不要在请求或缓存阶段裁剪 map。未知 locale key 和异常正文值只触发正文回退，核心结构继续严格校验；切换语言不得另发静态数据请求。v1 分支与测试按 `STATIC-I18N-V1-COMPAT` 待办保留 1–2 个稳定版本 |
| 代币元数据缓存 | `domains/tokens/token-metadata-cache.ts` | 每链聚合一条、7 天 TTL、最多 256 项；批量解析必须批量落盘，禁止恢复每代币一个 localStorage key |
| 自定义代币导入探测 | `domains/tokens/custom-token-import-probe.ts` | 一个 Aggregate3 计划组合缺失 metadata、可选钱包余额和 Handler 池类型；结果分别进入 metadata cache、账户余额 cache 和 5 秒一次性 pool-kind warmup，禁止把三种生命周期合并存储 |
| 金额 | `src/shared/amount.ts`、`src/shared/amount-input.ts`、`TokenAmountField.tsx` | EVM 链上单位和系统生成的可编辑金额复用 `amount.ts`，手工输入统一通过 `amount-input.ts` 校验代币 decimals 与 9 个小数有效数字。EVM Swap/Liquidity 的 MAX 与 25/50/75% 在代币精度及原生币 Gas 预留之后统一向零截断到同一 9 位有效数字上限；EVM Swap 上下代币互换时，转入主动可编辑侧的旧报价金额也应用同一限制。前导小数零不计数且正数不得归零；报价与本地估算保留代币完整精度。超限手工编辑由金额框同行中间反馈并阻止 CTA，不得在页面、Swap 或 Liquidity 组件内复制有效位算法 |
| 懒加载组件 | `useLazyComponent()` | 不复制 lazy loading state 逻辑 |

RouteFi amount-refresh 是普通合批的明确例外：quote 与 Handler price 使用两个独立 direct `eth_call`，逐调用设置 viem `batch: false`，不得再进入 Multicall3 或 JSON-RPC Batch。BSC Handler RouteFi 零价复用 `handler-routefi-price-fallback.ts`；Base/Ethereum 使用 `handler-internal-anchor-price-abi.ts`，由前端仅传入当前链 QuoteEngine 和 token 列表，Handler 自行以 WETH 锚定寻路。价格缓存上下文只绑定链级 Handler schema，不再绑定用户交易 routeHash；逐项非 OK 状态保持候补，不回退到 BSC 内部寻路逻辑。多 item 普通读取仍进入 Multicall3。

## EVM Swap 核心入口

| 能力 | 入口 |
| --- | --- |
| 页面编排 | `features/swap/page/SwapPage.tsx`、`components/SwapPanel.tsx`；页面只保留交易状态与业务编排，Banner/榜单后置加载统一由 `use-swap-static-content.ts` 管理，弹层和 Effect Host 的动态 import 单例统一登记在 `swap-page-lazy-features.ts` |
| 选币规则 | `domains/tokens/token-pair-selection.ts`、`features/swap/core/swap-token-pair-policy.ts` |
| Common token | `domains/tokens/common-tokens.ts`；BNB/WBNB/ETH/USDT/USDC/USD1/FIST 的唯一来源 |
| 选币总事件 | `use-selection-orchestrator-effect.ts`、`selection-orchestrator-runtime.ts`、`selection-display-rate.ts`、`routefi-selection-runtime.ts`、`handler-tax-selection-runtime.ts`、`orchestration/swap-mode-orchestrator.ts`、`orchestration/routefi-only-selection-orchestrator.ts`；BSC 按 capability 加载池识别，Base/Ethereum/Arbitrum 只读取交易对余额和缺失 metadata；RouteFi seed、Handler tax 和完整错误解析继续分层，失败统一回退 RouteFi |
| 选币/金额 runtime 预加载 | `TokenSelectButtonView.tsx`、`TokenAmountField.tsx`、EVM `SwapPage.preloadTokenSelector()` / `preloadAmountInputRuntime()`、Solana `loadSolanaQuoteRuntime()`；选币 `pointerdown` 覆盖移动/桌面主路径并保留 `focus`/`pointerenter`/click 兜底，点击后由同步 `TokenDialogShell` 立即接管视觉反馈。EVM 金额意图并发预取报价编排模块；Solana 金额意图只预取报价模块，真实请求仍等待有效金额和 350ms debounce。所有入口只提升已有动态 import 优先级，不提前发业务请求 |
| 周期刷新 | `use-swap-refresh-effect.ts`、`swap-refresh-runtime.ts`、`swap-refresh-policy.ts`；纯策略模块统一判断 quote 刷新、loading 展示和 legacy 内盘聚合资格，runtime 只执行读写副作用。quote 刷新资格绑定有效金额、quote key、轮询上下文和提交暂停状态，展示 freshness 只决定是否过期，不得参与 effect 生命周期或阻止 stale 上下文继续刷新 |
| Unified V7 ABI | `domains/unified/versions/single-plan-v7/abi.ts`、`abi-components.ts`、`chains/bsc/helper-abi.ts`；生产仅保留实际调用的方法并复用共享 tuple，完整 ABI 固定存放于 `docs/references/bsc-unified-single-plan-v7/abis` 作为结构测试基准，不得复制到 `src` 或依赖 `docs/tmp` |
| Unified 部署通道 | `domains/unified/chains/bsc/profile.ts` 的 `resolveBscUnifiedV7DeploymentLane()` 是 QuoteFacade、Executor、默认 spender 与内部 Gas 上限的唯一模式映射；`chains/bsc/internal-intent.ts` 只解析 FourMeme 卖出官方 TokenManager 例外。`UnifiedV7RawQuote` 固化选中通道和最终 spender，Route cache 继续用 QuoteFacade/Executor 隔离，final quote、税率模拟和 allowance 只能消费 raw 身份，不得自行重选地址 |
| 提交展示 | `tx/swap-action-model.ts`、`tx/swap-quote-action-snapshot.ts`、`components/submit/**`；`resolveSwapAction()` 只消费 `QuoteActionSnapshot + SubmitAttemptPhase` 并产出纯展示联合类型，`SwapSubmitAction` 每次只挂载一个语义按钮 |
| 提交会话 | `tx/swap-submit-attempt.ts`、`use-swap-submit-attempt.ts`、`swap-submit-controller.ts`、`swap-submit-readiness.ts`；点击同步进入 waiting，控制重复提交、上下文失效、统一 deadline 和阶段迁移；RouteFi Gas 预估的 `refresh_quote` 恢复复用同一控制器等待新 executable/readiness 并只自动重试一次 |
| 链上提交 | `use-swap-submit.ts`、`swap-submit-runtime.ts`、`swap-routefi-submit-runtime.ts`、`swap-standard-submit-runtime.ts`；入口 runtime 只负责共享前置、路由选择、记录和错误恢复。当前 executable quote 就绪后才并发预取控制器与共享入口，并按来源只加载 RouteFi 或 standard 一套执行 runtime，避免首笔报价阶段争用及无效双路径下载；正式点击保留动态加载兜底。非批量 EVM 交易仍由 `transaction-preflight.ts` 使用钱包 Provider 预估并增加 20% GasLimit，只有基础设施类或没有真实 reason/data 的通用钱包回滚包装才回退公共 RPC |
| 交易后刷新 | `use-post-tx-refresh.ts`、`post-tx-refresh-runtime.ts` |
| 自动滑点与账户实际到账 | `page/auto-slippage.ts`、`domains/quotes/slippage-policy.ts`、`routefi/onchain/account-aware-output.ts`、`account-aware-output-simulation.ts`；轻量模型负责 eligibility/identity/Q-A bps，重 RPC runtime 只由现有 `swap-refresh-runtime.ts` 动态加载；继续复用 allowance snapshot、FinalQuote、SubmitAttempt 和单一 CTA，不建立平行 hook/store/授权流程 |
| RouteFi quote | `domains/quotes/routefi-onchain-quote-source.ts`、`modes/routefi/**` |
| RouteFi final/submit | `domains/routefi/onchain/final-quote.ts`、`submit-precheck.ts`、`submit-policy.ts`、`batch-submit.ts`、`submit-tracking.ts` |
| RouteFi 税币 Exact Output 兼容 | `domains/routefi/onchain/exact-output-compat.ts`、`domains/handler/handler-tax-rules.ts` 与共享 Swap 编排；按 BUY/SELL 完成位逐项消费 fresh `trusted-exact` 当前方向税率，无关阶段失败不抹除已完成证据，保护税率向上取整；gross-up 与市场滑点分离，固定 Exact Input 的硬 `minOut` 始终是用户原始接收量，所有身份字段进入 quote/Route/submit key，不按链复制 |
| RouteFi 路线展示 | `protocol-label.ts`、`adapter-data.ts`、`route-details.ts` |
| Native wrap | `domains/quotes/native-wrap/**` |
| 内盘模式 | `modes/fourmeme`、`modes/openfour`、`modes/flap` 与 `domains/quotes/internal/**` |
| BSC 内盘聚合 | `domains/quotes/internal/aggregator/**`、`config/profiles/bsc/internal-market-aggregator.ts`、`page/bsc-internal-aggregator-route-refresh-runtime.ts`；四个平台 mode 内复用同一双向 Exact Input intent/Route/client/final quote，买入内盘 leg 在末尾、卖出在首位，重 ABI、RPC 与缓存实现保持动态，不得并入 RouteFi domain |
| BSC 内盘聚合 Route 缓存 | `domains/quotes/cache/bsc-internal-aggregator-route-cache.ts`、`swap-cache-database.ts`；复用 `w.swapCache.v2` 的独立 `bsc-internal-aggregator/routes` store，按买卖方向、双边界与 native 身份隔离，只保存固定 Route、能力身份与非执行基线（募集币基线仅供 OpenFour 官方 helper 恢复费用率），前台 latest-wins、后台低优先级 seed 和失败退避共用一个上下文 generation |
| EVM 链注册 | `src/config/evm-chains.ts`、`config/chain-registration.ts`、`config/chain-registry.ts`、`config/chain-feature-profiles.ts`、`config/registrations/*`、`config/profiles/*`、`orchestration/chain-capabilities/*`；App 只消费最小描述，EVM 路由先通过 `loadEvmChainFeatureProfiles(chainId, keys)` 加载当前链所需 Gas/Token/RouteFi/Handler/Liquidity Profile，feature 再按 capability 加载策略实现。新增 selectable EVM 链必须按 [`docs/evm-chain-integration-standard.md`](evm-chain-integration-standard.md) 补齐 Registry、必需 Profile、Handler 和 selection loader，未知链不得回退 BSC；`poolDetection=false` 的标准 EVM 链必须复用 RouteFi-only selection，不得加载 BSC 内盘编排；标准 EVM 链共用页面和 V2/V3 Adapter，只把真实差异放入 Profile/capability |
| Handler | `domains/handler/**`、`config/profiles/*/handler.ts`；地址、schema、tax sample 与功能开关由当前链 Handler Profile 提供。生产 ABI/价格按 BSC detect/legacy-price、Base/Ethereum internal-anchor-price 异步拆分；切换部署时必须原子更新地址、ABI、schema/cache key 与调用参数 |
| 风险 | `domains/risk/token-risk-model.ts`、`domains/risk/token-risk.ts`、`domains/risk/honeypot.ts`、`use-token-risk.ts`；类型/标签引用轻量 model，第三方结果归纳按需加载；Honeypot client 内部固定先 GetPairs 选择当前链最高流动性 pair，再携带 pair 调用 IsHoneypot；GetPairs 成功返回合法数组但无当前链有效 pair 时改用 `forceSimulateLiquidity=true` 且不传 pair，HTTP/结构错误继续作为数据源失败 |
| K 线 | `shared/market/kline.ts`、`shared/components/swap/SwapChartDialogView.tsx`、EVM/Solana 各自的 `domains/market/kline.ts`、`use-kline-data.ts` 与 Swap Chart Dialog；shared 纯函数按常用币判断选择唯一目标代币，生态层只查询该代币最高成交量合法池并以 USD 拉取 OHLCV，shared view 只展示单代币、USD 统计和周期切换 |
| 价格影响 | `domains/market/price-impact.ts`、`features/swap/components/PriceImpactRiskCard.tsx` | 金额框、Swap 编排与 CTA 上方只读风险卡共享纯计算；风险卡与既有提交动作共用 `SwapActions` 延迟加载入口，并通过 `SwapPanelView.riskNotice` 挂载。钱包未连接时只有 domain helper 判定卡片可见才加载该入口；不得为复用 helper 静态导入完整 UI 组件，也不得侵入 `SwapSubmitAction` 的文案、状态或交互 |
| 钱包交易 | `domains/wallet/transactions.ts`、`transaction-preflight.ts`、`gas-limit-policy.ts`、`tx-batch.ts`、`tx-gas.ts`、`tx-hash.ts`、`approval-transaction.ts`；RouteFi、V2 Child 与内盘授权 calldata 统一由 `approval-transaction.ts` 构造，普通单笔授权/Swap 共享同一精确 payload Gas 预检与纯 20% 缓冲策略，RouteFi 已准备 gasLimit 时直接复用；已广播交易的 receipt 同时监听公共 RPC 与钱包 Provider 的只读结果，先确认的终态统一返回 |
| Liquidity 提交准备 | `features/liquidity/liquidity-transactions.ts`、`native-max-amount.ts`、`page/liquidity-action-runtime.ts`；添加或追加流动性在授权解析时并行读取 ERC-20 当前余额，最终提交前再次核对余额与 allowance。代币及 V2 LP Token 授权复用 Swap 的 `approvalMode` 偏好与授权计划：精准模式目标为实际需要量，无限模式不足时目标为 `uint256.max`，余额校验始终使用实际需要量。分步授权只保存授权阶段状态，最终 calldata 必须按当前账户、金额、滑点和新 deadline 重新构造；金额、滑点、授权模式、账户或链变化统一废弃 pending，不得消费授权前交易快照。V2 撤出由同一份提交时 LP 快照同时生成授权需要量和 Router 数量，并在授权后复查余额/allowance；V3 原生币 mint/increase 通过 multicall 退回未使用 value，decrease 同批执行滑点保护、collect 与原生币解包；原生币 100% 快捷金额先按 V2/V3 Gas 预算扣除网络费 |
| Swap Allowance | `domains/wallet/swap-approval-mode.ts`、`swap-allowance-snapshot.ts`、`swap-approval-submissions.ts`、`allowance.ts`；精准/无限策略、带 revision 的上下文快照、事件/周期刷新及独立授权 pending 只服务 Swap，不复用或兼容已删除的旧 `allowance-readiness`。Unified 固定 spender 可在选币阶段预载，legacy 链继续等待自身 mode/pool readiness；当前金额的授权决策未完成时，CTA 固定为单一 loading 的“检查授权中” |
| 授权管理 | `domains/wallet/approval-spender-registry.ts`、`features/approval-management/**`；独立功能模块只在用户从设置弹层进入后加载。所有 EVM 链始终执行内置 Token × spender Multicall 扫描，但只有选择器现有余额快照中 `raw > 0` 的代币进入 allowance 矩阵并按余额降序处理；零余额及没有可用余额快照的代币跳过，筛选过程不新增余额请求。spender bytecode 串行校验，allowance 使用单队列、100 项批次和 120ms 请求间隔。每批发布累计结果，非零授权满 10 项即展示第一页，余量继续后台扫描。Ethereum/BSC/Arbitrum/Base 额外合并 GoPlus 候选，其他链不调用第三方。第三方 `approved_amount` 不进入业务，浏览器默认请求必须用闭包调用 `globalThis.fetch`，避免原生方法作为实例字段调用时丢失接收者；列表固定每页 10 项，当前页最多对 10 个候选读取真实 allowance；合法结果按 schema + chainId + account 缓存在独立 `w.approvalManagement.v1`，fresh 10 分钟、stale 上限 24 小时，手动刷新绕过 fresh 缓存。安全标签只允许来自本地 spender 注册表；GoPlus 未报告风险的外部地址统一标记未知，不能由第三方 clear 结果提升为安全；GoPlus 恶意地址、可疑名单和恶意行为证据保留为有上限的纯文本原因并在风险卡片内展示，未知枚举只按文本渲染，不解释为本地事实。GoPlus 成功时才显示风险子 Tab，来源与分页固定在同一底栏左右两端，不在每行暴露来源。每项代币短地址复用 `CopyIconButton`，风险 spender 使用当前链区块浏览器地址入口；额度保留完整小数并允许换行，不得以省略号隐藏尾数。局部失败静默保留现有数据，刷新入口固定在 tab 栏右侧；风险角徽和移动端分行卡片由 `ApprovalManagementDialog` 统一维护。BSC 官方内盘扫描 FourMeme V1/V2 Manager、OpenFour Core、Flap Portal 与 Cheese PoolManager，旧内盘聚合 Executor `0xfAD2FA47f00398223e47c8c3c3b9737bAea34C8F` 仅以 legacy/历史撤销角色扫描，QuoteEngine、Adapter 与其他辅助合约不自动归入；当前 RouteFi/Unified SwapExecutor 由 Profile 自动注册，BSC Unified 交易 target 与默认 spender 使用 `0x131d9aBF313Ca1239F37649284a005c37BEd41C5`，FourMeme 卖出使用官方 TokenManager spender；V24 Executor `0x713034FBfB494Fd0fFd1acf3AD79388431971417`、`0x649924bC268F4fDbc75BAC26E6a5BA3e69c1afCC` 与其他历史 spender 只供撤销，旧地址不得进入新授权或提交 |
| 通知与历史 | `domains/tx/**`、`domains/history/trade-history.ts`、`domains/history/trade-execution-price.ts`、`features/swap/page/trade-execution-price-runtime.ts`；交易 success 状态先按原流程落历史，成交价格 runtime 只在 receipt success 后动态加载并使用确认时基准币 Token/USD 价格异步补充可选字段。价格缺失不得影响旧记录或成功记录展示，submitted 不保存价格上下文，历史 UI 只消费已持久化价格，不按当前行情重算 |

### Swap 稳定规则

- BSC FourMeme/OpenFour/Flap/Cheese 聚合买卖不得新增顶层 mode；四类内盘在产品层统一只允许 Exact Input，`isInternalReceiveInputReadonly()` 必须对四种内盘 mode 全部返回只读，不能再按执行路线或 Unified runtime 开放接收框。内盘主代币必须位于方向对应一侧，非内盘侧为 common token/实际募集币且平台能力完整。买入 Route 的内盘 leg 在末尾，卖出在首位；选币层保留 common token，Unified quote source 只消费当前 Profile 的显式路线，不回退旧内盘或普通 RouteFi。固定 Route、raw quote 与 FinalQuote 通过 provider、账户、平台、方向、quote side、双边界、Route hash、capability/config revision 和保护 identity 贯穿；合约适配器保留的内盘 Exact Output 方法仅作为能力与回归覆盖，不进入当前页面交互。
- EVM RouteFi 默认至少一侧是当前链 common token；已部署 `evm-v2-child` 的唯一选币例外允许一个 V2 子币与其直接 `additionalBaseAddresses` 母币组成双向交易对，主动选币与历史恢复共用该判断，不扩展到未配置母币、两个子币、递归母币或其他模式。BSC Unified 由 `BSC_UNIFIED_TOKEN_PAIR_ANCHOR_RESTRICTION_ENABLED` 独立控制该门禁，当前为 `false`，允许完整任意币对；其他链及缺边持久化币对保持原规则。
- EVM 选币和自定义代币管理统一通过 `components/TokenAddressLine.tsx` 把有效非原生地址转换为 EIP-55 后再省略展示、写入完整 `title` 并复制完整值；`tokenKey()`、搜索、去重和缓存继续使用小写 identity。未知导入地址的全小写形式可规范化，混合大小写形式必须先通过 checksum；shared `TokenAddressLineView` 只渲染生态层提供的地址，Solana mint 不参与 EIP-55 处理。
- EVM `TokenSelector` 通过 shared `TokenSelectorDialogView` 的可选 `sectionTabs` 投影“全部代币 / 自定义”筛选；自定义集合以生态层 `token.imported` 为唯一判断，搜索保持全列表语义，弹层重开恢复全部代币。选中标签固定为 12px 并显示主题色下划线，未选中标签固定为 11px。shared view 只负责 tab/tabpanel、键盘切换和渲染，不得导入 EVM token 类型；Solana 未传 `sectionTabs` 时继续显示原“全部代币”标题。Swap 页面必须通过 `TokenDialogShell` 使用 `embedded` view，选择/管理互切不创建第二个 dialog；standalone 模式只留给不共享该会话的入口。
- EVM 设置弹层的“接收地址”说明复用 shared `Tooltip`，文案为“允许指定其他接收钱包地址”；生态层通过 `expertModeDisabled` 控制可用性。FourMeme、Flap、OpenFour 内盘模式必须传入关闭展示值与禁用态，不清除持久化偏好，返回 RouteFi 后继续按原偏好决定是否显示接收地址字段。
- Swap 金额框余额按钱包、链和代币隔离保存；选币和自定义导入时复用选择器已有 fresh 余额，已预取一侧不得因 selection 再次读取而回退为 `--`。
- selection 的异步池类型/余额读取完成后必须重新读取 `activeAmountRef.current`，再决定发用户金额路径发现还是 Seed；`requestRouteFiBestRefresh()` 调用点必须显式传入 `user/seed` 优先级，用户请求可抢占 Seed 且迟到 Seed 不得提交缓存。
- BSC selection 在 PoolClassifier 分类项之外复用 `buildBscOpenFourPhaseReadItems()` 并行读取候选代币 `tokenPhase()`，再由 `refineBscOpenFourPoolKinds()` 统一把阶段 `>= 3` 或无法确认阶段的 OpenFour 结果降为 `routefi`；页面、内部 mode 初始化、价格和报价模块不得再各自复制迁移态判断。直接调用 `classifyBscUnifiedTokens()` 的非 selection 入口也复用同一 refinement。
- BSC 内盘聚合的交易 target 与 ERC-20 spender 必须分别建模：所有交易仍调用聚合 Executor，FourMeme V2 卖出 allowance 直接绑定官方 TokenManager2，其他当前聚合 ERC-20 输入绑定 Executor；解析结果必须进入 intent、Route cache、allowance snapshot、FinalQuote 与 executable identity。其低优先级后台 Route 发现只在前台金额报价 lane 空闲时启动，不能排队替换前台请求；superseded 属于调度控制流，不得转成用户可见询价失败。
- Unified 链的普通币与子母币 Route 发现只由对应版本的 quote source 承担；`useRouteFiRouteDiscoveryEffect` 仅服务尚未迁移的 legacy 链。`useSwapRefreshEffect` 的报价任务按 chain/mode/quote identity 稳定注册，报价结果、readiness、allowance、动态滑点或展示 freshness 变化不得替换任务；交易准备的即时 tick 必须设置 `skipQuote`，周期报价继续遵守“上次完成后等待链级间隔”。
- Unified V7 测税 effect 的执行身份必须使用 chain/account/token pair/selection identity/金额/`mainRoute.routeHash`，不得把每轮新建的 `QuoteResult` 对象作为生命周期依赖；同金额、同 Route 的周期数量刷新必须继续等待原 Simulator 请求，金额、Route hash 或真实交易上下文变化才取消重跑。BSC Unified 的 `evm-v2-child` 只是子母币选币模式，路径基础税、账户动态税、第三方证据与交易详情投影必须和 `unified` 普通模式进入同一 Unified 税率运行时；不得因该选择模式名跳过测税，也不得把此放宽扩散到尚未迁移链的 legacy 子母币运行时。BSC Unified 的 Handler 市价命中 `price-cache.ts` 新鲜缓存时不得再次调用 PriceLens；该缓存直接复用当前链报价硬有效期（BSC 当前为 12 秒），不得另设市价 TTL。市价缓存 key 必须与页面读取 key 一致，避免每个链级报价 tick 都内部询价并覆盖共享 Route。该策略以 Unified runtime 为边界，不得改变尚未迁移 EVM 链的 Handler 市价周期。
- BSC Unified 真实账户动态税测量与“是否消费为自动滑点”必须分离：普通币/子母币 Exact Input 与 Exact Output 在钱包同链、余额、allowance 与 executable quote 就绪后，无论当前选择自动还是手动滑点都建立同一 measurement request；Exact Output 先以当前 plan 的 `requiredAmountIn` 规范化成同路线 Exact Input 诊断。自动模式继续由 readiness lane 等待结果并派生保护值；手动模式由 `UnifiedDynamicSlippageHost` 在后台只读执行，只把成功快照投影为“代币交易附加税”，不得让测量状态进入 FinalQuote、CTA 或提交门禁。滑点模式不进入 measurement identity，切换模式复用同一 fresh snapshot，不新增 RPC；用户金额、币对、方向、Route 与 allowance revision 形成 measurement scope，同一 scope 的 `requiredAmountIn` 微调保留 last-known-good，连续结果的 1 bps 舍入波动使用滞回前值，避免 effective slippage 反向驱动报价和授权检查循环。未授权、余额不足与内盘继续保持不测量。
- BSC Unified 普通币/子母币的路径基础税和“总税率”也是独立展示证据，不受自动滑点偏好控制。路径基础税始终按当前 executable V7 Route 调用 Simulator；总税率始终优先使用同上下文账户模拟快照，否则使用 Simulator/第三方形成的 `legacyAuto`，并扣除共享 100 bps 市场缓冲。手动模式只把总税率胶囊标记为中性灰，不得把用户手动滑点误当税率，也不得让上述展示测量接管手动滑点、FinalQuote、CTA 或提交门禁。
- BSC RouteFi Exact Input 自动滑点在 executable quote、余额和现有 allowance snapshot 就绪后，由同一 Swap refresh lane 动态加载账户实际到账 `eth_call`。seed slippage 只负责 quote/Route identity，Q/A 派生的 effective slippage 只进入 FinalQuote、最终滑点/最小接收展示与提交 protection identity；模拟成功不得叠加 Handler/第三方税率。模拟不新读 allowance、不进入点击路径、不持久化；相同账户、金额、固定 Route、recipient 与 allowance 上下文的 freshness 到期、`Q` 刷新或暂时不可用时复用 last-known-good bps 静默重验并允许直接提交，提交时按当前 quote 重建 FinalQuote，不改 CTA 文案，也不回滚 Handler。详情不暴露来源和原始 Q/A，但成功快照（含同身份 last-known-good）必须在税率下方显示 `代币交易附加税 = max(0, accountAutoSlippageBps - legacyTaxAutoSlippageBps)`；既有税率自动值不可用时只扣同一 100 bps 市场缓冲，blocked/从未成功/不适用时隐藏。只有当前交易上下文从未成功模拟时才回退既有自动，再失败使用已保存手动值；账户/金额/Route/recipient/allowance revision 变化或新 blocked 结果立即使旧缓存失效。授权不足时复用分步授权与 receipt 后 revision 刷新，当前交易禁用 approve+swap 原子合并但不改用户偏好。
- 确定性 quote 失败，或运输层失败且已经超过链级硬过期边界时，必须清空可执行 quote/finalQuote 并禁用提交，不能用跨上下文旧报价或伪造报价兜底。
- RouteFi 真正进入执行前必须取得同上下文 executable quote；展示报价 freshness 取链级活跃报价周期的 2 倍（`2 × max(1_000, floor(expectedBlockTimeMs / 0.3))`，单位 ms；BSC 3000ms、Base 13332ms、Ethereum 80000ms），只驱动后台刷新，不得作为按钮禁用条件。选币或导入代币后即使旧 `quoteResult` 已清空，提交入口仍按当前 Swap mode 识别 RouteFi，同一次点击等待匹配的 executable quote 并自动继续；不得把第一次点击降级成只触发刷新。所有需要 ERC-20 allowance 的 EVM 来源（RouteFi、`evm-v2-child` 与内盘）都必须使用 chain/account/token/spender 稳定 readiness key；金额变化期间保留 ready 状态并只比较缓存 raw allowance，仅首次准备、approve 确认后和 swap 确认后的 dirty 刷新允许上链复查。CTA 在当前来源的 allowance plan 未解析完成前保持单一禁用交易按钮，不能让 V2 或内盘绕过 readiness；来源返回共享 `SWAP_ALLOWANCE_NOT_READY` 时统一标记 snapshot stale 并触发后台重建。默认 Gas 且金额有效时，`useSwapRefreshEffect` 把强制 `eth_gasPrice` 刷新与 Handler 当前价放在同一 scheduler tick 中并行执行；钱包连接使默认 Gas 刷新从无到有时必须立即重启该共享任务，不能因 Handler 价格任务已存在而等待下一周期。RouteFi 的 Gas Price readiness 独立于 ERC-20 allowance，原生币输入同样必须等待已有后台 Gas 读取完成。`wallet-gas-price.ts` 在每次查询成功后按 `ceil(rawWei × 103 / 100)` 上浮 3% 再写入共享缓存，设置展示、原生币预算和交易统一消费该完整值且不得重复上浮。固定档不查询、不应用上浮，后台失败保留旧值。按钮事件只消费最近一次同上下文成功 quote 及已准备的输入币余额、allowance、钱包批量能力和设置弹层 Gas Price；余额尚未返回时允许记录提交意图，但余额返回后必须以当前支付金额再次校验。解析后的 `0` 必须视为真实余额，不能复用金额输入中“零等于空”的语义；余额不足立即结束提交会话并把 CTA 切为禁用的“余额不足”，不得进入交易构造或 Gas 预估。非批量点击后仅允许 `eth_estimateGas` 与钱包交易请求，不得补发余额、allowance、`eth_gasPrice`、capability、独立 `eth_call` 或 Gas 余额读取。
- 上述 2 倍 freshness 是软刷新边界；硬过期边界统一为同一链级周期的 8 倍（`8 × max(1_000, floor(expectedBlockTimeMs / 0.3))`；BSC 12000ms、Base 53328ms、Ethereum 320000ms）。软边界后当前报价继续可用并由后台刷新；运输层失败在硬边界前静默保留 executable quote，硬过期才禁用旧报价。两个边界都由 Chain Profile 的 `expectedBlockTimeMs` 派生，新增 EVM 链不得复制固定毫秒值。
- allowance snapshot 按完整 chain/account/token/spender/revision/mode/required 隔离，stale/unknown 不得被按钮消费，迟到结果不得覆盖新上下文。精准授权或有限额度随 Handler 当前价共享 scheduler tick，但由独立周期、可见性和 in-flight 门禁决定是否安静核对；`uint256.max` 无限额度跳过周期读取。安静核对值未变化时只更新时间，不通知订阅者或重启 quote/Handler scheduler；receipt 终态、撤销授权、Gas Saving 切换和页面恢复才触发明确刷新。按钮点击不新增 allowance RPC，最终 Gas 预估负责链上执行兜底。精准授权开关每次实际变化都由 `SwapPage` 同步清空支付/接收金额、复位到支付侧并失效旧 executable quote；用户重新输入后才建立新模式的 required plan。Gas Saving 关闭时，`resolveSwapCtaModel()` 是单按钮与授权布局的唯一决策入口：仅在连接、选币、金额、recipient、余额和报价等硬门禁已通过，且授权计划为 `action-required` 时挂载授权布局；计划含 reset step 时渲染上排“重置/授权”与下排交易的三按钮，否则授权与交易两按钮同排。同一交易上下文的 allowance 短暂刷新会由 `useSwapApprovalUiState()` 保留已确认的 required plan，布局不卸载且按钮进入带 loading 动画的检查态；但授权或重置授权已广播并进入 `approvalPending` 时，`SubmitAttempt` 的链上阶段必须优先于该刷新态，按钮显示“已提交，等待确认”，不能重新显示“检查授权中”。未知授权决策保持单一禁用 CTA；FinalQuote 已明确无需授权时允许没有 approval metadata，并直接视为授权决策已完成。`SwapPanel` 的 `.swap-cta-stage` 在 lazy loading、单按钮和分步授权布局之间保持同一 DOM 容器，内部切换只使用 180ms opacity/transform 动画，低性能设备不触发布局补间，系统减少动态效果时完全关闭动画。RouteFi receipt 成功后 CTA 切到单一“准备交易中”，刷新请求通过独立 revision 交给稳定注册且读取最新状态的 scheduler handle；只有同上下文 executable quote、allowance snapshot 和新 final decision 全部就绪才结束提交会话，超时或失败不得再被旧 required plan 覆盖成“检查授权中”。standard/内盘 receipt 成功后则保留当前 executable quote，强制复查 allowance 并用最新 revision 直接重建 FinalQuote；不得为同 quote key 再启动一次异步报价等待。切换金额、币对、方向、账户、链、授权模式或 spender 后不得沿用旧计划。allowance 已满足、Gas Saving 开启或无需 allowance 时只显示单一交易 CTA，禁止再由交易按钮回退显示授权文案。三个 intent 互不代办，普通路径 receipt 复查后才开放下一步且不自动交易。Gas Saving 开启且存在授权步骤时才按 `[reset?, approve, swap]` 发起 EIP-5792 原子请求，无授权步骤仍走普通单笔 Swap。
- `swap-post-approval-allowance.ts` 是所有独立授权成功终态的共享 allowance 复查入口，覆盖 RouteFi、standard/内盘、当前提交和 pending 恢复；它优先复用选中钱包 Provider，只在钱包只读调用失败时回退公共读取。来源 runtime 只复用该事实读取，不共享 CTA 状态机：RouteFi 继续进入自身 post-approval readiness，standard/内盘继续保留同上下文 executable quote 并直接重建 FinalQuote。
- RouteFi 的 `accountProtectionRequired/accountProtectionIdentity` 只在 `submitIntent === 'swap'` 时参与执行上下文断言。独立 `resetApproval`/`approve` 已由 executable quote、allowance decision、token 与 spender 完成身份绑定，不得因账户实际到账模拟刷新而在 `swap-submit-runtime.ts` 或 `swap-routefi-submit-runtime.ts` 提前返回；回归测试必须同时证明精准“更新授权”会进入钱包发送链路，以及相同 stale protection 仍继续阻断 Swap。
- 授权管理只从设置入口按需加载，候选代币集合与选币注册表保持一致并包含 common token、自定义和远程增量；实际内置 allowance 扫描只消费当前钱包已有的正余额快照，零余额或没有可用余额快照的候选直接跳过。spender 只来自配置注册表且先验证 runtime code。扫描使用独立 Multicall、100 项/批和单一节流队列，失败在队列内顺序二分；每批向 UI 发布累计非零结果，满 10 项先展示第一页。撤销必须经过同弹层确认态和最新额度复查，额度变化重新确认，最终仅在 receipt 后读到 0 时移除记录；PGP 继续复用统一 legacy 发送保护。
- EVM CTA 使用独立 `SubmitAttempt` 覆盖旧 Quote/Swap 混合状态，并显式记录 `resetApproval`、`approve`、`swap` intent。它只描述用户已经发起的执行过程：`waitingDependencies` 立即 loading 且保持 Quote 调度，`buildingTransaction`、授权/批量/Swap 发送阶段才暂停，失败进入 `failed`；授权/交易“已就绪”属于 `resolveSwapCtaModel()` 的派生展示状态，不得新增 `approveReady`、`swapReady` 一类 SubmitAttempt 阶段。Quote runtime 通过 live attempt ref 拒绝在执行阶段覆盖 CTA 状态。RouteFi 授权确认后返回控制器切换到 `waitingDependencies`，继续使用既有 `preparePostApprovalRouteFiSubmit()` 等待 executable quote、allowance snapshot 与新 final decision；显式刷新必须先写入 pending key 并递增 revision，由稳定任务在执行时读取并消费最新状态，不能通过反复卸载、重建任务制造额外报价。standard/内盘授权确认后由来源 runtime 强制复查 allowance、按同一 quote 和最新 snapshot 重建共享 FinalQuote，并将既有 `SwapStatus` 收敛为 `approveReady` 或 `readyToSwap`；这只是写入统一 CTA 模型所消费的状态，不得另建来源级按钮状态机，也不得清空 executable quote 后交给通用 15 秒等待。readiness 未完成但已有当前展示估算时按钮接收提交意图，控制器只等待现有后台读取，不从点击路径启动额外读取；不得恢复 `resolveSubmitState`、`finalLoading`、已删除的 `swap-machine` reducer，或让旧 `SwapStatus` 直接控制 CTA。
- 钱包取消的恢复同样属于共享提交入口：`isUserRejectedError()` 必须先于 RouteFi/RPC 重试分类检查顶层及嵌套 provider 错误，广播前取消统一回到可提交状态并结束当前 `SubmitAttempt`。RouteFi、V2 子币、Native Wrap 和 FourMeme/OpenFour/Flap/Cheese 内盘只复用这一入口，不新增来源级 catch 或按钮状态。allowance 生命周期只把真实 `visibilityState: hidden -> visible` 或 BFCache `pageshow` 当成页面恢复；钱包扩展弹窗造成的 visible 页面 `blur/focus` 不得失效快照，避免拒签后切换精准授权模式与下一次提交发生竞态。
- shared `SwapPanelView` 必须由 EVM/Solana 调用方显式传入唯一 `submitAction`，不提供 `submitText`、`submitDisabled`、`submitLoading`、`onSubmit` 等兼容回退。EVM 语义 CTA 保持动态加载以遵守首屏预算，完整状态文案与风险原因文案统一在 `SwapSubmitAction` 内组装；核心层只保留未连接钱包文案和禁用 loading 占位，不得回退到旧业务状态判断。
- shared 钱包按钮位于 `src/shared/components/wallet/WalletActionButton.tsx`；Header、EVM Swap 与 Solana Swap 只复用呈现和无障碍契约，钱包发现、连接和账户弹层仍由各调用方注入。
- 非批量 EVM 点击阶段 Gas 预估统一使用钱包 Provider，并对最终 GasLimit 向上增加 20%；只有 GasCap、`gas required exceeds allowance`、不支持方法、超时、网络和限流类基础设施失败才允许回退公共 RPC，确定性合约 revert 必须立即停止且不得继续换节点。RouteFi 继续按节点健康顺序通过 `createPublicReadEndpointClient()` 串行 fallback，standard 单笔交易复用当前公共读取节点；已由 RouteFi precheck 准备的 gasLimit 不重复预估。`gas required exceeds allowance` 表示 RPC Gas 上限，不是 ERC-20 allowance；原生币输入遇到 allowance-like 估算错误时不得标记 allowance stale，而应把当前最终报价判为无效并刷新。合约错误统一复用 `routefi/onchain/contract-error.ts` 的 `resolveRouteFiContractError()`，不要在组件、quote source 或 submit runtime 各写一份字符串判断；该方法返回国际化消息与恢复动作，处理 bytes32 reason、adapter 前缀、`Error(string)`、`Panic(uint256)`、custom error 和 ERC-6093/SafeERC20。`routefi/onchain/errors.ts` 只补充应用门禁及 GasCap、out-of-gas、Gas Price、限流、超时、网络、节点状态、非法参数和空 revert 等 RPC 分类；不得恢复笼统的 Gas 预估失败文案。
- 原生币快捷 `MAX` 复用按需加载的 `features/swap/core/native-max-amount.ts`，按 swap mode 的安全 GasLimit 与当前设置 Gas Price 扣除原生币 Gas 预算；真实 `eth_estimateGas` 成功后仅在当前会话按 chain/mode/pair/routeHash 更新带 10% headroom 的观测预算。ERC-20 `MAX` 不扣原生币，Gas 档位变化必须使旧原生币 MAX 金额失效，最终 `eth_estimateGas` 仍是唯一可执行校验。
- `tx/swap-status.ts` 中旧 `SwapStatus` 的 `approveReady`、`approvalPending`、`readyToSwap` 仅保留给交易 runtime 兼容与刷新调度，不能参与 CTA 决策；只有 final 构造或发送交易阶段暂停。
- BSC Handler 测税按 route family 分级：纯 V2/V3 使用固定买入 Route 的严格反向逐腿配对，Infinity/V4 使用 Handler independent-route。Base/Ethereum Handler 只支持 V2/V3 单池逐腿直接反转，固定样本为 `0.0001 ETH`，不提供 independent-route；其他 family 直接进入 unavailable 候补。成功 evidence 按 route/context、账户、链级 Handler schema 和样本金额进入内存热层及独立 `w.handlerTaxCache.v1`。业务入口必须复用 `simulateHandlerTokenTaxes`、`handler-tax-rules.ts` 的 unavailable 结果与 pair readiness Promise，不得从页面或 submit 另起模拟/复制默认结果；测税缺失或失败仍按第三方/手动候补继续，不能阻断 RouteFi。
- FourMeme / Flap / Cheese 内盘不复用 Handler 模拟税率：协议 quote/mode 层分别把 FourMeme TaxToken creator type 8/9 的 `feeRateBuy` / `feeRateSell`、Flap `getTokenV8Safe.buyTaxRate` / `sellTaxRate`，以及 Cheese `tokenType == 3` 的 `BUY_TAX_BPS` / `SELL_TAX_BPS` 规范化成 `InternalQuoteDetails.buyTaxBps/sellTaxBps/transferTaxBps`。FourMeme 常规模板在聚合 quote 与直接/提交重 quote 中都复用 `internal-token-tax.ts` 提供已知 0 税，且不调用 TaxToken 专属 ABI；Cheese 其他 token type 同理由 `cheese-token-tax.ts` 直接提供已知 0 税。两者均隐藏税率 pills，但保留 `autoSlippageTaxRateText = '0'`；税币两项读取均失败时保持 unavailable。Flap 的 V8Safe tuple 规范化、募集币地址、进度、募集总额和 capability revision 统一复用 `flap-quote-model.ts` 与 internal execution helper；共享 `QuoteDetails` 只负责投影为既有税率 pills；OpenFour 等只提供 `taxRateText` 的来源继续走对称税率兼容路径，不复制详情 DOM 或样式。
- FourMeme / Flap 的 BNB 结算与 OpenFour wrapped-native 直连统一复用 `InternalQuoteIntent`，绑定实际募集币、方向、官方执行路线和 capability revision；OpenFour 的 ERC-20 quoteAsset 不提供 BNB 桥接。聚合 Profile 未启用或当前能力只允许官方直连时，首次识别仍自动切实际募集币，后续 common token 按官方 BNB/实际募集币能力归一化；聚合 Exact Input 候选则保留 common token。实际募集币只作为当前内盘会话的动态合法 pair anchor，不进入全局 common token。页面询价及点击授权/交易后的强制重新报价均按 active internal mode 使用 `FROM_INPUT`，不得让 RouteFi token-to-token 常用币限制拒绝“内盘主币 ↔ 实际募集币”。内盘选币通过 `TokenSelector.pairTokens` 显示“币对”标签，标签位于“自定义”右侧并在每次打开时默认选中；主列表只包含主代币与实际募集币，未搜索时仍复用既有常用代币快捷入口。“全部代币”不再使用内盘 `priorityTokens` 或 BNB 专属置顶；当前已选择代币只在属于当前标签和搜索范围时稳定置顶。聚合报价通过 `buildBscInternalAggregatorProtocolLabels()` 按 Route leg 顺序生成每跳协议，普通 leg 复用既有 `protocolType + venueKey` 展示映射，内盘 leg 使用实际平台标签，交由共享 `RoutePath` 显示正确池类型图标；该视觉复用不改变聚合模块的独立询价与交易归属。归一化后币对和结算偏好均未变化时把选币视为 no-op，不清空报价或重启询价。上下币换向复用 `resetQuoteAfterTokenChange()` 清理旧报价上下文，并立即失效旧 `activeInternalMatch` / `internalModeInitState`；同一会话只保留显式结算偏好。`buildInternalModeInitKey()` 继续校验 `isSell` 对应的主代币侧，防止 selection 尚未完成时由旧方向初始化把募集币覆盖到主代币侧。
- Swap 自动滑点在没有历史偏好时默认开启；用户选择手动滑点后持久化关闭。测税 unavailable 时自动滑点只暂停运行态，不改写自动偏好和手动滑点缓存；Handler 当前方向无有效 fresh 税率时，直接使用 GoPlus/Honeypot 规范化后的有效方向最高值候补，买税与卖税分别聚合，两者都不可用才临时回退手动滑点。有效滑点超过 10%，或 `domains/market/price-impact.ts` 判定价格影响达到 10% 时，均不阻止交易，只通过 `swap-cta-warning` 切换交易按钮背景；`SwapActionInput.warning` 继续承载普通风险原因，仅 `submitIntent` 把它映射为“滑点较高，继续交易”“价格影响较高，继续交易”或“交易风险较高，继续交易”。价格影响达到或超过 5000 bps 时，`SwapSubmitAction` 必须使用同一 domain helper 格式化最多两位小数的正百分比，以“价格影响高达 XXX%，请谨慎交易。”覆盖普通/组合 warning 和手动滑点候补文案，并通过 `swap-cta-danger` 使用高危红色；页面只传当前 valuation 原始 bps，不得复制阈值、拼接文案或另建样式。`PriceImpactRiskCard` 另按严格边界展示：大于 1000 bps 才挂载，1001–5000 bps 为橙色，严格大于 5000 bps 为红色；标题内包含百分比，正文使用 `ValuationResult.estimatedValueShortfallUsd` 展示预计价值差额。它只占用 `SwapPanelView.riskNotice` 展示槽，不得修改既有按钮的任一状态或交互。硬门禁、授权、loading 和提交状态仍使用原有高优先级文案与灰色/加载视觉，高危提示本身不阻止可执行交易。
- `normalizeEvmTxHash()` 统一钱包返回的 hash 形态；带 calldata 的交易不得保留误传的 21000 gas limit。

## EVM 流动性入口

| 能力 | 入口 |
| --- | --- |
| 页面与状态 | `features/liquidity/page/LiquidityPage.tsx`、`use-liquidity-*-state.ts` |
| 添加/管理 UI | `components/AddLiquidityPanel.tsx`、`ManageLiquidityPanel.tsx`、`RemoveLiquidityCard.tsx` |
| 查询 hooks | `use-liquidity-pool-lookup.ts`、`use-liquidity-position-lookup.ts`、`use-liquidity-token-balances.ts` |
| 提交 | `use-liquidity-submit.ts`、`liquidity-transactions.ts` |
| 协议 adapter | `adapters/v2/**`、`adapters/v3/**`、`liquidity-adapter-registry.ts` |
| V3 数学/UI | `math/ticks.ts`、`v3-price.ts`、`v3-auto-amounts.ts`、`components/V3SimpleRangeSelector.tsx` |

只保留 V2/V3。当前链 `Liquidity Profile` 声明启用的 DEX，Registry 使用通用 V2/V3 Adapter base 创建实例，不再维护 Pancake/FSTSwap/Uniswap 空壳 wrapper。BSC 保留 PancakeSwap、FSTSwap、Uniswap V2/V3；Base、Ethereum、Arbitrum One 与 Robinhood 只注册 Uniswap V2/V3；PGP 只注册 PGPSwap V2；X Layer 注册 Uniswap V2/V3 与 PotatoSwap、DYORSwap、XLS、OKIE V2。adapter loader 必须显式接收 chainId，费率和默认项直接来自当前链 Profile。每个 V2 Profile 必须显式声明 `supportsFeeOnTransferNativeRemoval`；当前七条链的 13 个 V2 Router 已逐个通过 runtime bytecode 选择器核验并开启该能力，原生币/代币池由同一 V2 Adapter 构造 fee-on-transfer-safe 撤出 calldata，ERC-20/ERC-20 池继续走标准 `removeLiquidity`。后续 Router 仍不得按 `-v2` 名称推断能力。不要恢复 V4/Pancake Infinity adapter、Bin 输入、仓位发现、UI、测试或 TODO；Liquidity 的 DEX 范围不得用来裁剪 RouteFi Swap route。

流动性授权、V2/V3 添加或追加、移除、收益领取、空仓位销毁及原子批量提交统一复用 `SubmitLiquidityTxOptions`：默认 Gas 档在每次钱包写请求前强制刷新 `eth_gasPrice`，使用 `wallet-gas-price.ts` 已上浮 3% 的完整 Wei；原子批次在 `wallet_sendCalls` 前刷新一次并给批次内每个 call 使用同一值。刷新失败时不沿用旧快照，交由钱包补全费用；固定档不查询并保持用户原值。

七条 EVM 链的非原子批量流动性写入必须统一进入 `prepareEvmTransactionForSubmission()`：优先使用当前钱包 Provider 的 `eth_estimateGas`，5 秒超时或方法、网络、限流等基础设施故障时回退当前公共 RPC，确定性合约 revert 不换节点；最终 GasLimit 向上增加 20%。PGP Type-0 由 legacy 提交入口复用同一预估策略。带 calldata 的授权、添加、追加、移除、领取和销毁不得保留 `21000`；EIP-5792 的 approve + add 原子批次继续交由钱包整批模拟，不能对 allowance 尚未生效的 add call 单独预估。

新增或追加流动性的提交继续由 `liquidity-action-runtime.ts` 统一跟踪最终交易 receipt，并复用 `liquidity-page-helpers.ts` 的原生币、tick、百分比与授权代币符号规则；只有 receipt 成功才通过页面回调恢复当前查询上下文、切回管理页签并刷新池、仓位与余额，授权或广播阶段不能直接驱动页签状态。每笔授权 receipt 必须明确成功，且分步授权完成后的最终 Router/PositionManager 提交前必须重新读取当前 allowance；若额度已在其它页面被撤销、消耗或授权未实际生效，页面退回授权阶段，不得继续使用过期的“已授权”状态提交。流动性设置底部必须复用 Swap 的 `ApprovalManagementDialog` 入口、懒加载、钱包未连接禁用态、返回设置与交易记录回调；不得另建只扫描当前 DEX 的授权管理弹层。

流动性页签、V3 模式/区间和移除比例等关键选择必须使用静态主题 token 选中态；不得重新引入运行时现代混色函数。

## Solana 复用边界

- App 动态加载轻量 `SolanaShell`；需要 SDK 的模块统一通过 `domains/sdk-runtime.ts` 先安装 Buffer shim 再求值，SDK、RPC、muskcloud 与 GeckoTerminal 实现不得进入 App 或无连接 Solana core。
- `domains/address.ts`、`price-mints.ts`、`wrap-pair.ts` 是不依赖 SDK 的首屏纯函数入口；余额、Connection、价格请求、wrap/swap 和 `wallet-transaction.ts` 按真实交互路径动态加载。
- 核心页面、选币弹层和测试直接引用 `token-list.ts`、`custom-tokens.ts`、`token-selection.ts` 等具体领域模块；不要恢复仅做透传的 `domains/tokens.ts` barrel，也不得让轻量入口回流 `token-program.ts`。
- Solana 通过 adapter 复用 shared Swap view，不复用 EVM address/token/wallet/quote 类型。
- 常用代币为 SOL/WSOL/USDT/USDC；常用代币跳过外部风险检测。
- 自动滑点透传 Solana quote 的 dynamic slippage，不复用 Handler 测税逻辑。
- Solana token selection 持久化使用 `domains/token-selection.ts`，损坏或不存在的缓存回退 SOL/USDT。
- Solana Swap 只接受包含有效 `lastValidBlockHeight` 且服务端 `simulationError` 为空的响应；`domains/swap.ts` 在拉起钱包前必须用当前 Connection 模拟原始版本化交易，并保留至少 10 个 block 的签名窗口。原始发送统一启用 preflight、`confirmed` commitment 和有限重试，`wallet-transaction.ts` 的确认轮询同时检查有效区块高度；不得在客户端盲目提高 Compute Unit 或绕过确定性模拟错误。

## 排查与验证入口

| 场景 | 命令/入口 |
| --- | --- |
| RouteFi 指定 token 买卖路线 | `node scripts/verify-routefi-token-routes.mjs`；结果是时效性快照，不提交长期报告 |
| Handler 价格 | `pnpm run validate:handler-price` |
| Handler 测税/反向路线 | `pnpm run validate:handler-tax` |
| BSC 内盘聚合只读矩阵 | `pnpm run validate:bsc:internal-aggregator`；双 RPC 同区块检查 25 组买卖 Route/金额/边界与内盘 leg 首尾位置，脚本禁止钱包与链上写入 |
| Base Handler 价格与安全 | `pnpm run validate:handler:base` |
| Ethereum Handler 价格、安全与真实预充值门禁 | `pnpm run validate:handler:ethereum:funded` |
| 单元、i18n、构建与首屏边界 | `pnpm run check` |
| 包含浏览器 E2E 的发布门禁 | `pnpm run check:full` |
| 首屏测量 | `pnpm run build` + preview + `pnpm run measure:first-screen` |
| Bundle 模块与 gzip 报告 | `pnpm run report:bundle`；本地产物为 `.tmp/bundle-report-latest.json`，同时包含 App/EvmShell/SwapPage/SolanaShell 的传递静态依赖图 |
| EVM client/分包实验 | `pnpm run report:evm-runtime-experiments`；比较统一、自动、codec/client 分包下的 vendor 与关键业务闭包 |

## 维护规则

- `account-aware-output-simulation.ts` 以 chain/account scope 单飞，并只运行活跃请求结束时最新的 queued identity；标准链上 stale quote 刷新后，提交控制器还要在原 deadline 内等待新身份对应的账户 protection 等既有依赖再重试。readiness 与提交 runtime 必须复用 `swap-account-protection.ts` 的同一判定，避免取消钱包请求后修改接收金额时旧保护快照被放行。该等待只约束 Swap，不得拦截精准授权的 `resetApproval` / `approve` 钱包请求，内部失配码不得进入用户文案。
- allowance receipt 强制刷新不得消费与其碰撞的安静核对结果：不论安静读取开始于 stale 标记之前还是之后，都要在旧读取退出后补做一次链上读取，再以新 revision 收敛 CTA。
- 新共享入口只记录“能力、唯一入口、关键边界”，不要复制实现细节和阶段性验收过程。
- 文件移动或能力移除时同步修正本索引；需要真实钱包、真实 App、链上写入或真实样本的候选验收放入 `manual-verification/`，不要写在复用指南里。
- 新增依赖、SDK、大 ABI、图片或 manualChunks 变更后执行 build 和首屏边界检查。
- 核心路径优先直接 import 具体模块；新增或修改 barrel export 后必须用静态依赖图确认没有把 Banner、K 线、风险或 SDK 带回首屏。
- 新增交易入口优先接入 gas override、hash 归一、全局通知、历史记录和 post-tx refresh。
