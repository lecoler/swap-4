# RouteFi Common Token Anchor Selection Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 让 BSC Swap 用户选币始终保留一侧当前常用代币，并让 RouteFi base/feeMode 直接跟随可持续更新的 common token 单一来源，同时彻底移除四币硬编码、渲染异常和重复选币分支。

**Architecture:** `common-tokens.ts` 继续作为所有常用币业务的唯一来源，RouteFi base 判断改为按 chainId/address 直接查询该集合。新增 Swap 专用纯配对策略，在不影响 Liquidity 通用配对的前提下统一普通模式、导入代币和退出内盘后的用户选币行为；严格合约边界保留异常，页面渲染改用非抛错 pair policy。

**Tech Stack:** Preact、TypeScript、Vite、Vitest、viem、现有 `TokenSelector` / `selection-orchestrator` / RouteFi Onchain quote 架构、pnpm、Control Chrome。

**Status:** 已于 2026-07-12 执行完成。合约能力和文档基线使用当前六个 common/base token：`BNB / WBNB / USDT / USDC / USD1 / FIST`。

**执行结果：** RouteFi base/feeMode 已直接复用 `common-tokens.ts`；BSC Swap 用户选币、缓存恢复和非法状态防御均已统一；旧四币配置、重复内盘选币分支和 render 阶段业务异常已移除。定向测试 `8 files / 136 tests`、全量 `174 files / 969 tests`、生产构建及资源边界门禁、Playwright `21 tests` 全部通过。Control Chrome 在用户已连接钱包的 BSC 标签页完成双非常用两方向自动校正、USD1/FIST 常用代币组合和控制台零错误 no-tx 验收，结束后恢复 `BNB -> USDT`，未签名或发送交易。

---

## 周期与交付节奏

预计 2.5～3 个工作日，按以下四个可独立回退的周期执行：

| 周期 | 预计 | 交付物 | 完成门禁 |
| --- | --- | --- | --- |
| Cycle 1：单一来源 | 0.5 天 | common address API、RouteFi base/feeMode 去重 | 六币 feeMode 单测通过；RouteFi config 无第二份 token 列表 |
| Cycle 2：选币与缓存 | 0.75 天 | Swap pair policy、历史缓存回退、旧内盘选币分支删除 | 纯函数/持久化测试通过；Liquidity 行为不变 |
| Cycle 3：页面与错误 | 0.75 天 | SwapPage 接入、render 不抛错、受控错误和状态清理 | SwapPage 回归通过；不再出现 `Uncaught (in promise)` |
| Cycle 4：清理与验收 | 0.5～1 天 | 文档/i18n 清理、全量检查、Chrome no-tx 验收 | `pnpm run check`、全文检索和人工场景全部通过 |

每个 Cycle 结束都提交一次可独立审查的 commit；如果某周期门禁失败，不进入下一周期。

---

## 固定业务规则

- 当前 BSC common/base token：BNB、WBNB、USDT、USDC、USD1、FIST。
- 后续更新只允许修改 `src/ecosystems/evm/domains/tokens/common-tokens.ts`；feeMode、RouteFi base 和选币策略必须自动跟随。
- common -> 任意和 common -> common 使用 `FROM_INPUT / 0`。
- 任意 -> common 使用 `FROM_OUTPUT / 1`。
- 用户选择导致双非常用时，保留刚选择的代币，另一侧改为 BNB。
- 历史双非常用缓存回退默认 `BNB -> USDT`。
- 内盘识别后的 actual raised token 校正优先，不能被 RouteFi anchor 二次覆盖。
- Liquidity、Solana、Handler、gas、EIP-5792 和交易提交 calldata 不在本计划范围。

---

### Task 0: 在当前仓库建立 Git 开发分支

**Files:**
- Verify only

**Step 1: 检查当前状态**

```bash
git status --short --branch
git log -3 --oneline
```

