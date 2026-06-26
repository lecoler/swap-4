# Dev Event Logging Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

> **后续变更（2026-06-26）：** 运行时按 scope 过滤开发日志的能力已移除。本文中涉及 `w.debugScopes` 的内容只保留为历史执行记录，不代表当前项目行为；当前开发环境 dev event 默认输出全部 scope。

**Goal:** 新增一套只在开发环境可用的控制台事件日志系统，并确保生产构建中日志调用、日志模块和调试字符串都被编译期剔除。

**Architecture:** 通过 Vite `define` 注入编译期常量 `__DEV_EVENT_LOG__`，所有日志调用点都必须放在 `if (__DEV_EVENT_LOG__)` 分支内。日志模块集中输出结构化事件，开发环境允许打印完整 RPC endpoint / NodeReal URL / key；生产环境不做 runtime no-op，而是依赖静态替换、dead-code elimination 和构建产物扫描确保不进包。

**Tech Stack:** Vite 7、TypeScript、Preact、Vitest、Rollup/Vite production build、Context7 Vite 文档口径。

**Implementation Supplement (2026-06-26):** 已追加 `timer` scope，用于观察全局调度器 task 注册、排期、tick、skip、runNow、idle callback scheduled/run/cancel 等计时器事件；普通 Multicall3 日志 action 已明确为 `aggregate3:queue:item` / `aggregate3:start` / `aggregate3:end` / `aggregate3:error`；带 value 的测税日志 action 已明确为 `aggregate3Value:start` / `aggregate3Value:end` / `aggregate3Value:error`。开发环境默认输出全部 dev event，不需要手动执行 `localStorage` 启动代码；`w.debugScopes` 只作为临时缩小输出范围的可选过滤器。生产扫描脚本已把这些新增 action 纳入禁止标记，避免调试日志字符串残留到 build 包。

---

## 背景与约束

当前 `docs/plans/archive/completed/2026-06-25-w-swap-refresh-performance.md` 已落地 `swap-refresh`、`queueReadMulticall`、`valueMulticall`、RPC 启动测速、selection-prewarm 等高频链上读取能力。后续调试这些链上刷新队列时，需要能在开发环境快速看见事件顺序、耗时、key、RPC endpoint 和 Multicall item 数量。

Vite 文档确认：

- `import.meta.env.DEV` / `PROD` 会在构建时静态替换，`if (import.meta.env.DEV) { ... }` 内代码可在生产构建中被 tree-shake。
- `vite.config.ts` 的 `define` 可定义全局编译期常量，并在构建时静态替换。

本计划采用自定义常量 `__DEV_EVENT_LOG__`，不用散落的 `import.meta.env.DEV`。

预验证结果（2026-06-26）：

- 已在当前项目中临时加入 `__DEV_EVENT_LOG__ = false`、静态 import 的 `dev-event-log-proof` 模块，以及 `if (__DEV_EVENT_LOG__) { logDevEventProof() }` 调用点。
- `logDevEventProof()` 内包含唯一标记：`W_DEV_EVENT_TREE_SHAKE_PROOF_SHOULD_NOT_BUILD`、`[w-debug:proof-tree-shake]`、`proof:should-not-build`、`dev-event-log-proof`、`logDevEventProof`。
- 执行 `pnpm run build` 后，递归扫描 `dist` 未发现上述任何标记，说明在当前 Vite/Rollup 构建配置下，`define=false` 的分支和无副作用静态 import logger 模块可以被生产构建清理。
- 验证用临时代码已移除；正式实现仍必须保留最终的 `check:prod-logs` 扫描作为回归保护。

用户已明确调整日志策略：

- 不需要隐私脱敏。
- 开发环境日志允许输出完整 NodeReal URL / key。
- NodeReal key 由服务端白名单保护，不在本计划中做 mask。
- 仍必须保证生产构建中日志代码不进入包。

命名补充：

- `W` 是本项目固定的统一品牌名和命名空间；未来网站标题、Logo、对外展示名称可以调整，但不会改变 `W` 在代码、localStorage、计划文档和测试样例中的统一品牌地位。
- 控制台 prefix 使用 `[w-debug:<scope>]`。
- localStorage key 使用 `w.debugScopes`。
- 本计划禁止继续新增 `momo` / `momoswap` / `app.debugScopes` 作为调试命名空间；项目尚未正式上线，不需要兼容旧调试 key。

