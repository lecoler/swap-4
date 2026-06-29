# W Swap First Screen Runtime Code Splitting Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 在不改变 Swap 交易语义、RPC 合并策略和首屏 UI 的前提下，把 `SwapPage` 中首屏不执行的运行时逻辑改为按需加载，继续降低 `App-*.js` 主 chunk。

**Architecture:** 已完成的 `SwapPage` hook 拆分属于职责拆分，但这些 hook 仍由 `SwapPage.tsx` 静态 import，因此仍会进入主包。本计划把提交交易、Handler tax、selection runtime、swap-refresh runtime 等“首屏无金额/无交互不会执行”的逻辑移到动态 import 的 runtime 模块中；hook 保留为轻量壳，继续负责 React/Preact 生命周期、状态传入和清理。所有任务按最小闭环执行，每步都用现有 Vitest、生产构建和首屏测量验证。

**Tech Stack:** Preact、TypeScript、Vite dynamic import、Vitest、Playwright first-screen measurement、viem、Multicall3 aggregate3、pnpm。

**Superseded Note (2026-06-29):** 本计划中“Handler tax 只在 RouteFi quote ready 且有输入金额时加载”的执行口径已被后续修正。最新规则是：`routefi:init` 的 `tax expectedOut` ready 后立即按需加载 Handler tax runtime 并触发 `simulateTokenTaxes`，不等待用户输入金额；首屏仍通过 selection delayed idle 与 dynamic import 保持按需加载。

---

## 执行结果

状态：已执行完成。

- 已提交：`47afdf7 perf: lazy load swap submit runtime`、`e2ce3c8 perf: lazy load handler tax runtime`、`a0eab4f perf: lazy load selection orchestrator runtime`、`d87da76 perf: lazy load swap refresh runtime`、`6c46e7a refactor: split swap helper dependency islands`、`8c4f617 fix: strip dev event markers from production bundle`。
- 最新构建：`App-*.js` 为 `398.02KB min / 121.83KB gzip`。
- 对比本计划基线：`App-*.js` gzip 从 `141.95KB` 降至 `121.83KB`，减少约 `20.12KB gzip`。
- 最新首屏测量：desktop `heading=76ms / fcp=72ms / load=77ms`；mobile `heading=90ms / fcp=88ms / load=90ms`。
- 首屏 RPC：500ms 内 BSC RPC 为 `0`；3 秒内 BSC RPC 为 `2`，分别是 delayed idle 的 `eth_chainId+eth_blockNumber` 和 `selection-orchestrator` aggregate3。
- 浏览器验收：重启当前项目 Vite dev server 后，在 `http://192.168.31.200:3000/` 验证首屏中文懒加载、BNB->USDT 输入金额报价、税费展示和未连接钱包按钮状态，控制台无 error/warn。

## 0. 当前基线

最近验证结果：

- `App-*.js`：`472.54KB min / 141.95KB gzip`。
- 首屏 desktop：`heading=65ms / fcp=64ms / load=66ms`。
- 首屏 mobile：`heading=70ms / fcp=68ms / load=70ms`。
- 无已保存钱包冷启动首屏 `500ms` 内 BSC RPC：`0`。
- 3 秒内 BSC RPC：`3`，均延后到约 `867ms+`。
- `pnpm run check`：通过。

已完成但不等于 code splitting 的内容：

- `SwapPage.tsx` 已抽出 `useSelectionOrchestratorEffect()`。
- `SwapPage.tsx` 已抽出 `useSwapRefreshEffect()`。
- `SwapPage.tsx` 已抽出 `useInternalModeInitEffect()`。
- `SwapPage.tsx` 已抽出 `useSwapSubmit()`。

这些 hook 目前仍是静态 import，主包仍包含它们的运行时依赖。本计划只继续处理动态加载，不重复做职责拆分。

## 1. 优化目标

| 指标 | 当前 | 第一目标 | 第二目标 |
| --- | ---: | ---: | ---: |
| `App-*.js` gzip | `141.95KB` | `<= 140KB` | `<= 138KB` |
| 首屏 500ms 内 BSC RPC | `0` | 继续 `0` | 继续 `0` |
| desktop FCP | `64ms` | 不回退超过 `+20ms` | 不回退超过 `+20ms` |
| mobile FCP | `68ms` | 不回退超过 `+20ms` | 不回退超过 `+20ms` |
| Swap 输入金额 quote | 正常 | 行为不变 | 行为不变 |
| RouteFi / native-wrap / FourMeme / Flap / OpenFour | 正常 | 行为不变 | 行为不变 |

## 2. 明确边界

必须保留：

- `selection-orchestrator` 作为选币后的唯一总事件。
- RouteFi / native-wrap / FourMeme / Flap / OpenFour 五种模式。
- RouteFi amount-refresh 的 `Handler price + RouteFi quote` 单次 aggregate3。
- FourMeme / Flap / OpenFour amount-refresh 的 mode aggregate3。
- allowance readiness cache、approve 后乐观 allowance、post-tx refresh。
- 首屏无金额时不启动 Handler 当前价轮询。
- 首屏 500ms 内 BSC RPC 为 0。
- 当前 dev event 日志语义；生产构建不包含 dev event 日志。