Expected: 当前分支为 `master`，工作树没有未提交文件。若存在改动，必须先识别归属并向用户报告；不得自行 stash、reset、恢复或提交。

**Step 2: 在当前仓库创建开发分支**

确认工作树干净后直接创建新分支，不使用 worktree：

```bash
git switch -c feat/routefi-common-token-anchor
```

Expected: 仍在 `D:\items\swap-4` 目录，当前分支变为 `feat/routefi-common-token-anchor`。

**Step 3: 建立任务文件白名单**

后续命令均在该分支执行。每次 `git add` 前都使用显式路径，并用以下命令复核：

```bash
git diff --cached --name-only
```

Expected: 只出现当前 Task 明确列出的文件；发现不属于本任务的改动时先取消暂存对应路径，不修改文件内容。

---

### Task 1: 让 RouteFi base token 直接复用 common token 单一来源

**Files:**
- Modify: `src/ecosystems/evm/domains/tokens/common-tokens.ts`
- Modify: `src/ecosystems/evm/domains/routefi/onchain/fee-mode.ts`
- Modify: `src/ecosystems/evm/domains/routefi/onchain/config.ts`
- Modify: `src/ecosystems/evm/domains/routefi/onchain/types.ts`
- Modify: `tests/unit/token-selector-model.test.ts`
- Modify: `tests/unit/routefi-onchain-config.test.ts`

**Step 1: 先写 common address API 失败测试**

在 `tests/unit/token-selector-model.test.ts` 增加按 chainId/address 判断的测试，明确地址大小写不敏感，BNB `ZERO_ADDRESS`、USD1、FIST 都属于 common，dummy token 不属于 common。

```ts
expect(isCommonTokenAddress(56, ZERO_ADDRESS)).toBe(true);
expect(isCommonTokenAddress(56, usd1.address.toUpperCase())).toBe(true);
expect(isCommonTokenAddress(56, fist.address)).toBe(true);
expect(isCommonTokenAddress(56, other.address)).toBe(false);
```

**Step 2: 运行测试确认 RED**

Run:

```bash
pnpm exec vitest run tests/unit/token-selector-model.test.ts
```

Expected: FAIL，因为 `isCommonTokenAddress` 尚不存在。

**Step 3: 实现唯一地址查询入口**

在 `common-tokens.ts` 新增并让 `isCommonToken()` 复用：

```ts
export function isCommonTokenAddress(chainId: number, address: string): boolean {
  const normalized = address.toLowerCase();
  return getCommonTokens(chainId).some((token) => token.address.toLowerCase() === normalized);
}

export function isCommonToken(token: Token | undefined): boolean {
  return Boolean(token && isCommonTokenAddress(token.chainId, token.address));
}
```

**Step 4: 写 RouteFi 六币 feeMode 失败测试**

在 `routefi-onchain-config.test.ts` 覆盖：

```ts
expect(isBaseToken(56, usd1.address)).toBe(true);
expect(isBaseToken(56, fist.address)).toBe(true);
expect(inferOnchainFeeMode(56, usd1.address, other.address)).toBe(FeeMode.FROM_INPUT);
expect(inferOnchainFeeMode(56, other.address, fist.address)).toBe(FeeMode.FROM_OUTPUT);
expect(inferOnchainFeeMode(56, usd1.address, fist.address)).toBe(FeeMode.FROM_INPUT);
```

同时删除 `normalizeForBaseCheck` 的旧测试，新增 config 不再暴露 `tokens/baseTokenSymbols` 的类型/对象断言。

**Step 5: 运行测试确认 RED**

```bash
pnpm exec vitest run tests/unit/routefi-onchain-config.test.ts
```

Expected: USD1/FIST base 判断 FAIL。

**Step 6: 移除 RouteFi 重复 token 配置**

