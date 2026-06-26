# W OpenFour Internal Swap Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 在现有 FourMeme / Flap 内盘架构基础上，新增 OpenFour 内盘检测、询价、滑点保护、授权、交易提交、交易明细、历史记录和回归测试。

**Architecture:** OpenFour 作为第三个 lazy `QuoteSource` 接入，不直接搬 MuskSwap 页面级 hook。池检测放在 `src/quotes/internal`，命中后只走 OpenFour 合约，不回退普通兑换 RouteFi source；交易提交继续复用 `buildInternalFinalQuote`、钱包交易、全局链上交易提示和历史记录。

**Tech Stack:** Preact、TypeScript、Viem、Vitest、现有 `QuoteSource` registry、现有内盘 resolver / trade-plan / submit-state。

---

更新时间：2026-06-20

## 参考来源

- `D:/items/.tmp/musk-swap3.0` 今日提交：`949161e feat: add openfour internal swap support`
- `D:/items/.tmp/musk-swap3.0/apps/web/src/config/abi/OpenFourMeme.ts`
- `D:/items/.tmp/musk-swap3.0/apps/web/src/config/abi/OpenFourMemeHelper.ts`
- `D:/items/.tmp/musk-swap3.0/apps/web/src/views/Swap/V3Swap/hooks/usePoolType.ts`
- `D:/items/.tmp/musk-swap3.0/apps/web/src/views/Swap/V3Swap/hooks/useOpenFourTrade.ts`
- `D:/items/.tmp/musk-swap3.0/apps/web/src/views/Swap/V3Swap/hooks/useConfirmModalState2.ts`
- 当前项目内盘计划：`docs/plans/archive/completed/2026-06-05-w-four-flap-full-trade.md`

## 已确认 OpenFour 链上信息

| 项 | 值 |
| --- | --- |
| 支持链 | BSC，`chainId = 56` |
| OpenFour 主合约 | `0xebe7b6c1089d9f72ad07f34e36d898e44e5e27f3` |
| OpenFour Helper | `0x97da82f56fef1a0b974587a48135fa9da2a4e905` |
| 普通 options | `0n` |
| 普通 proof | `0x` |

## OpenFour 核心规则

| 场景 | 读取 / 提交方法 | 当前项目处理 |
| --- | --- | --- |
| 池检测 | `OpenFourMeme.tokens(token)`，`exists = true`；候选 token 自身 `tokenPhase() < 3`；另一侧 token 必须匹配 `quoteAsset` | 在 resolver 中双向探测 tokenIn / tokenOut |
| 基础数据 | `tokens(token)` + `OpenFourMemeHelper.getCurveLiquiditySnapshot(token)` | 合并到 `OpenFourQuoteSource` |
| 买入 exactIn | helper `estimateBuyByBudget(token, trader, amount, 0, '0x')` | 支持 |
| 买入 exactOut | helper `estimateBuy(token, trader, amount, 0, '0x')` | 支持 |
| 卖出 exactIn | helper `estimateSell(token, trader, amount, 0, '0x')` | 支持 |
| 卖出 exactOut | MuskSwap 返回不支持 | 当前项目禁用接收框直接输入 |
| 买入 exactIn 提交 | `OpenFourMeme.buyByBudget(token, inputAmount, minOutputAmount, 0, '0x')` | 构造 swapTx |
| 买入 exactOut 提交 | `OpenFourMeme.buy(token, outputAmount, maxInputAmount, 0, '0x')` | 构造 swapTx |
| 卖出 exactIn 提交 | `OpenFourMeme.sell(token, inputAmount, minOutputAmount, 0, '0x')` | 构造 swapTx |
| 授权 spender | OpenFour 主合约 | 复用内盘 ERC20 allowance / approve |
| 原生 BNB | `quoteAsset` 可能返回 WBNB，UI 可显示 BNB | 需要做 `BNB <-> WBNB` 等价匹配 |

## 设计原则

- OpenFour 内盘不走旧 RouteFi Java API，也不回退到普通兑换 RouteFi Onchain 路径。
- 命中 OpenFour 后不回退普通兑换 RouteFi source，避免错误路径成交。
- OpenFour ABI、resolver、quote source、trade plan 必须 lazy import，不进入默认首屏主包。
- 复用现有 `QuoteResult.preview`、`FinalQuote`、授权按钮、交易历史、全局交易提示、gas 档位和 EIP-5792 能力。
- `quoteAsset` 不按固定募集币列表处理，而是以链上 `tokens(token).quoteAsset` 为准。
- 代码新增注释必须使用简体中文，只在复杂边界处加注释。

