# Token Ranking Expand Hint Implementation Plan

> **For Codex:** 按测试驱动顺序执行，先观察失败，再写最小实现。

**Goal:** 将 PC 榜单详情摘要右侧箭头替换为第二行右下角的超链接色“...展开”，并归一化预览文本中的换行和连续空白。

**Architecture:** `TokenRankingCard` 只对卡片预览生成单空格归一化字符串，详情弹窗继续接收原始数据。摘要按钮新增非交互提示节点，CSS 负责两行截断、尾部渐变遮罩和窄屏隐藏；购买、弹窗和移动端短详情行为保持不变。

**Tech Stack:** Preact 10、TypeScript 5、Vite 7、Vitest 4、Testing Library、全局 CSS、Control Chrome、pnpm

---

### Task 1: 用测试锁定摘要 DOM 和文本归一化

**Files:**
- Modify: `tests/unit/token-ranking-panel.test.tsx`

1. 将测试说明改为包含 CRLF、换行和连续空格的文本。
2. 断言 `.token-ranking-summary-copy` 只包含单空格归一化文本。
3. 断言摘要按钮包含 `.token-ranking-summary-expand` 和“Expand/展开”，且不含 `.chevron-icon`。
4. 保留详情弹窗展示原始说明、详情与购买互不串扰的断言。
5. 运行 `pnpm vitest run tests/unit/token-ranking-panel.test.tsx`，确认先失败。
6. 提交测试：`test(ranking): define expand hint behavior`。

### Task 2: 用样式契约锁定 PC/移动端边界

**Files:**
- Modify: `tests/unit/seo-static-assets.test.ts`

1. 断言 `.token-ranking-summary-expand` 使用绝对定位和 `var(--accent)`。
2. 断言窄屏规则隐藏 `.token-ranking-summary-expand`。
3. 保留摘要 `32px` 和两行截断契约。
4. 运行定向测试确认失败，并与 Task 1 测试一起提交。

### Task 3: 实现归一化预览和“...展开”

**Files:**
- Modify: `src/shared/token-ranking/TokenRankingCard.tsx`
- Modify: `src/styles/components.css`
- Modify: `src/shared/i18n/locales/zh-CN-app.ts`
- Modify: `src/shared/i18n/locales/zh-TW-app.ts`

1. 新增局部 `buildSummary`，对非空说明执行 `trim().replace(/\s+/gu, ' ')`，空说明使用现有 fallback。
2. 删除摘要按钮内 `.chevron-icon`，新增 `<span class="token-ranking-summary-expand">...{t('Expand')}</span>`。
3. 摘要按钮改为相对定位，正文保留两行截断；提示绝对定位在右下角，使用 `var(--accent)` 和与卡片背景相容的左侧渐变遮罩。
4. 在 `max-width: 1280px` 隐藏展开提示，继续显示移动端 `.token-ranking-summary-compact`。
5. 添加 `Expand` 的简中“展开”和繁中“展開”翻译。
6. 运行组件、样式契约和 i18n 检查，确认通过。
7. 提交实现：`feat(ranking): add inline expand hint`。

### Task 4: 更新文档

**Files:**
- Modify: `docs/project-status.md`
- Modify: `docs/frontend-reuse-guide.md`
- Modify: `docs/plans/2026-07-13-w-token-ranking-summary-and-internal-badge.md`
- Modify: `docs/plans/README.md`

记录预览空白归一化、PC“...展开”视觉提示、移动端不变和完整说明仍由详情弹窗展示的边界；使用 `git diff --check` 验证并提交。

### Task 5: 完整验证与 Chrome 验收

1. 运行 `pnpm vitest run tests/unit/token-ranking-panel.test.tsx tests/unit/seo-static-assets.test.ts`。
2. 运行完整 `pnpm run check`。
3. Control Chrome PC 验证摘要高 `32px`、购买约 `78 × 32px`、DOM 预览无换行、“...展开”位于第二行右下角且使用强调色。
4. `390 × 844` 验证正文和展开提示隐藏、三列和“详情 / 购买”保持不变；打开并关闭详情弹窗。
5. 检查横向溢出和 console error，恢复默认视口并保留当前标签页。
6. 把测试数量和测量值回写本计划，提交文档；确认只剩用户原有未跟踪文件。

## 执行结果

### 提交

- `c1fc1f5`：新增摘要空白归一化、“...展开”、无箭头及响应式隐藏契约测试。
- `05ec04a`：实现预览空白归一化、右下角“...展开”和简繁翻译。

### 自动化验证

- 定向测试：`token-ranking-panel.test.tsx`、`seo-static-assets.test.ts` 共 2 个文件、9 个测试通过。
- `pnpm run check`：186 个测试文件、1042 个测试通过。
- i18n key check：467 个必需 key 通过。
- TypeScript、Vite production build、生产日志扫描和首屏运行时边界检查全部通过。

### Control Chrome 验收

- `1440 × 1000`：摘要保持 `136 × 32px`，购买按钮保持 `78 × 32px`；预览文本不含 CR/LF/Tab，正文可视高度 `28px`、line clamp 为 2；箭头已移除，“...展开”位于第二行右下角、使用 `--accent` 颜色且完整位于摘要按钮内；页面无横向溢出。
- `390 × 844`：榜单首行 3 张；摘要正文和展开提示隐藏，继续显示“详情”；详情和购买按钮均约 `43.83 × 26px`；详情弹窗可打开和关闭，页面无横向溢出。
- 最近 100 条控制台日志 error 为 0；验收后已恢复默认视口并保留当前 MuskSwap 标签页。
