# MomoSwap Token Selector Pancake-Style Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 将 MomoSwap 当前基础版选择代币弹层升级为接近 PancakeSwap 的精致代币选择体验，并保持静态构建轻量、暗夜/明亮主题兼容、移动端可用。

**Architecture:** 保留现有 Preact + TypeScript + 纯 CSS 架构，不引入重型 UI 框架。以 `TokenSelector` 为主弹层，新增少量可复用展示组件和纯函数工具，继续复用本地链/代币图标、RouteFi 代币列表和自定义代币管理能力。

**Tech Stack:** Vite static build, Preact, TypeScript, viem, plain CSS variables, Vitest, Playwright.

---

## 参考结论

当前 PancakeSwap 选择代币弹层的关键体验点：

- 居中弹层，宽度约 420px，顶部标题为当前方向，例如 `From`。
- 顶部有大搜索框，placeholder 为 `Search name / address`，右侧有清空/辅助图标。
- 搜索框下方显示当前网络，例如 `Network: BNB Chain`。
- 网络行以圆形链图标 chip 展示常用链，当前链突出显示，超出链用 `+N` 收纳。
- 列表先显示 `Popular Tokens` 分组，再展示代币行。
- 每个代币行包含：代币图标、右下角小链徽标、symbol、name、chain name、选中状态图标。
- 行高约 54px，hover 面积大，文本层级明确，适合移动端点击。

MomoSwap 不需要完整复制 PancakeSwap 的复杂跨链资产池，但应复刻它的“搜索 + 网络 + 热门 + 代币行视觉层级”。

---

## V1.3 范围

### 必做

| 模块 | 功能 | 说明 |
|---|---|---|
| 弹层视觉 | Pancake 风格代币选择弹层 | 圆角面板、清晰标题、搜索框、分组标题、舒适列表间距 |
| 搜索 | 支持 symbol/name/address | 输入后即时过滤；地址搜索未命中时展示导入入口 |
| 网络行 | 显示当前链和链图标 chip | 复用 `getChainAsset`，当前链高亮 |
| 热门代币 | 顶部展示当前链热门 token | 例如 BNB/WBNB/USDT/USDC，按后端列表存在性过滤 |
| 代币头像组件 | 统一 token 头像 + 链徽标 | 默认问号头像、原生币头像、未知 token fallback 都走同一组件 |
| 代币行 | 图标 + 链徽标 + symbol/name/chain | 复用本地 token fallback，保持无外链图片 |
| 当前选中 | 当前输入/输出代币标记 | 选中行右侧显示 check 或 `已选择` 状态 |
| 自定义代币 | 保留导入/管理 | 自定义代币显示 `自定义` badge 和风险提示入口 |
| i18n | 中英文键补齐 | 移除硬编码弹层文案 |
| 主题 | 暗夜/明亮适配 | 使用 CSS 变量，不新增主题库 |
| 无障碍 | ESC 关闭、focus 管理、aria | 弹层打开后聚焦搜索框，按钮有 aria-label |
| 测试 | 单测 + E2E | 覆盖搜索、热门、导入入口、选中态、移动端 |

### 暂不做

| 功能 | 原因 |
|---|---|
| 远程 token logo 拉取 | 会增加首屏不确定性和外部依赖 |
| 虚拟列表库 | 当前 token 数量有限，先用轻量滚动列表 |
| 多链真实切换 | 当前 swap 仍以页面 `chainId` 为主，链切换由 Header 网络弹层负责 |
| Pancake 的完整 token list 管理体系 | 过重，V1.3 只保留本地自定义代币管理 |

---

## 设计方案

### 弹层结构

```text
Backdrop
└── TokenSelectorDialog
    ├── Header
    │   ├── title: 选择支付代币 / 选择接收代币
    │   └── close icon button
    ├── SearchBox
    │   ├── search icon
    │   ├── input
    │   └── clear icon button
    ├── NetworkStrip
    │   ├── Network: BNB Chain
    │   └── chain chips
    ├── PopularTokens
    │   └── token rows
    ├── AllTokens
    │   └── token rows
    └── FooterActions
        ├── 导入代币
        └── 管理代币
```

### 视觉方向

- 保持 MomoSwap 当前偏交易工具的沉稳风格，不做营销页式大装饰。
- 弹层宽度桌面 `420px-460px`，移动端占满宽度但保留 `16px` 边距。
- 搜索框视觉权重最高，使用 40px-44px 高度。
- 热门代币和全部代币用清晰分组标题，不使用卡片套卡片。
- 代币行 hover 仅改变背景/描边，不做大幅动画。
- 动效控制在 `150ms-220ms`，只用于弹层进入、hover 和清空按钮。

