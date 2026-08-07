# 旧设备前端兼容规范

更新时间：2026-08-07

本规范用于在开发阶段主动发现旧移动浏览器的视觉和交互退化，不再依赖用户逐项反馈。兼容策略以渐进增强、语义状态和自动化门禁为主，不使用 UA 判断，也不为单一机型复制业务组件。

## 支持基线

- Android Chrome / System WebView 80 及以上。
- iOS Safari / WKWebView 14 及以上。
- 当前稳定版 Chrome、Edge、Safari。
- JavaScript 构建目标仍以项目现有 ES2020/BigInt 能力为准；低于上述基线的浏览器只保证页面可安全失败，不承诺完整交易能力。

## 关键视觉与交互契约

- 图标优先复用现有 SVG、CSS mask 或组件；使用 `mask` / `mask-image` 时，必须在同一规则内同时声明 `-webkit-mask` / `-webkit-mask-image`。
- 关键选中态必须同时具备语义状态（如 `aria-pressed`、`aria-selected`、`aria-checked`）和不依赖 `color-mix()` 的静态颜色或主题令牌。`color-mix()` 只可作为非关键装饰的渐进增强。
- 关键布局不得依赖 `:has()`。弹层滚动锁、居中和占位切换使用显式 DOM 状态、组件生命周期或普通选择器。
- `dvh`、`svh`、`lvh` 声明前必须提供同属性的 `vh` 或固定尺寸回退；软键盘场景继续以 `visualViewport` 作为运行时约束。
- `overflow: clip` 前必须提供 `hidden` 等旧引擎回退；`backdrop-filter` 必须同时声明 `-webkit-backdrop-filter`。
- 混合色边框不得把 `color-mix()` 直接写入 `border`、`border-top` 等边框简写。必须先用 `var(--line)` 等静态主题令牌声明完整边框，再只通过 `border-color`、`border-top-color` 等颜色长属性渐进增强，避免部分移动 WebView 把未正确解析的颜色回退为 `currentColor`，出现黑色描边。
- Header Logo、Header 主题按钮和兑换币种切换按钮属于首屏关键控件，其背景、边框和阴影不得依赖 `color-mix()`。浅色、深色差异必须由静态主题令牌表达，避免部分移动 WebView 在阴影简写中把混合色错误解析为 `currentColor`，形成异常黑色、金色或青色光晕。
- 共享弹层统一由 `BaseDialog` 显式切换根节点状态类来锁定根节点和 body 滚动并管理焦点；业务弹层不得各自实现滚动锁。
- 可点击图标的命中区域与视觉图形分离：按钮负责固定尺寸和居中，图标本体使用绝对尺寸；不得依赖字体字形的基线来对齐关闭、设置、主题或公告图标。

## 自动化门禁

`pnpm run check:css-compat` 会扫描 `src` 下全部 CSS 和 TSX，当前阻止：

- mask/backdrop-filter 缺少 WebKit 配对；
- 动态视口单位和 `overflow: clip` 缺少前置回退；
- `border`、`border-top` 等边框简写直接包含 `color-mix()`；
- Header Logo、Header 主题按钮、兑换币种切换按钮直接使用 `color-mix()`；
- CSS 使用 `:has()`；
- 关键选中态依赖 `color-mix()`；
- 带 `active` / `selected` 状态的按钮缺少 ARIA 状态，或 switch 缺少 `aria-checked`。

该门禁已进入 `pnpm run build` 和 `pnpm run check`。新增控件或样式时必须先通过门禁，不能用忽略列表绕过真实问题。

## 视觉回归矩阵

关键设置弹层与 Header 公共入口由 `e2e/legacy-ui-compat.spec.ts` 覆盖：

| 视口 | 主要用途 |
| --- | --- |
| 360×740 | 旧 Android 小屏、浏览器工具栏占位 |
| 390×844 | 常见 iPhone / Android 竖屏 |
| 768×900 | 平板与窄桌面边界 |
| 1280×900 | 桌面基线 |

每个视口检查公告图标 mask、Header Logo、主题按钮、币种切换按钮尺寸、弹层边界、关闭图标中心、选中态语义和背景滚动锁；360×740 浅色主题保留像素截图基线，390×844 额外检查三个首屏控件的深色主题静态令牌。涉及 Header、弹层、主题、选中控件、底部面板或响应式断点的改动，至少执行：

```powershell
pnpm run check:css-compat
pnpm exec playwright test e2e/legacy-ui-compat.spec.ts
```

发布前仍执行 `pnpm run check:full`。真实旧机或云真机用于补充验证 WebView 厂商差异，但不能替代上述静态门禁和视口回归。

## 新增 UI 检查清单

1. 浅色、深色下，默认、选中、禁用、加载和错误状态是否都可辨认。
2. 360px 宽度下是否无横向溢出，弹层关闭按钮和 Header 图标是否仍居中。
3. 是否引入新的现代 CSS；若引入，是否有按声明顺序生效的静态回退；混合色边框是否使用静态边框加颜色长属性增强；首屏关键控件是否完全使用浅色/深色静态主题令牌。
4. 状态是否同时由 DOM/ARIA 表达，而不是只靠颜色或伪类。
5. 是否继续按需加载，未把弹层、图片或兼容代码回流到不相关生态首屏。
6. 更新或新增视觉基线后，是否人工核对差异确属预期。