## 数据结构目标

### InternalPoolKind

将当前：

```ts
export type InternalPoolKind = 'fourmeme' | 'flap';
```

扩展为：

```ts
export type InternalPoolKind = 'fourmeme' | 'flap' | 'openfour';
```

### OpenFourRawQuote

目标结构：

```ts
export interface OpenFourRawQuote {
  kind: 'openfour';
  quoteSide: 'exactIn' | 'exactOut';
  match: InternalPoolMatch;
  contracts: OpenFourContracts;
  runtime: OpenFourRuntime;
  snapshot: OpenFourSnapshot;
  estimate: OpenFourEstimate;
  inputAmount: bigint;
  outputAmount: bigint;
  minOutputAmount: bigint;
  maxInputAmount?: bigint;
}
```

### InternalQuoteDetails

OpenFour 需要复用现有详情字段，并补齐：

- `kind: 'openfour'`
- `status`
- `taxRateText`
- `progressRate`
- `availableAmount`
- `availableSymbol`
- `availableTokenAddress`
- `raisedAmount`
- `raisedSymbol`
- `raisedTokenAddress`
- `saleRaisedAmount`

## Task 1: 建立 OpenFour 合约与类型基础

**Files:**

- Create: `src/quotes/internal/openfour-contracts.ts`
- Modify: `src/quotes/quote-source.ts`
- Modify: `src/quotes/internal/internal-pool-types.ts`
- Modify: `src/quotes/internal/internal-pool-detector.ts`
- Test: `src/tests/openfour-contracts.test.ts`

**Step 1: 写失败测试**

- 测试 `getOpenFourContracts(56)` 返回主合约和 helper。
- 测试非 BSC 返回 `undefined`。
- 测试 `QuoteSourceId` / `InternalPoolKind` 类型能接受 `openfour`。

Run:

```bash
pnpm run test:unit -- openfour-contracts --reporter verbose
```

Expected: 因文件不存在而失败。

**Step 2: 新增合约文件**

- 从 MuskSwap 复制 `OpenFourMeme.ts`、`OpenFourMemeHelper.ts` 的 ABI 内容到 `openfour-contracts.ts`。
- 只导出当前项目需要的 ABI 和地址，避免散落到页面组件。
- 合约地址：
  - `contract: 0xebe7b6c1089d9f72ad07f34e36d898e44e5e27f3`
  - `helper: 0x97da82f56fef1a0b974587a48135fa9da2a4e905`

**Step 3: 扩展类型**

- `QuoteSourceId` 增加 `openfour`。
- `InternalQuoteDetails.kind` 增加 `openfour`。
- `InternalPoolKind` 增加 `openfour`。
- `INTERNAL_POOL_CONTRACTS` 增加 OpenFour 地址。

**Step 4: 验证**

Run:

```bash
pnpm run test:unit -- openfour-contracts --reporter verbose
```

Expected: PASS。

**Step 5: 提交**

```bash
git add src/quotes/quote-source.ts src/quotes/internal/internal-pool-types.ts src/quotes/internal/internal-pool-detector.ts src/quotes/internal/openfour-contracts.ts src/tests/openfour-contracts.test.ts
git commit -m "feat: add openfour contract config"
```

## Task 2: 接入 OpenFour 池检测与 quoteAsset 自动校正

**Files:**

- Modify: `src/quotes/internal/internal-pool-resolver.ts`
- Modify: `src/pages/swap/SwapPage.tsx`
- Test: `src/tests/internal-pool-resolver.test.ts`
- Test: `src/tests/internal-pool-detector.test.ts`
- Test: `src/tests/swap-page.test.tsx` 或现有 Swap 页面测试文件

**Step 1: 写 resolver 失败测试**

覆盖以下场景：

- `tokenIn` 是 OpenFour 主币，`tokenOut` 匹配 `quoteAsset`，返回 `kind: 'openfour'` 且 `isSell: true`。
- `tokenOut` 是 OpenFour 主币，`tokenIn` 匹配 `quoteAsset`，返回 `kind: 'openfour'` 且 `isSell: false`。
- `tokens(token).exists = false` 时不命中。
- `tokenPhase >= 3` 时不命中。
- `quoteAsset` 不匹配另一侧时不命中。
- `quoteAsset = WBNB` 且 UI 另一侧为原生 BNB 时应命中。

Run:

```bash
pnpm run test:unit -- internal-pool-resolver internal-pool-detector --reporter verbose
```

Expected: FAIL。

**Step 2: 实现 OpenFour 探测**

