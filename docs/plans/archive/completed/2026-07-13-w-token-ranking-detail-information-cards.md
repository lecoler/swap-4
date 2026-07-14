# Token Ranking Detail Information Cards Implementation Plan

> **For Codex:** REQUIRED SUB-SKILL: Use executing-plans to implement this plan task-by-task.

**Goal:** 将代币榜单详情弹层改为无可见标题、状态位于币符下方、合约与社群统一信息框、介绍独立背景框，并为跳转和复制提供一致交互。

**Architecture:** 继续复用 `BaseDialog`、`CopyIconButton` 与现有榜单 view model，只给基础弹层增加默认关闭的 `hideTitle` 展示选项。详情弹层在自身文件内通过轻量 `DetailInfoRow` 统一合约、X、Telegram、QQ 和其他链接，不新增依赖；五个 48×48 PNG 统一存放在榜单详情专属静态资源目录。

**Tech Stack:** Preact 10、TypeScript 5、Vite 7、Vitest 4、Testing Library、全局 CSS、PNG 静态资源、Control Chrome、pnpm

---

### Task 1: 锁定无标题弹层契约

**Files:**
- Modify: `tests/unit/base-dialog.test.tsx`
- Modify: `src/shared/components/BaseDialog.tsx`
- Modify: `src/styles/components.css`

**Step 1: Write the failing test**

新增 `hideTitle` 用例，断言 `role="dialog"` 仍使用 `title` 作为无障碍名称、DOM 不渲染标题 `h2`，关闭按钮仍存在。

**Step 2: Run test to verify it fails**

Run: `pnpm vitest run tests/unit/base-dialog.test.tsx`

Expected: FAIL，`hideTitle` 尚未隐藏标题。

**Step 3: Write minimal implementation**

给 `BaseDialogProps` 增加 `hideTitle?: boolean`；仅在该值为 `true` 时省略可见标题组，同时保留 `aria-label={ariaLabel ?? title}`。给无标题 header 增加单独类名，使关闭按钮靠右且压缩多余间距。

**Step 4: Run test to verify it passes**

Run: `pnpm vitest run tests/unit/base-dialog.test.tsx`

Expected: PASS。

**Step 5: Commit**

Run: `git add tests/unit/base-dialog.test.tsx src/shared/components/BaseDialog.tsx src/styles/components.css && git commit -m "feat(dialog): support hidden visual titles"`

### Task 2: 规范化详情图标资产

**Files:**
- Create: `public/assets/icons/token-ranking-detail/x.png`
- Create: `public/assets/icons/token-ranking-detail/telegram.png`
- Create: `public/assets/icons/token-ranking-detail/other-link.png`
- Create: `public/assets/icons/token-ranking-detail/qq.png`
- Create: `public/assets/icons/token-ranking-detail/contract.png`
- Modify: `tests/unit/seo-static-assets.test.ts`

**Step 1: Write the failing test**

新增静态资源测试，读取五张 PNG 的 IHDR，断言尺寸均为 `48 × 48` 且使用带 alpha 的 PNG 色彩类型。

**Step 2: Run test to verify it fails**

Run: `pnpm vitest run tests/unit/seo-static-assets.test.ts`

Expected: FAIL，目标资源尚不存在。

**Step 3: Create normalized assets**

复制用户提供的 X、Telegram、website 原图；将已确认的 QQ 与蓝紫渐变六边形生成稿裁切、圆形 alpha 蒙版并缩放到 48×48。验证四角为透明像素，不修改用户源文件。

**Step 4: Run test to verify it passes**

Run: `pnpm vitest run tests/unit/seo-static-assets.test.ts`

Expected: PASS。

**Step 5: Commit**

Run: `git add public/assets/icons/token-ranking-detail tests/unit/seo-static-assets.test.ts && git commit -m "feat(ranking): add normalized detail icons"`

### Task 3: 锁定信息框结构与交互

**Files:**
- Modify: `tests/unit/token-ranking-panel.test.tsx`
- Modify: `src/shared/token-ranking/TokenRankingDetailDialog.tsx`
- Modify: `src/shared/i18n/locales/zh-CN-app.ts`
- Modify: `src/shared/i18n/locales/zh-TW-app.ts`