- `fee-mode.ts` 使用 `isCommonTokenAddress()`。
- 仅用 `getRouteFiOnchainConfig(chainId).enabled` 判断该链是否支持 RouteFi。
- 删除只为旧四币判断服务的 `normalizeForBaseCheck()`、WBNB 映射和地址数组。
- 从 `RouteFiOnchainEnabledConfig` 与 BSC config 删除 `tokens`、`baseTokenSymbols`。
- 保留 quote/swap 对原生 BNB 使用 `ZERO_ADDRESS` 的现有逻辑，不改 calldata。

核心实现应收敛为：

```ts
export function isBaseToken(chainId: number, token: string): boolean {
  return getRouteFiOnchainConfig(chainId).enabled && isCommonTokenAddress(chainId, token);
}
```

**Step 7: 运行定向测试确认 GREEN**

```bash
pnpm exec vitest run tests/unit/token-selector-model.test.ts tests/unit/routefi-onchain-config.test.ts tests/unit/handler-tax.test.ts
```

Expected: PASS。

**Step 8: 提交 Cycle 1**

```bash
git add src/ecosystems/evm/domains/tokens/common-tokens.ts src/ecosystems/evm/domains/routefi/onchain/fee-mode.ts src/ecosystems/evm/domains/routefi/onchain/config.ts src/ecosystems/evm/domains/routefi/onchain/types.ts tests/unit/token-selector-model.test.ts tests/unit/routefi-onchain-config.test.ts
git commit -m "refactor(routefi): derive base tokens from common list"
```

---

### Task 2: 新增 Swap 专用 common-anchor 配对策略

**Files:**
- Create: `src/ecosystems/evm/features/swap/core/swap-token-pair-policy.ts`
- Create: `tests/unit/swap-token-pair-policy.test.ts`
- Reuse: `src/ecosystems/evm/domains/tokens/token-pair-selection.ts`

**Step 1: 写纯函数失败测试**

覆盖以下矩阵：

1. `BNB -> TokenA`，支付侧选 TokenB，结果 `TokenB -> BNB`。
2. `TokenA -> USDT`，接收侧选 TokenB，结果 `BNB -> TokenB`。
3. `TokenA -> USDT`，支付侧选 TokenB，结果 `TokenB -> USDT`。
4. `BNB -> USDT`，任一侧改成另一个 common，另一侧保持。
5. 选中另一侧相同 token，先执行现有反选，再满足 anchor。
6. 非 RouteFi enabled chain 保持通用 `applyTokenPairSelection` 行为。
7. 自动改另一侧时返回 `autoReplacedOpposite: true`。

建议 API：

```ts
export interface SwapTokenPairPolicyResult extends TokenPairSelection {
  autoReplacedOpposite: boolean;
}

export function applySwapTokenPairSelection(input: {
  chainId: number;
  current: TokenPairSelection;
  side: TokenPairSide;
  selectedToken: Token;
  availableTokens: readonly Token[];
}): SwapTokenPairPolicyResult;
```

**Step 2: 运行测试确认 RED**

```bash
pnpm exec vitest run tests/unit/swap-token-pair-policy.test.ts
```

Expected: FAIL，因为模块尚不存在。

**Step 3: 实现最小策略**

实现顺序必须固定：

```ts
const selectedPair = applyTokenPairSelection(input.current, input.side, input.selectedToken);
if (!routeFiEnabled || hasCommonAnchor(input.chainId, selectedPair)) {
  return { ...selectedPair, autoReplacedOpposite: false };
}
const defaultMain = resolveDefaultTokenPair(input.chainId, [...input.availableTokens]).tokenIn;
if (!defaultMain) return { ...selectedPair, autoReplacedOpposite: false };
return input.side === 'first'
  ? { first: selectedPair.first, second: defaultMain, autoReplacedOpposite: true }
  : { first: defaultMain, second: selectedPair.second, autoReplacedOpposite: true };
```

不得复制常用币地址，不得按 symbol 判断，不得修改通用 `applyTokenPairSelection()`。

**Step 4: 运行测试确认 GREEN**