- 在 resolver 中新增 `resolveOpenFourPool(context)`。
- 不依赖固定 raised token 列表。
- 双向尝试：
  - 候选主币为 `inputToken`，quote 为 `outputToken`。
  - 候选主币为 `outputToken`，quote 为 `inputToken`。
- 对候选主币做 multicall：
  - `OpenFourMeme.tokens(candidateMain)`
  - `candidateMain.tokenPhase()`
- 只在 BSC 启用。
- 结果短缓存，key 包含 `chainId + tokenIn + tokenOut`。
- 对 BNB/WBNB 做等价匹配，避免链上返回 WBNB 时 UI 选原生 BNB 无法命中。

**Step 3: 接入自动校正**

- `resolveInternalPairCorrection` 支持 OpenFour。
- OpenFour 的另一侧 token 地址来自链上 `quoteAsset`。
- 如果本地 token 列表没有该 `quoteAsset`，后续开发中优先调用现有 token metadata resolver 读取 symbol/name/decimals 并加入列表。
- `SwapPage` 中 OpenFour 命中后自动替换另一侧 token，并清空旧报价。

**Step 4: 验证**

Run:

```bash
pnpm run test:unit -- internal-pool-resolver internal-pool-detector swap-page --reporter verbose
```

Expected: PASS。

**Step 5: 提交**

```bash
git add src/quotes/internal/internal-pool-resolver.ts src/pages/swap/SwapPage.tsx src/tests/internal-pool-resolver.test.ts src/tests/internal-pool-detector.test.ts src/tests
git commit -m "feat: detect openfour internal pools"
```

## Task 3: 新增 OpenFour QuoteSource

**Files:**

- Create: `src/quotes/internal/openfour-quote-source.ts`
- Create: `src/quotes/internal/openfour-mapper.ts`
- Modify: `src/quotes/default-quote-source-registry.ts`
- Test: `src/tests/openfour-quote-source.test.ts`
- Test: `src/tests/quote-source-registry.test.ts`

**Step 1: 写失败测试**

覆盖：

- registry 命中 OpenFour 时选择 `openfour` source。
- 买入 exactIn 调 `estimateBuyByBudget`。
- 买入 exactOut 调 `estimateBuy`。
- 卖出 exactIn 调 `estimateSell`。
- 卖出 exactOut 抛 `QuoteUnsupportedError`。
- `runtime.paused`、`snapshot.available=false`、`estimate.tokenAmount=0` 时返回不可交易状态。
- `progressRate` 按 `(initialTokenLiquidity - currentTokenLiquidity) / initialTokenLiquidity` 计算。
- `taxRateText` 按 `totalFee / curveQuote * 100` 计算。

Run:

```bash
pnpm run test:unit -- openfour-quote-source quote-source-registry --reporter verbose
```

Expected: FAIL。

**Step 2: 实现 mapper 和 helper**

- `buildOpenFourRouteLabel()` 返回 `OpenFour`。
- `normalizeOpenFourRuntime()` 兼容 tuple key 和 tuple index。
- `normalizeOpenFourSnapshot()` 兼容 tuple key 和 tuple index。
- `normalizeOpenFourEstimate()` 兼容 tuple key 和 tuple index。
- 对 tuple index 加简体中文注释，说明来自 MuskSwap 当前 ABI 顺序。

**Step 3: 实现 QuoteSource**

- `id = 'openfour'`。
- priority 建议 `95`，位于 FourMeme 和 Flap 之间；如果后续发现冲突，再调整。
- `supports()` 调 `resolveInternalPool('openfour', context)`。
- `quote()` 负责：
  - 读取 runtime 和 snapshot。
  - 根据 `quoteSide`、`match.isSell` 选择 estimate 方法。
  - 计算 `inputAmount` / `outputAmount`。
  - 计算 `minReceiveAmount` 或 `maxPayAmount`。
  - 填充 `preview`，让现有 UI 和 final quote 流程继续工作。
  - 填充 `internalDetails`。

**Step 4: 注册 lazy source**

在 `createDefaultQuoteSourceRegistry()` 中加入：

```ts
createLazyQuoteSource({
  id: 'openfour',
  name: 'OpenFour',
  priority: 95,
  supports: (context) => supportsInternalPool('openfour', context),
  load: () => import('./internal/openfour-quote-source').then((module) => new module.OpenFourQuoteSource()),
})
```

**Step 5: 验证**

Run:

```bash
pnpm run test:unit -- openfour-quote-source quote-source-registry --reporter verbose
```

