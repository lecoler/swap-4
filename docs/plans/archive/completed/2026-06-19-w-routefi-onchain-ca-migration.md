# W RouteFi Onchain CA Migration Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 将普通兑换从旧 RouteFi Java API 全面替换为 `docs/archive/reference/ca.html` / `docs/routefi-onchain-integration.md` 定义的 RouteFi Onchain CA 方案。

**Status:** 已执行。当前实现已移除旧 RouteFi Java API client/source/token list 依赖，普通兑换使用 `QuoteEngine` static call 询价、本地构造 `SwapExecutor` 交易；ERC20 allowance 仍按本次所需输入判断，不足时授权 `uint256.max`，并通过全量单元测试与生产构建验证。

> 2026-07-12 口径更新：本文的四币 base token 规则属于旧合约阶段历史。当前 RouteFi common/base token 必须直接复用 `common-tokens.ts`，现为 `BNB / WBNB / USDT / USDC / USD1 / FIST`；历史断言不得作为恢复四币硬编码的依据。

**Architecture:** 保留现有 `QuoteSource` registry、报价缓存、交易明细、EIP-5792 批量交易和交易历史模型；把 `routefi` source 的实现从 `/v1/swap-preview` 改成 `QuoteEngine` static call，把 final quote 从 `/v1/signed-multihop-quote` 改成本地构造 `SwapExecutor` 交易。旧 Java API token list 同步移除，普通兑换只使用内置 token、自定义 token、链上 metadata 和后续独立 token registry。

**Tech Stack:** Preact、TypeScript、Vite、viem v2、Vitest、现有 `QuoteSource` registry、现有钱包交易与 EIP-5792 批量交易工具。

---

## 参考文档

- 当前最新 CA 方案：`docs/routefi-onchain-integration.md`
- 原始 CA 文档：`docs/archive/reference/ca.html`
- 后端/链上边界：`docs/backend-integration-check.md`
- 复用索引：`docs/frontend-reuse-guide.md`
- Context7 viem 结论：非 view 合约静态调用使用 `publicClient.simulateContract(...)` 读取 `result`；合约写交易可用 `walletClient.writeContract(request)`，但本项目为复用 EIP-5792 和历史记录，优先继续构造 `TxPayload` 并交给 `wallet/transactions.ts` 发送。

## 总体边界

- 普通兑换只启用 BSC `chainId=56` 的 RouteFi Onchain CA。
- 其他链可以保留选择能力，但普通兑换 `routefi` source 对这些链返回不支持，不展示可提交状态。
- `BNB / WBNB / USDT / USDC` 是 base token；两个 token 都不是 base token 时直接阻断并提示 `TOKEN_TO_TOKEN_NOT_ALLOWED`。
- 默认使用 Mode A：先 `QuoteEngine.quoteBestExactInput` / `quoteBestExactOutput` static call，再带 `route` 调 `SwapExecutor.swapExactInputWithRoute` / `swapExactOutputWithRoute`。
- Exact output 保留为现有接收框输入能力，但按 CA 文档标记为非默认路径；遇到 `UNSUPPORTED_EXACT_OUTPUT_PROTOCOL` 时提示切回 exact input。
- FourMeme / Flap / OpenFour 内盘继续前端直连合约，命中内盘后不回退普通兑换 RouteFi source。

## Task 0: 执行前保护和当前 docs 提交

**Files:**
- Check: `docs/routefi-onchain-integration.md`
- Check: `docs/backend-integration-check.md`
- Check: `docs/todo.md`

**Step 1: 检查当前工作区**

Run:

```bash
git status --short
git diff --check
```

Expected:

- 没有格式错误。
- 如果只有本次 docs 计划相关改动，可以先提交 docs，避免后续代码替换和文档整理混在一起。

**Step 2: 提交当前文档基线**

Run:

```bash
git add docs
git commit -m "docs: plan routefi onchain ca migration"
```

Expected: docs 基线单独提交。

## Task 1: 新增 RouteFi Onchain 配置、ABI 和 fee mode 工具

**Files:**
- Create: `src/routefi/onchain/config.ts`
- Create: `src/routefi/onchain/abi.ts`
- Create: `src/routefi/onchain/types.ts`
- Create: `src/routefi/onchain/fee-mode.ts`
- Test: `src/tests/routefi-onchain-config.test.ts`

**Step 1: 写配置测试**

Test cases:

- `getRouteFiOnchainConfig(56)` 返回 BSC 配置、`QuoteEngine`、`SwapExecutor`。
- `getRouteFiOnchainConfig(1)` 返回 disabled / unsupported。
- `normalizeForBaseCheck(56, ZERO_ADDRESS)` 返回 WBNB。
- `inferOnchainFeeMode(56, BNB, token)` 返回 `0`。
- `inferOnchainFeeMode(56, token, USDT)` 返回 `1`。
- `inferOnchainFeeMode(56, tokenA, tokenB)` 抛出 `TOKEN_TO_TOKEN_NOT_ALLOWED`。

Example assertion:

```ts
expect(inferOnchainFeeMode(56, ZERO_ADDRESS, memeToken)).toBe(0);
expect(() => inferOnchainFeeMode(56, memeToken, otherMemeToken)).toThrow('TOKEN_TO_TOKEN_NOT_ALLOWED');
```

Run:

```bash
pnpm run test:unit -- src/tests/routefi-onchain-config.test.ts
```

Expected: FAIL，因为模块还不存在。

**Step 2: 实现配置和 ABI**

Implementation notes:

- `ROUTEFI_ONCHAIN_CONFIG[56]` 使用 `docs/routefi-onchain-integration.md` 中的地址。
- `QUOTE_ENGINE_ABI`、`SWAP_EXECUTOR_ABI`、`ERC20_ABI` 按 `docs/archive/reference/ca.html` 原始签名落地。
- `FeeMode` 用数字枚举：`FROM_INPUT = 0`、`FROM_OUTPUT = 1`、`FROM_OUTPUT_CONVERT = 2`，但业务禁止使用 `2`。
- 注释使用简体中文，只解释 native BNB、base token、fee mode 这些容易误用的边界。

**Step 3: 跑测试并提交**

Run:

```bash
pnpm run test:unit -- src/tests/routefi-onchain-config.test.ts
git diff --check
git add src/routefi/onchain src/tests/routefi-onchain-config.test.ts
git commit -m "feat: add routefi onchain config"
```

## Task 2: 普通兑换代币列表与旧 Java API 脱钩

**Files:**
- Modify: `src/tokens/load-token-list.ts`
- Modify: `src/pages/swap/SwapPage.tsx`
- Modify: `src/pages/liquidity/LiquidityPage.tsx`
- Test: `src/tests/load-token-list.test.ts`
- Test: `src/tests/swap-page.test.tsx`

**Step 1: 写 token list 回归测试**

Test cases:

- `loadTokenList(chainId)` 在没有 backend loader 时使用 common tokens + custom tokens。
- `SwapPage` 初始化不请求 `/v1/tokens?chainId=...`。
- `LiquidityPage` 不再创建 `RouteFiClient` 读取 token list。

Run:

```bash
pnpm run test:unit -- src/tests/load-token-list.test.ts src/tests/swap-page.test.tsx
```

Expected: FAIL，当前 `SwapPage` / `LiquidityPage` 仍依赖 `routeFi.getTokens`。

**Step 2: 改造 token list 加载**

Implementation notes:

- `loadTokenList` 支持可选 loader；缺省时直接使用 `getCommonTokens(chainId)` 和缓存自定义 token。
- `SwapPage` 删除 `routeFi.getTokens(chainId)` 调用。
- `LiquidityPage` 删除 `loadLiquidityBackendTokens = routeFi.getTokens`，改用无后端 loader 的 token registry。
- `token-list-cache.ts` 可暂时保留，用于兼容旧缓存；不得再写入旧 Java API 返回结果。

**Step 3: 跑测试并提交**

Run:

```bash
pnpm run test:unit -- src/tests/load-token-list.test.ts src/tests/swap-page.test.tsx
git diff --check
git add src/tokens src/pages/swap/SwapPage.tsx src/pages/liquidity/LiquidityPage.tsx src/tests/load-token-list.test.ts src/tests/swap-page.test.tsx
git commit -m "refactor: detach token list from routefi api"
```

## Task 3: 用 QuoteEngine static call 替换 RouteFi preview quote

**Files:**
- Create: `src/quotes/routefi-onchain-quote-source.ts`
- Modify: `src/quotes/default-quote-source-registry.ts`
- Modify: `src/quotes/quote-source.ts`
- Modify: `src/swap/quote-cache.ts`
- Test: `src/tests/routefi-onchain-quote-source.test.ts`
- Test: `src/tests/quote-source-registry.test.ts`

**Step 1: 写链上 quote source 测试**

Test cases:

- exact input 构造 `QuoteParams`：`amountIn > 0`、`amountOut = 0`、fee mode 来自 `inferOnchainFeeMode`。
- exact output 构造 `QuoteParams`：`amountIn = 0`、`amountOut > 0`。
- 使用 viem `publicClient.simulateContract` 调 `quoteBestExactInput` / `quoteBestExactOutput`，从返回值 `result` 读取 quote。
- `quote.ok=false` 时抛出或返回业务错误，不写入假报价。
- 非 BSC 链 `supports` 返回 `false`。
- token -> token 非 base 对返回 `QuoteUnsupportedError` 或映射后的 `TOKEN_TO_TOKEN_NOT_ALLOWED`。

Example mock:

```ts
const publicClient = {
  simulateContract: vi.fn().mockResolvedValue({
    result: {
      ok: true,
      amountIn: 1000000000000000000n,
      amountOut: 300000000000000000000n,
      amountOutMin: 297000000000000000000n,
      maxAmountIn: 0n,
      route: { legs: [], poolHopCount: 1, routeHash: `0x${'0'.repeat(64)}` },
      reason: `0x${'0'.repeat(64)}`,
    },
  }),
};
```

**Step 2: 实现 `RouteFiOnchainQuoteSource`**

Implementation notes:

- 保持 `sourceId: 'routefi'`，避免 UI、交易明细、历史记录大面积改动。
- `preview` 可以继续复用现有 `PreviewQuote` UI 形状，但 `raw` 必须保存 `{ params, quote, config }`，供 final quote builder 构造 swap。
- `preview.previewQuoteId` 可以本地生成，例如 `onchain-${requestKey}`。
- `preview.routeSnapshotKey` 可以使用 `quote.route.routeHash`。
- `routeTokens` 优先从 route legs 推导，失败时退回 `[tokenIn, tokenOut]`。
- `dexType` 可由 `route.legs[].protocolType` 简化为 `RouteFi Onchain`，后续再细化协议名。

**Step 3: 替换默认 registry**

Implementation notes:

- `createDefaultQuoteSourceRegistry()` 不再接收 `RouteFiClient`。
- 内盘 lazy source 保持优先级不变：FourMeme `100`、Flap `90`、RouteFi Onchain `10`。
- 保留 `QuoteSourceId = 'routefi' | 'fourmeme' | 'flap'`。

**Step 4: 跑测试并提交**

Run:

```bash
pnpm run test:unit -- src/tests/routefi-onchain-quote-source.test.ts src/tests/quote-source-registry.test.ts
git diff --check
git add src/quotes src/swap/quote-cache.ts src/tests/routefi-onchain-quote-source.test.ts src/tests/quote-source-registry.test.ts
git commit -m "feat: quote routefi onchain via quote engine"
```

## Task 4: 本地构造 SwapExecutor final quote 和授权交易

**Files:**
- Create: `src/routefi/onchain/final-quote.ts`
- Modify: `src/wallet/transactions.ts` only if current `TxPayload` cannot express generated calldata
- Test: `src/tests/routefi-onchain-final-quote.test.ts`
- Test: `src/tests/transactions.test.ts`

**Step 1: 写 final quote builder 测试**

Test cases:

- BNB exact input：`needApprove=false`，`swapTx.to = SwapExecutor`，`swapTx.value = amountIn`。
- ERC20 exact input allowance 足够：不生成 approve，`swapTx.value = 0`。
- ERC20 exact input allowance 不足：生成 `approve(SwapExecutor, uint256.max)`。
- BNB exact output：`swapTx.value = quote.maxAmountIn`。
- ERC20 exact output：allowance 按 `quote.maxAmountIn` 判断，不足时 approve 金额为 `uint256.max`。
- 所有 swap calldata 都包含 `deadline`，默认 `now + 300s`。

**Step 2: 实现 builder**

Implementation notes:

- 使用 `encodeFunctionData` 构造 approve/swap calldata，继续返回现有 `FinalQuote`：

```ts
return {
  finalQuoteId: `onchain-${quoteResult.requestKey}`,
  needApprove,
  approveTx,
  swapTx,
  expiresAt,
};
```

- allowance 用 `publicClient.readContract({ address: tokenIn, abi: ERC20_ABI, functionName: 'allowance', args: [owner, swapExecutor] })`。
- allowance 判断仍使用本次所需输入金额；`approve` calldata 的 amount 统一使用 `MAX_UINT256_APPROVAL`。
- swap exact input 默认使用 `swapExactInputWithRoute(params, route, amountOutMin, recipient, deadline)`。
- swap exact output 使用 `swapExactOutputWithRoute(params, route, requestedAmountOut, maxAmountIn, recipient, deadline)`。
- 如果 `quote.route.legs.length === 0`，返回 `NO_ROUTE`，不要构造交易。

**Step 3: 保持 EIP-5792 兼容**

Implementation notes:

- 不改 `submitApproveTx`、`submitSwapTx`、`submitBatchedFinalQuote` 的外部签名。
- 确认 `TxPayload` 的 `value` 是 decimal string，`sendTxPayload` 会转成 bigint。
- 批量路径仍由 `submitBatchedFinalQuote` 接收 `[approveTx, swapTx]`。

**Step 4: 跑测试并提交**

Run:

```bash
pnpm run test:unit -- src/tests/routefi-onchain-final-quote.test.ts src/tests/transactions.test.ts
git diff --check
git add src/routefi/onchain/final-quote.ts src/wallet/transactions.ts src/tests/routefi-onchain-final-quote.test.ts src/tests/transactions.test.ts
git commit -m "feat: build routefi onchain swap transactions"
```

## Task 5: SwapPage 接入 CA quote / final quote 主路径

**Files:**
- Modify: `src/pages/swap/SwapPage.tsx`
- Modify: `src/swap/quote-mapping.ts`
- Modify: `src/swap/quote-timing.ts` if labels are hard-coded to `swap-preview`
- Test: `src/tests/swap-page.test.tsx`
- Test: `src/tests/quote-mapping.test.ts`

**Step 1: 写页面级回归测试**

Test cases:

- 输入 BNB -> USDT 时不请求 `/v1/swap-preview`。
- 点击提交时不请求 `/v1/signed-multihop-quote`。
- 点击提交会调用本地 `buildRouteFiOnchainFinalQuote`，然后复用 `submitSwapTx` 或 `submitBatchedFinalQuote`。
- 内盘 source 仍走 `buildInternalFinalQuote`，不受 CA 替换影响。
- 非 BSC 普通兑换显示暂无可用询价源或链不支持，不进入提交。

**Step 2: 删除页面层 RouteFiClient**

Implementation notes:

- 删除 `const routeFi = new RouteFiClient(env.routeFiBaseUrl)`。
- `const quoteRegistry = createDefaultQuoteSourceRegistry()`。
- 删除 `routeFi.getSignedMultihopQuote(...)` 分支，替换为：

```ts
refreshed.quoteResult.sourceId === 'routefi'
  ? buildRouteFiOnchainFinalQuote({ chainId, quoteResult: refreshed.quoteResult, inputToken: tokenIn, account: activeWallet.account, provider: activeWallet.provider })
  : buildInternalFinalQuote(...)
```

- `buildCurrentPreviewRequest` / `buildPreviewRequest` 可暂时保留作为 UI cache key 和 `PreviewQuote` 适配层；不得再被用来请求 Java API。
- quote timing label 从 `swap-preview` 改成 `routefi-onchain-quote` 或通用 `quote-source`。

**Step 3: 跑测试并提交**

Run:

```bash
pnpm run test:unit -- src/tests/swap-page.test.tsx src/tests/quote-mapping.test.ts
git diff --check
git add src/pages/swap/SwapPage.tsx src/swap/quote-mapping.ts src/swap/quote-timing.ts src/tests/swap-page.test.tsx src/tests/quote-mapping.test.ts
git commit -m "refactor: use routefi onchain final quote in swap page"
```

## Task 6: CA 错误处理、新盘轮询和文案

**Files:**
- Create or Modify: `src/routefi/onchain/errors.ts`
- Modify: `src/routefi/errors.ts`
- Modify: `src/i18n/locales/zh-CN.ts`
- Modify: `src/i18n/locales/zh-TW.ts`
- Modify: `src/i18n/locales/en-US.ts`
- Test: `src/tests/routefi-errors.test.ts`
- Test: `src/tests/use-quote-polling.test.tsx`

**Step 1: 写错误映射测试**

Test cases:

- `NO_ROUTE` -> 暂无可用流动性。
- `QUOTE_FAILED` -> 报价失败，可重试。
- `TOKEN_TO_TOKEN_NOT_ALLOWED` -> 要求一边是 BNB/WBNB/USDT/USDC。
- `UNSUPPORTED_EXACT_OUTPUT_PROTOCOL` -> 建议切回按输入金额兑换。
- `REQUOTE_BELOW_MIN_OUT` -> 价格变化，重新报价。

**Step 2: 实现错误解码**

Implementation notes:

- `decodeQuoteReason(reason)` 处理 `0x`、全 0、bytes32 文本和已知 hash。
- `friendlyError` 继续优先处理用户拒签，再处理 CA 错误，最后走 `formatOnChainError`。
- 新盘轮询不伪造报价；`NO_ROUTE` / `QUOTE_FAILED` 只允许用真实 quote 轮询刷新。

**Step 3: 跑测试并提交**