明确不做：

- 不新增依赖。
- 暂不引入 `terser`、`lightningcss`、gzip/brotli 生成插件等额外压缩库；本计划只做 runtime code splitting。
- 不拆 `SwapPanel` 首屏表单本体，避免 loading 闪烁。
- 不恢复 `selection-prewarm`。
- 不做历史版本兼容迁移。
- 不改变 RPC 节点选择、节点配置和钱包交易 provider 策略。
- 不把钱包交易、receipt polling、GoPlus、K 线 HTTP 塞进 aggregate3。
- 不为了降包体删除现有功能。

## 3. 总体执行顺序

每个任务单独提交，方便回滚：

1. `perf: lazy load swap submit runtime`
2. `perf: lazy load handler tax runtime`
3. `perf: lazy load selection orchestrator runtime`
4. `perf: lazy load swap refresh runtime`
5. `refactor: split swap helper dependency islands`
6. `docs: update first screen runtime splitting results`

本计划的执行优先级是：

1. 先做 `swap-submit-runtime`：边界最清晰，只在用户点击交易时需要，首屏完全不需要。
2. 再做 `handler-tax-runtime`：只在 RouteFi quote ready 且有金额时需要，首屏无金额不需要。
3. 再做 `selection-orchestrator-runtime`：仍由 delayed idle 触发，但重逻辑不进主包。
4. 再做 `swap-refresh-runtime`：输入金额后才需要 quote/price/internal amount-refresh 重逻辑。
5. 最后做 helper 依赖岛拆分：收益依赖前面拆分结果，作为清理主包依赖链的收尾任务。

不建议调整顺序。`swap-refresh-runtime` 风险最高，因为它承载 quote、price、balance dirty 和 allowance readiness dirty 的 1500ms 调度；必须等低风险任务稳定后再做。

### 3.1 审查修正：静态依赖入口必须一并处理

当前源码里有几个静态依赖入口会影响 runtime splitting 的真实收益：

| 依赖 | 当前入口 | 风险 | 处理方式 |
| --- | --- | --- | --- |
| `domains/handler/handler-tax` | `SwapPage.tsx` 直接 import；`swap-page-helpers.ts` import；`routefi-mode-init.ts` import | 只移走 `SwapPage` 内联 tax effect 不一定降低主包，因为其它入口仍会把 handler-tax 拉进 `App` | Task 2 先拆 tax effect；Task 3 移走 `routefi-mode-init` 静态入口；Task 5 清理 `swap-page-helpers` 入口；验收时按真实 build 结果判断 |
| `swap-page-helpers.ts` | `SwapPage`、submit hook、selection hook、refresh hook、post-tx hook 多处 import | 该文件同时包含首屏 UI helper、Handler tax helper、内盘合约 helper、allowance cache helper，容易成为主包依赖汇聚点 | Task 5 必须执行；如果 Task 2 / Task 3 后 App gzip 未下降，优先提前执行 Task 5 |
| `scheduleSelectionOrchestratorIdle()` | 当前定义在 `swap-page-helpers.ts` | selection hook 即使只需要 idle helper，也会通过大 helper 文件带入额外依赖 | Task 3 必须把 idle helper 移到轻量文件，例如 `selection-idle.ts` |

因此，本计划的验收不能只看“新增 runtime 文件”，还必须看 build 后 `App-*.js` 是否真的下降。如果某个任务因为其它静态入口暂时没有体积收益，需要在任务结果里记录原因，并继续后续依赖岛拆分。

## 4. Runtime Code Splitting 统一实现模式

### 4.1 Hook 只保留轻量壳

`SwapPage` 仍正常静态 import hook，但 hook 文件只能保留：

- Preact lifecycle：`useEffect` / `useRef` / `useMemo`。
- 入参类型和 setter 透传。
- scheduler 注册与 cleanup。
- delayed idle / debounce / timeout 壳。
- 必须在当前 render 立即执行的轻量状态判断。

hook 文件不得静态 import 首屏不执行的重运行时依赖，例如：

- wallet transaction 提交逻辑；
- RouteFi final quote / stale quote refresh；
- Handler tax；
- RouteFi seed init；
- routefi amount-refresh；
- internal mode amount-refresh builder；
- Handler price client；
- Multicall3 aggregate read plan executor；
- 内盘合约配置和 allowance decode。

### 4.2 Runtime 文件承接业务逻辑

runtime 文件命名固定为：

- `swap-submit-runtime.ts`
- `handler-tax-runtime.ts`
- `selection-orchestrator-runtime.ts`
- `swap-refresh-runtime.ts`

runtime 文件可以静态 import 自己需要的重依赖，因为 runtime 本身会成为异步 chunk。

### 4.3 只允许 type-only 引用 runtime 类型

hook 壳如果需要 runtime 类型，必须使用：

```ts
import type { UseSwapSubmitInput } from './swap-submit-runtime';
```

不允许写成：