---

## 总体方案

新增统一开发事件日志模块：

```ts
export type DevEventScope =
  | 'swap-refresh'
  | 'selection-prewarm'
  | 'multicall'
  | 'value-multicall'
  | 'timer'
  | 'rpc-selection'
  | 'handler-tax'
  | 'handler-price'
  | 'quote'
  | 'allowance'
  | 'balance';

export function logDevEvent(
  scope: DevEventScope,
  action: string,
  payload?: Record<string, unknown> | (() => Record<string, unknown>),
): void;
```

所有调用点必须这样写：

```ts
if (__DEV_EVENT_LOG__) {
  logDevEvent('swap-refresh', 'tick:start', () => ({
    chainId,
    currentQuoteKey,
    tokenPriceKey,
  }));
}
```

禁止这样写：

```ts
logDevEvent('swap-refresh', 'tick:start', expensivePayload());
```

原因：即使生产环境 logger 变 no-op，`expensivePayload()` 仍可能被保留或执行；本计划要求日志调用本身被生产构建删除。

---

## 日志输出规则

开发环境默认开启并输出全部 scope，支持 runtime 可选过滤。

过滤方式建议：

- 未配置时默认显示全部 scope，不需要手动启动。
- `localStorage.w.debugScopes = '*'`：仍显示全部。
- `localStorage.w.debugScopes = 'swap-refresh,multicall,rpc-selection'`：临时只显示指定 scope。
- `VITE_DEV_EVENT_LOG=false` 时，开发 server 也关闭编译期日志。

生产构建规则：

- `__DEV_EVENT_LOG__` 必须为 `false`。
- 不允许依赖 runtime 判断隐藏日志。
- 构建后 `dist` 中不得出现 `logDevEvent`、`[w-debug:`、`w.debugScopes`、`dev-event-log`、`console.debug`、`[rpc-selection]`、`[quote-timing]`、`VITE_DEBUG_QUOTE_TIMING` 等唯一调试标记。
- 不用 `swap-refresh`、`NodeReal` 这类业务字符串做生产扫描禁用词，因为它们可能是正常业务代码或配置代码的一部分。

完整 endpoint 输出规则：

- `rpc-selection` 日志允许输出 `endpoint.url`。
- `NodeReal` key 不做脱敏。
- injected wallet provider 无 URL 时输出 `kind/source/label`。
- 旧文档中“只展示脱敏 endpoint id”的描述在本计划执行时需要同步修订。

---

## 事件分类建议

| Scope | Action | 建议字段 |
| --- | --- | --- |
| `rpc-selection` | `probe:completed` / `probe:fallback` | `chainId`、`durationMs`、`candidates`、`results`、`selected`、完整 `url` |
| `swap-refresh` | `tick:start` / `tick:end` / `quote:error` | `chainId`、`currentQuoteKey`、`tokenPriceKey`、`hasActiveAmount`、`durationMs` |
| `multicall` | `aggregate3:queue:item` / `aggregate3:start` / `aggregate3:end` / `aggregate3:error` | `chainId`、`multicall3`、`itemCount`、`items`、`allowFailure`、`callDataBytes`、`durationMs` |
| `value-multicall` | `aggregate3Value:start` / `aggregate3Value:end` / `aggregate3Value:error` | `chainId`、`multicall3`、`itemCount`、`items`、`totalValueWei`、`successCount`、`failureCount` |
| `timer` | `task:register` / `schedule:next` / `tick` / `task:skip` / `task:run:start` / `task:run:end` / `task:runNow` / `idle:scheduled` / `idle:run` / `idle:cancel` | `id`、`intervalMs`、`dependencyKey`、`delayMs`、`reason`、`durationMs`、`label` |
| `handler-tax` | `simulate:start` / `simulate:end` | `chainId`、`targetTokens`、`sampleValueWei`、`durationMs` |
| `handler-price` | `prices:start` / `prices:end` | `chainId`、`tokens`、`poolKinds`、`durationMs` |
| `quote` | `routefi:start` / `routefi:end` / `routefi:error` | `chainId`、`quoteSide`、`tokenIn`、`tokenOut`、`requestKey`、`durationMs` |
| `allowance` | `read:start` / `read:end` | `chainId`、`owner`、`spender`、`token` |
| `balance` | `read:start` / `read:end` | `chainId`、`owner`、`tokens` |