### 资产策略

- 链图标：继续使用 `src/assets/asset-manifest.ts` 的 `getChainAsset`。
- 代币图标：继续使用 `getTokenAsset`，未知 token 走 fallback。当前默认问号头像应作为统一 fallback，不在业务组件里单独写死。
- 代币头像统一封装为 `TokenAvatar` 组件，内部负责 token logo、右下角链徽标、尺寸、alt、fallback。
- 链徽标：由 `TokenAvatar` 在 token 图标右下角叠加 16px 小链图标，其他组件不能重复实现叠加逻辑。
- 不从运行时远程加载 Pancake 图片，避免静态站点首屏慢和图片失败。

---

## Task 1: 计划审核后创建选择器模型工具

**Files:**
- Create: `src/tokens/token-selector-model.ts`
- Test: `src/tests/token-selector-model.test.ts`

**Step 1: 写失败测试**

覆盖：

- `filterTokens(tokens, query)` 支持 symbol/name/address。
- 空 query 返回原始顺序。
- `getPopularTokens(tokens, chainId)` 只返回当前链存在的热门代币。
- 自定义代币参与搜索，但不进入默认热门列表。

**Step 2: 实现纯函数**

建议类型：

```ts
export interface TokenSelectorRow {
  token: Token;
  selected: boolean;
  popular: boolean;
}
```

实现注意：

- 地址统一 `toLowerCase()` 比较。
- 搜索 trim 后再匹配。
- 对非显而易见的热门代币排序逻辑加简体中文注释。

**Step 3: 验证**

Run:

```bash
npm run test:unit -- src/tests/token-selector-model.test.ts
```

Expected: 新测试通过。

**Step 4: Commit**

```bash
git add src/tokens/token-selector-model.ts src/tests/token-selector-model.test.ts
git commit -m "feat: add token selector model"
```

---

## Task 2: 创建统一 TokenAvatar 组件

**Files:**
- Create: `src/ui/TokenAvatar.tsx`
- Modify: `src/styles/index.css`
- Test: `src/tests/token-avatar.test.tsx`

**Step 1: 写失败测试**

覆盖：

- 传入普通 token 时显示 token 图标。
- 传入未知 token 时显示 `getTokenAsset` 返回的默认问号 fallback。
- 默认展示右下角链徽标。
- `showChainBadge={false}` 时不展示链徽标。
- `size="sm" | "md" | "lg"` 输出稳定 class，便于在弹层、swap 面板、管理弹层复用。

**Step 2: 实现组件**

建议 props：

```ts
interface TokenAvatarProps {
  token: Token;
  size?: 'sm' | 'md' | 'lg';
  showChainBadge?: boolean;
  className?: string;
}
```

实现要求：

- 内部调用 `getTokenAsset(token.chainId, token.address, token.symbol)`。
- 内部调用 `getChainAsset(token.chainId)` 生成右下角链徽标。
- 头像图片 `alt` 使用 token symbol，链徽标 `alt` 为空，避免读屏重复。
- 对“为什么头像和链徽标封装在一起”加一条简体中文注释，避免后续开发又在列表行里重复叠加。

**Step 3: 新增样式**

建议 class：

```css
.token-avatar
.token-avatar.sm
.token-avatar.md
.token-avatar.lg
.token-avatar-image
.token-avatar-chain
```

样式要求：

- 主头像圆形，`object-fit: cover`。
- 链徽标绝对定位右下角，有 1px-2px 面板背景描边，保证暗夜/明亮主题都清晰。
- 默认问号 fallback 不额外变色，保持用户提供的灰色问号视觉。

**Step 4: 验证**

Run:

```bash
npm run test:unit -- src/tests/token-avatar.test.tsx
```

Expected: 新测试通过。

**Step 5: Commit**

```bash
git add src/ui/TokenAvatar.tsx src/styles/index.css src/tests/token-avatar.test.tsx
git commit -m "feat: add token avatar component"
```

---

## Task 3: 重构 TokenSelector 弹层结构

**Files:**
- Modify: `src/ui/TokenSelector.tsx`
- Modify: `src/ui/SwapPage.tsx`
- Test: `src/tests/swap-page.test.tsx`

**Step 1: 补测试**

覆盖：