```ts
import { runSwapSubmit } from './swap-submit-runtime';
```

原因：普通 import 会把 runtime 重新拉回 `App-*.js` 主 chunk。

### 4.4 动态 import 使用 module-level promise 缓存

每个 runtime 使用同一模式：

```ts
let runtimePromise: Promise<typeof import('./swap-submit-runtime')> | undefined;

function loadSwapSubmitRuntime() {
  runtimePromise ??= import('./swap-submit-runtime');
  return runtimePromise;
}
```

要求：

- 不在 render 阶段调用 loader。
- 不在 effect 注册阶段无条件调用 loader。
- 只在真实事件发生时加载 runtime。
- 同一个 runtime 不重复 import。

### 4.5 传参使用当前 render 的最新 input

事件型 hook，例如 submit，必须用 ref 保存最新 input：

```ts
import { t } from '../../../shared/i18n';

export function useSwapSubmit(input: UseSwapSubmitInput) {
  const inputRef = useRef(input);
  inputRef.current = input;

  const submit = async () => {
    try {
      const runtime = await loadSwapSubmitRuntime();
      await runtime.runSwapSubmit(inputRef.current);
    } catch {
      inputRef.current.setError(t('Transaction module failed to load. Please retry.'));
    }
  };

  return { submit };
}
```

原因：用户点击时可能已经经历过金额、token、wallet 或 slippage 变化，不能使用旧闭包。

动态 import 失败也必须兜底。chunk 加载失败时不能让点击、selection 或 refresh 静默无响应；submit hook 至少要写入 `setError()`，selection runtime 至少要按当前 selection 失败策略回退 `routefi`，swap-refresh runtime 至少要进入当前 quote/balance/readiness dirty 的失败路径。

### 4.6 预取策略

默认不做首屏预取。

允许的后续优化：

- `swap-submit-runtime` 可以在状态进入 `previewReady` / `approveReady` / `readyToSwap` 后通过 delayed idle 预取，减少首次点击延迟。
- `swap-refresh-runtime` 可以在用户输入金额非空后立即预取，但不能在无金额首屏预取。

第一版执行时先不做预取，先验证主包下降和功能稳定；只有用户实际感受到首次交互延迟时再补预取。

### 4.7 验收关注点

每个 runtime 任务完成后必须检查：

- build 输出是否出现对应 runtime 异步 chunk。
- `App-*.js` gzip 是否下降或至少不回升。
- 首屏 500ms 内 BSC RPC 仍为 `0`。
- 相关流程功能不变：
  - submit runtime：提交、授权、batch、toast、history、post-tx refresh。
  - handler tax runtime：RouteFi 有金额时税率展示。
  - selection runtime：默认首屏 delayed idle 后选币总事件、native-wrap、routefi、内盘判断。
  - swap-refresh runtime：RouteFi 和内盘输入金额后的 1500ms aggregate3。

建议每完成一个任务都执行：

```bash
pnpm test -- tests/unit/swap-page.test.tsx
pnpm run build
pnpm run measure:first-screen
```

全部完成后执行：

```bash
pnpm run check
pnpm run measure:first-screen
pnpm run check:prod-logs
git diff --check
```

---

## Task 1: Lazy Load Swap Submit Runtime

**目的：** 交易提交相关逻辑只在用户点击主按钮后加载，不进入无金额首屏主包。

**Files:**

- Modify: `src/features/swap/page/use-swap-submit.ts`
- Create: `src/features/swap/page/swap-submit-runtime.ts`
- Test: `tests/unit/swap-page.test.tsx`
- Docs later: `docs/performance-budget.md`

### Step 1: 记录当前静态依赖

确认 `use-swap-submit.ts` 当前静态 import 的提交相关依赖：

```bash
rg -n "^import .*from" src/features/swap/page/use-swap-submit.ts
```

重点依赖：

- `switchWalletChain`
- `supportsAtomicBatch`
- `requestQuoteFromRegistry`
- `notifyTx`
- `notifyTxSubmitted`
- `writeApprovedAllowanceFromTx`
- `resolveGasSpeedOverrides`
- `buildPreviewRequest`
- `buildQuoteRate`

这些都不应该在无金额首屏主包里急需执行。

### Step 2: 创建 runtime 模块

创建 `src/features/swap/page/swap-submit-runtime.ts`。

要求：

- 从现有 `use-swap-submit.ts` 迁移完整 `submit` 实现。
- 导出 `runSwapSubmit(input: UseSwapSubmitInput): Promise<void>`。
- 导出 `UseSwapSubmitInput` 类型。
- 保留当前所有行为：
  - 未连接钱包时调用 `connectWallet()` 后返回；
  - 钱包链不匹配时调用 `switchWalletChain()`；
  - `approveReady + finalQuote` 时先发 approve；
  - approve receipt 成功后写 allowance cache；
  - batch gas saving 走 EIP-5792 能力判断；
  - 提交成功后清空输入、quote、final quote，并触发 post-tx refresh；
  - stale preview 提交前调用 `requestQuoteFromRegistry()` 刷新；
  - 错误用 `friendlyError()` 和 toast 输出。

