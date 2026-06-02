# MomoSwap UI Polish Muskswap-Inspired Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 参考已授权的 muskswap UI 交互模式，对 MomoSwap 的 swap 界面、选择代币、选择网络、连接钱包弹层做一次轻量但高质感的视觉与动效升级。

**Architecture:** 保持当前 Vite + Preact + TypeScript + 单 CSS 文件的轻量静态构建策略，不引入 muskswap 的大型 UI kit、styled-components、wagmi UI 钱包套件。抽取 muskswap 的交互模式和视觉层级，落到 MomoSwap 现有组件体系里，重点强化输入卡片、弹层、列表、按钮、底部抽屉、hover/focus/enter/exit 动效。

**Tech Stack:** Vite, Preact, TypeScript, CSS variables, CSS transitions/keyframes, existing local assets, existing i18n with `zh-CN` / `zh-TW` / `en-US`, Vitest, Playwright.

---

## Design Direction

这次不做“照搬 muskswap”，而是做 MomoSwap 自己的版本：

- **视觉关键词：** 轻量、交易工具感、暗色优先、绿色主色 + 金色小面积强调、卡片深浅分层、按钮有明确点击反馈。
- **体验关键词：** 输入不跳动、弹层打开顺滑、列表扫描快、钱包选择更像 App 内置钱包面板、网络选择更直观。
- **性能边界：** 不新增远程字体，不新增大 UI 框架，不新增首屏大型动画库，所有动效用 CSS 完成。
- **移动端边界：** token/network/wallet 弹层继续使用底部抽屉形态，增加进入/退出动画、触摸面积和底部安全区。
- **国际化边界：** 所有新增可见文案必须进入 i18n，英文、简体中文、繁体中文三套文案同时补齐；代码注释仍使用简体中文。

## Color System

MomoSwap 采用“冷静科技 + 金融交易工具感”的配色方向。主色使用青绿色，辅助强调使用科技蓝，少量金色用于高级/提示信息。白天模式保持干净清爽，暗夜模式保持专业交易工具感，避免大面积霓虹、紫色渐变、装饰性圆球。

| 语义 | 白天模式 | 暗夜模式 | 用途 |
|---|---:|---:|---|
| 页面背景 | `#F4F8FB` | `#071014` | 主背景 |
| 一级卡片 | `#FFFFFF` | `#0D1B22` | swap 面板、弹层 |
| 二级卡片 | `#EEF5F8` | `#122833` | 输入框、列表项 |
| 悬浮背景 | `#E5F1F5` | `#183642` | hover、selected |
| 主文字 | `#102027` | `#E8F3F6` | 标题、金额 |
| 次级文字 | `#637985` | `#8DA6AF` | 余额、说明 |
| 边框 | `#D5E3E8` | `#25444F` | 卡片边框 |
| 主色 | `#14C8A8` | `#24E0BD` | CTA、选中态 |
| 主色强态 | `#0AA98E` | `#16C8A8` | hover、active |
| 主色弱背景 | `#DDF9F3` | `#103D38` | badge、浅选中 |
| 科技蓝 | `#2F80FF` | `#5AA2FF` | 链接、网络高亮 |
| 金色强调 | `#D99A19` | `#F3B93C` | 高级设置、提示 |
| 成功 | `#15B981` | `#42D9A0` | 成功交易 |
| 警告 | `#D98916` | `#F4B740` | 滑点、风险提醒 |
| 错误 | `#E5484D` | `#FF6B72` | 报错、高风险 |
| 遮罩 | `rgba(8, 20, 26, 0.42)` | `rgba(0, 0, 0, 0.62)` | 弹层背景 |
| 阴影 | `rgba(20, 42, 55, 0.12)` | `rgba(0, 0, 0, 0.38)` | 卡片阴影 |

**CSS variables target:**

