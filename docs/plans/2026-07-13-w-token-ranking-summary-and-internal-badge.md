# Token Ranking Summary and Internal Badge Implementation Plan

> **For Codex:** 按任务顺序执行；使用测试驱动开发，先观察预期失败，再写最小实现。

**Goal:** 在 PC 端用固定 `32px` 高度展示最多两行榜单详情摘要，并为 `isInternal === true` 的代币增加左上角“内盘”角标，同时提供多个可见测试数据样本。

**Architecture:** 保持 `ActiveStaticTokenRankingItem`、运行时静态数据加载和榜单事件接口不变。`TokenRankingCard` 只增加条件角标节点；全局组件 CSS 负责固定高度双行截断和左右角标布局；当前 BSC 测试资源负责提供可视样本。移动端继续复用现有短详情按钮。

**Tech Stack:** Preact 10、TypeScript 5、Vite 7、Vitest 4、Testing Library、全局 CSS、Control Chrome、pnpm

---

### Task 1: 用测试锁定内盘角标行为

**Files:**
- Modify: `tests/unit/token-ranking-panel.test.tsx`

**Step 1: 编写失败测试**

在已有榜单卡片数据中增加 `isInternal: true`，断言卡片出现 `.token-ranking-internal-badge` 和本地化“内盘”文本；再渲染 `false` 与省略字段两种数据，断言均不出现角标。

**Step 2: 运行测试确认失败**

Run:

```bash
pnpm vitest run tests/unit/token-ranking-panel.test.tsx
```

Expected: FAIL，组件尚未渲染内盘角标。

**Step 3: 提交测试**

```bash
git add tests/unit/token-ranking-panel.test.tsx
git commit -m "test(ranking): define internal badge visibility"
```

### Task 2: 用契约测试锁定双行摘要和测试数据

**Files:**
- Modify: `tests/unit/seo-static-assets.test.ts`
- Modify: `tests/unit/static-token-ranking-data.test.ts`

**Step 1: 编写摘要样式失败测试**

扩展现有静态 CSS 契约，断言摘要按钮固定或限制为 `32px`，摘要文本包含两行截断所需的 `display: -webkit-box`、`-webkit-line-clamp: 2`、`-webkit-box-orient: vertical`、正常换行和溢出隐藏。

**Step 2: 编写榜单测试数据失败测试**

读取当前 BSC 榜单测试资源，断言至少 3 个条目为 `isInternal: true`，且这些条目覆盖至少两种 `status`。

**Step 3: 运行测试确认失败**

Run:

```bash
pnpm vitest run tests/unit/seo-static-assets.test.ts tests/unit/static-token-ranking-data.test.ts
```

Expected: FAIL，摘要仍为单行且测试资源没有内盘条目。

**Step 4: 提交测试**

```bash
git add tests/unit/seo-static-assets.test.ts tests/unit/static-token-ranking-data.test.ts
git commit -m "test(ranking): define summary and internal data contract"
```

### Task 3: 实现角标与双行摘要

**Files:**
- Modify: `src/shared/token-ranking/TokenRankingCard.tsx`
- Modify: `src/styles/components.css`
- Modify: `src/shared/i18n/locales/zh-CN-app.ts`
- Modify: `src/shared/i18n/locales/zh-TW-app.ts`

**Step 1: 条件渲染内盘角标**

仅在 `props.item.isInternal === true` 时渲染：

```tsx
<span class="token-ranking-internal-badge">{t('Internal listing')}</span>
```

`false` 和字段缺失均不渲染，不新增点击行为。

**Step 2: 补齐本地化**

在 shared App 语言包中新增唯一英文键 `Internal listing`：简体中文为“内盘”，繁体中文为“內盤”。

**Step 3: 实现左上角角标**

角标绝对定位在卡片左上角，沿用主题色、边框和圆角 token。卡片信息区统一预留少量顶部空间，确保角标不遮挡头像，且同一行卡片高度一致。

**Step 4: 实现固定高度双行摘要**

PC 摘要按钮固定为 `32px`，只保留水平 padding；摘要正文使用两行 `-webkit-line-clamp` 和约 `14px` 行高，最大文字高度不超过 `28px`。不修改 `.token-ranking-buy` 的宽度、字号、padding 或高度规则。

`max-width: 1280px` 断点继续隐藏摘要正文并显示 `.token-ranking-summary-compact`，不改变移动端“详情 / 购买”布局。

**Step 5: 运行组件与国际化测试**

Run:

```bash
pnpm vitest run tests/unit/token-ranking-panel.test.tsx tests/unit/seo-static-assets.test.ts
pnpm run check:i18n
```

Expected: 组件、样式契约和国际化全部 PASS。

**Step 6: 提交实现**

```bash
git add src/shared/token-ranking/TokenRankingCard.tsx src/styles/components.css src/shared/i18n/locales/zh-CN-app.ts src/shared/i18n/locales/zh-TW-app.ts
git commit -m "feat(ranking): add internal badge and two-line summary"
```

### Task 4: 增加可见内盘测试数据

**Files:**
- Modify: `public/testResources/data/token-ranking/56.467d5edf3aa632d8353c1b7f0ae682f721e37e980fb7ec7f43c3bf84c2611572.json`

**Step 1: 选择样本**