```bash
pnpm exec vitest run tests/unit/swap-token-pair-policy.test.ts tests/unit/token-pair-selection.test.ts tests/unit/liquidity-pair-selector.test.tsx
```

Expected: 新策略和通用/Liquidity 旧行为全部 PASS。

**Step 5: 提交配对策略**

```bash
git add src/ecosystems/evm/features/swap/core/swap-token-pair-policy.ts tests/unit/swap-token-pair-policy.test.ts
git commit -m "feat(swap): enforce common token anchor selection"
```

---

### Task 3: 校验历史选择缓存并确定性回退默认币对

**Files:**
- Modify: `src/ecosystems/evm/features/swap/core/token-selection.ts`
- Modify: `src/ecosystems/evm/features/swap/core/swap-token-pair-policy.ts`
- Modify: `tests/unit/token-selection.test.ts`
- Modify: `tests/unit/swap-token-pair-policy.test.ts`

**Step 1: 写缓存失败测试**

新增：

```ts
storeTokenSelection(56, tokenA, tokenB, storage);
const restored = resolveStoredTokenSelection(56, [bnb, usdt, tokenA, tokenB], storage);
expect(restored).toEqual({ tokenIn: bnb, tokenOut: usdt });
```

同时断言：

- `TokenA -> FIST` 正常恢复，因为 FIST 是 common。
- `USD1 -> TokenA` 正常恢复。
- 非 BSC/RouteFi-disabled chain 不新增该限制。
- 缓存 token 缺失或 JSON 损坏仍回退链级默认币对。

**Step 2: 运行测试确认 RED**

```bash
pnpm exec vitest run tests/unit/token-selection.test.ts
```

Expected: 双非常用缓存仍被恢复，测试 FAIL。

**Step 3: 新增无副作用校验 helper**

在 pair policy 中提供：

```ts
export function isAllowedStoredSwapPair(chainId: number, pair: TokenPairSelection): boolean;
```

规则：RouteFi 未启用返回 true；BSC RouteFi 要求两侧存在且至少一侧 common。

**Step 4: 在恢复边界统一回退**

`resolveStoredTokenSelection()` 先按地址恢复，再调用校验；失败时直接返回同一次 `resolveDefaultTokenPair()` 得到的 `BNB -> USDT`。不改 storage key，不写迁移兼容，不猜测保留哪一侧。

**Step 5: 运行测试确认 GREEN**

```bash
pnpm exec vitest run tests/unit/token-selection.test.ts tests/unit/swap-token-pair-policy.test.ts
```

Expected: PASS。

**Step 6: 提交缓存门禁**

```bash
git add src/ecosystems/evm/features/swap/core/token-selection.ts src/ecosystems/evm/features/swap/core/swap-token-pair-policy.ts tests/unit/token-selection.test.ts tests/unit/swap-token-pair-policy.test.ts
git commit -m "fix(swap): reset invalid stored token pairs"
```

---

### Task 4: 用统一策略替换 SwapPage 普通/内盘两套用户选币分支

**Files:**
- Modify: `src/ecosystems/evm/features/swap/page/SwapPage.tsx`
- Modify: `src/ecosystems/evm/features/swap/page/swap-selection-helpers.ts`
- Modify: `tests/unit/swap-page.test.tsx`
- Modify or delete obsolete assertions in: `tests/unit/swap-page-helpers.test.ts`

**Step 1: 写页面行为失败测试**

在 `swap-page.test.tsx` 通过现有 TokenSelector mock 覆盖：

- `BNB -> TokenA` 打开支付侧并选择 TokenB，两个 token 按钮变为 `TokenB / BNB`。
- `TokenA -> USDT` 在接收侧选择 TokenB，结果 `BNB / TokenB`。
- 自动替换另一侧时 pay/receive 金额、quoteResult、preview、final quote 和 readiness key 被清空。
- 只替换非常用侧且另一侧仍 common 时，不发生额外 BNB 替换。
- 从内盘状态重新选择普通 token 时也走同一策略。
- Handler 完成内盘识别后，`useInternalModeInitEffect` 仍可把另一侧校正为实际 raised token。

