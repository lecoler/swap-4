# Token Ranking Compact Three-Column Layout Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 将 EVM 与 Solana Swap 页面调整为紧凑三列代币榜单，并把 Banner 与 Swap 组合成顶端对齐的右侧主栏。

**Architecture:** 在两个生态的 Swap 页面中增加同名 `.swap-main-column` 组合容器，外层 Grid 只负责“榜单 / 主栏”两列关系，容器内部负责 Banner 与 Swap 的纵向间距。`TokenRankingCard` 保持数据与事件接口不变，只重排信息和操作结构；响应式 CSS 在窄屏切换短文案，同时始终保持榜单三列。

**Tech Stack:** Preact 10、TypeScript 5、Vite 7、Vitest 4、Testing Library、全局 CSS、Control Chrome、pnpm

---

### Task 1: 用结构测试锁定右侧主栏组合

**Files:**
- Modify: `tests/unit/swap-page.test.tsx:916`
- Modify: `tests/unit/solana-swap-page.test.tsx:133`

**Step 1: 写 EVM 失败测试**

把现有 Banner DOM 顺序断言改为验证 `.swap-main-column`：

```tsx
const layout = container.querySelector('.swap-layout');
const mainColumn = container.querySelector('.swap-main-column');
const banner = container.querySelector('.swap-banner-placeholder');
const slot = container.querySelector('.swap-card-slot');

expect(layout?.children[0]).toBe(mainColumn);
expect(mainColumn?.children[0]).toBe(banner);
expect(mainColumn?.children[1]).toBe(slot);
expect(slot?.firstElementChild).toBe(panel);
```

Banner 数据禁用后继续断言 `mainColumn?.children[0]` 为 `.swap-card-slot`，确保空 Banner 不产生占位节点。

**Step 2: 写 Solana 失败测试**

在 Solana Banner 测试中加入相同结构断言：

```tsx
const mainColumn = container.querySelector('.swap-main-column');
expect(layout?.children[0]).toBe(mainColumn);
expect(mainColumn?.children[0]).toBe(banner);
expect(mainColumn?.children[1]?.classList.contains('swap-card-slot')).toBe(true);
```

**Step 3: 运行测试确认失败**

Run:

```bash
pnpm vitest run tests/unit/swap-page.test.tsx tests/unit/solana-swap-page.test.tsx
```

Expected: FAIL，`.swap-main-column` 不存在。

**Step 4: 提交测试**

```bash
git add tests/unit/swap-page.test.tsx tests/unit/solana-swap-page.test.tsx
git commit -m "test(ui): define grouped swap main column"
```

### Task 2: 实现 EVM/Solana 右侧主栏及桌面两列布局

**Files:**
- Modify: `src/ecosystems/evm/features/swap/page/SwapPage.tsx:1064`
- Modify: `src/ecosystems/solana/pages/SolanaSwapPage.tsx:824`
- Modify: `src/styles/components.css:514`
- Modify: `src/ecosystems/solana/solana.css:1`

**Step 1: 包装 EVM Banner 与 Swap**

将现有两个节点包入：

```tsx
<div class="swap-main-column">
  <SwapBanner loading={bannerLoading} banner={activeBanner} />
  <div class="swap-card-slot" ref={swapAnchorRef}>
    <SwapPanel {...props} />
  </div>
</div>
```

`TokenRankingPanel` 继续作为 `.swap-layout` 的直接子元素。

**Step 2: 包装 Solana Banner 与 Swap**

使用与 EVM 完全相同的 `.swap-main-column` 结构，不改变 `SwapPanelView` props 或榜单状态。

**Step 3: 调整基础布局 CSS**

将外层布局改为两个直接网格项：