**Step 1: Write the failing test**

扩充榜单测试数据的 `otherUrls`，打开弹层后断言：没有可见标题；状态与币符位于同一文字容器且状态在后；所有信息行位于同一个 `.token-ranking-detail-info-card`；X、Telegram、其他链接为安全新窗口链接；合约与 QQ 不包装成链接；每一行均有复制按钮；介绍位于独立背景框。

**Step 2: Run test to verify it fails**

Run: `pnpm vitest run tests/unit/token-ranking-panel.test.tsx`

Expected: FAIL，旧结构仍为分散地址、链接和 QQ 行。

**Step 3: Write minimal implementation**

在详情弹层内新增私有 `DetailInfoRow`：左侧 24px 品牌图标，中间标签与单行截断值，右侧复用 `CopyIconButton`；可跳转行只让中间内容成为 `<a target="_blank" rel="noopener noreferrer">`，避免嵌套按钮。合约、QQ 仅复制；X、Telegram、其他链接可跳转并复制。使用 `hideTitle`，把状态移动到币符下方，并保留原始介绍空白格式。

**Step 4: Run test to verify it passes**

Run: `pnpm vitest run tests/unit/token-ranking-panel.test.tsx tests/unit/base-dialog.test.tsx`

Expected: PASS。

**Step 5: Commit**

Run: `git add tests/unit/token-ranking-panel.test.tsx src/shared/token-ranking/TokenRankingDetailDialog.tsx src/shared/i18n/locales/zh-CN-app.ts src/shared/i18n/locales/zh-TW-app.ts && git commit -m "feat(ranking): redesign token detail information"`

### Task 4: 完成紧凑视觉与响应式样式

**Files:**
- Modify: `src/styles/components.css`
- Modify: `tests/unit/seo-static-assets.test.ts`

**Step 1: Write the failing style contract**

断言详情信息框、52px 左右的紧凑行、24px 图标、身份文字纵向排列、介绍背景框和窄屏内边距规则存在。

**Step 2: Run test to verify it fails**

Run: `pnpm vitest run tests/unit/seo-static-assets.test.ts`

Expected: FAIL，样式契约尚未实现。

**Step 3: Implement the styles**

信息框使用统一边框、圆角与分隔线；每行保持图标/内容/复制三列，链接态只通过强调色和外链提示体现。介绍使用较弱背景、边框和舒适行高；移动端保持内容可读且不产生横向滚动。

**Step 4: Run targeted checks**

Run: `pnpm vitest run tests/unit/token-ranking-panel.test.tsx tests/unit/base-dialog.test.tsx tests/unit/seo-static-assets.test.ts`

Expected: PASS。

**Step 5: Commit**

Run: `git add src/styles/components.css tests/unit/seo-static-assets.test.ts && git commit -m "style(ranking): refine detail information card"`

### Task 5: 更新项目文档并完成验收

**Files:**
- Modify: `docs/project-status.md`
- Modify: `docs/frontend-reuse-guide.md`
- Modify: `docs/plans/README.md`
- Modify: `docs/plans/2026-07-13-w-token-ranking-detail-information-cards.md`

**Step 1: Update documentation**

记录 `BaseDialog.hideTitle` 复用边界、详情信息框的跳转/复制规则、图标路径与 QQ 当前只复制不跳转的约束。

**Step 2: Run full verification**

Run: `pnpm run check`

Expected: 单元测试、i18n、TypeScript、Vite build、生产日志和首屏运行时边界全部通过。

**Step 3: Browser acceptance**

使用用户已打开的 Chrome 页面分别验证 PC 与 `390 × 844`：弹层无标题、关闭按钮可用、身份区紧凑、状态在币符下、信息框无横向溢出、链接新窗口属性正确、复制按钮反馈正常、介绍背景框清晰；console 无新增 error。

**Step 4: Record evidence**

把测试数量、构建结果和浏览器测量结果回写本计划，运行 `git diff --check`。

**Step 5: Commit**

Run: `git add docs && git commit -m "docs: record ranking detail dialog delivery"`

## 执行结果

### 提交