Expected: PASS。

**Step 6: 提交**

```bash
git add src/quotes/default-quote-source-registry.ts src/quotes/internal/openfour-quote-source.ts src/quotes/internal/openfour-mapper.ts src/tests/openfour-quote-source.test.ts src/tests/quote-source-registry.test.ts
git commit -m "feat: quote openfour internal swaps"
```

## Task 4: 接入 OpenFour 最终交易构造

**Files:**

- Modify: `src/quotes/internal/internal-trade-plan.ts`
- Test: `src/tests/internal-trade-plan.test.ts`

**Step 1: 写失败测试**

覆盖：

- OpenFour 买入 exactIn 构造 `buyByBudget(token, inputAmount, minOutputAmount, 0n, '0x')`。
- OpenFour 买入 exactOut 构造 `buy(token, outputAmount, maxInputAmount, 0n, '0x')`。
- OpenFour 卖出 exactIn 构造 `sell(token, inputAmount, minOutputAmount, 0n, '0x')`。
- 原生 BNB 买入时 `swapTx.value` 等于输入金额或最大输入金额。
- ERC20 输入时检查 allowance，不足则生成 approveTx，spender 为 OpenFour 主合约。

Run:

```bash
pnpm run test:unit -- internal-trade-plan --reporter verbose
```

Expected: FAIL。

**Step 2: 扩展 raw quote union**

- `InternalRawQuote = FourMemeRawQuote | FlapRawQuote | OpenFourRawQuote`。
- `isInternalRawQuote()` 继续按 `kind` 判断。

**Step 3: 实现 buildOpenFourSwapTx**

- `match.isSell && quoteSide === 'exactIn'`：`sell`。
- `!match.isSell && quoteSide === 'exactIn'`：`buyByBudget`。
- `!match.isSell && quoteSide === 'exactOut'`：`buy`。
- 其它组合抛出 `QuoteUnsupportedError` 或普通 Error。

**Step 4: 验证**

Run:

```bash
pnpm run test:unit -- internal-trade-plan --reporter verbose
```

Expected: PASS。

**Step 5: 提交**

```bash
git add src/quotes/internal/internal-trade-plan.ts src/tests/internal-trade-plan.test.ts
git commit -m "feat: build openfour swap transactions"
```

## Task 5: 接入 Swap 页面状态、只读规则和交易明细

**Files:**

- Modify: `src/pages/swap/SwapPage.tsx`
- Modify: `src/components/QuoteDetails.tsx`
- Modify: `src/components/ProtocolSummary.tsx`
- Modify: `src/assets/asset-manifest.ts`
- Add: `public/assets/pools/openfour.*`
- Test: `src/tests/quote-details.test.tsx`
- Test: `src/tests/asset-manifest.test.ts`
- Test: `src/tests/submit-state.test.ts`

**Step 1: 写失败测试**

覆盖：

- `getPoolAsset('OpenFour')` 返回 OpenFour 图标。
- QuoteDetails 显示 OpenFour 进度、可售数量、已募集数量、手续费率。
- OpenFour 状态不可交易时按钮显示 `暂不可交易`。
- OpenFour 进度满时按钮显示 `已发射`。
- OpenFour 卖出方向下方接收框只读；买入 exactOut 仍允许输入接收数量。

Run:

```bash
pnpm run test:unit -- quote-details asset-manifest submit-state --reporter verbose
```

Expected: FAIL。

**Step 2: 接入状态判断**

- `resolveQuoteReadyStatus()` 增加 OpenFour：
  - `progressRate >= 100`：`launched`。
  - `status !== 0`：`tradingUnavailable`。
- 接收框只读逻辑从 `internalModeKind === 'flap'` 扩展为：
  - Flap：接收框只读。
  - OpenFour 且卖出主币：接收框只读。

**Step 3: 接入图标**

- OpenFour 已接入本地池图标：`Cubepeg`、`Goplus Creator Incentives`、`Goplus SkillRoyalty`、`Likwid Dex`；未匹配时使用默认 `fourmemev2.jpeg`。
- `asset-manifest.ts` 增加 `openfour` 映射。

**Step 4: 验证**

Run:

```bash
pnpm run test:unit -- quote-details asset-manifest submit-state --reporter verbose
```

Expected: PASS。

**Step 5: 提交**

```bash
git add src/pages/swap/SwapPage.tsx src/components/QuoteDetails.tsx src/components/ProtocolSummary.tsx src/assets/asset-manifest.ts public/assets/pools src/tests
git commit -m "feat: show openfour swap state and details"
```

