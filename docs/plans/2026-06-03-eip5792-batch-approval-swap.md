# EIP-5792 Batch Approval Swap Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 在钱包支持 EIP-5792 `wallet_sendCalls` 原子批量时，把 `approveTx + swapTx` 合并为一次钱包确认；不支持时，把授权和交易拆成清晰的两个 UI 阶段。

**Architecture:** 新增钱包能力检测模块，使用 `wallet_getCapabilities` 判断当前链是否支持 `atomic` 能力；支持时用 `wallet_sendCalls` 提交 `approveTx + swapTx`，并通过 `wallet_getCallsStatus` 读取最终交易哈希。不支持时使用现有 `approveTx` 和 `swapTx`，但 UI 阶段拆成“授权中/确认交易”，避免一次点击连续弹两次钱包确认。

**Tech Stack:** Preact, TypeScript, Vite, EIP-1193 provider, EIP-5792 Wallet Call API, viem.

---

### Task 1: EIP-5792 钱包能力与批量调用模块

**Files:**
- Create: `src/wallet/eip5792.ts`
- Test: `src/tests/eip5792.test.ts`

**Step 1: 写能力检测测试**

覆盖：
- `wallet_getCapabilities` 返回当前链 `atomic.status = supported` 时支持批量。
- `atomic.status = ready` 时也视为可尝试批量。
- 方法不存在、链不支持、`unsupported` 时返回 false。
- `wallet_sendCalls` 请求必须包含 `version: "2.0.0"`、`atomicRequired: true`、hex chainId、calls。

**Step 2: 实现 `src/wallet/eip5792.ts`**

实现：
- `supportsAtomicBatch(state: WalletState): Promise<boolean>`
- `sendAtomicBatch(state: WalletState, txs: TxPayload[]): Promise<{ batchId: string; txHash?: 0x... }>`
- `waitForBatchTxHash(state, batchId)`：轮询 `wallet_getCallsStatus`，拿最后一条 receipt 的 `transactionHash`。

注意：
- `TxPayload.value` 是十进制字符串，需要转成 hex。
- `wallet_getCapabilities` 参数为 `[account, [chainIdHex]]`。
- 能力名使用 EIP-5792 标准 `atomic`，不是 `atomicBatch`。

### Task 2: 拆分授权/交易底层方法

**Files:**
- Modify: `src/wallet/transactions.ts`
- Test: `src/tests/transactions.test.ts`

**Step 1: 保留当前 `submitFinalQuote`**

保持现有串行兼容能力，避免其他调用方破坏。

**Step 2: 新增更细粒度方法**

新增：
- `submitApproveTx(state, finalQuote)`：只提交 `approveTx` 并等待上链。
- `submitSwapTx(state, finalQuote)`：只提交 `swapTx`。
- `submitBatchedFinalQuote(state, finalQuote)`：调用 EIP-5792 批量发送。

### Task 3: Swap 状态机和按钮文案

**Files:**
- Modify: `src/swap/swap-machine.ts`
- Modify: `src/ui/SwapPanel.tsx`
- Modify: `src/i18n/locales/zh-CN.ts`
- Modify: `src/i18n/locales/zh-TW.ts`
- Modify: `src/i18n/locales/en-US.ts`
- Test: `src/tests/swap-page.test.tsx`

**Step 1: 新增状态**

新增状态：
- `batchReady`
- `batchSubmitting`
- `approveReady`
- `approving`
- `swapSubmitting`

**Step 2: 按钮文案**

映射：
- `batchReady`: `授权并交易`
- `batchSubmitting`: `批量交易中`
- `approveReady`: `授权 {{symbol}}`
- `approving`: `授权中`
- `readyToSwap`: `确认交易`
- `swapSubmitting`: `交易提交中`

### Task 4: SwapPage 提交流程分流

**Files:**
- Modify: `src/ui/SwapPage.tsx`
- Test: `src/tests/swap-page.test.tsx`

**Step 1: final quote 后判断能力**

流程：
- 获取 final quote。
- 如果 `needApprove = false`：直接 `readyToSwap` 或提交 swap。
- 如果 `needApprove = true`：
  - 调用 `supportsAtomicBatch(wallet)`。
  - 支持：走 `submitBatchedFinalQuote`。
  - 不支持：走拆分流程，先授权，授权成功后让按钮变成 `确认交易`。

**Step 2: 拆分 fallback**

fallback 行为：
- 第一次点击：提交 approve，等待授权上链。
- 授权成功：状态切为 `readyToSwap`。
- 第二次点击：提交 swap。

### Task 5: 验证

**Files:**
- Test: `src/tests/eip5792.test.ts`
- Test: `src/tests/swap-page.test.tsx`
- Test: `src/tests/transactions.test.ts`

**Commands:**
- `npm run test -- eip5792 transactions swap-page`
- `npm run check`

**Manual verification:**
- 模拟支持 EIP-5792 钱包：确认调用 `wallet_sendCalls`。
- 模拟不支持 EIP-5792 钱包：确认先授权，授权后按钮变成确认交易。
- 不需要授权：确认仍直接交易。