从当前榜单中选择 3 个分布在不同位置、覆盖至少两种状态的代币，把现有 `isInternal: false` 改为 `true`。其余条目保持 `false`。

**Step 2: 运行静态数据测试**

Run:

```bash
pnpm vitest run tests/unit/static-token-ranking-data.test.ts
```

Expected: PASS，Schema 仍通过且存在至少 3 个内盘样本、覆盖至少两种状态。

**Step 3: 提交测试数据**

```bash
git add public/testResources/data/token-ranking/56.467d5edf3aa632d8353c1b7f0ae682f721e37e980fb7ec7f43c3bf84c2611572.json
git commit -m "testdata(ranking): mark sample tokens as internal"
```

### Task 5: 更新项目文档

**Files:**
- Modify: `docs/project-status.md`
- Modify: `docs/frontend-reuse-guide.md`
- Modify: `docs/plans/2026-07-13-w-token-ranking-compact-three-column-layout.md`

**Step 1: 更新状态与复用规则**

记录 PC 摘要固定 `32px` 两行截断、移动端短详情按钮、`isInternal === true` 左上角角标和缺失字段不推断为外盘的规则。

**Step 2: 更新旧布局完成记录**

在紧凑三列计划末尾补充本次修订，明确旧的“PC 单行摘要”已被双行规则替代。

**Step 3: 检查并提交**

Run:

```bash
git diff --check -- docs/project-status.md docs/frontend-reuse-guide.md docs/plans/2026-07-13-w-token-ranking-compact-three-column-layout.md
```

Expected: 无输出，exit 0。

```bash
git add docs/project-status.md docs/frontend-reuse-guide.md docs/plans/2026-07-13-w-token-ranking-compact-three-column-layout.md
git commit -m "docs: record ranking internal badge behavior"
```

### Task 6: 完整自动化与 Chrome 验收

**Files:**
- Verify only

**Step 1: 运行定向测试**

Run:

```bash
pnpm vitest run tests/unit/token-ranking-panel.test.tsx tests/unit/seo-static-assets.test.ts tests/unit/static-token-ranking-data.test.ts
```

Expected: PASS，0 failed。

**Step 2: 运行完整项目检查**

Run:

```bash
pnpm run check
```

Expected: 单元测试、国际化、TypeScript、生产构建、生产日志和首屏运行时边界全部 exit 0。

**Step 3: 使用 Control Chrome 验证 PC**

在用户已打开的本地页面测量：摘要按钮为 `32px`，摘要正文最多两行且无溢出；购买按钮仍约 `78 × 32px`；至少 3 张卡片显示左上角“内盘”，头像和右上状态角标不被覆盖；页面无横向溢出和新增 console error。

**Step 4: 使用 Control Chrome 验证移动端**

在约 `390 × 844` 视口验证摘要正文隐藏、详情短按钮保留、三列布局和两个角标无重叠。打开并关闭一次详情弹窗，不点击购买、不触发钱包或交易。

**Step 5: 复核工作区和提交**

Run:

```bash
git log -8 --oneline
git status --short
```

Expected: 本任务改动均已提交；只保留任务开始前已有的 `.superpowers/` 和 `public` 未跟踪 SVG 文件。

## 执行结果

### 提交

- `fb559de`：新增内盘角标显示、双行摘要样式和内盘测试数据契约。
- `31be66e`：实现仅 true 显示的左上角内盘角标、PC 固定 32px 双行摘要和中繁文案。
- `49e1838`：将 QLM、FIST、UPEPE 设为内盘测试样本，覆盖已开盘、待开盘和预售状态，并同步内容寻址文件、Manifest 与生成脚本。

### 自动化验证

- 定向测试：`token-ranking-panel.test.tsx`、`seo-static-assets.test.ts`、`static-token-ranking-data.test.ts` 共 3 个文件、14 个测试通过。
- `pnpm run check`：186 个测试文件、1041 个测试通过。
- i18n key check：466 个必需 key 通过。
- TypeScript `tsc --noEmit`、Vite production build、生产日志扫描和首屏运行时边界检查全部通过。

### Control Chrome 验收

- `1440 × 1000`：14 张榜单卡片中 3 张显示“内盘”；首张摘要为 `136 × 32px`，正文可视高度 `28px`、行高 `14px`、line clamp 为 2；购买按钮保持 `78 × 32px`；内盘角标不与头像或右上状态角标重叠；页面无横向溢出。
- `390 × 844`：榜单首行 3 张；卡片约 `105.66 × 87.19px`；摘要正文隐藏并显示“详情”，详情和购买按钮均约 `43.83 × 26px`；两个角标无重叠，页面无横向溢出。
- 移动端详情入口可以打开并关闭详情弹窗；未点击购买、未连接钱包、未签名或广播交易。
- 读取最近 100 条控制台日志，error 为 0；验收后已恢复默认浏览器视口并保留当前 MuskSwap 标签页。

## 2026-07-13 展开提示修订

- PC 摘要会把说明中的显式换行和连续空白归一为单空格，但详情弹窗继续展示原始完整说明。
- 原摘要右侧箭头已替换为第二行右下角的超链接色“...展开”；摘要仍为固定 `32px`、最多两行，购买按钮尺寸不变。
- `1280px` 及以下继续隐藏摘要正文和展开提示，只显示原有“详情”短按钮。
