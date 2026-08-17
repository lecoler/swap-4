# 旧设备前端兼容规范

更新时间：2026-08-17

本规范用于在开发阶段主动发现旧移动浏览器的视觉和交互退化，不再依赖用户逐项反馈。兼容策略以渐进增强、语义状态和自动化门禁为主，不使用 UA 判断，也不为单一机型复制业务组件。

## 支持基线

- Android Chrome / System WebView 80 及以上。
- iOS Safari / WKWebView 14 及以上。
- 当前稳定版 Chrome、Edge、Safari。
- JavaScript 业务模块的 Vite 开发源码转换、开发依赖预构建和生产构建目标统一保持 ES2020/BigInt；低于上述基线的浏览器只保证页面可安全失败，不承诺完整交易能力。Vite 开发服务器默认按 `esnext` 提供源码，旧 WebView 可能直接在 `??=` 等语法处解析失败，因此三个目标不得只配置生产构建。Vite 也不会替项目转换 `index.html` 中的经典内联脚本，模块入口之前的启动脚本必须保持 ES5 可解析语法，不能使用箭头函数、`const`/`let`、默认参数、可选链、模板字符串等现代语法。
- 启动能力检测失败时必须保留独立的升级提示、缺失能力与 12px 本机诊断信息。系统、浏览器/WebView、语言、时区、屏幕和原始 User-Agent 仅在页面本地展示，不上传；User-Agent 识别只能标注运行环境供反馈排查，不得参与支持判断或交易逻辑。
- `#app` 必须预置默认隐藏的静态启动诊断页。经典启动脚本在不支持 ES Modules、入口脚本语法/网络加载失败时显示失败状态；启动超过 60 秒但尚无明确错误时只能显示可恢复的“仍在加载”状态，列出仍未完成的入口脚本、样式或模块预加载文件，提示切换 Wi-Fi/移动网络后刷新或继续等待，并继续加载直至自动进入应用。慢加载提示不得设置失败标记；任何具体启动错误一经显示就必须取消慢加载计时器并覆盖提示。`main.tsx` 只有在升级提示或业务 App 已安全呈现后才关闭启动监控。运行时能力检测不能替代这一解析阶段保护。App 动态导入与首次渲染必须分别捕获，并把原始异常名称和消息写入“启动失败原因”，不得再用 `Application module failed to load` 之类固定文案吞掉真实原因。
- Vite 动态依赖预加载失败时监听 `vite:preloadError` 并保留 `event.payload`。对旧 HTML 引用已删除 hash 文件、临时网络中断等资源型错误，同一标签页只自动刷新一次；成功启动后清除重试标记，第二次仍失败则停止自动刷新并显示原始错误，严禁形成刷新循环。语法错误和首次渲染异常不自动刷新。

## 关键视觉与交互契约