---

## Non-Goals

- 不做生产环境日志开关。
- 不做隐私脱敏。
- 不新增远程日志上报。
- 不替换浏览器 DevTools，只做控制台结构化事件。
- 不把 `console.*` 分散写到业务代码里。
- 不用 `drop_console` 作为主方案；它只能作为兜底，不能证明日志模块和 payload 没进包。

---

## Task 1: 编译期日志开关

**Files:**

- Modify: `vite.config.ts`
- Modify: `vitest.config.ts`
- Modify: `src/vite-env.d.ts`

**Step 1: 修改 Vite define**

在 `vite.config.ts` 改为函数式配置，使用 `loadEnv` 读取开发开关。

核心实现草案：

```ts
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const devEventLogEnabled = command === 'serve' && env.VITE_DEV_EVENT_LOG !== 'false';

  return {
    base: './',
    define: {
      __DEV_EVENT_LOG__: JSON.stringify(devEventLogEnabled),
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      strictPort: true,
      proxy: {
        '/musk-api': {
          target: 'https://app.muskcloud.club',
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/musk-api/, ''),
        },
      },
    },
    build: {
      target: 'es2020',
      sourcemap: false,
      cssCodeSplit: true,
      chunkSizeWarningLimit: 350,
    },
  };
});
```

**Step 2: 给 Vitest 注入常量**

`vitest.config.ts` 默认设为 `true`，方便测试开发日志行为。

```ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  define: {
    __DEV_EVENT_LOG__: 'true',
  },
  test: {
    environment: 'jsdom',
    globals: true,
    include: ['src/tests/**/*.test.ts', 'src/tests/**/*.test.tsx'],
  },
});
```

**Step 3: 增加全局类型声明**

`src/vite-env.d.ts` 增加：

```ts
declare const __DEV_EVENT_LOG__: boolean;
```

**Step 4: 验证**

Run:

```bash
pnpm run build
```

Expected:

- TypeScript 通过。
- Vite build 通过。

**Step 5: Commit**

```bash
git add vite.config.ts vitest.config.ts src/vite-env.d.ts
git commit -m "chore: add dev event log build flag"
```

---

## Task 2: 新增开发事件日志模块

**Files:**

- Create: `src/debug/dev-event-log.ts`
- Test: `src/tests/dev-event-log.test.ts`

**Step 1: 写失败测试**

测试目标：

- 默认输出全部 scope。
- 未设置 `localStorage.w.debugScopes` 时也输出全部 scope。
- `localStorage.w.debugScopes='swap-refresh'` 时只输出 `swap-refresh`。
- `localStorage.w.debugScopes='*'` 时输出全部。
- payload function 只在 scope 命中时执行。
- 支持完整 URL 字段，不做脱敏。

测试草案：

```ts
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { logDevEvent } from '../debug/dev-event-log';

describe('dev event log', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('does not evaluate payload when scope is filtered out', () => {
    localStorage.setItem('w.debugScopes', 'swap-refresh');
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    const payload = vi.fn(() => ({ url: 'https://bsc-mainnet.nodereal.io/v1/full-key' }));

    logDevEvent('rpc-selection', 'probe:completed', payload);

    expect(payload).not.toHaveBeenCalled();
    expect(debug).not.toHaveBeenCalled();
    debug.mockRestore();
  });

  it('prints full endpoint url without masking in development logs', () => {
    localStorage.setItem('w.debugScopes', 'rpc-selection');
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => undefined);

    logDevEvent('rpc-selection', 'probe:completed', {
      url: 'https://bsc-mainnet.nodereal.io/v1/full-key',
    });

    expect(debug).toHaveBeenCalledWith(
      '[w-debug:rpc-selection]',
      'probe:completed',
      expect.objectContaining({
        url: 'https://bsc-mainnet.nodereal.io/v1/full-key',
      }),
    );
    debug.mockRestore();
  });
});
```

**Step 2: 跑测试确认失败**

