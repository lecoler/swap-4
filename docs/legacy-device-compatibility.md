# 旧设备前端兼容规范

更新时间：2026-08-10

本规范用于在开发阶段主动发现旧移动浏览器的视觉和交互退化，不再依赖用户逐项反馈。兼容策略以渐进增强、语义状态和自动化门禁为主，不使用 UA 判断，也不为单一机型复制业务组件。

## 支持基线

- Android Chrome / System WebView 80 及以上。
- iOS Safari / WKWebView 14 及以上。
- 当前稳定版 Chrome、Edge、Safari。
- JavaScript 业务模块的 Vite 开发源码转换、开发依赖预构建和生产构建目标统一保持 ES2020/BigInt；低于上述基线的浏览器只保证页面可安全失败，不承诺完整交易能力。Vite 开发服务器默认按 `esnext` 提供源码，旧 WebView 可能直接在 `??=` 等语法处解析失败，因此三个目标不得只配置生产构建。Vite 也不会替项目转换 `index.html` 中的经典内联脚本，模块入口之前的启动脚本必须保持 ES5 可解析语法，不能使用箭头函数、`const`/`let`、默认参数、可选链、模板字符串等现代语法。
- 启动能力检测失败时必须保留独立的升级提示、缺失能力与 12px 本机诊断信息。系统、浏览器/WebView、语言、时区、屏幕和原始 User-Agent 仅在页面本地展示，不上传；User-Agent 识别只能标注运行环境供反馈排查，不得参与支持判断或交易逻辑。
- `#app` 必须预置默认隐藏的静态启动失败页。经典启动脚本在不支持 ES Modules、入口脚本语法/网络加载失败或 12 秒内未完成首屏挂载时直接显示该页面；任何具体启动错误一经显示就必须取消超时计时器，不能稍后被 `Application entry timeout` 覆盖。`main.tsx` 只有在升级提示或业务 App 已安全呈现后才关闭启动监控。运行时能力检测不能替代这一解析阶段保护。App 动态导入与首次渲染必须分别捕获，并把原始异常名称和消息写入“启动失败原因”，不得再用 `Application module failed to load` 之类固定文案吞掉真实原因。
- Vite 动态依赖预加载失败时监听 `vite:preloadError` 并保留 `event.payload`。对旧 HTML 引用已删除 hash 文件、临时网络中断等资源型错误，同一标签页只自动刷新一次；成功启动后清除重试标记，第二次仍失败则停止自动刷新并显示原始错误，严禁形成刷新循环。语法错误和首次渲染异常不自动刷新。

## 关键视觉与交互契约