- 图标优先复用现有 SVG、CSS mask 或组件；使用 `mask` / `mask-image` 时，必须在同一规则内同时声明 `-webkit-mask` / `-webkit-mask-image`。
- 关键选中态必须同时具备语义状态（如 `aria-pressed`、`aria-selected`、`aria-checked`）和静态颜色或主题令牌。全站 CSS 禁止 `color-mix()`、`oklch()`、`lab()` 等高版本颜色函数；透明色统一使用传统逗号语法 `rgba(var(--*-rgb), alpha)`，主题间的混合色统一维护为浅色/深色静态令牌。
- 关键布局不得依赖 `:has()`、`:is()`、`:where()`、容器查询或级联层。弹层滚动锁、居中和占位切换使用显式 DOM 状态、组件生命周期或普通选择器。
- `dvh`、`svh`、`lvh` 声明前必须提供同属性的 `vh` 或固定尺寸回退；共享 `BaseDialog` 统一在首帧绘制前同步 `visualViewport` 的宽、高及横纵偏移，后续 resize/scroll 只在每个动画帧合并一次并跳过未变化的样式值。移动端遮罩和面板以可视视口及百分比宽度定位，业务弹层不得继续使用 `100vw` 自行猜测内嵌浏览器可视区域。
- `overflow: clip` 前必须提供 `hidden` 等旧引擎回退；根横向裁切只由 `html` 承担，不能同时给 `body` / `#app` 创建非视口滚动容器，以免旧内核中的 sticky Header 失效。`backdrop-filter` 必须同时声明 `-webkit-backdrop-filter`。
- flex 容器使用 `gap` 时必须同步声明 `--legacy-flex-row-gap` / `--legacy-flex-column-gap`，并登记到 `src/styles/flex-gap-fallback.css`。启动时以布局能力检测添加 `.no-flex-gap` 并按需加载该样式，为 Chrome/WebView 80 和 Safari 14 使用子项外边距回退；不得用 UA 字符串判断，也不得把 fallback 并回首屏 CSS。开发服务器以源码 URL 加 `?direct` 返回原始 `text/css`，生产构建必须按内容 SHA-256 输出 `assets/flex-gap-fallback-<hash>.css` 并替换启动页占位符，禁止恢复无 hash 的 `public` 文件，以免发布后命中旧缓存。伪元素不是 fallback 的实际子项，标题竖线等装饰与正文之间必须使用明确的物理 margin，并把该局部 flex gap 归零，避免新旧内核出现零间距或双重间距。
- 不使用 `aspect-ratio`、`inset` 简写、inline/block 逻辑方向属性、`overflow-wrap: anywhere`、独立 `translate` / `scale` / `rotate` 等超出基线的语法。分别改用固定/响应式尺寸、`top/right/bottom/left`、物理方向长属性、`overflow-wrap: break-word` + `word-break: break-word` 和传统 `transform`。
- `appearance` 必须与 `-webkit-appearance` 同规则配对。按钮先以 `:focus` 提供基础描边，再用 `:not(:focus-visible)` 在支持的新浏览器收窄；启动脚本用 `.pointer-input` 区分触摸/鼠标与键盘输入，触摸后的程序化焦点恢复不得出现不跟随圆角的矩形 outline，任意键盘输入必须先恢复旧内核基础焦点描边。共享 `.dialog-panel` 只是程序化焦点锚点，必须统一清除 UA outline；弹层内按钮、链接、输入框等真实交互控件仍保留键盘焦点提示。
- `:focus-visible` 只能独立成规则，不能与 hover、active 或 ARIA 状态放在同一个逗号选择器列表；否则不支持该伪类的旧内核会丢弃整条规则。`user-select` 必须同步提供 `-webkit-user-select`。
- Header Logo、Header 主题按钮和兑换币种切换按钮属于首屏关键控件，其背景、边框和阴影必须由静态主题令牌表达，避免部分移动 WebView 把未识别颜色解析为 `currentColor`，形成异常黑色、金色或青色光晕。
- 共享弹层统一由 `BaseDialog` 以多实例引用计数切换根节点状态类，锁定根节点和 body 滚动、使用 `preventScroll` 管理焦点并同步 `visualViewport`。移动端 bottom 弹层由外层 `.dialog-motion-frame` 以 200ms linear 的 height 动画从 0 展开到声明的固定目标高度，内部 panel 从首帧起保持相同 `height/max-height` 并由 frame 裁切；所有业务弹层共用这一条路径，选币不再是例外，也不再使用 transform、负 margin 或两帧准备状态。公告通过显式 centered placement 使用固定中央高度和透明度渐入。Base 布局只能使用传统 flex，不引入 CSS Grid，业务弹层不得各自实现定位、动画或滚动锁。
- 所有共享移动弹层都必须显式声明稳定目标：变量长列表可使用 `compact`、`standard` 或 `tall` 高度档位，分别为 `min(420px, H - 8px)`、`min(600px, 75% H, H - 8px)`、`min(85% H, H - 8px)`；固定内容应使用按业务结构设计的像素高度，数据项可按数量做简单算术并由调用方先封顶；center 固定为 `min(560px, 60% H, H - 8px)`。除榜单详情通过 shared 派生层在入场结束后读取一次 body overflow 外，禁止通过 `scrollHeight`、`offsetHeight`、`getBoundingClientRect()` 或 `ResizeObserver` 读取真实内容高度；该例外的最大高度必须同时受业务上限和 `H - 8px` 限制，拖动期间不得再次读布局。panel 使用传统纵向 flex，header/footer 固定，`.dialog-body` 使用 `flex: 1 1 auto`、`min-height: 0`、`overflow-y: auto`、`touch-action: pan-y` 与旧 WebKit 惯性滚动；固定短内容按其结构收紧目标，长列表只在 body 内滑动。`.no-flex-gap` 仅负责 gap 的 margin fallback，不再覆盖 dialog 高度或 flex。
- 可点击图标的命中区域与视觉图形分离：按钮负责固定尺寸和居中，图标本体使用绝对尺寸；不得依赖字体字形的基线来对齐关闭、设置、主题或公告图标。
- 金额框标签旁的报价加载环和钱包 Logo 外侧的添加代币 busy 环必须直接绘制在固定宽高、`border-box` 的真实元素上，并由该元素自身执行传统 `transform` 动画；不得依赖空伪元素的绝对拉伸尺寸。部分 Chrome/System WebView 80–83 会把后者退化成单个边框色点，无法表达加载状态。
- 项目自有图片及远端 Banner/token icon 只允许基线内可解码的 PNG、JPEG、WebP（token icon 可兼容既有 SVG）；不得发布 AVIF。Chrome/WebView 80 和 Safari 14 对 AVIF 支持不足，静态资源门禁与远端数据 schema 必须同时拒绝该格式。