Run:

```bash
pnpm exec vitest run src/tests/dev-event-log.test.ts
```

Expected:

- FAIL，模块不存在。

**Step 3: 实现日志模块**

实现草案：

```ts
export type DevEventScope =
  | 'swap-refresh'
  | 'selection-prewarm'
  | 'multicall'
  | 'value-multicall'
  | 'rpc-selection'
  | 'handler-tax'
  | 'handler-price'
  | 'quote'
  | 'allowance'
  | 'balance';

export type DevEventPayload = Record<string, unknown>;
export type DevEventPayloadFactory = () => DevEventPayload;

function readScopeFilter(): string | undefined {
  try {
    return window.localStorage.getItem('w.debugScopes') ?? undefined;
  } catch {
    return undefined;
  }
}

function isScopeEnabled(scope: DevEventScope): boolean {
  const filter = readScopeFilter()?.trim();
  // 开发环境默认打印全部事件；localStorage 只作为临时缩小调试范围的可选过滤器。
  if (!filter) return true;
  if (filter === '*') return true;
  return filter
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
    .includes(scope);
}

export function logDevEvent(
  scope: DevEventScope,
  action: string,
  payload?: DevEventPayload | DevEventPayloadFactory,
): void {
  if (!isScopeEnabled(scope)) return;
  const nextPayload = typeof payload === 'function' ? payload() : payload;
  // 开发环境调试用，允许输出完整 RPC URL / NodeReal key；生产构建必须剔除调用点。
  console.debug(`[w-debug:${scope}]`, action, nextPayload ?? {});
}
```

执行注意：

- `src/debug/dev-event-log.ts` 必须保持无顶层副作用；只允许定义常量、纯函数和导出类型，避免业务模块静态 import 后给生产 tree-shaking 增加副作用判断负担。
- 业务模块可以静态 import `logDevEvent`，但实际调用必须只出现在 `if (__DEV_EVENT_LOG__) { ... }` 内。
- 不允许在 `if (__DEV_EVENT_LOG__)` 外提前构造日志 payload，尤其不能提前调用可能触发 RPC、读写状态或重计算大对象的函数。

**Step 4: 跑测试确认通过**

Run:

```bash
pnpm exec vitest run src/tests/dev-event-log.test.ts
```

Expected:

- PASS。

**Step 5: Commit**

```bash
git add src/debug/dev-event-log.ts src/tests/dev-event-log.test.ts
git commit -m "feat: add dev event logger"
```

---

## Task 3: 替换现有零散 console 调试日志

**Files:**

- Modify: `src/rpc/rpc-selector.ts`
- Modify/Delete: `src/swap/quote-timing.ts`
- Modify/Delete: `src/tests/quote-timing.test.ts`
- Modify: `src/tests/swap-page.test.tsx`

**Step 1: 替换 RPC selection 日志**

`src/rpc/rpc-selector.ts` 中：

- 删除 `summarizeProbeResult` 的脱敏摘要用途，或改为完整摘要。
- `logRpcSelection` 和 `logRpcSelectionFallback` 改用 `logDevEvent`。
- 调用点必须在 `if (__DEV_EVENT_LOG__)` 内。
- 需要同步移除旧标记 `[rpc-selection]`、`console.info`、`console.warn` 的开发日志路径，避免生产扫描漏掉旧日志。

实现草案：

```ts
import { logDevEvent } from '../debug/dev-event-log';

function serializeEndpoint(endpoint: RuntimeRpcEndpoint) {
  return {
    id: endpoint.id,
    chainId: endpoint.chainId,
    kind: endpoint.kind,
    source: endpoint.source,
    label: endpoint.label,
    url: endpoint.url,
    disabled: endpoint.disabled,
  };
}

function logRpcSelection(input: {
  chainId: number;
  candidates: RuntimeRpcEndpoint[];
  results: RpcProbeResult[];
  selected: RuntimeRpcEndpoint[];
  durationMs: number;
}): void {
  if (__DEV_EVENT_LOG__) {
    logDevEvent('rpc-selection', 'probe:completed', () => ({
      chainId: input.chainId,
      durationMs: Math.round(input.durationMs),
      candidateCount: input.candidates.length,
      candidates: input.candidates.map(serializeEndpoint),
      results: input.results.map((result) => ({
        endpoint: serializeEndpoint(result.endpoint),
        ok: result.ok,
        latencyMs: Math.round(result.latencyMs),
        blockNumber: result.blockNumber?.toString(),
        error: result.error,
      })),
      selected: input.selected.map(serializeEndpoint),
    }));
  }
}
```