**Step 2: 运行页面测试确认 RED**

```bash
pnpm exec vitest run tests/unit/swap-page.test.tsx
```

Expected: 当前普通分支允许双非常用，至少相关用例 FAIL。

**Step 3: 替换 `selectToken()`**

- 删除 `wasInternalMode` 条件分支。
- 删除页面直接调用 `applyTokenPairSelection()`。
- 始终调用 `applySwapTokenPairSelection()`。
- 把策略的 `first/second` 一次性写回 `tokenIn/tokenOut`。
- `autoReplacedOpposite` 或重复反选导致两侧变化时，清空双边金额并把 `editedSide` 重置为 `pay`。
- 所有路径继续调用一次 `resetQuoteAfterTokenChange()`，不得重复清状态。

**Step 4: 删除旧 helper**

若 `resolveDefaultOppositeToken()` 不再有消费者，从 `swap-selection-helpers.ts` 和对应测试中删除；不得保留“以后可能用”的死代码。

**Step 5: 回归导入与上下切换**

- 自定义地址导入后的 `onSelect` 自动进入同一策略。
- `switchTokens()` 只交换已合法 pair；不额外强制重选。
- token list 异步刷新只按地址更新 metadata，不重建非法 pair。

**Step 6: 运行定向测试确认 GREEN**

```bash
pnpm exec vitest run tests/unit/swap-page.test.tsx tests/unit/token-selector.test.tsx tests/unit/token-pair-selection.test.ts tests/unit/liquidity-page.test.tsx
```

Expected: PASS。

**Step 7: 提交 Cycle 2**

```bash
git add src/ecosystems/evm/features/swap/page/SwapPage.tsx src/ecosystems/evm/features/swap/page/swap-selection-helpers.ts tests/unit/swap-page.test.tsx tests/unit/swap-page-helpers.test.ts
git commit -m "refactor(swap): unify token pair selection policy"
```

如果 `swap-page-helpers.test.ts` 未实际修改，不得为了匹配命令而暂存它。

---

### Task 5: 将 feeMode 渲染调用改为非抛错 pair policy

**Files:**
- Modify: `src/ecosystems/evm/features/swap/core/quote-mode.ts`
- Modify: `src/ecosystems/evm/features/swap/page/SwapPage.tsx`
- Review/Modify: `src/ecosystems/evm/features/swap/page/selection-orchestrator-runtime.ts`
- Modify: `src/ecosystems/evm/domains/routefi/onchain/errors.ts`
- Modify: `src/shared/i18n/locales/zh-CN-evm.ts`
- Modify: `src/shared/i18n/locales/zh-TW-evm.ts`
- Modify: `tests/unit/routefi-onchain-config.test.ts`
- Modify: `tests/unit/routefi-errors.test.ts`
- Modify: `tests/unit/swap-page.test.tsx`

**Step 1: 写非抛错策略失败测试**

在 `routefi-onchain-config.test.ts` 增加：

```ts
expect(resolveRouteFiQuoteFeeModePolicy(56, tokenA.address, tokenB.address)).toEqual({
  allowed: false,
  reason: 'TOKEN_TO_TOKEN_NOT_ALLOWED',
});
expect(resolveRouteFiQuoteFeeModePolicy(56, tokenA.address, fist.address)).toEqual({
  allowed: true,
  feeMode: 'FROM_OUTPUT',
});
```

**Step 2: 运行测试确认 RED**

```bash
pnpm exec vitest run tests/unit/routefi-onchain-config.test.ts
```

Expected: policy 函数不存在。

**Step 3: 实现 discriminated union**

在 `quote-mode.ts` 增加：

```ts
export type RouteFiQuoteFeeModePolicy =
  | { allowed: true; feeMode: FeeMode }
  | { allowed: false; reason: 'TOKEN_TO_TOKEN_NOT_ALLOWED' };
```