## 已验证故障模式与处理经验

下表来自真实旧 Android WebView 反馈和本项目已完成的回归修复。这里记录的是可复用的根因和长期约束，不是针对某一台手机的临时补丁。

| 现场表现 | 已确认根因 | 长期处理方式 |
| --- | --- | --- |
| 页面完全白屏，控制台出现 `SyntaxError: Unexpected token '='` | 开发服务器仍按 `esnext` 输出 `??=` 等语法；入口模块尚未执行，运行时错误边界无法接管 | 开发源码、依赖预构建和生产构建统一为 ES2020；模块前的经典启动脚本保持 ES5，并由静态诊断页接管解析/资源失败与慢加载提示 |
| 网络较慢时 12 秒就显示启动失败，或真实模块错误又被超时文案覆盖 | 固定时限被当成失败，且具体错误与计时器使用了两个没有互斥的路径 | 阈值统一为 60 秒；到时只显示仍在加载的资源路径并继续等待，成功后自动进入应用；明确失败会取消计时器并保留最具体的错误 |
| 发布后偶发 `Application module failed to load` 或 hash 分块 404 | 旧 HTML/CDN 缓存继续引用已删除的内容 hash 文件，固定文案又吞掉了底层异常 | 监听 `vite:preloadError`，仅对资源型错误在同一标签页自动刷新一次；第二次失败停止重试并展示 `event.payload` 原因 |
| 普通 bottom sheet 整体偏移、没有从底部完整进入，公告又无法居中 | 内嵌浏览器工具栏改变了可视视口，`100vw`、固定 `vh`、fixed stretch 和普通布局视口不再等于用户看到的区域 | 所有弹层复用 `BaseDialog`；同步 `visualViewport` 的尺寸和偏移，普通弹层贴底、公告显式使用 centered placement |
| 代币、网络、风险等长弹层超出屏幕且无法滑动 | panel 和 body 的 flex 收缩链不完整，或滚动落到了被锁定的页面上 | panel 使用受 `H - 8px` 限制的固定档位高度；标题/footer 不收缩，`.dialog-body` 使用 `flex: 1 1 auto`、`min-height: 0`、纵向滚动、`touch-action: pan-y` 和 WebKit 惯性滚动 |
| 固定高度弹层的短内容后留有大块空间 | 固定内容仍误用了面向变量长列表的通用档位，body 会占用 header/footer 之外的剩余空间 | 普通弹层按固定区块或数据项数量声明像素目标并设置上限；不得恢复通用 DOM 测高或 `.no-flex-gap` 特例，榜单详情仅使用下述入场后单次测量例外 |
| 选中按钮、开关和代币按钮出现不跟随圆角的矩形框 | 旧内核不支持 `:focus-visible`，逗号选择器整条失效；触摸后的程序化焦点又触发 UA outline | 保留基础 `:focus` 键盘回退，把 `:focus-visible` 独立成规则；用 `.pointer-input` 只抑制触摸/鼠标焦点框，真实键盘焦点仍可见；panel 焦点锚点统一清除 UA outline |
| 公告标题竖线紧贴文字，flex gap 回退看似已经登记却不生效 | 竖线是伪元素，不是 fallback 的实际 flex 子项，子项 margin 规则无法命中 | 伪元素装饰与文字使用明确的物理 margin，该局部 gap 归零，避免现代 gap 与旧回退叠加 |
| 页面滚动后 Header 不再吸顶 | `body` 或 `#app` 的横向 overflow 创建了新的非视口滚动容器，旧 WebView 的 sticky 参照系随之改变 | 横向裁切只放在 `html`；不得为了消除横向溢出同时修改 `body` / `#app` 的 overflow |
| 品牌 M Loading 靠左或靠上，没有在可见屏幕中央 | loader 位于带 `filter` 的祖先中，或依赖旧内核不稳定的 fixed stretch + flex 居中 | 加载覆盖层作为 pending shell 同级 fixed 层，使用 `left/top: 50%` 与传统 `transform: translate(-50%, -50%)`；空白加载统一复用 `BrandLoader` |
| 报价加载环退化成一个彩色小点 | 空伪元素的绝对拉伸尺寸和边框盒在旧内核中计算不一致 | spinner 使用固定宽高的真实 `border-box` 元素，并让该元素自身执行传统 `transform` 旋转 |
| 移动端点击节目单卡片没有反应 | 空命中按钮依赖 `inset`/对边拉伸和 `auto` 尺寸；portal 异步分块失败后没有就地降级 | 命中层显式 `top/left: 0`、`width/height: 100%`、WebKit appearance 和 `touch-action: manipulation`；详情立即就地渲染，chunk 失败时整次打开都保留可用弹层 |
| 弹层点击后先闪退一次再完整显示，滑动或软键盘变化时掉帧 | `visualViewport` 在首帧绘制后才写入尺寸，resize/scroll 每次事件都同步触发布局；榜单详情又在 portal chunk 到达时从页面内迁移到 `body`，导致 `BaseDialog` 卸载重建并重新播放动画 | `BaseDialog` 在 layout effect 中完成首帧视口和滚动锁同步，后续事件以 `requestAnimationFrame` 合并并只写变化值；榜单详情一次打开期间固定渲染目标，renderer 到达后只供下一次打开直接使用，禁止动效中途迁移 |
| 榜单刚开启后的首次详情弹层被底部导航盖住 | portal renderer 尚未到达时，兼容弹层嵌套在带 `position/z-index` 的 `.token-ranking-panel` 层叠上下文；子节点的 `z-index: 100` 无法越过根层级 `z-index: 35` 的移动导航 | 详情继续复用 `BaseDialog`，但首次就地降级作为榜单 panel 的同级节点渲染；仍立即展示、整次打开不迁移，下一次可直接 portal 到 `body` |
| 榜单详情在移动端左右各留 16px，没有铺满可视宽度 | 榜单异步 CSS 为详情 panel 重复声明 `max-width: calc(100vw - 32px)`，后加载时覆盖了 `BaseDialog` 的移动全宽规则，且 `100vw` 不等于部分内嵌浏览器的可视视口 | 删除业务 panel 的宽度限制；桌面继承 `BaseDialog` 的 520px 上限，移动则继承其 `visualViewport` 宽度和 `width/max-width: 100%`，首次就地与后续 portal 路径保持一致 |
| 榜单详情信息很少时信息卡被纵向拉长，或在移动端被压缩到不可见；长说明在固定初始高度内需要立即滚动 | 详情 body 使用 Grid 时默认 track stretch 会消耗剩余空间；只移除 Grid 而不给固定滚动 body 内的信息卡建立行数下限，又可能让旧布局引擎错误收缩内容；仅靠行数初始高度无法覆盖说明文字换行差异 | 详情 body 使用普通 block 流，信息行改用传统 flex；信息卡按 `2px + 信息行数 × 48px` 声明最小高度，panel 初始按 `230px + 信息行数 × 48px` 并以 600px 封顶。入场结束后 shared 派生层只测一次 overflow，把 `min(完整高度, 600px, H - 8px)` 作为展开上限但不自动改高；用户从 body 顶部向上拖动才按帧拉开，到达上限后继续滚动内容 |
| 打开选币时先空白，选择与管理互切时面板飞动、搜索框越出顶部或页面突然解锁 | 选择器和管理器各自等待 lazy chunk 后才挂载独立 `BaseDialog`，交接会销毁/新建面板；生产异步 CSS 又可能二次改写几何。Android 11 / TokenPocket 2.24.0 的 WebView 83 还会错误合成执行 panel transform 的复杂子层，旧 margin 补丁则形成另一条时序路径 | Swap 入口同步挂载 `TokenDialogShell` 并复用同一 Base panel/body；宽度和 padding 提前到基础 CSS，选择/管理使用原子模式状态并归零 body。选币与所有 tall 弹层一样只由 Base 的固定高度 frame 裁切入场，panel 不执行 transform/margin，也没有两帧状态；共享锁按 owner 计数，仅最后一个弹层关闭时释放 |
| Header 钱包地址显示为 `....x...`，而不是预期的 `...xxxx` | 依赖 CSS ellipsis 在极窄容器中裁剪完整地址，结果受字体、宽度和旧布局引擎影响 | 移动端标签在数据层确定性生成 `...${address.slice(-4)}`；CSS 只负责容器，不负责业务字符串截断 |
| 首屏按钮出现异常黑色、金色或青色光晕 | 旧内核无法解析现代颜色函数或部分声明，回退为 `currentColor` | 关键首屏控件只使用浅色/深色静态主题令牌和传统 `rgba()`；不在关键状态上依赖现代颜色计算 |
| 旧设备仍加载到更新前的 flex-gap 修复 | fallback 曾以固定公共文件名发布，浏览器或 CDN 长缓存继续命中旧内容 | fallback 只保留源码文件，生产构建按内容 SHA-256 输出 `flex-gap-fallback-<hash>.css` 并替换 HTML 占位符；禁止恢复无 hash 的 `public` 副本 |
| “余额为 0 但交易按钮仍可点击”等状态异常只在旧机截图中首先被发现 | 实际根因是业务状态把数值 `0` 当成空值，并非 CSS 或 WebView 差异 | 先在现代浏览器用相同数据重放；若同样出现，应修复状态模型和提交前门禁并补单元/E2E 测试，禁止用 UA 分支或旧设备 CSS 掩盖业务错误 |