**Step 2: 处理 quote-timing**

当前 `src/swap/quote-timing.ts` 已无生产代码引用，仅测试引用。执行时二选一：

- 如果仍需要 quote timing：改为基于 `logDevEvent('quote', 'timing', ...)`。
- 如果不再需要：删除 `src/swap/quote-timing.ts` 和 `src/tests/quote-timing.test.ts`。

推荐删除，因为 `SwapPage` 当前已不引用 `startQuoteTiming` / `finishQuoteTiming`。

**Step 3: 更新测试**

`src/tests/swap-page.test.tsx` 当前有 `console.debug` spy，执行时应检查是否仍需要；如果只是为了压制旧 quote timing，可以删除。

**Step 4: 验证**

Run:

```bash
pnpm exec vitest run src/tests/quote-timing.test.ts src/tests/swap-page.test.tsx
```

Expected:

- 如果删除 quote timing 测试，命令改为只跑 `swap-page.test.tsx`。
- 测试通过。

**Step 5: Commit**

```bash
git add src/rpc/rpc-selector.ts src/swap/quote-timing.ts src/tests/quote-timing.test.ts src/tests/swap-page.test.tsx
git commit -m "refactor: route existing debug logs through dev events"
```

---

## Task 4: 接入 Swap 高频刷新事件

**Files:**

- Modify: `src/pages/swap/SwapPage.tsx`
- Test: `src/tests/swap-page.test.tsx`

**Step 1: 在 `runSwapRefresh` 增加 tick 日志**

日志点：

- `tick:start`
- `tick:end`
- `tick:error`，仅记录 `Promise.allSettled` 的失败摘要，不改变业务逻辑。

实现草案：

```ts
const runSwapRefresh = async () => {
  const startedAt = performance.now();
  if (__DEV_EVENT_LOG__) {
    logDevEvent('swap-refresh', 'tick:start', () => ({
      chainId,
      currentQuoteKey,
      tokenPriceKey,
      readinessPrecheckKey,
      balanceDirtyKey,
      hasActiveAmount,
    }));
  }

  const results = await Promise.allSettled([
    refreshQuote(),
    refreshPrices(),
    refreshBalancesDirty(),
    refreshReadinessPrecheck(),
  ]);

  if (__DEV_EVENT_LOG__) {
    logDevEvent('swap-refresh', 'tick:end', () => ({
      chainId,
      currentQuoteKey,
      durationMs: Math.round(performance.now() - startedAt),
      results: results.map((result) => result.status),
    }));
  }
};
```

**Step 2: 避免 payload 触发状态变化**

日志 payload 只能读取已有变量，不允许调用会发起 RPC 或 setState 的函数。

**Step 3: 测试**

更新 `swap-page.test.tsx`：

- spy `console.debug`。
- 默认不设置 `localStorage.w.debugScopes` 也能看到 `swap-refresh`；如需隔离测试，可临时设置为 `swap-refresh`。
- 输入金额并推进 `200ms`。
- 断言出现 `tick:start` 和 `tick:end`。

**Step 4: 验证**

Run:

```bash
pnpm exec vitest run src/tests/swap-page.test.tsx
```

Expected:

- PASS。

**Step 5: Commit**

```bash
git add src/pages/swap/SwapPage.tsx src/tests/swap-page.test.tsx
git commit -m "feat: log swap refresh dev events"
```

---

## Task 5: 接入 Multicall 与 Handler 事件

**Files:**

- Modify: `src/rpc/read-multicall.ts`
- Modify: `src/rpc/value-multicall.ts`
- Modify: `src/handler/handler-tax.ts`
- Modify: `src/handler/handler-prices.ts`
- Modify: `src/quotes/routefi-onchain-quote-source.ts`
- Test: `src/tests/read-multicall.test.ts`
- Test: `src/tests/handler-tax.test.ts`
- Test: `src/tests/handler-prices.test.ts`