- 图标优先复用现有 SVG、CSS mask 或组件；使用 `mask` / `mask-image` 时，必须在同一规则内同时声明 `-webkit-mask` / `-webkit-mask-image`。
- 关键选中态必须同时具备语义状态（如 `aria-pressed`、`aria-selected`、`aria-checked`）和静态颜色或主题令牌。全站 CSS 禁止 `color-mix()`、`oklch()`、`lab()` 等高版本颜色函数；透明色统一使用传统逗号语法 `rgba(var(--*-rgb), alpha)`，主题间的混合色统一维护为浅色/深色静态令牌。
- 关键布局不得依赖 `:has()`、`:is()`、`:where()`、容器查询或级联层。弹层滚动锁、居中和占位切换使用显式 DOM 状态、组件生命周期或普通选择器。
- `dvh`、`svh`、`lvh` 声明前必须提供同属性的 `vh` 或固定尺寸回退；共享 `BaseDialog` 统一同步 `visualViewport` 的宽、高及横纵偏移，移动端遮罩和面板以可视视口及百分比宽度定位，业务弹层不得继续使用 `100vw` 自行猜测内嵌浏览器可视区域。
- `overflow: clip` 前必须提供 `hidden` 等旧引擎回退；根横向裁切只由 `html` 承担，不能同时给 `body` / `#app` 创建非视口滚动容器，以免旧内核中的 sticky Header 失效。`backdrop-filter` 必须同时声明 `-webkit-backdrop-filter`。
- flex 容器使用 `gap` 时必须同步声明 `--legacy-flex-row-gap` / `--legacy-flex-column-gap`，并登记到 `src/styles/flex-gap-fallback.css`。启动时以布局能力检测添加 `.no-flex-gap` 并按需加载该样式，为 Chrome/WebView 80 和 Safari 14 使用子项外边距回退；不得用 UA 字符串判断，也不得把 fallback 并回首屏 CSS。开发服务器以源码 URL 加 `?direct` 返回原始 `text/css`，生产构建必须按内容 SHA-256 输出 `assets/flex-gap-fallback-<hash>.css` 并替换启动页占位符，禁止恢复无 hash 的 `public` 文件，以免发布后命中旧缓存。伪元素不是 fallback 的实际子项，标题竖线等装饰与正文之间必须使用明确的物理 margin，并把该局部 flex gap 归零，避免新旧内核出现零间距或双重间距。
- 不使用 `aspect-ratio`、`inset` 简写、inline/block 逻辑方向属性、`overflow-wrap: anywhere`、独立 `translate` / `scale` / `rotate` 等超出基线的语法。分别改用固定/响应式尺寸、`top/right/bottom/left`、物理方向长属性、`overflow-wrap: break-word` + `word-break: break-word` 和传统 `transform`。
- `appearance` 必须与 `-webkit-appearance` 同规则配对。按钮先以 `:focus` 提供基础描边，再用 `:not(:focus-visible)` 在支持的新浏览器收窄；启动脚本用 `.pointer-input` 区分触摸/鼠标与键盘输入，触摸后的程序化焦点恢复不得出现不跟随圆角的矩形 outline，任意键盘输入必须先恢复旧内核基础焦点描边。共享 `.dialog-panel` 只是程序化焦点锚点，必须统一清除 UA outline；弹层内按钮、链接、输入框等真实交互控件仍保留键盘焦点提示。
- `:focus-visible` 只能独立成规则，不能与 hover、active 或 ARIA 状态放在同一个逗号选择器列表；否则不支持该伪类的旧内核会丢弃整条规则。`user-select` 必须同步提供 `-webkit-user-select`。
- Header Logo、Header 主题按钮和兑换币种切换按钮属于首屏关键控件，其背景、边框和阴影必须由静态主题令牌表达，避免部分移动 WebView 把未识别颜色解析为 `currentColor`，形成异常黑色、金色或青色光晕。
- 共享弹层统一由 `BaseDialog` 显式切换根节点状态类来锁定根节点和 body 滚动、管理焦点及同步 `visualViewport`；移动端普通弹层使用完整的底部进入动画并贴合可视视口底边，公告通过显式 centered placement 保持屏幕中央，业务弹层不得各自实现定位或滚动锁。
- 所有共享弹层的 `.dialog-body` 在现代布局下必须显式使用 `flex: 1 1 auto`、`min-height: 0`、按 `visualViewport` 计算的最大高度、`overflow-y: auto`、`touch-action: pan-y` 与旧 WebKit 惯性滚动。Chrome/WebView 80–83 不支持 flex gap，命中 `.no-flex-gap` 时直接给 body 使用 `flex: 0 1 auto`、`height: auto` 和同一可视视口最大高度：短弹层按内容自然收起，网络、代币、风险等长列表只在 body 内滑动，页面、遮罩、标题和关闭按钮保持固定。禁止给 panel 强制固定高度或给 body 设置零高度，这两种写法会在旧 flex 内核产生底部空白占位。
- 可点击图标的命中区域与视觉图形分离：按钮负责固定尺寸和居中，图标本体使用绝对尺寸；不得依赖字体字形的基线来对齐关闭、设置、主题或公告图标。
- 金额框标签旁的报价加载环和钱包 Logo 外侧的添加代币 busy 环必须直接绘制在固定宽高、`border-box` 的真实元素上，并由该元素自身执行传统 `transform` 动画；不得依赖空伪元素的绝对拉伸尺寸。部分 Chrome/System WebView 80–83 会把后者退化成单个边框色点，无法表达加载状态。
- 项目自有图片及远端 Banner/token icon 只允许基线内可解码的 PNG、JPEG、WebP（token icon 可兼容既有 SVG）；不得发布 AVIF。Chrome/WebView 80 和 Safari 14 对 AVIF 支持不足，静态资源门禁与远端数据 schema 必须同时拒绝该格式。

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
| 768×900 | 平板与窄桌面边界 |
| 1280×900 | 桌面基线 |

每个视口检查公告图标 mask、Header Logo、主题按钮、币种切换按钮尺寸、弹层边界、移动端底部贴合、关闭图标中心、选中态语义和背景滚动锁；390×844 额外检查公告中央定位、标题竖线固定间距、遮罩覆盖、币种按钮与设置开关的圆角触摸焦点，并在慢报价用例核对标签加载环由真实 14×14px `border-box` 元素绘制；360×568 短视口检查网络/代币长列表由弹层 body 独立滚动、页面滚动后的 sticky Header，并模拟榜单 portal chunk 失败时从整卡物理坐标点击仍能显示详情；flex-gap 探测失败场景还会验证开发环境按源码 URL 加载 fallback、panel 不被强制拉高、body 后无额外空白、长内容可滚动和标题固定。360×740 浅色主题保留像素截图基线，390×844 同时检查三个首屏控件的深色主题静态令牌。涉及 Header、弹层、主题、选中控件、底部面板或响应式断点的改动，至少执行：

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