这些问题有三个共同结论：

1. 旧设备问题优先修复共享原语和能力边界，而不是在公告、设置、代币选择等业务组件中分别打补丁。
2. 兼容回退必须由能力检测、静态门禁和回归测试共同保护；UA 只能出现在诊断信息中。
3. 截图来自旧设备不代表根因一定属于兼容层；启动解析、布局、交互命中和业务状态必须分开判断。

## 共享实现落点

后续开发应先复用以下入口，避免重新实现已经验证过的兼容逻辑：

- 启动语法、静态诊断、单次资源刷新和 flex-gap 能力检测：`index.html`、`vite.config.ts`、`scripts/lib/startup-compat.mjs`。
- 弹层定位、首帧可视视口同步、事件合帧、多实例滚动锁、焦点恢复和长内容滚动：`src/shared/components/BaseDialog.tsx` 与共享 dialog 样式。
- Swap 选币/管理的同步占位、单容器生命周期、`tall` 档位声明、模式切换与滚动归零：`src/shared/components/swap/TokenDialogShell.tsx`；它内部直接渲染现有 `BaseDialog`，不维护动画，也不是新的弹层基础，生态选择器和管理器只以 `embedded` 内容挂入该容器，不能再嵌套第二个 `BaseDialog`。
- 旧 flex gap 回退源码：`src/styles/flex-gap-fallback.css`；业务 CSS 声明兼容变量，构建脚本负责生成内容 hash 产物。
- 空白页面与整块区域加载：`src/shared/components/BrandLoader.tsx`；紧凑字段继续使用已有 `LoadingInline` 或真实 spinner。
- Header 移动端钱包文本和共享首屏控件：`src/ecosystems/evm/layout/AppHeader.tsx`、`src/shared/components/AppHeaderView.tsx`。
- 节目单点击命中与 portal 失败降级：`src/shared/token-ranking/TokenRankingCard.tsx`、`src/shared/token-ranking/TokenRankingDetailDialog.tsx`。
- 静态兼容门禁与专项回归：`scripts/assert-css-compat.mjs`、`e2e/legacy-ui-compat.spec.ts`、`e2e/unsupported-browser.spec.ts`。
- 金额、余额、CTA、授权和提交安全状态属于交易模型；即使问题由旧设备反馈，也应在对应 model/controller 中修复，不能写进 CSS 兼容层。