```css
:root {
  --bg: #f4f8fb;
  --panel: #ffffff;
  --panel-2: #eef5f8;
  --panel-hover: #e5f1f5;
  --line: #d5e3e8;
  --text: #102027;
  --muted: #637985;
  --accent: #14c8a8;
  --accent-strong: #0aa98e;
  --accent-soft: #ddf9f3;
  --tech-blue: #2f80ff;
  --gold: #d99a19;
  --success: #15b981;
  --warn: #d98916;
  --danger: #e5484d;
  --overlay: rgba(8, 20, 26, 0.42);
  --shadow: 0 24px 80px rgba(20, 42, 55, 0.12);
}

html[data-theme='dark'] {
  --bg: #071014;
  --panel: #0d1b22;
  --panel-2: #122833;
  --panel-hover: #183642;
  --line: #25444f;
  --text: #e8f3f6;
  --muted: #8da6af;
  --accent: #24e0bd;
  --accent-strong: #16c8a8;
  --accent-soft: #103d38;
  --tech-blue: #5aa2ff;
  --gold: #f3b93c;
  --success: #42d9a0;
  --warn: #f4b740;
  --danger: #ff6b72;
  --overlay: rgba(0, 0, 0, 0.62);
  --shadow: 0 24px 80px rgba(0, 0, 0, 0.38);
}
```

**Usage ratio:**

- 背景和基础卡片：约 70%。
- 二级卡片、输入框、列表项：约 20%。
- 青绿色主色：约 7%。
- 科技蓝和金色强调：约 3%。

**Component mapping:**

- Swap 主按钮、确认状态、选中边框使用 `--accent`。
- Swap CTA hover/active 使用 `--accent-strong`。
- 输入框 focus ring、token selected 背景使用 `--accent-soft`。
- 网络当前状态、链接类高亮使用 `--tech-blue`。
- 高级设置、DEX/route 轻提示使用 `--gold`。
- 风险、滑点和错误状态使用 `--warn` / `--danger`。

## Muskswap 可借鉴点

| 模块 | 可借鉴点 | MomoSwap 落地方式 |
|---|---|---|
| `CurrencyInputPanel` | 输入区上方 token 按钮、余额、USD、小 loading 的层级 | 重构 `AmountBox` 视觉，不改变数据流 |
| `SearchModal` | 选择代币弹层：搜索框、常用代币、列表、导入、管理页切换 | 保留现有 `TokenSelector` 功能，强化视觉、动效和空状态 |
| `NetworkModal` | 不同网络状态有明确 selected/current 标识 | 网络弹层改为图标卡片/列表混合布局 |
| `WalletModalV2` | 钱包卡片清晰、点击反馈强 | `WalletDialog` 改为更精致的钱包选择网格 |
| Modal 容器 | 移动端底部拖拽/抽屉感、隐藏滚动条 | `BaseDialog` 增加 CSS enter/exit 动效和移动端手感 |

## Non-Goals

- 不引入 `@pancakeswap/uikit`、`@pancakeswap/ui-wallets`、`styled-components`。
- 不改报价、余额、交易、钱包连接业务逻辑。
- 不修改后端接口。
- 不做复杂拖拽关闭；移动端只做视觉上的底部弹起和遮罩点击关闭。
- 不新增远程图片或远程字体。
- 不允许新增硬编码 UI 文案；测试用 mock 文案除外。

---

## Task 0: Internationalization Foundation

**Files:**
- Modify: `src/i18n/index.ts`
- Modify: `src/i18n/locales/zh-CN.ts`
- Modify: `src/i18n/locales/en-US.ts`
- Create: `src/i18n/locales/zh-TW.ts`
- Modify: `src/layout/AppHeader.tsx`
- Test: `src/tests/i18n.test.ts`

**Scope:**

- 新增繁体中文 locale：`zh-TW`。
- `Locale` 类型扩展为：
  - `zh-CN`
  - `zh-TW`
  - `en-US`
- `resources` 增加 `zh-TW`。
- `normalizeLocale` 支持三种语言，未知值仍回退到 `zh-CN`。
- `nextLocale` 改为三语言循环：
  - `zh-CN -> zh-TW -> en-US -> zh-CN`
- 顶栏语言按钮显示当前语言短标签：
  - 简
  - 繁
  - EN
- 将本计划后续会新增或调整的所有 UI 文案先定义 key：
  - swap panel title / settings aria label / switch aria label / CTA 状态
  - token selector section title / import state / manage state
  - network selector note / current badge
  - wallet selector tag / empty state / safety note
  - common animation-independent helper labels

**Rules For Later Tasks:**