- 打开选择代币弹层后搜索框自动存在。
- 搜索 `USDT` 后只显示匹配代币。
- 当前已选 token 行有选中标记。
- 点击导入/管理仍会打开原有弹层。

**Step 2: 修改 props**

建议新增：

```ts
selectedToken?: Token;
chainId: number;
```

`SwapPage` 传入：

- 支付侧：`selectedToken={tokenIn}`
- 接收侧：`selectedToken={tokenOut}`
- `chainId={chainId}`

**Step 3: 实现弹层结构**

包含：

- header
- search box
- network strip
- popular section
- all tokens section
- footer actions
- 所有代币头像必须使用 `TokenAvatar`，不能在 `TokenSelector` 内直接拼 `img + chain badge`

注意：

- 代码中涉及搜索、地址匹配、热门代币计算的非显而易见逻辑需要加简体中文注释。
- 关闭按钮不要再显示纯文本 `x`，改为熟悉的关闭符号按钮并保留 `aria-label`。

**Step 4: 验证**

Run:

```bash
npm run test:unit
```

Expected: 单测全部通过。

**Step 5: Commit**

```bash
git add src/ui/TokenSelector.tsx src/ui/SwapPage.tsx src/tests/swap-page.test.tsx
git commit -m "feat: redesign token selector structure"
```

---

## Task 4: 增强 Import / Manage 弹层一致性

**Files:**
- Modify: `src/ui/ImportTokenDialog.tsx`
- Modify: `src/ui/ManageTokensDialog.tsx`
- Test: `src/tests/custom-tokens.test.ts`

**Step 1: 补测试或扩展现有测试**

覆盖：

- 自定义代币列表显示 symbol、name、address。
- 移除按钮仍可用。
- 导入弹层保留风险提示。

**Step 2: 视觉结构统一**

把导入/管理弹层改成同一套 dialog header / body / footer 结构：

- 导入：地址输入 + 风险提示 + 确认按钮。
- 管理：自定义代币列表 + 空状态。
- 管理弹层里的自定义代币头像也使用 `TokenAvatar`，保持默认问号头像和链徽标一致。

**Step 3: 验证**

Run:

```bash
npm run test:unit
```

Expected: 单测全部通过。

**Step 4: Commit**

```bash
git add src/ui/ImportTokenDialog.tsx src/ui/ManageTokensDialog.tsx src/tests/custom-tokens.test.ts
git commit -m "feat: align custom token dialogs"
```

---

## Task 5: 样式升级

**Files:**
- Modify: `src/styles/index.css`

**Step 1: 新增 CSS 模块化类名**

建议新增类：

```css
.token-dialog
.token-search
.token-network-strip
.chain-chip
.token-section
.token-row
.token-meta
.token-badge
.token-dialog-footer
```

`TokenAvatar` 的头像样式在 Task 2 已建立，本任务只负责弹层布局和代币行间距，不重复写头像叠加样式。

**Step 2: 暗夜/明亮适配**

要求：

- 所有颜色来自 CSS 变量或少量 `color-mix`。
- 搜索框、链 chip、代币行在亮色和暗色下都清晰。
- 移动端 `max-height` 使用 `min(720px, 92vh)` 或更安全的动态高度。

**Step 3: 交互细节**

- hover/focus-visible 有明确描边。
- 代币行高度稳定，避免列表抖动。
- 选中 token 行右侧显示状态，不挤压 symbol/name。
- 搜索无结果时显示轻量空状态和导入入口。

**Step 4: 验证**

Run:

```bash
npm run build
```

Expected: 构建通过，CSS gzip 体积仍明显低于 30KB budget。

**Step 5: Commit**

```bash
git add src/styles/index.css
git commit -m "style: polish token selector dialog"
```

---

## Task 6: i18n 文案补齐

**Files:**
- Modify: `src/i18n/locales/zh-CN.ts`
- Modify: `src/i18n/locales/en-US.ts`
- Modify: `src/i18n/index.ts`
- Modify: `src/ui/TokenSelector.tsx`
- Modify: `src/ui/ImportTokenDialog.tsx`
- Modify: `src/ui/ManageTokensDialog.tsx`
- Test: `src/tests/i18n.test.ts`

**Step 1: 新增文案分组**

建议新增：

```ts
tokenSelector: {
  selectPay: '选择支付代币',
  selectReceive: '选择接收代币',
  search: '搜索名称或合约地址',
  network: '网络',
  popular: '热门代币',
  all: '全部代币',
  selected: '已选择',
  imported: '自定义',
  importToken: '导入代币',
  manageTokens: '管理代币',
  noResults: '未找到代币',
}
```