## Task 6: 补齐 i18n、文案和错误状态

**Files:**

- Modify: `src/i18n/locales/zh-CN.ts` 或当前项目实际 locale 文件
- Modify: `src/i18n/locales/zh-TW.ts`
- Modify: `src/i18n/locales/en-US.ts`
- Modify: `src/pages/swap/SwapPage.tsx`
- Test: `src/tests/i18n.test.ts` 或现有 i18n 测试

**Step 1: 写失败测试**

- 检查新增 key 在三语中都存在。
- 检查 OpenFour 不支持卖出 exactOut 时有明确提示。
- 检查 OpenFour 合约缺失、池不匹配、报价失败时不显示 RouteFi 兜底文案。

Run:

```bash
pnpm run test:unit -- i18n --reporter verbose
```

Expected: FAIL。

**Step 2: 添加文案**

建议新增 key：

- `swap.openfourNotMatched`
- `swap.openfourContractMissing`
- `swap.openfourExactOutSellUnsupported`
- `swap.openfourQuoteAssetMissing`
- `swap.openfourTradingUnavailable`

**Step 3: 验证**

Run:

```bash
pnpm run test:unit -- i18n --reporter verbose
```

Expected: PASS。

**Step 4: 提交**

```bash
git add src/i18n src/pages/swap/SwapPage.tsx src/tests
git commit -m "feat: add openfour swap messages"
```

## Task 7: 性能、回归和文档同步

**Files:**

- Modify: `docs/project-status.md`
- Modify: `docs/plans/README.md`
- Modify: `docs/performance-budget.md`
- Modify: `docs/frontend-reuse-guide.md`
- Modify: `docs/todo.md`
- Test: `src/tests/*`

**Step 1: 运行专项测试**

```bash
pnpm run test:unit -- openfour internal-pool quote-source internal-trade-plan quote-details asset-manifest submit-state --reporter verbose
```

Expected: PASS。

**Step 2: 运行全量测试**

```bash
pnpm run test:unit
```

Expected: PASS。

**Step 3: 构建检查**

```bash
pnpm run build
```

Expected: PASS。若出现 Vite chunk warning，确认是否仍为既有警告；OpenFour ABI/source 应保持 lazy chunk，不进入首屏主包。

**Step 4: 更新 docs**

- `docs/project-status.md`：把 OpenFour 从待开发移动到已实现模块。
- `docs/plans/README.md`：将本计划状态改为已执行。
- `docs/performance-budget.md`：记录 OpenFour lazy chunk。
- `docs/frontend-reuse-guide.md`：补充 OpenFour source / resolver / trade-plan 复用说明。
- `docs/todo.md`：删除 OpenFour 待开发项。

**Step 5: 最终提交**

```bash
git add docs src public
git commit -m "docs: document openfour internal swap support"
```

## 验收清单

- BSC OpenFour 买入 exactIn 能生成 OpenFour 报价，不请求旧 RouteFi preview。
- BSC OpenFour 买入 exactOut 能生成 OpenFour 报价和 `buy` 交易。
- BSC OpenFour 卖出 exactIn 能生成 OpenFour 报价和 `sell` 交易。
- BSC OpenFour 卖出 exactOut 被禁用或明确提示不支持。
- OpenFour `quoteAsset` 为 WBNB 时，UI 选择 BNB 也能命中。
- OpenFour `quoteAsset` 不在本地列表时，能读取 metadata 并自动替换另一侧 token。
- OpenFour 命中后不会回退 RouteFi。
- OpenFour 交易复用当前全局链上交易提示、历史记录和 hash 跳转。
- OpenFour ABI/source/trade-plan 仍为 lazy import，不进入首屏主包。
- 三语文案完整。
- 全量测试和构建通过。

## 建议提交节奏

1. `feat: add openfour contract config`
2. `feat: detect openfour internal pools`
3. `feat: quote openfour internal swaps`
4. `feat: build openfour swap transactions`
5. `feat: show openfour swap state and details`
6. `feat: add openfour swap messages`
7. `docs: document openfour internal swap support`

## 当前状态

- 状态：已执行。
- 已实现：OpenFour 作为第三个内盘 lazy `QuoteSource` 接入，支持 BSC `tokens()` + `tokenPhase()` 检测、`quoteAsset` 自动校正、BNB/WBNB 等价匹配、买入 exactIn/exactOut、卖出 exactIn、卖出 exactOut 拒绝、交易构造、授权复用、交易明细和回归测试。
- 后续：OpenFour 相关本地图标已补入；其余边界状态按真实样本补充。