- 后续 Task 3-6 修改 UI 时，所有新增可见文案必须调用 `t('...')`。
- 禁止在 JSX 中新增中文或英文硬编码文案，除非是 token symbol、chain name、address、数字等动态数据。
- 每新增一个 i18n key，必须同时补齐 `zh-CN`、`zh-TW`、`en-US`。
- 翻译缺失时仍回退到 `zh-CN`，但测试必须覆盖新增 key 在三语言里都存在。

**Verification:**

- Run: `npm run test:unit -- src/tests/i18n.test.ts`
- Run: `npm run build`

**Commit:**

```bash
git add src/i18n src/layout/AppHeader.tsx src/tests/i18n.test.ts
git commit -m "feat: add traditional chinese locale"
```

## Task 1: Design Token And Motion System

**Files:**
- Modify: `src/styles/index.css`
- Test: `src/tests/theme.test.ts`

**Scope:**

- 整理 CSS 变量，补充组件状态变量：
  - `--panel-elevated`
  - `--panel-hover`
  - `--accent-soft`
  - `--gold-soft`
  - `--focus-ring`
  - `--motion-fast`
  - `--motion-normal`
- 按本计划 `Color System` 表替换现有白天/暗夜主题变量。
- 暗色主题保持优先质感，亮色主题同步可读。
- 增加通用 keyframes：
  - `dialogFadeIn`
  - `sheetSlideUp`
  - `panelPop`
  - `softPulse`
- 为按钮、卡片、输入框建立统一 transition。

**Implementation Notes:**

- CSS 注释使用简体中文，说明变量用途即可，不要给每条样式都写注释。
- 不能使用会影响输入性能的大范围 blur 动画。
- 不要使用大面积紫色渐变、装饰性圆球或过度营销风背景。

**Verification:**

- Run: `npm run test:unit -- src/tests/theme.test.ts`
- Run: `npm run build`

**Commit:**

```bash
git add src/styles/index.css src/tests/theme.test.ts
git commit -m "style: refine design tokens and motion"
```

---

## Task 2: Upgrade Base Dialog Motion And Mobile Sheet

**Files:**
- Modify: `src/ui/BaseDialog.tsx`
- Modify: `src/styles/index.css`
- Test: `src/tests/base-dialog.test.tsx`

**Scope:**

- 保留现有遮罩点击关闭、Escape 关闭、focus restoration。
- 桌面端弹层增加轻量 scale/fade 进入。
- 移动端底部抽屉增加 `sheetSlideUp` 进入。
- 遮罩层增加 opacity transition。
- 弹层 body 继续隐藏可见滚动条，但保留可滚动能力。
- 移动端增加 `padding-bottom: env(safe-area-inset-bottom)`。

**UX Details:**

- 桌面弹层最大宽度保持各业务弹层自己控制。
- 移动端弹层高度使用 `min(85dvh, available height)`，避免遮挡输入法过多。
- 动画时间控制在 160-220ms，不能拖慢打开速度。

**Verification:**

- Run: `npm run test:unit -- src/tests/base-dialog.test.tsx`
- Run: `npm run test:e2e -- e2e/token-selector.spec.ts`

**Commit:**

```bash
git add src/ui/BaseDialog.tsx src/styles/index.css src/tests/base-dialog.test.tsx
git commit -m "style: improve dialog motion and sheets"
```

---

## Task 3: Polish Swap Panel And Amount Boxes

**Files:**
- Modify: `src/ui/SwapPanel.tsx`
- Modify: `src/ui/AmountBox.tsx`
- Modify: `src/styles/index.css`
- Test: `src/tests/swap-page.test.tsx`
- Test: `src/tests/quote-display.test.ts`

**Scope:**

- `SwapPanel` 改成更接近成熟 swap 工具的结构：
  - 顶部 title/tab 更稳重。
  - 设置按钮改为清晰 icon button 状态。
  - 支付和接收卡片视觉分层。
  - 中间切换按钮悬浮在两张卡片之间，hover 有旋转/抬起反馈。
  - CTA 增加按压、hover、disabled 状态。
- `AmountBox` 优化：
  - token 按钮更像 pill，头像、符号、下拉箭头对齐。
  - 余额行支持点击 MAX 时更明显。
  - USD 估值靠近输入区但不抢视觉。
  - 报价确认 loading 仅显示在输入框末端，不降低输入文字亮度。