**Step 1: `queueReadMulticall` 日志**

建议记录：

- 入队 item：`aggregate3:queue:item`
- flush 开始：`aggregate3:start`
- flush 结束：`aggregate3:end`
- flush 失败：`aggregate3:error`

字段：

- `chainId`
- `itemCount`
- `targets`
- `allowFailure`
- `queueDelayMs`
- `durationMs`

**Step 2: `valueMulticall` 日志**

建议记录：

- `aggregate3Value:start`
- `aggregate3Value:end`
- `aggregate3Value:error`

字段：

- `chainId`
- `target`
- `itemCount`
- `totalValueWei`
- `successCount`
- `failureCount`

**Step 3: Handler tax 日志**

建议记录：

- `simulate:start`
- `simulate:end`
- `simulate:skip`

字段：

- `chainId`
- `targetTokens`
- `sampleValueWei`
- `buyExpectedOutByToken`
- `durationMs`

**Step 4: Handler price / RouteFi quote 日志**

`handler-prices.ts`：

- `handler-price prices:start`
- `handler-price prices:end`

`routefi-onchain-quote-source.ts`：

- `quote routefi:start`
- `quote routefi:end`
- `quote routefi:error`

**Step 5: 单元测试**

每个测试只验证：

- scope 命中时会输出事件。
- scope 不命中时 payload 不执行。
- 原有业务结果不变。

不要在测试里依赖完整日志对象的每个字段，避免日志字段扩展导致测试脆弱。

**Step 6: 验证**

Run:

```bash
pnpm exec vitest run src/tests/read-multicall.test.ts src/tests/handler-tax.test.ts src/tests/handler-prices.test.ts
```

Expected:

- PASS。

**Step 7: Commit**

```bash
git add src/rpc/read-multicall.ts src/rpc/value-multicall.ts src/handler/handler-tax.ts src/handler/handler-prices.ts src/quotes/routefi-onchain-quote-source.ts src/tests/read-multicall.test.ts src/tests/handler-tax.test.ts src/tests/handler-prices.test.ts
git commit -m "feat: log multicall and handler dev events"
```

---

## Task 6: 生产构建剔除验收脚本

**Files:**

- Create: `scripts/assert-no-dev-event-log.mjs`
- Modify: `package.json`
- Test: manual build output scan

**Step 1: 新增扫描脚本**

脚本职责：

- 递归扫描 `dist` 下 `.js`、`.html`、`.css`、`.map` 文件；当前 `build.sourcemap=false`，扫描 `.map` 是为了后续配置变化时不漏。
- 发现禁止字符串时退出 1。
- 禁止字符串只使用唯一调试标记，避免误伤正常业务字符串：
  - `logDevEvent`
  - `[w-debug:`
  - `w.debugScopes`
  - `dev-event-log`
  - `console.debug`
  - `[rpc-selection]`
  - `[quote-timing]`
  - `VITE_DEBUG_QUOTE_TIMING`

脚本草案：

```js
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../dist/', import.meta.url));
const forbidden = [
  'logDevEvent',
  '[w-debug:',
  'w.debugScopes',
  'dev-event-log',
  'console.debug',
  '[rpc-selection]',
  '[quote-timing]',
  'VITE_DEBUG_QUOTE_TIMING',
];
const scanExtensions = new Set(['.js', '.html', '.css', '.map']);

async function collectFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...await collectFiles(fullPath));
    else if ([...scanExtensions].some((ext) => entry.name.endsWith(ext))) files.push(fullPath);
  }
  return files;
}

const files = await collectFiles(root);
const hits = [];
for (const file of files) {
  const content = await readFile(file, 'utf8');
  for (const needle of forbidden) {
    if (content.includes(needle)) hits.push(`${file}: ${needle}`);
  }
}

if (hits.length) {
  console.error('Production bundle contains dev event log markers:');
  for (const hit of hits) console.error(`- ${hit}`);
  process.exit(1);
}

console.log('Production bundle is free of dev event log markers.');
```

**Step 2: 增加 package script**

`package.json`：

```json
{
  "scripts": {
    "check:prod-logs": "node scripts/assert-no-dev-event-log.mjs"
  }
}
```