该函数只捕获已知业务拒绝；未知错误继续抛出，避免静默掩盖配置或程序错误。严格 `inferRouteFiQuoteFeeMode()` 保留给提交/构造器边界。

**Step 4: 写 SwapPage render 回归测试**

构造双非常用的异常初始/恢复状态并输入金额，断言：

- render 不抛异常；
- 状态进入 `quoteUnavailable` 或保持受控不可询价；
- 旧 preview/quote/final quote 被清除；
- 不调用 RouteFi aggregate quote；
- 不出现 unhandled rejection。

**Step 5: 运行测试确认 RED**

```bash
pnpm exec vitest run tests/unit/swap-page.test.tsx
```

Expected: 当前 `pollingQuoteContext` useMemo 抛 `TOKEN_TO_TOKEN_NOT_ALLOWED`。

**Step 6: 改造 `pollingQuoteContext`**

- render/useMemo 只读取 policy 结果。
- `activeSwapMode === 'routefi'` 且 policy 不允许时返回 `undefined`，由 effect/runtime 设置受控错误；不得在 render 中 setState。
- 内盘和 native-wrap context 使用其现有非 RouteFi feeMode 占位语义，不调用 RouteFi pair 拒绝。
- 把 `activeSwapMode` 和 policy 加入正确依赖，避免 stale context。

**Step 7: 收紧 selection runtime 错误处理**

检查 `selection-orchestrator-runtime.ts` 的 catch：已知 pair 不允许不得被转换成“池类型检测失败并 fallback RouteFi”的假象。正常选币不应到达该分支；异常到达时应清理 seed/tax route 并交给页面受控错误，不启动 quote plan。

**Step 8: 改为可持续的通用提示**

把硬编码枚举提示替换为稳定 key：

```text
RouteFi requires at least one side to be a common token.
```

简中：`RouteFi 交易对至少需要一侧为常用代币。`

繁中：`RouteFi 交易對至少需要一側為常用代幣。`

删除旧四币英文 key 和两份翻译，不保留兼容文案。

**Step 9: 运行 Cycle 3 测试**

```bash
pnpm exec vitest run tests/unit/routefi-onchain-config.test.ts tests/unit/routefi-errors.test.ts tests/unit/swap-page.test.tsx tests/unit/routefi-amount-refresh.test.ts tests/unit/routefi-submit-precheck.test.ts
```

Expected: PASS，且控制台无 unhandled rejection。

**Step 10: 提交 Cycle 3**

```bash
git add src/ecosystems/evm/features/swap/core/quote-mode.ts src/ecosystems/evm/features/swap/page/SwapPage.tsx src/ecosystems/evm/features/swap/page/selection-orchestrator-runtime.ts src/ecosystems/evm/domains/routefi/onchain/errors.ts src/shared/i18n/locales/zh-CN-evm.ts src/shared/i18n/locales/zh-TW-evm.ts tests/unit/routefi-onchain-config.test.ts tests/unit/routefi-errors.test.ts tests/unit/swap-page.test.tsx
git commit -m "fix(routefi): handle invalid fee mode pairs without render errors"
```

---

### Task 6: 清理旧口径、死代码和有效文档

**Files:**
- Modify: `docs/project-status.md`
- Modify: `docs/frontend-reuse-guide.md`
- Modify: `docs/routefi-onchain-integration.md`
- Modify: `docs/backend-integration-check.md`
- Modify: `docs/routefi-token-route-checks.md`
- Modify: `docs/backend/static-json-data-backend-integration.md`
- Modify: `docs/plans/README.md`
- Review: `docs/project-rules.md`
- Review marked history: `docs/plans/archive/completed/2026-06-19-w-routefi-onchain-ca-migration.md`
- Review marked history: `docs/plans/archive/completed/2026-07-08-w-routefi-v1-pure-onchain-upgrade.md`

**Step 1: 扫描所有重复/过时口径**

