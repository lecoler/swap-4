# MomoSwap UI Fix Pass Transit Reference Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 修复本轮 UI polish 后用户指出的 5 个体验问题，并参考 TransitSwap 的输入区和移动端顶部处理方式做轻量优化。

**Architecture:** 保持当前 Preact + CSS variables + 静态构建方案，不新增 UI 框架或图标库。用 CSS 图标替换下拉文本符号，用长度分级控制金额输入字号，用移动端 header actions 折叠/紧凑布局解决顶部拥挤。

**Tech Stack:** Vite, Preact, TypeScript, CSS, existing i18n `zh-CN` / `zh-TW` / `en-US`, Vitest, Playwright.

---

## Findings From TransitSwap

- 桌面端顶部导航是横向，但移动端不会完整铺满导航文字，只保留品牌、搜索/连接钱包/设置/菜单类紧凑入口。
- 金额输入区不强制显示所有位数，金额视觉更大、更稳，长数字优先保证布局不炸。
- token 选择按钮使用明确的下拉图标，不用文本字符当箭头。
- swap 卡片移动端宽度接近满屏，但左右保留安全边距。

## Task 1: Fix Common Token Chip Clipping

**Files:**
- Modify: `src/styles/index.css`
- Test: `e2e/token-selector.spec.ts`

**Scope:**

- 修复常用代币 chip hover/focus 上浮后被横向容器裁切。
- 保留横向滚动和隐藏滚动条。
- 方案：给 `.common-token-row` 增加上下内边距和负 margin，或者取消导致裁切的垂直 transform。

**Verification:**

- Run: `npm run test:e2e -- e2e/token-selector.spec.ts`

## Task 2: Replace Text Chevron With CSS Icon

**Files:**
- Modify: `src/ui/AmountBox.tsx`
- Modify: `src/layout/AppHeader.tsx`
- Modify: `src/styles/index.css`
- Test: `src/tests/swap-page.test.tsx`

**Scope:**

- 将 `⌄` 文本替换为纯 CSS 图标：
  - token 选择按钮
  - 顶部网络选择按钮
- 保持 aria 文案不变。
- 新增 `.chevron-icon`，用 border/transform 绘制下拉箭头。

**Verification:**

- Run: `npm run test:unit -- src/tests/swap-page.test.tsx`

## Task 3: Improve Amount Input Typography

**Files:**
- Modify: `src/ui/AmountBox.tsx`
- Modify: `src/styles/index.css`
- Test: `src/tests/swap-page.test.tsx`

**Scope:**

- 参考 TransitSwap，金额输入保持大字号和稳定布局。
- 不强行完整显示超长数字；长数字降低字号并允许输入框内部自然滚动/截断。
- 在 `AmountBox` 里按金额长度添加 class：
  - 默认：`amount-input`
  - 长数字：`amount-input amount-input-long`
  - 超长数字：`amount-input amount-input-compact`
- CSS 禁止用 viewport 宽度缩放字体，使用长度分级。

**Verification:**

- Run: `npm run test:unit -- src/tests/swap-page.test.tsx`
- Run: `npm run build`

## Task 4: Improve Mobile Header Layout

**Files:**
- Modify: `src/layout/AppHeader.tsx`
- Modify: `src/styles/index.css`
- Test: create or modify `src/tests/app-header.test.tsx`
- E2E: `npm run test:e2e`

**Scope:**

- 移动端参考 TransitSwap：顶部保留品牌和关键操作，不把完整导航铺满第一屏。
- 桌面端保持当前品牌 + nav + actions。
- 移动端：
  - 第一行：品牌、网络/语言/主题、钱包按钮。
  - 导航改为第二行横向紧凑 chips，可横向滚动但不撑开页面。
  - 钱包按钮允许占据主要空间，但其他功能仍可访问。
- 顶部保持可读，不遮挡 swap 主卡片。

**Verification:**

- Run: `npm run test:unit -- src/tests/app-header.test.tsx`
- Run: `npm run test:e2e`

## Task 5: Replace Language Toggle With Dropdown

**Files:**
- Modify: `src/layout/AppHeader.tsx`
- Modify: `src/styles/index.css`
- Test: `src/tests/app-header.test.tsx`
- Test: `src/tests/i18n.test.ts`

**Scope:**

- 将语言按钮改为 `<select>` 下拉：
  - 简体中文
  - 繁體中文
  - English
- 下拉使用当前 `props.locale` 作为 value。
- `onChange` 调用 `props.onLocaleChange(value as Locale)`。
- 保持 `nextLocale` 供测试和兼容，不再作为 header 主交互。

**Verification:**

- Run: `npm run test:unit -- src/tests/app-header.test.tsx src/tests/i18n.test.ts`
- Run: `npm run build`

## Final Verification

- Run: `npm run check`
- Run: `npm run test:e2e`
- Update `docs/performance-budget.md` and `docs/v1-validation-report.md` if build size or validation count changes.

