# MomoSwap Token Selector Polish V1.3.3 Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 优化选择代币和管理代币弹层细节：新版默认头像、真实复制降级、统一地址省略、管理页返回、搜索导入空态和全部移除体验。

**Architecture:** 继续沿用现有 `BaseDialog`、`TokenAvatar`、`CopyIconButton` 和 `compactAddress`，只做小范围增强。地址格式、复制逻辑保持组件/工具集中管理，避免各个弹层重复实现。管理代币页通过 `SwapPage` 保存返回来源，实现从选择页进入后可返回上一页。

**Tech Stack:** Vite static build, Preact, TypeScript, viem, plain CSS variables, Vitest, Playwright.

---

## Requirements

| 编号 | 需求 | 处理方式 |
|---|---|---|
| 1 | 使用图 1 最新默认代币头像 | 更新 `src/assets/fallback/token.svg` |
| 2 | 复制按钮抽离成组件，补全真实复制功能 | 增强 `CopyIconButton`，增加 textarea fallback |
| 3 | 管理代币页增加返回按钮 | `ManageTokensDialog` 新增 `onBack`，`SwapPage` 记录来源选择页 |
| 4 | 管理代币列表合约地址放到币符下面 | 调整 JSX 结构和 CSS |
| 5 | 合约地址省略统一抽离，开头 6 位末尾 8 位 | 修改 `compactAddress` 默认参数和测试 |
| 6 | 搜索合约地址找到可导入代币时不显示“未找到代币” | TokenSelector 空态按 import preview 状态判断 |
| 7 | 管理代币全部移除无需二次确认 | 移除 `confirm`，点击即清空 |

---

## Task 1: Default Token Avatar And Address Format

**Files:**
- Modify: `src/assets/fallback/token.svg`
- Modify: `src/tokens/address-format.ts`
- Test: `src/tests/address-format.test.ts`
- Test: `src/tests/token-avatar.test.tsx`

**Steps:**
1. 将默认代币头像替换成浅灰圆形问号风格。
2. 修改 `compactAddress(address, head = 6, tail = 8)`。
3. 更新地址省略测试期望为 `0x55d3...b3197955`。
4. 运行目标单测。

**Verification:**

```bash
npm run test:unit -- src/tests/address-format.test.ts src/tests/token-avatar.test.tsx
```

**Commit:**

```bash
git add src/assets/fallback/token.svg src/tokens/address-format.ts src/tests/address-format.test.ts src/tests/token-avatar.test.tsx
git commit -m "feat: polish token fallback avatar and address format"
```

---

## Task 2: Copy Button Real Copy Fallback

**Files:**
- Modify: `src/ui/CopyIconButton.tsx`
- Test: `src/tests/copy-icon-button.test.tsx`

**Steps:**
1. 保留 `navigator.clipboard.writeText` 作为首选。
2. 增加隐藏 textarea + `document.execCommand('copy')` fallback。
3. 复制失败时保持未复制状态，不阻塞用户继续操作。
4. 保留 `preventDefault` 和 `stopPropagation`，避免复制时误选中 token row。
5. 补充单测覆盖 clipboard 不存在时 fallback。

**Verification:**

```bash
npm run test:unit -- src/tests/copy-icon-button.test.tsx
```

**Commit:**

```bash
git add src/ui/CopyIconButton.tsx src/tests/copy-icon-button.test.tsx
git commit -m "feat: strengthen copy address control"
```

---

## Task 3: Manage Tokens Back Navigation And Layout

**Files:**
- Modify: `src/ui/ManageTokensDialog.tsx`
- Modify: `src/ui/SwapPage.tsx`
- Modify: `src/styles/index.css`
- Test: `src/tests/manage-tokens-dialog.test.tsx`

**Steps:**
1. `ManageTokensDialog` 新增 `onBack?: () => void`。
2. 标题栏左侧显示返回按钮，右侧保留 `全部移除` 和关闭按钮。
3. 管理列表行改成头像 + `symbol` + 地址行 + 移除按钮。
4. `SwapPage` 从选择代币页进入管理页时记录来源 selector side。
5. 点击返回关闭管理页并恢复对应选择代币弹层。
6. 点击关闭仍关闭全部弹层。

**Verification:**

```bash
npm run test:unit -- src/tests/manage-tokens-dialog.test.tsx
```

**Commit:**

```bash
git add src/ui/ManageTokensDialog.tsx src/ui/SwapPage.tsx src/styles/index.css src/tests/manage-tokens-dialog.test.tsx
git commit -m "feat: add custom token management back navigation"
```

---

## Task 4: Search Import Empty State And Clear All

**Files:**
- Modify: `src/ui/TokenSelector.tsx`
- Modify: `src/ui/SwapPage.tsx`
- Test: `src/tests/token-selector.test.tsx`
- Test: `e2e/custom-token.spec.ts`
- Test: `e2e/token-selector.spec.ts`

**Steps:**
1. TokenSelector 新增 `shouldShowNoResults` 判断。
2. 地址导入 loading/resolved/error 状态下不显示普通“未找到代币”。
3. 搜索成功可导入时只显示候选行。
4. `SwapPage.clearTokens` 删除 `confirm`。
5. 更新 E2E，移除浏览器确认框处理。

**Verification:**

```bash
npm run test:unit -- src/tests/token-selector.test.tsx
npm run test:e2e -- e2e/token-selector.spec.ts e2e/custom-token.spec.ts
```

**Commit:**

```bash
git add src/ui/TokenSelector.tsx src/ui/SwapPage.tsx src/tests/token-selector.test.tsx e2e/token-selector.spec.ts e2e/custom-token.spec.ts
git commit -m "fix: refine token import and clear all behavior"
```

---

## Task 5: Final Validation And Docs

**Files:**
- Modify: `docs/performance-budget.md`
- Modify: `docs/v1-validation-report.md`

**Steps:**
1. 运行完整单测和构建。
2. 运行完整 E2E。
3. 根据构建输出更新包体积。
4. 在验证报告记录 V1.3.3 改动和测试数量。

**Verification:**

```bash
npm run check
npm run test:e2e
```

**Commit:**

```bash
git add docs/performance-budget.md docs/v1-validation-report.md
git commit -m "docs: record token selector polish validation"
```

