# Token Ranking Detail Header Layout Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 将代币头像和可换行币符移入详情弹层标题栏，并完成状态颜色、分割线透明度和介绍标题精简。

**Architecture:** 复用 `BaseDialog` 现有 `leadingAction`、`title` 与 `ariaLabel`，不修改公共弹层 API。`TokenRankingDetailDialog` 只负责把代币身份传入 Header 并精简正文；所有视觉变化限制在榜单详情与既有状态 class 中。

**Tech Stack:** Preact、TypeScript、CSS、Vitest、Testing Library、Vite、Control Chrome

---

### Task 1: 锁定标题栏和正文结构契约

**Files:**
- Modify: `tests/unit/token-ranking-panel.test.tsx`
- Modify: `tests/unit/seo-static-assets.test.ts`

**Step 1: Write the failing component test**

修改详情弹层断言：

```tsx
const titleGroup = dialog.querySelector('.dialog-title-group')!;
expect(within(titleGroup).getByRole('heading', { level: 2 }).textContent).toBe(item.symbol);
expect(titleGroup.querySelector('.token-ranking-detail-logo')).toBeTruthy();
expect(dialog.querySelector('.token-ranking-detail-token')).toBeNull();
expect(dialog.querySelector('.token-ranking-description-panel h3')).toBeNull();
```

同时保持 dialog accessible name、状态角标、说明正文和关闭按钮断言。

**Step 2: Write the failing CSS contract test**

新增断言：

```ts
expect(styles).toMatch(/\.token-ranking-status-pending_launch[^}]*var\(--tech-blue\)/s);
expect(styles).toMatch(/\.token-ranking-status-presale[^}]*var\(--warn\)/s);
expect(styles).toMatch(/border-top:[^;]*50%[^;]*transparent/s);
expect(styles).toMatch(/\.token-ranking-detail-dialog \.dialog-header[^}]*padding-top:\s*8px/s);
expect(styles).toMatch(/\.token-ranking-detail-dialog \.dialog-header h2[^}]*font-size:\s*16px[^}]*line-height:\s*20px[^}]*-webkit-line-clamp:\s*2/s);
```

**Step 3: Run tests to verify RED**

Run:

```bash
pnpm exec vitest run tests/unit/token-ranking-panel.test.tsx tests/unit/seo-static-assets.test.ts
```

Expected: FAIL because头像仍位于正文、介绍标题仍存在、状态和 CSS 规则尚未拆分。

### Task 2: 实现标题栏与视觉调整

**Files:**
- Modify: `src/shared/token-ranking/TokenRankingDetailDialog.tsx`
- Modify: `src/styles/components.css`

**Step 1: Move token identity into BaseDialog header**

把详情弹层调用调整为：

```tsx
<BaseDialog
  open={Boolean(item)}
  title={item?.symbol ?? t('Token details')}
  ariaLabel={item ? t('{{symbol}} details', { symbol: item.symbol }) : t('Token details')}
  leadingAction={item ? <img src={item.logoUrl} alt="" class="token-ranking-detail-logo" /> : null}
  panelClassName="token-ranking-detail-dialog"
  bodyClassName="token-ranking-detail-body"
  onClose={props.onClose}
>
```

删除正文 `.token-ranking-detail-token`，保留左上角状态角标。

**Step 2: Remove the introduction heading**

介绍框只保留：

```tsx
<div class="token-ranking-description token-ranking-description-panel">
  <p>{item.description.trim() || t('No token introduction')}</p>
</div>
```

**Step 3: Refine scoped CSS**

- `.token-ranking-status-pending_launch` 使用项目现有 `var(--tech-blue)` 蓝色混色；
- `.token-ranking-status-presale` 单独保留 `var(--warn)`；
- 分割线使用当前混色再与 `transparent` 做 `50%` 混合；
- `.token-ranking-detail-dialog .dialog-header` 增加 `padding-top: 8px`；
- `.token-ranking-detail-dialog .dialog-title-group` 保持 `min-width: 0`；
- `.token-ranking-detail-dialog .dialog-header h2` 使用 `16px/20px`、两行 clamp、`overflow-wrap: anywhere` 和最大 `40px` 高度；
- 删除不再使用的正文身份区和介绍标题样式。

**Step 4: Run tests to verify GREEN**

Run:

```bash
pnpm exec vitest run tests/unit/token-ranking-panel.test.tsx tests/unit/seo-static-assets.test.ts
```

Expected: 相关测试全部通过。

### Task 3: 验收、文档和提交

**Files:**
- Modify: `docs/frontend-reuse-guide.md`
- Modify: `docs/project-status.md`
- Modify: `docs/plans/README.md`
- Modify: `docs/superpowers/specs/2026-07-13-token-ranking-detail-dialog-information-cards-design.md`
- Modify: `docs/plans/2026-07-13-w-token-ranking-detail-information-cards.md`
- Modify: `docs/plans/2026-07-13-w-token-ranking-detail-dialog-polish.md`
- Modify: `docs/plans/2026-07-14-w-token-ranking-detail-header-layout.md`

**Step 1: Run full verification**

Run:

```bash
git diff --check
pnpm run check
```

Expected: unit tests、i18n、TypeScript、Vite build、生产日志和首屏运行时边界全部通过。

**Step 2: Browser acceptance**

使用用户已打开的 Chrome 页面验证默认 PC 和 `390×844`：

- 头像、币符、关闭按钮同排；
- 状态角标不遮挡 Header；
- 短币符单行、长币符最多两行且 Header 不超过头像高度；
- “待开盘”蓝色、“预售中”警告色；
- 分割线 `50%` 透明度；
- 介绍框无标题；
- 页面与弹层无横向溢出。

**Step 3: Update documentation**

同步复用边界、项目状态、旧设计修订、计划索引和本计划执行证据。

**Step 4: Commit**

只暂存本次相关文件：

```bash
git add src/shared/token-ranking/TokenRankingDetailDialog.tsx src/styles/components.css tests/unit/token-ranking-panel.test.tsx tests/unit/seo-static-assets.test.ts docs
git commit -m "feat(ranking): refine token detail header"
```

不得提交 `.superpowers/` 和 `public` 根目录既有未跟踪 SVG。

## 执行结果

- TDD RED：定向测试首次运行得到 `2 failed / 9 passed`，失败点分别覆盖标题栏身份区与旧状态样式。
- TDD GREEN：完成实现后，两个定向测试文件共 `11 passed`。
- 完整校验：最终 `pnpm run check` 通过，共 `187` 个测试文件、`1048` 个测试、`468` 个 i18n key，并通过 TypeScript、Vite 构建、生产日志扫描与首屏运行时检查。
- 校验修正：完整校验发现已移除标题遗留的中繁文案 key，删除后重新执行完整校验通过；首次全量测试中的两个并发超时用原命令分别复跑均通过，最终全量复跑无超时。
- PC 浏览器验收：弹层宽 `520px`；标题栏高 `52px`，上内边距 `8px`；头像 `44×44px`；币符为 `16px/20px`、最多两行且最大高 `40px`；状态角标不覆盖头像；分割线计算透明度为 `0.5`；待开盘与预售中分别显示蓝色和警告色；无横向溢出。
- 移动端浏览器验收：在 `390×844` 视口下，弹层宽 `375px`；头像、币符、关闭按钮保持同排；状态角标不重叠；介绍框无标题；页面与弹层无横向溢出。
- 浏览器控制台验收：错误日志数量为 `0`。