**Step 2: 替换硬编码**

替换 `TokenSelector`、`ImportTokenDialog`、`ManageTokensDialog` 内与弹层相关的硬编码文案。

**Step 3: 验证**

Run:

```bash
npm run test:unit -- src/tests/i18n.test.ts
```

Expected: 中英文 key 均可读取。

**Step 4: Commit**

```bash
git add src/i18n src/ui/TokenSelector.tsx src/ui/ImportTokenDialog.tsx src/ui/ManageTokensDialog.tsx src/tests/i18n.test.ts
git commit -m "feat: add token selector i18n"
```

---

## Task 7: E2E 覆盖 Pancake 风格选择流程

**Files:**
- Modify: `e2e/custom-token.spec.ts`
- Create or Modify: `e2e/token-selector.spec.ts`

**Step 1: 添加 E2E**

覆盖：

- 打开支付侧代币弹层。
- 搜索 `USDT`。
- 选择 USDT 后弹层关闭，支付侧显示 USDT。
- 再次打开弹层，当前 token 有选中状态。
- token 行显示头像和链徽标；未知 token 使用默认问号头像。
- 搜索未知地址，展示导入入口。
- 移动端 viewport 下弹层可滚动且主按钮不被遮挡。

**Step 2: 验证**

Run:

```bash
npm run test:e2e
```

Expected: E2E 全部通过。

**Step 3: Commit**

```bash
git add e2e/token-selector.spec.ts e2e/custom-token.spec.ts
git commit -m "test: cover token selector redesign"
```

---

## Task 8: 最终审查和文档更新

**Files:**
- Modify: `docs/v1-validation-report.md`
- Modify: `docs/performance-budget.md`

**Step 1: 完整验证**

Run:

```bash
npm run check
npm run test:e2e
```

Expected:

- 单测通过。
- E2E 通过。
- 构建通过。
- JS/CSS gzip 体积仍在预算内。

**Step 2: 手动 UI 检查**

检查：

- 桌面 1240px：弹层居中、列表高度合理、搜索框清晰。
- 移动 390px：弹层不溢出、列表可滚动、按钮可点击。
- 暗夜模式：背景、边框、hover、选中态清晰。
- 明亮模式：搜索框、chip、badge 对比度足够。

**Step 3: 更新文档**

记录：

- 新增 token selector E2E 数量。
- 最新 build gzip 体积。
- 选择代币弹层升级范围。

**Step 4: 最终提交**

```bash
git add docs/v1-validation-report.md docs/performance-budget.md
git commit -m "docs: record token selector validation"
```

---

## 验收标准

- 选择代币弹层视觉接近 PancakeSwap 的结构和精致度，但保持 MomoSwap 自己的颜色体系。
- 搜索、选择、导入、管理功能都正常。
- 当前选择 token 有明确标记。
- 代币图标带链徽标，未知 token 有 fallback。
- 所有出现“代币头像 + 链徽标”的位置统一使用 `TokenAvatar`，默认问号头像不在业务组件里重复处理。
- 暗夜/明亮模式都可读。
- 移动端不溢出、不遮挡关键交互。
- 不新增重型 UI 依赖。
- 生产构建仍为静态 HTML/CSS/JS。
- `npm run check` 和 `npm run test:e2e` 通过。

---

## 风险和处理

| 风险 | 处理 |
|---|---|
| token 列表变长导致滚动卡顿 | 先用 memoized filter；若未来超过数千条再考虑轻量虚拟列表 |
| 自定义 token 地址过长挤压布局 | address 使用中间截断或单行 ellipsis |
| 亮色/暗色颜色不一致 | 全部样式绑定 CSS 变量，最终手动检查双主题 |
| 搜索地址和导入流程冲突 | 未命中时只显示导入入口，不自动导入 |
| 多链 chip 被误解为切链 | 文案明确显示当前网络；V1.3 不在 token 弹层内真实切链 |

---

## 建议执行顺序

1. 先做 `Task 1 + Task 2 + Task 3`，确认模型、头像组件和选择器主体结构。
2. 再做 `Task 4 + Task 5`，统一自定义代币弹层并集中打磨视觉。
3. 然后补 `Task 6 + Task 7`，完成国际化和 E2E。
4. 最后执行 `Task 8` 做审查、体积记录和文档更新。