不建议把它立刻塞进 `build`，避免本地普通 build 输出过多步骤；建议先在本计划验收和后续 CI 中显式执行。

执行注意：后续如果希望每次 `pnpm run check` 都覆盖生产日志剔除，可以把 `check` 扩展为 `pnpm run test:unit && pnpm run build && pnpm run check:prod-logs`；但本计划初次落地时先显式执行，避免把构建扫描失败和普通构建失败混在一起。

**Step 3: 验证**

Run:

```bash
pnpm run build
pnpm run check:prod-logs
```

Expected:

- build PASS。
- `Production bundle is free of dev event log markers.`

**Step 4: Commit**

```bash
git add scripts/assert-no-dev-event-log.mjs package.json
git commit -m "test: assert dev logs are removed from production bundle"
```

---

## Task 7: 文档同步

**Files:**

- Modify: `docs/plans/archive/completed/2026-06-25-w-swap-refresh-performance.md`
- Modify: `docs/plans/README.md`
- Maybe Modify: `docs/todo.md`

**Step 1: 更新 Swap 刷新性能计划旧口径**

替换旧描述：

```md
只展示脱敏 endpoint id，不输出完整 URL 或 NodeReal key
```

新描述：

```md
开发环境事件日志允许输出完整 RPC endpoint / NodeReal URL / key；生产构建通过 `__DEV_EVENT_LOG__` 静态剔除日志调用和调试字符串。
```

**Step 2: 更新 plans README**

把本计划保留在“当前待执行计划”，状态先写“待执行”；执行完成后移动到 `archive/completed/` 并在索引中改为“已执行”。

**Step 3: docs/todo 检查**

本计划不应新增长期 TODO。执行完成后只需要确认 `docs/todo.md` 中没有把“开发调试日志”作为待办遗留。

**Step 4: 验证**

Run:

```bash
rg -n "脱敏|NodeReal key|dev event|__DEV_EVENT_LOG__|w.debugScopes|app.debugScopes" docs
```

Expected:

- 允许出现“无需脱敏 / 不做脱敏 / 允许完整 NodeReal URL / key”的新口径。
- 不再存在过时的“必须脱敏 NodeReal key”要求。
- 新计划和刷新性能计划口径一致。

**Step 5: Commit**

```bash
git add docs/plans/2026-06-26-dev-event-logging.md docs/plans/archive/completed/2026-06-25-w-swap-refresh-performance.md docs/plans/README.md docs/todo.md
git commit -m "docs: plan dev event logging"
```

---

## Task 8: 最终验证

**Files:**

- No direct edits unless verification finds issues.

**Step 1: 全量单测**

Run:

```bash
pnpm run test:unit
```

Expected:

- All tests pass.

**Step 2: 生产构建**

Run:

```bash
pnpm run build
```

Expected:

- TypeScript pass。
- Vite build pass。

**Step 3: 生产日志剔除扫描**

Run:

```bash
pnpm run check:prod-logs
```

Expected:

- PASS。

**Step 4: 开发环境手动验收**

Run:

```bash
pnpm run dev
```

Expected:

- 首屏能看到 `rpc-selection` 事件。
- 输入金额后能看到 `swap-refresh`、`multicall`、`quote`、`handler-price` 事件。
- RouteFi 普通 source 下，selection 完成后能看到 `handler-tax` 或 `value-multicall` 事件。
- 控制台事件中允许展示完整 NodeReal URL / key。

**Step 5: 最终状态检查**

Run:

```bash
git status --short --branch
```

Expected:

- 工作区干净。

---

## Review Checklist

- 所有业务调用点都使用 `if (__DEV_EVENT_LOG__)` 包裹。
- 没有新增裸 `console.log` / `console.debug` 到业务代码。
- payload 生成函数不会在 scope 过滤不命中时执行。
- 生产构建中没有 `[w-debug:`、`logDevEvent`、`w.debugScopes`、`dev-event-log`、`console.debug` 等唯一调试标记。
- `rpc-selection` 开发日志允许完整 URL，不做脱敏。
- 日志不改变 quote、price、tax、balance、allowance 的请求时序。
- docs 中不存在过时的“NodeReal key 必须脱敏”要求。