```css
.swap-main-column {
  display: grid;
  gap: 16px;
  grid-area: main;
  justify-self: stretch;
  max-width: 430px;
  width: 100%;
}

.swap-layout.has-token-ranking {
  align-items: start;
  grid-template-areas: "ranking main";
  grid-template-columns: minmax(0, 780px) minmax(0, 430px);
  max-width: 1226px;
}

.swap-layout.has-token-ranking > .token-ranking-panel {
  grid-area: ranking;
}
```

删除旧的 `banner/swap` 两行 grid-area 规则。无榜单时 `.swap-main-column` 在单列容器中保持居中、宽度不变。

**Step 4: 调整断点与 Solana 覆盖**

外层布局在内容无法安全容纳前切为单列：新增/调整约 `1280px` 的布局断点，只改变 `.swap-layout.has-token-ranking` 为 `grid-template-areas: "main" "ranking"`、`430px` 最大宽度。保留现有 `860px` Header 移动断点，但删除其旧的 `banner/swap/ranking` area 定义。

将 Solana 榜单布局宽度覆盖从 `1086px` 同步为 `1226px`，避免生态 CSS 把新布局压回旧宽度。

**Step 5: 运行结构测试确认通过**

Run:

```bash
pnpm vitest run tests/unit/swap-page.test.tsx tests/unit/solana-swap-page.test.tsx
```

Expected: PASS。

**Step 6: 提交布局实现**

```bash
git add src/ecosystems/evm/features/swap/page/SwapPage.tsx src/ecosystems/solana/pages/SolanaSwapPage.tsx src/styles/components.css src/ecosystems/solana/solana.css
git commit -m "feat(ui): group banner and swap in aligned column"
```

### Task 3: 用组件测试锁定紧凑卡片操作结构

**Files:**
- Modify: `tests/unit/token-ranking-panel.test.tsx:36`

**Step 1: 扩展详情与购买测试**

在现有测试中增加结构断言：

```tsx
const actions = card.querySelector('.token-ranking-card-actions');
const summary = screen.getByRole('button', { name: /View USDT details|查看 USDT 详情/ });
const buy = screen.getByRole('button', { name: /Buy USDT now|立即购买 USDT/ });

expect(actions?.children[0]).toBe(summary);
expect(actions?.children[1]).toBe(buy);
expect(within(summary).getByText(item.description)).toBeTruthy();
expect(within(summary).getByText(/Details|详情/)).toBeTruthy();
expect(within(buy).getByText(/Buy now|立即购买/)).toBeTruthy();
expect(within(buy).getByText(/Buy|购买/)).toBeTruthy();
expect(card.querySelector('.token-ranking-status')).toBeTruthy();
```

保留卡片整体点击不打开弹窗、详情点击打开、购买只调用 `onBuy` 的行为断言。

**Step 2: 运行测试确认失败**

Run:

```bash
pnpm vitest run tests/unit/token-ranking-panel.test.tsx
```

Expected: FAIL，详情按钮尚未进入 `.token-ranking-card-actions`，移动端短文案不存在。

**Step 3: 提交测试**

```bash
git add tests/unit/token-ranking-panel.test.tsx
git commit -m "test(ranking): define compact card actions"
```

### Task 4: 实现紧凑卡片、角标和三列响应式

**Files:**
- Modify: `src/shared/token-ranking/TokenRankingCard.tsx:30`
- Modify: `src/styles/components.css:1658`
- Modify: `src/shared/i18n/locales/zh-CN-app.ts:148`
- Modify: `src/shared/i18n/locales/zh-TW-app.ts:148`

**Step 1: 重排 TokenRankingCard**

将详情按钮移动到操作行，并提供桌面/移动短文案：

```tsx
<div class="token-ranking-card-actions">
  <button class="token-ranking-summary" ...>
    <span class="token-ranking-summary-copy">{summary}</span>
    <span class="token-ranking-summary-compact">{t('Details')}</span>
    <span class="chevron-icon" aria-hidden="true" />
  </button>
  <button class="button primary token-ranking-buy" ...>
    <span class="token-ranking-buy-full">{t('Buy now')}</span>
    <span class="token-ranking-buy-compact">{t('Buy')}</span>
  </button>
</div>
```