## 标准排查与交付流程

1. 先保存首个控制台错误、静态诊断页信息、主题、实际 CSS 视口和复现动作；不要只记录后续超时文案，也不要根据 UA 直接下结论。
2. 按“入口是否解析 → App 是否挂载 → 可视视口/滚动容器 → CSS 声明是否被整条丢弃 → 点击命中/portal → 业务状态模型”的顺序分类。
3. 在当前 Chrome 和 360×568、360×740、390×844、430×932 视口重放；弹层至少有一组使用正常动效，不能全部用 reduced motion 掩盖首帧问题；flex 间距问题还要强制进入 `.no-flex-gap`，动态分块问题要分别模拟延迟成功和加载失败。选币流程还必须延迟 TokenSelector/Manage chunk：确认 frame 在动画起点高度为 0、终点等于 `tall` 固定目标，panel 从首帧起就是最终高度且 transform 为 `none`；`.no-flex-gap` 与现代路径必须使用相同几何和动画。两条路径都要确认从屏幕底边进入、搜索框可见、panel 节点身份和根滚动锁在互切期间连续；涉及旧 WebView 时必须用真机录屏逐帧复核。榜单首开要在 portal 延迟时确认详情不处于 ranking panel 层叠上下文且底部导航没有成为命中顶层，并确认首次就地和下次 portal 打开都与可视视口等宽。
4. 优先修改上述共享入口；只有确认行为属于单一业务组件时才做局部调整，并保持桌面端和现代浏览器路径不变。
5. CSS 按“旧声明在前、渐进增强在后”的顺序编写；避免让旧内核不认识的伪类与基础规则共享逗号选择器。
6. 至少补一层直接根因测试和一层用户可见回归。业务状态问题还必须覆盖提交前门禁，不能只断言按钮文字。
7. 必须验证生产构建；开发服务器通过不代表 hash 分块、经典脚本和 fallback 产物正确，生产构建通过也不代表局域网开发源码能被旧 WebView 解析。
8. 最后使用真实旧机或云真机复核厂商 WebView 差异；真实设备用于发现能力差异，不用于替代可重复的自动化测试。