```bash
rg -n -P "BNB/WBNB/USDT/USDC(?!/USD1)|BNB / WBNB / USDT / USDC(?! / USD1)|normalizeForBaseCheck|baseTokenSymbols|resolveDefaultOppositeToken|RouteFi Onchain requires at least one side" src tests docs --glob '!docs/plans/**' --glob '!docs/archive/reference/**'
```

Expected before cleanup: 至少命中旧 i18n、状态/复用文档或死 helper；逐项确认，不做无关替换。

**Step 2: 更新当前状态文档**

记录：

- current common/base token 六币集合；
- `common-tokens.ts` 单一来源；
- 动态 common anchor 选币；
- 历史非法缓存回退；
- render 不抛业务错误；
- 内盘实际 raised token 优先；
- Liquidity 不受约束。

文档不要复制地址数组；需要列名称时明确“当前集合”，并同时注明唯一源码位置。

**Step 3: 保留历史但标记废弃**

不得改写旧实测数值；只保留已添加的 2026-07-12 superseded note，确保读者不会依据旧 `CAKE -> FIST` / `USD1 -> CAKE` 结论恢复四币逻辑。

**Step 4: 删除死代码和旧测试名称**

```bash
rg -n "normalizeForBaseCheck|baseTokenSymbols|resolveDefaultOppositeToken|TOKEN_TO_TOKEN_NOT_ALLOWED" src tests
```

允许保留：

- `TOKEN_TO_TOKEN_NOT_ALLOWED` 防御性业务 code；
- strict builder 测试；
- 非抛错 policy 测试。

其余仅服务旧四币/双分支实现的代码必须删除。

**Step 5: 运行文档和 i18n 门禁**

```bash
pnpm run check:i18n
rg -n -P "BNB/WBNB/USDT/USDC(?!/USD1)|BNB / WBNB / USDT / USDC(?! / USD1)" docs src tests --glob '!docs/plans/**' --glob '!docs/archive/reference/**'
```

Expected: i18n PASS；第二条不再命中限制性旧口径。若历史/引用场景必须出现，必须写明已废弃且包含 USD1/FIST 当前口径。

**Step 6: 提交文档和清理**

```bash
git add docs/project-status.md docs/frontend-reuse-guide.md docs/routefi-onchain-integration.md docs/backend-integration-check.md docs/routefi-token-route-checks.md docs/backend/static-json-data-backend-integration.md docs/project-rules.md docs/plans/README.md docs/plans/archive/completed/2026-06-19-w-routefi-onchain-ca-migration.md docs/plans/archive/completed/2026-07-08-w-routefi-v1-pure-onchain-upgrade.md
git commit -m "docs(routefi): record common token anchor rules"
```

代码死文件若在本任务删除，必须加入实际删除文件；不得使用宽泛 `git add .`。

---

### Task 7: 全量验证与 Control Chrome no-tx 验收

**Files:**
- Verify only; no feature edits unless a failing test reveals an in-scope defect
- Update after verification: `docs/project-status.md`
- Move after completion: `docs/plans/2026-07-12-w-routefi-common-token-anchor-selection.md` -> `docs/plans/archive/completed/2026-07-12-w-routefi-common-token-anchor-selection.md`
- Modify after completion: `docs/plans/README.md`

**Step 1: 定向测试**

```bash
pnpm exec vitest run tests/unit/token-selector-model.test.ts tests/unit/token-pair-selection.test.ts tests/unit/swap-token-pair-policy.test.ts tests/unit/token-selection.test.ts tests/unit/routefi-onchain-config.test.ts tests/unit/routefi-errors.test.ts tests/unit/swap-page.test.tsx tests/unit/liquidity-page.test.tsx
```

Expected: 全部 PASS。

**Step 2: 全项目检查**

```bash
pnpm run check
```

Expected:

- 全部 Vitest PASS；
- i18n PASS；
- TypeScript PASS；
- Vite production build PASS；
- production bundle 无 dev log marker；
- first-screen runtime boundary PASS。