### Step 3: 把 hook 改成轻量壳

修改 `src/features/swap/page/use-swap-submit.ts`：

```ts
import { useRef } from 'preact/hooks';
import { t } from '../../../shared/i18n';
import type { UseSwapSubmitInput } from './swap-submit-runtime';

let submitRuntimePromise: Promise<typeof import('./swap-submit-runtime')> | undefined;

function loadSubmitRuntime() {
  submitRuntimePromise ??= import('./swap-submit-runtime');
  return submitRuntimePromise;
}

export function useSwapSubmit(input: UseSwapSubmitInput) {
  const inputRef = useRef(input);
  inputRef.current = input;

  const submit = async () => {
    try {
      const runtime = await loadSubmitRuntime();
      await runtime.runSwapSubmit(inputRef.current);
    } catch {
      // 动态 chunk 加载失败时也要给 UI 一个明确错误，不能静默吞掉点击。
      inputRef.current.setError(t('Transaction module failed to load. Please retry.'));
    }
  };

  return { submit };
}
```

注意：

- `import type` 必须保持 type-only，避免 runtime 被静态打包。
- `submit` 使用 `inputRef.current`，避免用户点击时使用旧闭包。
- 不在 render 阶段 import runtime。
- 动态 import 失败时必须写入错误状态；不要让主按钮点击无反馈。
- i18n 懒加载计划会把英文展示文案作为 key，因此这里不要新增 `swap.runtimeLoadFailed` 这类语义 key；直接使用英文文案 key，并在 `zh-CN` / `zh-TW` 语言包里补对应翻译。
- 如果钱包/RPC 边界计划已经先执行，`supportsAtomicBatch` 应已被 `loadAtomicBatchSupport` 取代；迁移 submit runtime 时必须保留缓存后的能力读取，不要把直接 `supportsAtomicBatch()` 调用重新带回提交路径。

### Step 4: 验证功能

运行：

```bash
pnpm test -- tests/unit/swap-page.test.tsx
pnpm run build
```

预期：

- swap page tests 通过。
- build 通过。
- build 输出中出现 `swap-submit-runtime-*.js` 或类似异步 chunk。
- `App-*.js` gzip 下降。

### Step 5: 首屏测量

运行：

```bash
pnpm run measure:first-screen
```

预期：

- 首屏 500ms 内 BSC RPC 仍为 `0`。
- desktop/mobile FCP 不回退超过 `+20ms`。

### Step 6: Commit

```bash
git add src/features/swap/page/use-swap-submit.ts src/features/swap/page/swap-submit-runtime.ts tests/unit/swap-page.test.tsx
git commit -m "perf: lazy load swap submit runtime"
```

---

## Task 2: Lazy Load Handler Tax Runtime

**目的：** Handler tax 只在 RouteFi quote ready 且有输入金额时加载；无金额首屏不加载测税逻辑。

注意：本任务不会单独保证 `domains/handler/handler-tax` 立刻离开 `App` 主包，因为当前 `routefi-mode-init.ts` 和 `swap-page-helpers.ts` 仍会静态引用它。Task 2 的目标是先移走 `SwapPage` 的测税 effect 和直接 tax 依赖；真实主包收益需要结合 Task 3 和 Task 5 验证。

**Files:**

- Modify: `src/features/swap/page/SwapPage.tsx`
- Create: `src/features/swap/page/use-handler-tax-effect.ts`
- Create: `src/features/swap/page/handler-tax-runtime.ts`
- Test: `tests/unit/swap-page.test.tsx`

### Step 1: 抽出 hook 壳

创建 `src/features/swap/page/use-handler-tax-effect.ts`。

hook 入参包括当前 `SwapPage.tsx` Handler tax effect 使用的状态：

- `chainId`
- `currentQuoteKey`
- `hasActiveAmount`
- `isPreviewFresh`
- `quoteResult`
- `selectionTaxExpectedOutByToken`
- `selectionTaxExpectedOutKey`
- `selectionTaxExpectedOutReadyKey`
- `tokenIn`
- `tokenOut`
- `walletAccount`
- `handlerTaxRunKeyRef`
- `setHandlerTaxLoading`
- `setHandlerTaxDetails`

hook 壳只负责：

- 判断是否应该运行 tax；
- 设置/清理 300ms timeout；
- 动态加载 runtime；
- cleanup 时取消写回。
- 不从 `domains/handler/handler-tax` 做普通 import。
- 如需 `HandlerTaxResult`，只能使用 `import type`。

### Step 2: 创建 runtime

创建 `src/features/swap/page/handler-tax-runtime.ts`。

runtime 导出：

```ts
export async function loadRouteFiPairHandlerTax(input: {
  chainId: number;
  tokenIn: Token;
  tokenOut: Token;
  account?: Address;
  selectionTaxExpectedOutByToken?: Record<string, bigint>;
}): Promise<HandlerTaxResult>
```

内部动态或静态使用：

- `simulateHandlerTokenTaxes`
- `combinePairTax`
- `commonTokenTaxResult`
- `isHandlerTaxExcludedToken`
- `unavailableHandlerTaxResult`

