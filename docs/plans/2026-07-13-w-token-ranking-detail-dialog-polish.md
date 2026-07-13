# Token Ranking Detail Dialog Polish Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 完成代币榜单详情弹层状态角标、右侧外跳操作、移动端地址字号和信息层级视觉精修。

**Architecture:** 继续复用 `TokenRankingDetailDialog`、`CopyIconButton` 和现有详情图标目录。信息正文统一为非链接内容，外跳 `<a>` 与复制按钮进入独立操作容器；用户 SVG 作为 CSS mask 随主题着色，样式只落在榜单详情命名空间。

**Tech Stack:** Preact、TypeScript、CSS、Vitest、Testing Library、Vite、Control Chrome

---

### Task 1: 锁定结构与视觉契约

**Files:**
- Modify: `tests/unit/token-ranking-panel.test.tsx`
- Modify: `tests/unit/seo-static-assets.test.ts`

1. 修改组件测试，断言状态使用左上角专属 class 且币符容器内没有状态；外跳链接和复制按钮位于同一 actions 容器，正文没有内联 `↗`。
2. 修改静态资源测试，断言 `open-external.svg` 安全存在，并锁定 action grid、合约字号、介绍标题、分隔线和介绍背景规则。
3. 运行两个测试文件，确认因新结构、资源和 CSS 尚未实现而失败。

### Task 2: 实现弹层精修

**Files:**
- Create: `public/assets/icons/token-ranking-detail/open-external.svg`
- Modify: `src/shared/token-ranking/TokenRankingDetailDialog.tsx`
- Modify: `src/styles/components.css`

1. 安全整理用户 SVG，保留 path 和 24×24 viewBox，补充 `fill="currentColor"`。
2. 把状态移动为弹层左上角角标；把外跳链接移入右侧 actions 容器，外跳图标通过 CSS mask 渲染。
3. 调整信息行 action 列、移动端合约字体、“代币介绍”标题、分隔线和介绍背景色。
4. 运行定向测试确认通过。

### Task 3: 验证、文档和提交

**Files:**
- Modify: `docs/frontend-reuse-guide.md`
- Modify: `docs/project-status.md`
- Modify: `docs/plans/README.md`
- Modify: `docs/superpowers/specs/2026-07-13-token-ranking-detail-dialog-information-cards-design.md`
- Modify: `docs/plans/2026-07-13-w-token-ranking-detail-information-cards.md`
- Modify: `docs/plans/2026-07-13-w-token-ranking-detail-dialog-polish.md`

1. 执行 `pnpm run check` 与 `git diff --check`。
2. 使用已打开的 Chrome 页面验证桌面端和 `390×844`：状态角标、外跳/复制操作、合约文本、标题、分隔线、背景层级、无横向溢出且 console error 为 0。
3. 更新项目状态、复用规则、设计修订和计划索引。
4. 只暂存本次相关文件并提交。
