# Header Fluid Width and Divider Opacity Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 将 PC 顶部 Header 改为距屏幕左右各 `24px` 的流式宽度，并把代币榜单详情信息框分割线可见度调整为 20%。

**Architecture:** 只修改共享样式和对应静态 CSS 契约，不改 Header 组件结构。PC Header 规则限定在 `min-width: 861px`，利用现有 `.app-shell` 的 `16px` 内边距与 Header 居中余量形成最终 `24px` 屏幕边距；移动端规则保持原样。

**Tech Stack:** Preact、TypeScript、CSS、Vitest、Vite、Control Chrome

---

### Task 1: 锁定分割线与 PC Header CSS 契约

**Files:**
- Modify: `tests/unit/seo-static-assets.test.ts`

**Step 1: Write the failing CSS contract tests**

将详情分割线断言从 `50%` 改为 `20%`，并增加 PC Header 流式宽度断言：

```ts
expect(styles).toMatch(
  /\.token-ranking-detail-info-row \+ \.token-ranking-detail-info-row\s*\{[^}]*border-top:[^;]*20%[^;]*transparent/s,
);
expect(styles).toMatch(
  /@media \(min-width:\s*861px\)[\s\S]*?\.topbar\s*\{[^}]*max-width:\s*none;[^}]*width:\s*calc\(100% - 16px\);/s,
);
```

同时增加否定断言，确保基础 `.topbar` 不再保留 `max-width: 1120px`：

```ts
const baseTopbar = styles.slice(styles.indexOf('.topbar'), styles.indexOf('.brand'));
expect(baseTopbar).not.toContain('max-width: 1120px');
```

**Step 2: Run the targeted test to verify RED**

Run:

```bash
pnpm exec vitest run tests/unit/seo-static-assets.test.ts
```

Expected: FAIL because the divider still uses `50%` and PC Header still uses the fixed `1120px` maximum width.

### Task 2: Implement scoped CSS changes

**Files:**
- Modify: `src/styles/components.css`

**Step 1: Remove the fixed desktop Header maximum**

从基础 `.topbar` 中删除：

```css
max-width: 1120px;
```

**Step 2: Add the desktop-only fluid width rule**

在移动端媒体查询之前增加：

```css
@media (min-width: 861px) {
  .topbar {
    max-width: none;
    width: calc(100% - 16px);
  }
}
```

基础 `.app-shell` 保持 `padding: 16px`，正文布局不变。现有 `max-width: 860px` Header 规则保持不变。

**Step 3: Reduce the divider opacity**

将分割线最终混色调整为：

```css
border-top: 1px solid color-mix(in srgb, color-mix(in srgb, var(--line) 72%, var(--text)) 20%, transparent);
```

**Step 4: Run the targeted test to verify GREEN**

Run:

```bash
pnpm exec vitest run tests/unit/seo-static-assets.test.ts
```

Expected: PASS.

### Task 3: Documentation, verification, browser acceptance, and commit

**Files:**
- Modify: `docs/frontend-reuse-guide.md`
- Modify: `docs/project-status.md`
- Modify: `docs/plans/README.md`
- Modify: `docs/plans/2026-07-14-w-header-fluid-width-and-divider-opacity.md`

**Step 1: Update documentation**

- 在 `frontend-reuse-guide.md` 记录共享 Header 的 PC 流式宽度边界与详情信息框 20% 分割线。
- 在 `project-status.md` 更新当前 UI 行为。
- 在 `plans/README.md` 增加本计划完成项。
- 在本计划末尾写入 TDD、完整校验与浏览器验收证据。

**Step 2: Run full verification**

Run:

```bash
git diff --check
pnpm run check
```

Expected: all unit tests, i18n, TypeScript, Vite build, production log scan, and first-screen runtime checks pass.

**Step 3: Browser acceptance with Control Chrome**

在用户已打开页面验证：

- PC 视口下 Header 左右边距均为 `24px`，宽度随至少两个视口尺寸变化；
- PC Header 不再受 `1120px` 最大宽度限制；
- `390×844` 下 Header 保持现有移动端满宽布局；
- 详情信息框分割线计算 alpha 为 `0.2`；
- 页面无横向溢出，控制台无新增错误。

**Step 4: Commit only relevant files**

```bash
git add src/styles/components.css tests/unit/seo-static-assets.test.ts docs/frontend-reuse-guide.md docs/project-status.md docs/plans/README.md docs/plans/2026-07-14-w-header-fluid-width-and-divider-opacity.md
git commit -m "feat(ui): make desktop header fluid"
```

不得提交 `.superpowers/` 与 `public` 根目录现有未跟踪 SVG。

## 执行结果

- TDD RED：定向测试首次运行得到 `1 failed / 5 passed`，明确命中基础 `.topbar` 仍含 `max-width: 1120px`；同一契约同时锁定新 PC 媒体规则与分割线 `20%` 混色。
- TDD GREEN：完成最小 CSS 修改后，`tests/unit/seo-static-assets.test.ts` 共 `6 passed`。
- 完整校验：`pnpm run check` 通过，共 `187` 个测试文件、`1048` 个测试、`468` 个 i18n key，并通过 TypeScript、Vite 构建、生产日志扫描与首屏运行时检查。
- PC 浏览器验收：`1440px` 视口下 Header 宽 `1392px`、左右边距均为 `24px`；`1874px` 视口下 Header 宽 `1826px`、左右边距仍为 `24px`；计算 `max-width` 为 `none`，两个视口均无横向溢出。
- 移动端浏览器验收：`390×844` 视口下 Header 宽度等于布局视口可用宽度 `375px`，继续保持既有满宽布局，页面和详情弹层均无横向溢出。
- 详情分割线验收：计算颜色为 `color(srgb 0.61898 0.676078 0.697882 / 0.2)`，确认最终 alpha 为 `0.2`。
- 浏览器控制台验收：错误日志数量为 `0`。