注意：

- `SwapPage.tsx` 不再静态 import `../../../domains/handler/handler-tax`。
- `SwapPage.tsx` 不再保留大段 Handler tax effect。
- 常用代币和 excluded token 的逻辑必须保持不变。
- 如果 `uniqueHandlerTaxTokens()` 仍在 `swap-page-helpers.ts` 并继续静态 import `isHandlerTaxExcludedToken()`，则必须在任务结果里记录“handler-tax 仍由 helper 入口进入 App”，后续 Task 5 必须清理。

### Step 3: 替换 SwapPage effect

修改 `SwapPage.tsx`：

- 删除静态 import：
  - `combinePairTax`
  - `commonTokenTaxResult`
  - `isHandlerTaxExcludedToken`
  - `simulateHandlerTokenTaxes`
- 将 `HandlerTaxResult` 改为 type-only import，或改为从轻量类型文件导入；
- 新增：
  - `import { useHandlerTaxEffect } from './use-handler-tax-effect';`
- 用 `useHandlerTaxEffect({...})` 替换当前内联 tax effect。

### Step 4: 验证

运行：

```bash
pnpm test -- tests/unit/swap-page.test.tsx
pnpm run build
pnpm run measure:first-screen
```

预期：

- build 输出中出现 `handler-tax-runtime-*.js` 或相关异步 chunk。
- `App-*.js` gzip 不应上升；是否下降取决于 Task 3 / Task 5 是否已清掉其它 handler-tax 静态入口。
- 首屏 500ms 内 BSC RPC 仍为 `0`。
- 输入 RouteFi 金额后，tax 参考信息仍可正常出现。
- 运行 `rg -n "from '../../../domains/handler/handler-tax'|from './swap-page-helpers'" src/features/swap/page`，确认 handler-tax 的剩余静态入口有记录、有后续任务处理。

### Step 5: Commit

```bash
git add src/features/swap/page/SwapPage.tsx src/features/swap/page/use-handler-tax-effect.ts src/features/swap/page/handler-tax-runtime.ts tests/unit/swap-page.test.tsx
git commit -m "perf: lazy load handler tax runtime"
```

---

## Task 3: Lazy Load Selection Orchestrator Runtime

**目的：** `selection-orchestrator` 仍在首屏稳定后的 delayed idle 执行，但它依赖的 aggregate plan、RouteFi seed init、quote mapping 等重逻辑不进入初始主包。

**Files:**

- Modify: `src/features/swap/page/use-selection-orchestrator-effect.ts`
- Create: `src/features/swap/page/selection-idle.ts`
- Create: `src/features/swap/page/selection-orchestrator-runtime.ts`
- Test: `tests/unit/swap-page.test.tsx`
- Optional Test: `tests/unit/swap-mode-orchestrator.test.ts`

### Step 1: 先拆出轻量 idle helper

创建 `src/features/swap/page/selection-idle.ts`：

- 移入 `scheduleSelectionOrchestratorIdle()`。
- 只允许 import：
  - `requestDelayedRefreshIdleCallback`
  - `FIRST_SCREEN_IDLE_MIN_DELAY_MS`
  - `SEED_QUOTE_IDLE_TIMEOUT_MS`
  - `SEED_QUOTE_FALLBACK_DELAY_MS`
- 不允许 import `swap-page-helpers.ts`。
- 不允许 import handler tax、内盘合约配置或 allowance cache。

`use-selection-orchestrator-effect.ts` 后续必须从 `selection-idle.ts` import idle helper，避免为了一个 idle 函数静态拉入整个 `swap-page-helpers.ts`。

### Step 2: 划分壳和 runtime

`use-selection-orchestrator-effect.ts` 保留：

- `useEffect`
- 入参类型
- `scheduleSelectionOrchestratorIdle()`
- cancellation 状态
- 动态 import runtime
- `isAbortError` 如仍需要，必须来自轻量 helper 或本文件内实现；不要为了 `isAbortError` import 大 `swap-page-helpers.ts`

移入 `selection-orchestrator-runtime.ts`：

- `runSelectionOrchestrator()`
- `executeAggregateReadPlan()`
- `buildRouteFiModeInitPlan()`
- `buildRouteFiSeedContext()`
- `buildRouteFiQuoteResultFromRaw()`
- `buildPreviewRequest()`
- `buildQuoteCacheKey()`
- `setCachedPreview()`
- `resolveSeedAmount()`
- `buildQuoteRate()`

### Step 3: runtime API

创建：

```ts
export async function runSelectionOrchestratorRuntime(input: SelectionOrchestratorRuntimeInput): Promise<void>
```

入参包括：

- 现有 hook input 中所有 state setter；
- `tokenIn`
- `tokenOut`
- `chainId`
- `owner`
- `slippageBps`
- `selectionPoolTypeKey`
- `selectionTaxExpectedOutKey`
- `balanceDirtyKey`
- `activeAmountRef`
- `balanceDirtyKeyRef`
- `isCancelled: () => boolean`

runtime 内部必须在关键 await 后检查：