常用验证命令：

```powershell
pnpm run check:css-compat
pnpm run build
pnpm exec playwright test e2e/legacy-ui-compat.spec.ts e2e/unsupported-browser.spec.ts
pnpm run check:full
```

## 自动化门禁

`pnpm run check:css-compat` 会扫描 `src` 下全部 CSS/TSX、公共 flex fallback，并核对 `index.html` 的能力检测入口，当前阻止：

- mask、backdrop-filter、appearance 缺少 WebKit 配对；
- 动态视口单位和 `overflow: clip` 缺少前置回退；
- 任意 CSS 使用高版本颜色/数学函数、现代长度单位、现代 at-rule、现代选择器、逻辑方向/比例/独立变换/滚动条等禁用属性或 `overflow-wrap: anywhere`；
- flex `gap` 缺少静态间距变量，或对应选择器未按 row/column/wrap 正确登记到全站旧内核 fallback；
- `button:focus` 被直接清除且没有基础焦点回退；
- `index.html` 缺少触摸/鼠标与键盘输入方式切换，导致旧内核触摸焦点显示矩形 outline；
- `index.html` 经典启动脚本使用旧 WebView 无法解析的现代 JavaScript，或缺失静态白屏降级、启动桥接、模块加载失败和超时保护；
- Vite 开发源码、开发依赖预构建或生产模块构建目标偏离项目固定的 ES2020/BigInt 基线；
- `:focus-visible` 与旧内核可识别的 hover/状态选择器混写，或 `user-select` 缺少 WebKit 配对；
- 带 `active` / `selected` 状态的按钮缺少 ARIA 状态，或 switch 缺少 `aria-checked`。