项目未定义独立 lint script，不得声称运行了 lint；以 `tsc --noEmit`、Vitest 和现有 `check` 门禁为准。

**Step 3: 可选 E2E 回归**

```bash
pnpm run test:e2e
```

Expected: mock E2E PASS。若环境不具备 Playwright 浏览器，记录环境阻塞，但不得用它替代 unit/build。

**Step 4: Control Chrome 手工场景**

连接用户已打开且已连接钱包的 BSC 标签页，只做选币和询价观察，不点击钱包确认：

1. `BNB -> USDT` 基线正常。
2. `BNB -> TokenA` 后把 BNB 改为 TokenB，结果 `TokenB -> BNB`。
3. `TokenA -> USDT` 后把 USDT 改为 TokenB，结果 `BNB -> TokenB`。
4. `TokenA -> FIST`、`USD1 -> TokenA` 不自动改币，能够进入 RouteFi 询价。
5. `USD1 -> FIST` 使用 feeMode 0；`TokenA -> FIST` 使用 feeMode 1，可从 dev quote/multicall 参数观察，不提交交易。
6. 选择一个 FourMeme/Flap/OpenFour token，确认实际 raised token 校正仍生效。
7. 控制台无 `TOKEN_TO_TOKEN_NOT_ALLOWED` unhandled rejection。

**Step 5: 检查 git 范围**

```bash
git status --short
git diff --check
git diff --stat master...HEAD
```

确认没有暂存或提交任何不属于本计划的文件。

**Step 6: 归档计划并记录结果**

- 将本计划移入 `docs/plans/archive/completed/`。
- 在 `docs/plans/README.md` 从待执行移到已完成。
- 在 `docs/project-status.md` 记录自动化命令、Chrome 场景和 no-tx 边界。

**Step 7: 最终文档提交**

```bash
git add docs/project-status.md docs/plans/README.md docs/plans/archive/completed/2026-07-12-w-routefi-common-token-anchor-selection.md
git commit -m "docs(routefi): record common anchor verification"
```

---

## 风险审查

| 风险 | 防护 |
| --- | --- |
| 后续新增 common token 只更新 UI、feeMode 未更新 | RouteFi `isBaseToken` 直接调用 `isCommonTokenAddress`，六币和未来新增 token 用单测锁定 |
| 修改通用 pair helper 影响 Liquidity | 新建 Swap 专用策略；通用 helper 不变；Liquidity 定向回归 |
| 内盘 raised token 被强制替换成 BNB | common anchor 只处理用户选择；内盘 init 校正后不再运行该策略 |
| 自动替换后沿用旧金额/route | 策略返回 `autoReplacedOpposite`；页面清空双边金额及所有 quote/readiness |
| render 再次抛业务异常 | useMemo 只消费非抛错 policy；strict infer 仅留在构造/提交边界 |
| 当前 common 更新影响风险/测税过滤 | 这是既有 common token 语义；计划不拆第三份名单，并由 Handler/risk 定向测试确认影响可见且一致 |
| 非 BSC 链被误加限制 | pair policy 先检查 RouteFi config enabled；disabled chain 保持通用选币行为 |
| 历史文档恢复四币逻辑 | 活跃文档全文门禁；关键 archived plan 顶部标记 superseded |

## 完成标准

- 用户操作无法产生 BSC RouteFi 双非常用币对。
- USD1、FIST 与未来 common token 自动参与 RouteFi base/feeMode，无需修改 fee-mode/config。
- 历史非法缓存回退 `BNB -> USDT`。
- 页面不再出现 `fee-mode.ts: TOKEN_TO_TOKEN_NOT_ALLOWED` 未捕获异常。
- 内盘、Liquidity、Solana、RouteFi 提交/gas/EIP-5792 无回归。
- 无旧四币硬编码、无普通/内盘用户选币双分支、无无消费者 helper。
- 自动化检查和 Control Chrome no-tx 验收均有记录。