```ts
if (input.isCancelled()) return;
```

至少检查：

- runtime import 后；
- `runSelectionOrchestrator()` 后；
- `executeAggregateReadPlan()` 后；

### Step 4: 保留失败策略

必须保持当前语义：

- `selection.warning` 写入 `setError()`。
- selection 成功后写 mode、internal match、poolKinds、余额。
- RouteFi mode 执行 `routefi:init`。
- `routefi:init` seed quote 只更新 quote rate 和 preview cache，不改变用户输入。
- selection 错误时回退 `routefi`。
- abort 错误不写错误状态。
- runtime chunk 加载失败时按 selection 错误处理：回退 `routefi`，清空 internal match，释放 internal init state，不阻断页面。

### Step 5: 验证

运行：

```bash
pnpm test -- tests/unit/swap-page.test.tsx
pnpm run build
pnpm run measure:first-screen
```

预期：

- build 输出出现 `selection-orchestrator-runtime-*.js` 或类似异步 chunk。
- 首屏 500ms 内 BSC RPC 仍为 `0`。
- 首个 selection aggregate3 仍在 delayed idle 后触发。
- 默认 BNB / USDT 首屏显示正常。
- 选币后仍能正确进入 native-wrap / routefi / 内盘模式。
- `use-selection-orchestrator-effect.ts` 不再普通 import `executeAggregateReadPlan`、`buildRouteFiModeInitPlan`、`runSelectionOrchestrator`。

### Step 6: Commit

```bash
git add src/features/swap/page/use-selection-orchestrator-effect.ts src/features/swap/page/selection-idle.ts src/features/swap/page/selection-orchestrator-runtime.ts tests/unit/swap-page.test.tsx
git commit -m "perf: lazy load selection orchestrator runtime"
```

---

## Task 4: Lazy Load Swap Refresh Runtime

**目的：** 无金额首屏不加载 quote/price/internal amount-refresh 重逻辑；输入金额或 dirty 子任务真的触发 tick 时再加载 runtime。

**Files:**

- Modify: `src/features/swap/page/use-swap-refresh-effect.ts`
- Create: `src/features/swap/page/swap-refresh-runtime.ts`
- Test: `tests/unit/swap-page.test.tsx`

### Step 1: 保留 scheduler 壳

`use-swap-refresh-effect.ts` 保留：

- `useEffect`
- `globalRefreshScheduler.register()`
- `hasSwapRefreshWork()`
- dirty key 初始化和清理：
  - `readinessPrecheckKeyRef`
  - `balanceDirtyKeyRef`
  - `setPayBalance(undefined)`
  - `setReceiveBalance(undefined)`
- `pendingSwapRefreshRunKeyRef` 补跑逻辑
- cleanup：
  - `stopped = true`
  - `handle.unregister()`
  - `setQuotePollingActive(false)`

移入 `swap-refresh-runtime.ts`：

- `readSwapPairBalances()`
- `HandlerTokenPriceClient`
- `requestQuoteFromRegistry`
- `canPollQuote`
- `buildRouteFiAmountRefreshPlan`
- `buildRouteFiQuoteResultFromRaw`
- `executeAggregateReadPlan`
- `loadInternalMode`
- `decimalToUnits`
- `setCachedPrices`
- `setCachedPreview`
- `buildQuoteRate`
- `friendlyError`
- `logDevEvent('swap-refresh', ...)`

### Step 2: runtime API

创建：

```ts
export async function runSwapRefreshRuntime(input: SwapRefreshRuntimeInput): Promise<void>
```

`SwapRefreshRuntimeInput` 可以先复用当前 `SwapRefreshEffectInput`，但建议做两个类型：

- `SwapRefreshEffectInput`：hook 壳需要的字段；
- `SwapRefreshRuntimeInput`：runtime tick 需要的字段；

注意：

- `runSwapRefreshRuntime()` 每次 tick 使用当前 render 的 input snapshot。
- 使用 module-level promise 缓存 runtime import，避免每 1500ms 重新下载/解析。
- `skipIfInFlight: true` 必须保留。
- `runImmediately: false` 必须保留。
- runtime 加载失败必须进入现有失败路径：quote 失败走 `quoteUnavailable`，余额/授权 dirty 失败不得重复无限触发。

### Step 3: 避免首屏误加载

hook 里不得在 render 或 effect 初始化阶段直接 import runtime。

只能在 scheduler `run` 中加载：

```ts
const runSwapRefresh = async () => {
  const runtime = await loadSwapRefreshRuntime();
  await runtime.runSwapRefreshRuntime(input);
};
```

如果当前没有 active amount、没有 balance dirty、没有 readiness dirty，effect 应直接返回，不注册 scheduler，也不加载 runtime。

如果 `use-swap-refresh-effect.ts` 仍需要 `buildKnownHandlerPoolKinds`、`buildSwapAsyncContext`、`sameSwapAsyncContext` 等 helper，应优先确认这些 helper 不再从大 `swap-page-helpers.ts` 带入 handler-tax 或内盘合约依赖。否则该任务即使创建 runtime，也可能无法获得预期主包下降，需要提前执行 Task 5 的相关拆分。