该门禁已进入 `pnpm run build` 和 `pnpm run check`。构建完成后 `pnpm run check:flex-gap-build` 还会核对 fallback 文件名 hash、产物字节、HTML 引用和无 hash 旧文件是否缺席；`pnpm run check:static-assets` 会拒绝 AVIF 文件及运行时代码中的 AVIF 引用。新增控件或样式时必须先通过门禁，不能用忽略列表绕过真实问题。

## 视觉回归矩阵

关键设置弹层与 Header 公共入口由 `e2e/legacy-ui-compat.spec.ts` 覆盖：

| 视口 | 主要用途 |
| --- | --- |
| 360×568 | 极短移动视口、网络选择长列表滚动 |
| 360×740 | 旧 Android 小屏、浏览器工具栏占位 |
| 390×844 | 常见 iPhone / Android 竖屏 |
| 430×932 | 用户反馈尺寸、选币 lazy 首帧与选择/管理单容器连续性 |
| 768×900 | 平板与窄桌面边界 |
| 1280×900 | 桌面基线 |

每个视口检查公告图标 mask、Header Logo、主题按钮、币种切换按钮尺寸、弹层边界、移动端底部贴合、关闭图标中心、选中态语义和背景滚动锁；390×844 额外以正常动效检查共享弹层在首次 DOM 可见时已经写入全部可视视口变量与固定目标高度，并在延迟 portal 成功时核对同一次打开的节点身份、可见性和渲染父级保持不变，下一次打开才直接进入 `body`。430×932 会分别阻塞 TokenSelector 与 Manage chunk，确认壳层立即可见、首帧已有最终 padding；frame 从 0 展开到 792px，panel 始终为 792px 且 transform 为 `none`，选择/管理/返回复用同一 panel，body 滚动归零且 `dialog-open` 不丢失。390×844 还检查公告中央定位、标题竖线固定间距、遮罩覆盖、币种按钮与设置开关的圆角触摸焦点；360×568 短视口检查网络/代币长列表由弹层 body 独立滚动、页面滚动后的 sticky Header，并模拟榜单 portal chunk 失败时从整卡物理坐标点击仍能显示详情；flex-gap 探测失败场景验证 hashed fallback 仍加载、panel 保持 482px tall 档位、body 长内容可滚动和标题固定。360×740 浅色主题保留像素截图基线，390×844 同时检查三个首屏控件的深色主题静态令牌。涉及 Header、弹层、主题、选中控件、底部面板或响应式断点的改动，至少执行：

```powershell
pnpm run check:css-compat
pnpm exec playwright test e2e/legacy-ui-compat.spec.ts
```

发布前仍执行 `pnpm run check:full`。真实旧机或云真机用于补充验证 WebView 厂商差异，但不能替代上述静态门禁和视口回归。

`e2e/unsupported-browser.spec.ts` 另会把生产入口或 App 动态分块替换为可稳定触发 `Unexpected token '='` 的无效模块，确认错误名称和消息会进入静态诊断页，且经过启动超时窗口后仍保持原始原因；同时模拟首个 App hash 分块返回 404，确认页面只自动刷新一次、随后恢复并清除重试标记，而不是留下空白 `#app` 或形成刷新循环。

## 新增 UI 检查清单

1. 浅色、深色下，默认、选中、禁用、加载和错误状态是否都可辨认。
2. 360px 宽度下是否无横向溢出，弹层关闭按钮和 Header 图标是否仍居中。
3. 短视口中的长弹层内容是否只在 `.dialog-body` 内滑动，首尾操作项是否均能到达，标题栏是否保持固定。
4. 是否引入新的现代 CSS；动态视口、裁切和滤镜等允许的渐进增强是否有按声明顺序生效的静态回退；颜色、尺寸、方向、换行和 flex 间距是否完全遵循静态令牌及旧语法门禁。
5. 状态是否同时由 DOM/ARIA 表达，而不是只靠颜色或伪类。
6. 是否继续按需加载，未把弹层、图片或兼容代码回流到不相关生态首屏。
7. 更新或新增视觉基线后，是否人工核对差异确属预期。
8. 钱包地址、金额状态等确定性业务信息是否由数据模型生成，而不是依赖 CSS 裁剪或视觉状态推断。
9. 问题是否已在现代浏览器使用同一数据重放，确认它确实属于旧内核兼容而不是全设备业务逻辑缺陷。