**Important:**

- 不改现有输入状态逻辑。
- 不让本地估算时 CTA 进入 loading。
- 输入框字体不能在 loading 时变暗。
- 保持数字输入不因 loading 出现而布局抖动。
- 新增或调整的可见文案全部通过 i18n key 输出，覆盖 `zh-CN`、`zh-TW`、`en-US`。

**Verification:**

- Run: `npm run test:unit -- src/tests/swap-page.test.tsx src/tests/quote-display.test.ts`
- Run: `npm run build`
- Run: `npm run test:e2e -- e2e/swap.spec.ts` if this file exists; otherwise run full `npm run test:e2e`.

**Commit:**

```bash
git add src/ui/SwapPanel.tsx src/ui/AmountBox.tsx src/styles/index.css src/tests/swap-page.test.tsx src/tests/quote-display.test.ts
git commit -m "style: polish swap panel"
```

---

## Task 4: Polish Token Selector Modal

**Files:**
- Modify: `src/ui/TokenSelector.tsx`
- Modify: `src/ui/ManageTokensDialog.tsx`
- Modify: `src/styles/index.css`
- Test: `src/tests/token-selector.test.tsx`
- Test: `src/tests/manage-tokens-dialog.test.tsx`
- E2E: `e2e/token-selector.spec.ts`

**Scope:**

- 参考 muskswap `SearchModal` 的流程，但保持 MomoSwap 当前功能：
  - 标题区更紧凑，管理齿轮和关闭按钮更清楚。
  - 搜索框增加更明显 focus ring，清空按钮状态更自然。
  - 常用代币 chip 做成横向滚动的 compact pill，只显示头像和符号。
  - 代币列表行增加 hover lift、selected 状态、balance loading 状态。
  - 导入搜索结果使用醒目的 dashed card，不再像普通空状态。
  - 管理页返回按钮、全部移除、复制按钮对齐优化。
- 余额加载中继续使用 `LoadingInline`。
- 保留现有排序规则：
  - 有余额从大到小。
  - 用户导入最新在前。
  - 后端列表按接口顺序。

**Motion:**

- token row hover 使用 120-160ms。
- selected row 不做强烈动画，只做背景和边框变化。
- import row 出现时使用轻量 fade/slide。
- 新增或调整的可见文案全部通过 i18n key 输出，覆盖 `zh-CN`、`zh-TW`、`en-US`。

**Verification:**

- Run: `npm run test:unit -- src/tests/token-selector.test.tsx src/tests/manage-tokens-dialog.test.tsx`
- Run: `npm run test:e2e -- e2e/token-selector.spec.ts`

**Commit:**

```bash
git add src/ui/TokenSelector.tsx src/ui/ManageTokensDialog.tsx src/styles/index.css src/tests/token-selector.test.tsx src/tests/manage-tokens-dialog.test.tsx e2e/token-selector.spec.ts
git commit -m "style: polish token selector"
```

---

## Task 5: Polish Network Selector

**Files:**
- Modify: `src/ui/NetworkDialog.tsx`
- Modify: `src/styles/index.css`
- Test: create or modify `src/tests/network-dialog.test.tsx`

**Scope:**

- 网络弹层改为更清晰的网络卡片列表：
  - 左侧链图标。
  - 主标题链名。
  - 副标题 Chain ID。
  - 当前网络用 `当前` badge + accent border。
  - hover/focus 有轻微抬起。
- 可选增加顶部说明行：当前选择网络只影响 MomoSwap 查询和交易目标链。
- 不显示不可用链，保持当前 `SUPPORTED_CHAINS` 控制。
- 新增或调整的可见文案全部通过 i18n key 输出，覆盖 `zh-CN`、`zh-TW`、`en-US`。

**Verification:**

- Run: `npm run test:unit -- src/tests/network-dialog.test.tsx`
- Run: `npm run build`

**Commit:**

```bash
git add src/ui/NetworkDialog.tsx src/styles/index.css src/tests/network-dialog.test.tsx
git commit -m "style: polish network selector"
```

---

## Task 6: Polish Wallet Connect Modal