状态节点保留在卡片信息层中，通过 CSS 绝对定位为角标。

**Step 2: 补齐短购买文案**

`Details` 已存在；为 shared App 语言包增加：

```ts
"Buy": "购买",
```

繁体中文使用：

```ts
"Buy": "購買",
```

英文继续使用 key 本身，不新增 en-US 包。

**Step 3: 调整卡片 CSS**

关键规则：

```css
.token-ranking-grid,
.token-ranking-skeleton {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

.token-ranking-card {
  gap: 8px;
  padding: 10px;
  position: relative;
}

.token-ranking-card-head {
  grid-template-columns: 38px minmax(0, 1fr);
  padding-right: 44px;
}

.token-ranking-status {
  border-radius: 0 var(--radius) 0 8px;
  position: absolute;
  right: -1px;
  top: -1px;
}

.token-ranking-card-actions {
  display: grid;
  gap: 6px;
  grid-template-columns: minmax(0, 1fr) auto;
}
```

详情摘要限制为单行省略，按钮不再依赖独立第三行或多余最小高度。

**Step 4: 添加移动端紧凑规则**

在 `max-width: 860px` / `480px` 中：

- 榜单仍为三列；
- panel padding、grid gap、卡片 padding、头像、字体、复制图标和按钮高度适度缩小；
- 隐藏 `.token-ranking-summary-copy` 与 `.token-ranking-buy-full`；
- 显示 `.token-ranking-summary-compact` 与 `.token-ranking-buy-compact`；
- 操作行改为两个等宽按钮；
- 保证状态角标、文本和按钮不重叠，不设置固定卡片高度。

**Step 5: 运行组件测试确认通过**

Run:

```bash
pnpm vitest run tests/unit/token-ranking-panel.test.tsx
```

Expected: PASS。

**Step 6: 运行国际化检查**

Run:

```bash
pnpm run check:i18n
```

Expected: PASS，无缺失或多余语言键。

**Step 7: 提交卡片实现**

```bash
git add src/shared/token-ranking/TokenRankingCard.tsx src/styles/components.css src/shared/i18n/locales/zh-CN-app.ts src/shared/i18n/locales/zh-TW-app.ts
git commit -m "feat(ranking): compact cards into three-column grid"
```

### Task 5: 更新项目文档

**Files:**
- Modify: `docs/project-status.md`
- Modify: `docs/frontend-reuse-guide.md`
- Modify: `docs/plans/2026-07-12-w-token-ranking-navigation-and-records.md`

**Step 1: 更新当前状态**

在代币榜单状态中记录：PC 左侧约 `780px` 三列布局、右侧 `.swap-main-column`、移动端三列紧凑卡片、状态角标和双操作行。

**Step 2: 更新复用指南**

补充 shared `TokenRankingPanel` / `TokenRankingCard` 与 `.swap-main-column` 的复用约束：两个生态必须共用结构类名，页面不得恢复独立 Banner/Swap 网格行。

**Step 3: 修正旧验收记录**

在既有执行计划末尾增加 2026-07-13 布局修订，明确旧的“640px 两列 / 移动端单列”已由新设计替代，不直接篡改历史执行记录。

**Step 4: 检查文档差异并提交**

Run:

```bash
git diff --check -- docs/project-status.md docs/frontend-reuse-guide.md docs/plans/2026-07-12-w-token-ranking-navigation-and-records.md
```

Expected: 无输出，exit 0。

```bash
git add docs/project-status.md docs/frontend-reuse-guide.md docs/plans/2026-07-12-w-token-ranking-navigation-and-records.md
git commit -m "docs: record compact ranking layout"
```

### Task 6: 完整自动化与 Chrome 验收

**Files:**
- Verify only

**Step 1: 运行定向测试**

Run:

```bash
pnpm vitest run tests/unit/token-ranking-panel.test.tsx tests/unit/swap-page.test.tsx tests/unit/solana-swap-page.test.tsx
```

Expected: PASS，0 failed。

**Step 2: 运行完整项目检查**

Run:

```bash
pnpm run check
```

Expected: 单元测试、国际化、TypeScript、Vite build、生产日志和首屏运行时边界全部 exit 0。

**Step 3: 使用 Control Chrome 验证 PC**

在用户已打开的 `http://127.0.0.1:3000/` 页面使用桌面视口：

- `.token-ranking-grid` 首行有 3 张卡片；
- `.swap-main-column` 与 `.token-ranking-panel` 的 `getBoundingClientRect().top` 相等；
- Banner 与 Swap 的垂直间距为 `16px`；
- 状态角标位于卡片右上角；
- 详情摘要与“立即购买”同行；
- 页面 `scrollWidth <= clientWidth`；
- 控制台无新增 error。

**Step 4: 使用 Control Chrome 验证移动端**

临时设置约 `390x844` 视口：

- DOM/视觉顺序为 Banner、Swap、榜单；
- 榜单首行有 3 张卡片；
- 卡片无固定高留白；
- 底部显示等宽“详情 / 购买”按钮；
- 点击“详情”可打开并关闭详情弹窗；
- 页面无横向溢出。

不点击购买、不触发钱包确认。验收后恢复默认桌面视口。

**Step 5: 复核提交与工作区**

Run:

```bash
git log -6 --oneline
git status --short
```

Expected: 本任务的代码、测试和文档均已提交；只保留任务开始前已存在的无关未跟踪文件与 `.superpowers/` 可视化会话文件。

## 执行结果

### 提交

- `f04bc75`：新增 EVM/Solana `.swap-main-column` 结构测试。
- `1f17cac`：在两个生态页面中组合 Banner 与 Swap，并将桌面外层布局改为“榜单 / 主栏”两列。
- `104f8f9`：新增紧凑卡片操作结构测试。
- `8c17e8e`：实现三列卡片、状态角标、同行详情/购买和窄屏短文案。
- `7a32e1b`：将旧静态布局契约更新为新的主栏和三列规则。

### 自动化验证

- 定向测试：`tests/unit/token-ranking-panel.test.tsx`、`swap-page.test.tsx`、`solana-swap-page.test.tsx` 共 3 个文件、71 个测试通过。
- `pnpm run check`：186 个测试文件、1040 个测试通过。
- i18n key check：465 个必需 key 通过。
- TypeScript `tsc --noEmit`、Vite production build、生产日志扫描、首屏运行时边界检查全部通过。

### Control Chrome 验收

- 默认桌面视口 `1623px`：榜单首行 3 张，列宽均为 `242px`；榜单与 `.swap-main-column` top 均为 `94px`；Banner 与 Swap 间距为 `16px`；卡片高度 `107px`；页面无横向溢出。
- `390×844`：榜单首行 3 张，列宽约 `110.66px`；前 6 张卡片高度均为 `85px`；操作行两列等宽约 `46.33px`；DOM 顺序为 `.swap-main-column`、`.token-ranking-panel`，主栏内部为 Banner、Swap；页面无横向溢出。
- 移动端“查看 QLM 详情”可以打开详情弹窗，关闭后返回榜单；未点击购买、未触发钱包确认、未签名或广播交易。
- 验收后已恢复默认桌面视口，控制台无 error。

## 2026-07-13 摘要与内盘角标修订

- PC 端原单行详情摘要由 `docs/superpowers/specs/2026-07-13-token-ranking-summary-and-internal-badge-design.md` 修订为固定 `32px`、最多两行截断；移动端短“详情”按钮规则不变。
- 卡片新增左上角“内盘”角标，仅在 `isInternal === true` 时展示；`false` 和字段缺失均不展示。
- 右上角状态角标、三列布局、同行详情/购买和 `.swap-main-column` 布局规则继续有效。