### Step 4: 验证 RouteFi

运行：

```bash
pnpm test -- tests/unit/swap-page.test.tsx
pnpm run build
pnpm run measure:first-screen
```

手动或自动验证：

- 默认 BNB -> USDT 无金额首屏正常。
- 输入金额 debounce 后触发一次 `swap-refresh`。
- RouteFi amount-refresh 每 1500ms 仍是一轮 aggregate3。
- quote、price、balance dirty、allowance readiness dirty 仍按当前策略执行。

### Step 5: 验证内盘

覆盖现有测试中 FourMeme / Flap / OpenFour 的场景。

预期：

- mode init 完成后，如果已有金额，仍会触发 `swapRefreshHandleRef.current.runNow()`。
- FourMeme amount-refresh 仍使用 `_tokenInfos + tryBuy/trySell`。
- Flap amount-refresh 仍使用 `getTokenV7 + quoteExactInput`。
- OpenFour amount-refresh 仍使用 snapshot + estimate。
- Flap exactOut 仍不支持。
- FourMeme / OpenFour sell exactOut 仍按 `lastPrice` 反推。

### Step 6: Commit

```bash
git add src/features/swap/page/use-swap-refresh-effect.ts src/features/swap/page/swap-refresh-runtime.ts tests/unit/swap-page.test.tsx
git commit -m "perf: lazy load swap refresh runtime"
```

---

## Task 5: Split Swap Helper Dependency Islands

**目的：** 清理 `swap-page-helpers.ts` 里的依赖岛，避免因为 `SwapPage` 使用普通 UI helper 而静态带入内盘合约配置、allowance cache 或其他非首屏逻辑。

**Files:**

- Modify: `src/features/swap/page/swap-page-helpers.ts`
- Create: `src/features/swap/page/swap-ui-helpers.ts`
- Create: `src/features/swap/page/swap-internal-helpers.ts`
- Modify: `src/features/swap/page/SwapPage.tsx`
- Modify: `src/features/swap/page/use-internal-mode-init-effect.ts`
- Modify: `src/features/swap/page/use-swap-refresh-effect.ts`
- Test: `tests/unit/swap-page.test.tsx`

### Step 1: 分类现有 helper

运行：

```bash
rg -n "export function|export const|export type" src/features/swap/page/swap-page-helpers.ts
```

按用途分类：

| 分类 | 例子 | 目标文件 |
| --- | --- | --- |
| 首屏 UI / 金额展示 | `previewInput`、`previewOutput`、`routeFiDisplayAmount`、`hasPositiveDisplayAmount`、`safeDecimalToUnits` | `swap-ui-helpers.ts` |
| token 选择 / metadata | `initialTokenList`、`fallbackTokens`、`refreshTokenFromList`、`missingMetadataAddresses` | 保留或拆到 `swap-ui-helpers.ts` |
| async context | `buildSwapAsyncContext`、`sameSwapAsyncContext`、`sameSwapTokenAccountContext` | 保留或拆到 `swap-async-context.ts` |
| Handler tax | `uniqueHandlerTaxTokens`、`unavailableHandlerTaxResult`、`resolveTokenTaxResult` | `handler-tax-runtime.ts` 或 `handler-tax-helpers.ts`，但不能让 `SwapPage` 因普通 UI helper 静态带入 handler-tax |
| 内盘相关 | `internalRaisedMatches`、`resolveDisplayedInternalRaisedAddress`、`writeInternalInitAllowance` | `swap-internal-helpers.ts` |
| delayed idle | `scheduleSelectionOrchestratorIdle` | 可保留轻量文件，避免导入内盘依赖 |

### Step 2: 移出内盘静态依赖

`swap-page-helpers.ts` 当前静态 import：

- `commonTokenTaxResult`
- `isHandlerTaxExcludedToken`
- `HandlerTaxResult`
- `getFlapContracts`
- `getFourMemeContracts`
- `getOpenFourContracts`
- `setCachedAllowance`

这些只应由 tax runtime、内盘 init 或 runtime 使用。移动到对应文件，并更新：

- `use-handler-tax-effect.ts`
- `handler-tax-runtime.ts`
- `use-internal-mode-init-effect.ts`
- `selection-orchestrator-runtime.ts` 如需要
- `swap-refresh-runtime.ts` 如需要

### Step 3: 更新导入

原则：

- `SwapPage.tsx` 只 import 首屏 UI 必需 helper。
- 内盘 hook/runtime import `swap-internal-helpers.ts`。
- submit runtime import submit 自己需要的 helper。
- 避免一个大 helper 文件继续成为主包依赖汇聚点。

### Step 4: 验证

运行：

```bash
pnpm test -- tests/unit/swap-page.test.tsx
pnpm run build
pnpm run measure:first-screen
```

预期：

- `App-*.js` gzip 继续下降或至少不回升。
- 内盘模式测试仍通过。
- 首屏 500ms 内 BSC RPC 仍为 `0`。

### Step 5: Commit