- `56c75e9`：`BaseDialog` 新增默认关闭的 `hideTitle`，隐藏可见标题时继续保留弹层无障碍名称和关闭行为。
- `e1e8a80`：加入 X、Telegram、其他链接、QQ 与合约五张 `48 × 48` 带真实 alpha 的 PNG 图标。
- `9cf748c`：详情弹层状态移至币符下方，合约/社群统一为信息卡行，外链支持安全跳转且每行均复用复制按钮，介绍使用独立容器。
- `c1462dc`：完成紧凑信息框、24px 图标、约 49px 行高、介绍背景框与窄屏样式。
- `529a633`：补齐详情信息卡测试节点的 TypeScript 类型约束。

### 自动化验证

- TDD 定向测试：`base-dialog.test.tsx`、`token-ranking-panel.test.tsx`、`seo-static-assets.test.ts` 共 3 个文件、18 个测试通过。
- `pnpm run check`：186 个测试文件、1044 个测试通过；469 个 i18n required keys 通过。
- TypeScript、Vite production build、生产日志扫描和首屏运行时边界检查全部通过。

### Control Chrome 验收

- 默认 PC 视口 `1623 × 1270`：弹层宽 `520px`，没有可见 `h2`，状态位于币符下方；信息框宽 `486px`，四行测试样本总高约 `199.94px`，单行约 `48.73–49.73px`，图标均为 `24 × 24px`，页面与弹层横向溢出均为 `0`。
- 合约复制按钮点击后 `data-copied=true` 且出现“已复制”反馈；X 与 Telegram 行均为 `target="_blank"`、`rel="noopener noreferrer"`，合约与 QQ 没有错误包装为链接。
- 移动端 `390 × 844`：底部弹层宽 `375px`、信息框宽 `341px`，正文区域可纵向滚动，页面与弹层横向溢出均为 `0`；关闭后页面 `dialog` 数量恢复为 `0`。
- 验收后已恢复默认视口并关闭详情弹层；最近 100 条控制台日志 error 为 `0`，保留用户原有 MuskSwap 标签页。

### 2026-07-13 图标与 QQ 跳转后续修订

- X、Telegram、其他链接图标已统一透明内边距；静态测试除 48×48 RGBA 外，继续约束高不透明有效内容宽高不小于 45px。
- QQ 行不再是“仅复制”：前端依据 user agent 选择移动 `mqqapi://` 或桌面 `tencent://`，桌面 payload 使用包含群号的 JSON 文本完整大写 Hex 编码；自定义协议不使用 `_blank`，右侧复制按钮保持不变。
- 具体实现、TDD 红绿证据和 Chrome 验收见 `docs/plans/2026-07-13-token-ranking-detail-icon-and-qq-link.md`。

### 2026-07-13 弹层视觉精修后续修订

- 状态从币符下方移至弹层左上角，继续复用原有状态语义色；币符身份区不再保留第二份状态节点。
- 合约与社群正文统一为不可点击的内容列；可跳转行在右侧 actions 中依次提供外跳和复制操作。外跳图标使用用户 SVG 的 `currentColor` mask，HTTPS 链接保留 `_blank`/`noopener noreferrer`，QQ 协议不设置 `_blank`。
- PC/移动端合约字号分别为 `11px`/`10px`；信息框分隔线加深；介绍标题缩为 `13px`，介绍框改用 accent/panel 混色以区别信息框。
- 具体 TDD、Chrome 测量和完整校验结果见 `docs/plans/2026-07-13-w-token-ranking-detail-dialog-polish.md`。

### 2026-07-14 标题栏布局后续修订

- 详情弹层不再使用 `hideTitle`：头像通过 `BaseDialog.leadingAction` 与可见币符标题、关闭按钮同排，`ariaLabel` 继续保留“币符 + 详情”。
- 币符为 `16px/20px`、最多两行并限制在头像高度内；状态仍固定左上角，“待开盘”改用 `--tech-blue`，“预售中”继续使用 `--warn`。
- 信息框分割线在既有混色上增加 `50%` 透明度，介绍框删除可见标题。
- 具体实现与验收见 `docs/plans/2026-07-14-w-token-ranking-detail-header-layout.md`。