Run:

```bash
pnpm run test:unit -- src/tests/routefi-errors.test.ts src/tests/use-quote-polling.test.tsx
git diff --check
git add src/routefi src/i18n src/tests/routefi-errors.test.ts src/tests/use-quote-polling.test.tsx
git commit -m "feat: handle routefi onchain quote errors"
```

## Task 7: 移除旧 RouteFi Java API 代码和开发代理

**Files:**
- Delete: `src/routefi/client.ts`
- Delete or Rewrite: `src/tests/routefi-client.test.ts`
- Modify: `src/config/env.ts`
- Modify: `vite.config.ts`
- Modify: `src/tests/swap-page.test.tsx`
- Modify: `src/tests/quote-source-registry.test.ts`

**Step 1: 搜索旧 API 残留**

Run:

```bash
rg -n "RouteFiClient|routeFiBaseUrl|VITE_ROUTEFI_API_BASE_URL|/v1/quote|/v1/swap-preview|/v1/signed-quote|/v1/signed-multihop-quote|/v1/tokens|/v1/client-session|/api" src vite.config.ts
```

Expected:

- `src` 中不再有旧 RouteFi Java API 请求。
- `/api` 代理如果没有其他用途，从 `vite.config.ts` 删除。
- `env.routeFiBaseUrl` 删除。

**Step 2: 删除旧 client 和旧测试**

Implementation notes:

- 如果某些类型仍在 `src/routefi/types.ts` 被全站使用，本次不强行重命名；该文件只作为 shared swap types 保留，避免无意义大改。
- 删除 `RouteFiClient` 后，所有测试使用 `RouteFiOnchainQuoteSource` 或 mock `QuoteSource`。

**Step 3: 跑测试并提交**

Run:

```bash
pnpm run test:unit -- src/tests/quote-source-registry.test.ts src/tests/swap-page.test.tsx
git diff --check
git add src vite.config.ts
git commit -m "refactor: remove deprecated routefi api client"
```

## Task 8: 全量验证、性能检查和 docs 收口

**Files:**
- Modify: `docs/project-status.md`
- Modify: `docs/plans/README.md`
- Modify: `docs/todo.md`
- Modify: `docs/backend-integration-check.md`
- Modify: `docs/frontend-reuse-guide.md`
- Modify: `docs/performance-budget.md` if bundle size changes

**Step 1: 全量验证**

Run:

```bash
pnpm run test:unit
pnpm run build
git diff --check
rg -n "RouteFiClient|/v1/quote|/v1/swap-preview|/v1/signed-quote|/v1/signed-multihop-quote|VITE_ROUTEFI_API_BASE_URL" src docs
```

Expected:

- 单元测试通过。
- 构建通过。
- `src` 无旧 Java API 残留。
- `docs` 中旧 API 只出现在“已弃用/历史参考”上下文。

**Step 2: 更新 docs 状态**

Docs updates:

- `docs/project-status.md`：记录 RouteFi 询价和交易提交已迁移到 Onchain CA。
- `docs/todo.md`：移除 `RouteFi Onchain CA 迁移` 待开发项。
- `docs/plans/README.md`：本计划标记为“已执行”。
- `docs/frontend-reuse-guide.md`：更新普通兑换 quote source、final quote builder、交易提交复用入口。
- `docs/backend-integration-check.md`：确认旧 API 只保留为 deprecated 说明。
- `docs/performance-budget.md`：记录替换后首屏 chunk 和 lazy chunk 变化；如果新增 ABI 影响首屏，说明原因和后续优化。

**Step 3: 最终提交**

Run:

```bash
git add docs
git commit -m "docs: mark routefi onchain migration complete"
```

## 最终验收清单

- 普通兑换不再请求旧 RouteFi Java API。
- BSC 普通兑换询价由 `QuoteEngine` static call 返回真实 quote。
- BSC exact input 默认走 `swapExactInputWithRoute`。
- Exact output 可以报价；不支持的协议有明确提示。
- ERC20 授权 spender 是 `SwapExecutor`，授权额度为 `uint256.max`。
- BNB 输入使用 `ZERO_ADDRESS` 和正确 tx `value`。
- `TOKEN_TO_TOKEN_NOT_ALLOWED` 在两个非 base token 交易时阻断。
- FourMeme / Flap 内盘 source 不受影响。
- EIP-5792 批量授权 + 交易仍可用。
- 交易历史、全局交易提示、gas 档位、区块浏览器跳转仍可用。
- `pnpm run test:unit` 通过。
- `pnpm run build` 通过。
- `docs/todo.md` 已清理完成项，仍保留未完成事项。