**Files:**
- Modify: `src/ui/WalletDialog.tsx`
- Modify: `src/styles/index.css`
- Test: create or modify `src/tests/wallet-dialog.test.tsx`
- Test: `src/tests/wallet-providers.test.ts`

**Scope:**

- 钱包弹层参考 muskswap 钱包面板，但保持当前钱包接入方式：
  - 钱包卡片两列桌面、一列移动端。
  - 钱包图标更大，文字层级更清楚。
  - injected / exchange wallet 状态用小标签显示。
  - 不存在钱包时空状态更具体。
  - 安全提示从普通段落改成低对比 note card。
- 点击卡片时增加 active 按压反馈。
- 不引入 WalletConnect 或外部钱包 SDK。
- 新增或调整的可见文案全部通过 i18n key 输出，覆盖 `zh-CN`、`zh-TW`、`en-US`。

**Verification:**

- Run: `npm run test:unit -- src/tests/wallet-dialog.test.tsx src/tests/wallet-providers.test.ts`
- Run: `npm run build`

**Commit:**

```bash
git add src/ui/WalletDialog.tsx src/styles/index.css src/tests/wallet-dialog.test.tsx src/tests/wallet-providers.test.ts
git commit -m "style: polish wallet dialog"
```

---

## Task 7: Responsive And Accessibility Pass

**Files:**
- Modify: `src/styles/index.css`
- Test: `e2e/token-selector.spec.ts`
- Test: add or modify relevant Playwright checks if needed

**Scope:**

- 桌面 1280px、平板 860px、移动 390px 检查：
  - Swap 主卡片不溢出。
  - 输入框文字不压 token 按钮。
  - 弹层高度不超屏。
  - token 列表余额不被省略。
  - 钱包/网络卡片触摸面积足够。
- 增加 `prefers-reduced-motion` 支持：
  - 用户开启减弱动画时关闭弹层和 hover transform 动效。
- 检查 focus-visible：
  - 输入框、token 按钮、网络项、钱包卡片、关闭按钮均有可见焦点。

**Verification:**

- Run: `npm run test:e2e`
- Run: `npm run build`
- Manual browser check:
  - desktop: 1280x720
  - mobile: 390x844
  - dark mode
  - light mode

**Commit:**

```bash
git add src/styles/index.css e2e
git commit -m "test: verify responsive polish"
```

---

## Task 8: Documentation And Final Review

**Files:**
- Modify: `docs/performance-budget.md`
- Modify: `docs/v1-validation-report.md`

**Scope:**

- 更新 build gzip 体积。
- 记录本次 UI polish 的范围。
- 记录未引入大型 UI 框架，仍保持轻量静态构建。
- 记录新增繁体中文 locale，以及本次 UI polish 的新增文案均覆盖 `zh-CN`、`zh-TW`、`en-US`。
- 记录测试命令和结果。

**Review Checklist:**

- 首屏 JS gzip 仍应低于 150KB。
- 没有新增远程字体。
- 没有新增大型动画库。
- 没有改变 swap 业务逻辑。
- 选择代币、选择网络、连接钱包弹层均支持移动端底部弹起。
- 英文、简体中文、繁体中文三套文案完整，没有新增硬编码 UI 文案。
- 所有新增/修改代码里的必要注释使用简体中文。

**Verification:**

- Run: `npm run check`
- Run: `npm run test:e2e`
- Run: `git status --short`

**Commit:**

```bash
git add docs/performance-budget.md docs/v1-validation-report.md
git commit -m "docs: record ui polish validation"
```

---

## Acceptance Criteria

- Swap 面板视觉明显优于当前版本，输入、token 按钮、切换按钮、CTA 状态清晰。
- 选择代币弹层更接近 Pancake/muskswap 的成熟体验，但保持 MomoSwap 当前功能。
- 网络选择弹层可快速识别当前链和目标链。
- 连接钱包弹层更像产品化钱包选择面板。
- 桌面和移动端均无文字重叠、按钮溢出、列表余额截断。
- 弹层打开/关闭、hover、focus、selected、active 状态均有适度动效。
- 英文、简体中文、繁体中文三语言均可切换，新增 UI 文案无缺失。
- `npm run check` 和 `npm run test:e2e` 通过。
- 生产构建仍保持静态 HTML 输出，首屏资源体积不明显膨胀。