```bash
git add src/features/swap/page
git commit -m "refactor: split swap helper dependency islands"
```

---

## Task 6: Docs and Final Verification

**目的：** 更新性能预算、计划索引和复用指南，记录真实收益，避免后续又把非首屏 runtime 静态 import 回主包。

**Files:**

- Modify: `docs/performance-budget.md`
- Modify: `docs/frontend-reuse-guide.md`
- Modify: `docs/project-status.md`
- Modify: `docs/plans/README.md`
- Modify: this plan file after execution

### Step 1: 运行完整验证

运行：

```bash
pnpm run check
pnpm run measure:first-screen
pnpm run check:prod-logs
git diff --check
```

预期：

- 所有单测通过。
- TypeScript 通过。
- production build 通过。
- production build 不包含 dev event 调试日志。
- 首屏 500ms 内 BSC RPC 为 `0`。
- App gzip 达到 `<= 140KB`；如果未达到，记录真实结果和原因。

### Step 2: 更新性能预算

更新 `docs/performance-budget.md`：

- `App-*.js` 最新 min/gzip。
- 新增异步 chunk：
  - `swap-submit-runtime-*.js`
  - `handler-tax-runtime-*.js`
  - `selection-orchestrator-runtime-*.js`
  - `swap-refresh-runtime-*.js`
  - 以实际 build 输出为准。
- 最新首屏测量：
  - desktop heading/FCP/load/RPC。
  - mobile heading/FCP/load/RPC。
  - 500ms 内 RPC。
  - 首个 RPC 时间。

### Step 3: 更新复用指南

更新 `docs/frontend-reuse-guide.md`：

- 明确 `SwapPage` hook 可以是静态壳，但重 runtime 应动态 import。
- 规定首屏无金额不应静态引入：
  - submit runtime
  - Handler tax runtime
  - selection heavy runtime
  - swap-refresh quote/price runtime
- 后续新增 swap 子流程时，优先放入对应 runtime，不要直接塞回 `SwapPage.tsx` 或 hook 顶层 import。

### Step 4: 更新项目状态

更新 `docs/project-status.md`：

- 记录 Swap 首屏 code splitting 状态。
- 记录当前 App gzip 和首屏 RPC 状态。

### Step 5: 更新计划索引

如果计划执行完成：

- 将本文件移动到 `docs/plans/archive/completed/`。
- 更新 `docs/plans/README.md`：
  - 当前待执行计划改为暂无，或保留其他计划。
  - 已完成列表新增本计划摘要。

如果计划只创建未执行：

- 保留在 `docs/plans/`。
- `docs/plans/README.md` 当前待执行计划新增本文件。

### Step 6: Commit

```bash
git add docs/performance-budget.md docs/frontend-reuse-guide.md docs/project-status.md docs/plans/README.md docs/plans/2026-06-27-w-swap-first-screen-runtime-code-splitting.md
git commit -m "docs: plan swap first screen runtime code splitting"
```

---

## 风险清单

| 风险 | 影响 | 规避 |
| --- | --- | --- |
| 动态 import 增加首次点击交易延迟 | 用户点击 Swap 后多一次 chunk 加载 | 可在 `previewReady / approveReady` 后 idle prefetch submit runtime，但不要首屏加载 |
| selection runtime 加载晚于 idle tick | 模式判断稍晚 | hook 壳保持 delayed idle；runtime import 后继续执行，总体仍在首屏稳定后 |
| swap-refresh runtime 首次金额 quote 多一次 chunk 加载 | 首次输入金额 quote 可能慢一点 | 输入 debounce 已有 300ms；必要时在用户输入非空时立即 prefetch runtime |
| helper 拆分误改内盘逻辑 | 内盘模式识别/募集币校正异常 | 每步跑 swap-page tests，并手动验证 FourMeme/Flap/OpenFour |
| type-only import 误写成普通 import | runtime 仍进入主包 | build 后检查 chunk 输出和 App gzip；代码审查所有新 runtime import |
| 为降包体把首屏核心 UI 拆掉 | 首屏 loading/闪烁 | 明确不拆 `SwapPanel` 表单本体 |

## 验收清单

- [ ] `pnpm test -- tests/unit/swap-page.test.tsx` 通过。
- [ ] `pnpm run check` 通过。
- [ ] `pnpm run build` 通过。
- [ ] `pnpm run measure:first-screen` 通过。
- [ ] `pnpm run check:prod-logs` 通过。
- [ ] `git diff --check` 通过。
- [ ] `App-*.js` gzip `<= 140KB`，或记录未达成原因。
- [ ] 首屏 500ms 内 BSC RPC 为 `0`。
- [ ] RouteFi 输入金额后 quote 正常。
- [ ] native-wrap quote 和提交正常。
- [ ] FourMeme init / amount-refresh / submit 正常。
- [ ] Flap init / exactIn amount-refresh / submit 正常。
- [ ] OpenFour init / amount-refresh / submit 正常。
- [ ] 交易提交成功后输入清空、余额刷新、toast 和历史记录正常。
- [ ] docs 已同步最新性能数据和新的 runtime 约束。
