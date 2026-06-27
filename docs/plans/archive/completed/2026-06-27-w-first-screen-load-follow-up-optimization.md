# W 首屏加载后续优化 Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 降低 Swap 首屏早期 RPC 峰值，继续压低 `App` 主 chunk，同时保持现有 selection-orchestrator、aggregate3、交易模式判断和提交行为不变。

**Architecture:** 先固化可重复的首屏测量脚本，再把非首屏必需的 idle RPC 延后到首屏稳定后；随后把 `SwapPage` 静态加载的非首屏模块改为按需加载。结构拆分只作为最后一步，在性能收益可测且行为稳定后执行，不把可维护性重构伪装成性能优化。

**Tech Stack:** Preact、TypeScript、Vite、Vitest、Playwright、viem、Multicall3 aggregate3、pnpm。

---

## 执行结果

完成时间：2026-06-27

实际执行范围：

- 已完成 Task 1-6：首屏测量脚本、delayed idle scheduler、首屏非必要 RPC 延后、内盘 mode builder 按需加载、QuoteDetails 按需加载、GoPlus client 按需加载。
- 已执行 Task 7：无已保存钱包的冷启动 `rpc-selection` 延后到 delayed idle；已保存钱包恢复仍立即执行。
- 已执行 Task 8：按职责拆出 `useSelectionOrchestratorEffect()`、`useSwapRefreshEffect()`、`useInternalModeInitEffect()` 和 `useSwapSubmit()`；每步均单独运行 `swap-page.test.tsx` 和生产构建，并单独提交，RPC 调度和交易提交流程保持原语义。

最终验证摘要：

- `pnpm test`：通过。
- `pnpm run build`：通过，`App-*.js` 为 `472.54KB min / 141.95KB gzip`。
- `pnpm run check`：通过。
- `pnpm run measure:first-screen`：通过，desktop `heading=67ms / fcp=64ms / load=67ms`，mobile `heading=81ms / fcp=76ms / load=81ms`。
- 无已保存钱包冷启动首屏 500ms 内 BSC RPC：`0`；3 秒内三类 BSC RPC 均延后到约 `875-896ms` 后。

---

## 0. 背景和当前基线

### 已验证状态

2026-06-27 首屏检查结论：

- `pnpm run build` 通过；
- `App-*.js`：`484.50KB min / 145.55KB gzip`；
- Vite 仍提示主 chunk 超过 `350KB min`，但 gzip 仍低于 `docs/performance-budget.md` 的 `150KB gzip` 上限；
- 本地 preview 桌面冷启动：
  - `heading visible`: 约 `69ms`
  - `FCP`: 约 `64ms`
  - `DOMContentLoaded`: 约 `14ms`
  - `load`: 约 `69ms`
- 移动端无横向溢出，CTA 在首屏可见；
- 首屏 3 秒内观察到 3 类 BSC RPC：
  1. `rpc-selection`：`eth_chainId` + `eth_blockNumber`
  2. `idle-gas-preload`：`eth_gasPrice`
  3. `selection-orchestrator / routefi:init aggregate3`：Multicall3 `eth_call`

### 本计划要解决的问题

| 问题 | 当前表现 | 优化方向 |
| --- | --- | --- |
| 首屏早期 RPC 峰值 | 首屏刚稳定时 gas preload 和 selection aggregate3 靠前触发 | 增加 delayed idle，延后非首屏必要任务 |
| 主 chunk 接近预算 | `App` gzip 约 `145.55KB` | 拆出非首屏模块：内盘 mode builder、QuoteDetails、GoPlus |
| 性能回归难比较 | 依赖人工 Playwright 记录 | 新增可重复测量脚本 |
| `SwapPage` 过大 | 交易调度、模式初始化、刷新、提交都在页面内 | 只在性能任务稳定后分阶段抽 hook |

### 明确边界

必须保留：

- 选择代币后的唯一总事件：`selection-orchestrator`；
- RouteFi / native-wrap / FourMeme / Flap / OpenFour 五种模式；
- swap-refresh 1500ms aggregate3 刷新规则；
- allowance cache、approve 后乐观 allowance、post-tx refresh；
- 当前 dev event 日志体系；
- 当前 `QuoteSourceRegistry` 对测试模式、native-wrap 本地 quote、提交前 stale preview 的兜底作用。

明确不做：

- 不恢复 `selection-prewarm`；
- 不新增历史兼容路径；
- 不新增依赖；
- 不把钱包交易、receipt polling、K 线、GoPlus HTTP 塞进 aggregate3；
- 不把首屏 Swap 表单本体拆成 loading；
- 不一次性重构整个 `SwapPage`。

## 1. 验收指标

| 指标 | 当前基线 | 目标 |
| --- | ---: | ---: |
| `App-*.js` gzip | `145.55KB` | 第一阶段 `<= 142KB`，第二阶段争取 `<= 140KB` |
| 首屏 500ms 内 BSC RPC | 约 3 类 RPC 靠前触发 | 无已连接钱包冷启动时只保留必要 `rpc-selection` |
| `selection-orchestrator aggregate3` 首次触发 | 首屏刚空闲后触发 | 延后到 `FIRST_SCREEN_IDLE_MIN_DELAY_MS` 之后 |
| `idle-gas-preload` 首次触发 | 首屏刚空闲后触发 | 延后到 `FIRST_SCREEN_IDLE_MIN_DELAY_MS` 之后 |
| 桌面 heading visible | `~69ms` | 不回退超过 `+20ms` |
| 移动端布局 | 无横向溢出 | 继续无横向溢出 |
| RouteFi 输入金额 | 正常 quote / price / allowance | 行为不变 |
| 内盘模式 | init 和 amount-refresh 已 aggregate3 | 行为不变，模块按需加载 |

## 2. 执行顺序和提交边界

按下面顺序执行，每个任务单独提交：

1. `test: add first screen measurement harness`
2. `feat: add delayed idle scheduler`
3. `perf: defer first screen idle rpc`
4. `perf: lazy load internal swap mode modules`
5. `perf: lazy load quote details`
6. `perf: lazy load token risk client`
7. `refactor: split swap page effects`，仅在前 6 个任务稳定后执行
8. `docs: update performance and event docs`

每个任务都必须：

- 先写测试或测量脚本；
- 运行命令确认失败或产生旧基线；
- 实现最小改动；
- 运行对应测试；
- 再进入下一任务。

## Task 1: 固化首屏测量脚本

**Files:**

- Create: `scripts/measure-first-screen.mjs`
- Modify: `package.json`
- Modify: `docs/performance-budget.md`

### Step 1: 新增测量脚本

创建 `scripts/measure-first-screen.mjs`，实现要求：

- 默认 URL：`http://127.0.0.1:4173/`
- 可通过 `FIRST_SCREEN_URL` 覆盖；
- desktop 和 mobile 各跑一次；
- 记录：
  - `domContentLoadedMs`
  - `loadMs`
  - `firstPaintMs`
  - `firstContentfulPaintMs`
  - `headingVisibleWallMs`
  - 请求总数、本地 asset 数、RPC 数、失败请求数；
  - RPC 明细：时间、URL、method、是否 batch、是否 Multicall3 aggregate3；
  - top assets：按 transfer size 或 encoded size 排序；
- 输出 `.tmp/first-screen-load-latest.json`；
- 控制台打印摘要，便于 CI / 本地快速查看。

脚本结构建议：

```js
import { chromium, devices } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const targetUrl = process.env.FIRST_SCREEN_URL ?? 'http://127.0.0.1:4173/';
const outputPath = resolve('.tmp/first-screen-load-latest.json');
const MULTICALL3_AGGREGATE3_SELECTOR = '0x82ad56cb';

function parseJsonRpc(postData) {
  if (!postData) return [];
  try {
    const body = JSON.parse(postData);
    const items = Array.isArray(body) ? body : [body];
    return items
      .filter((item) => item && typeof item === 'object' && typeof item.method === 'string')
      .map((item) => {
        const to = typeof item.params?.[0]?.to === 'string' ? item.params[0].to : undefined;
        const data = typeof item.params?.[0]?.data === 'string' ? item.params[0].data : undefined;
        return {
          method: item.method,
          to,
          data,
          isAggregate3: item.method === 'eth_call' && data?.toLowerCase().startsWith(MULTICALL3_AGGREGATE3_SELECTOR),
        };
      });
  } catch {
    return [];
  }
}

function isLocalRequest(url) {
  return url.startsWith('http://127.0.0.1:4173') || url.startsWith('http://localhost:4173');
}

async function runProfile(name, contextOptions) {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext(contextOptions);
  const page = await context.newPage();
  const startedAt = Date.now();
  const requests = [];
  const failed = [];

  page.on('request', (request) => {
    const atMs = Date.now() - startedAt;
    const rpcCalls = parseJsonRpc(request.postData());
    requests.push({
      atMs,
      url: request.url(),
      method: request.method(),
      resourceType: request.resourceType(),
      isLocal: isLocalRequest(request.url()),
      isRpc: rpcCalls.length > 0,
      rpcCalls,
    });
  });

  page.on('requestfailed', (request) => {
    failed.push({
      url: request.url(),
      failure: request.failure()?.errorText,
    });
  });

  const wallStart = Date.now();
  await page.goto(targetUrl, { waitUntil: 'domcontentloaded' });
  const domContentLoadedWallMs = Date.now() - wallStart;
  const heading = page.getByRole('heading', { name: '兑换' });
  await heading.waitFor({ state: 'visible', timeout: 10_000 });
  const headingVisibleWallMs = Date.now() - wallStart;
  await page.waitForLoadState('load');
  const loadWallMs = Date.now() - wallStart;
  await page.waitForTimeout(3_000);

  const performanceData = await page.evaluate(() => {
    const navigation = performance.getEntriesByType('navigation')[0];
    const paints = performance.getEntriesByType('paint');
    const resources = performance.getEntriesByType('resource');
    return {
      navigation: navigation
        ? {
            domContentLoadedEventEnd: navigation.domContentLoadedEventEnd,
            loadEventEnd: navigation.loadEventEnd,
            transferSize: navigation.transferSize,
            encodedBodySize: navigation.encodedBodySize,
          }
        : null,
      paints: paints.map((entry) => ({ name: entry.name, startTime: entry.startTime })),
      resources: resources.map((entry) => ({
        name: entry.name,
        initiatorType: entry.initiatorType,
        transferSize: entry.transferSize,
        encodedBodySize: entry.encodedBodySize,
        decodedBodySize: entry.decodedBodySize,
      })),
      bodyWidth: document.body.scrollWidth,
      viewportWidth: window.innerWidth,
      headingText: document.querySelector('h1')?.textContent ?? '',
      ctaText:
        document.querySelector('button.swap-cta .app-button-content')?.textContent?.trim() ??
        document.querySelector('button.swap-cta')?.textContent?.trim() ??
        '',
    };
  });

  await browser.close();

  const rpcRequests = requests.filter((request) => request.isRpc);
  const localRequests = requests.filter((request) => request.isLocal);
  const topAssets = performanceData.resources
    .filter((item) => item.name.startsWith(targetUrl))
    .sort((a, b) => (b.encodedBodySize ?? 0) - (a.encodedBodySize ?? 0))
    .slice(0, 10);

  return {
    name,
    targetUrl,
    domContentLoadedWallMs,
    headingVisibleWallMs,
    loadWallMs,
    paint: performanceData.paints,
    firstPaintMs: performanceData.paints.find((item) => item.name === 'first-paint')?.startTime ?? null,
    firstContentfulPaintMs:
      performanceData.paints.find((item) => item.name === 'first-contentful-paint')?.startTime ?? null,
    requests: {
      total: requests.length,
      local: localRequests.length,
      rpc: rpcRequests.length,
      failed: failed.length,
      failedDetails: failed,
      rpcDetails: rpcRequests,
      topAssets,
    },
    layout: {
      bodyWidth: performanceData.bodyWidth,
      viewportWidth: performanceData.viewportWidth,
      hasHorizontalOverflow: performanceData.bodyWidth > performanceData.viewportWidth,
      headingText: performanceData.headingText,
      ctaText: performanceData.ctaText,
    },
  };
}

const results = [
  await runProfile('desktop', { viewport: { width: 1440, height: 900 } }),
  await runProfile('mobile', { ...devices['iPhone 13'] }),
];

mkdirSync(resolve('.tmp'), { recursive: true });
writeFileSync(outputPath, `${JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2)}\n`);

for (const result of results) {
  console.log(
    [
      `[${result.name}]`,
      `heading=${result.headingVisibleWallMs}ms`,
      `load=${result.loadWallMs}ms`,
      `rpc=${result.requests.rpc}`,
      `overflow=${result.layout.hasHorizontalOverflow}`,
    ].join(' '),
  );
}
console.log(`Wrote ${outputPath}`);
```

### Step 2: 增加 pnpm script

修改 `package.json`：

```json
{
  "scripts": {
    "measure:first-screen": "node scripts/measure-first-screen.mjs"
  }
}
```

位置放在 `preview` 或 `test:e2e` 附近，保持 scripts 易读。

### Step 3: 运行旧基线

Run:

```bash
pnpm run build
pnpm exec vite preview --host 127.0.0.1 --port 4173
pnpm run measure:first-screen
```

Expected:

- PASS；
- `.tmp/first-screen-load-latest.json` 存在；
- desktop/mobile 均有 `headingVisibleWallMs`；
- RPC 明细中能看到当前旧基线的 `rpc-selection`、`idle-gas-preload`、`selection-orchestrator aggregate3`。

### Step 4: 更新文档

修改 `docs/performance-budget.md`，新增“首屏测量方法”：

````md
## 首屏测量方法

本地首屏回归用固定 preview + Playwright 脚本测量：

```bash
pnpm run build
pnpm exec vite preview --host 127.0.0.1 --port 4173
pnpm run measure:first-screen
```

脚本输出 `.tmp/first-screen-load-latest.json`，该文件不提交，只用于本地对比。
````

### Step 5: Commit

```bash
git add scripts/measure-first-screen.mjs package.json docs/performance-budget.md
git commit -m "test: add first screen measurement harness"
```

## Task 2: 新增 delayed idle scheduler

**Files:**

- Modify: `src/shared/scheduler/global-refresh-scheduler.ts`
- Modify: `tests/unit/global-refresh-scheduler.test.ts`

### Step 1: 先写失败测试

在 `tests/unit/global-refresh-scheduler.test.ts` 的 `requestRefreshIdleCallback` describe 后新增 `requestDelayedRefreshIdleCallback` describe。

测试 1：idle 先到、min delay 未到，不执行。

```ts
it('waits for min delay even when idle fires first', async () => {
  const callback = vi.fn();
  const restore = window.requestIdleCallback;
  Object.defineProperty(window, 'requestIdleCallback', {
    configurable: true,
    value: (cb: IdleRequestCallback) => {
      window.setTimeout(() => cb({ didTimeout: false, timeRemaining: () => 50 }), 0);
      return 1;
    },
  });
  Object.defineProperty(window, 'cancelIdleCallback', { configurable: true, value: vi.fn() });

  requestDelayedRefreshIdleCallback(callback, 1_500, 1_000, 800, 'selection-orchestrator');

  await vi.advanceTimersByTimeAsync(1);
  expect(callback).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(798);
  expect(callback).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(callback).toHaveBeenCalledOnce();

  Object.defineProperty(window, 'requestIdleCallback', { configurable: true, value: restore });
});
```

测试 2：min delay 先到、idle 未到，不执行。

```ts
it('waits for idle even when min delay fires first', async () => {
  const callback = vi.fn();
  const restore = window.requestIdleCallback;
  let idleCallback: IdleRequestCallback | undefined;
  Object.defineProperty(window, 'requestIdleCallback', {
    configurable: true,
    value: (cb: IdleRequestCallback) => {
      idleCallback = cb;
      return 1;
    },
  });

  requestDelayedRefreshIdleCallback(callback, 1_500, 1_000, 800, 'selection-orchestrator');

  await vi.advanceTimersByTimeAsync(800);
  expect(callback).not.toHaveBeenCalled();
  idleCallback?.({ didTimeout: false, timeRemaining: () => 50 });
  expect(callback).toHaveBeenCalledOnce();

  Object.defineProperty(window, 'requestIdleCallback', { configurable: true, value: restore });
});
```

测试 3：cancel 后不执行。

```ts
it('cancels both idle and delay handles', async () => {
  const callback = vi.fn();
  const cancelIdle = vi.fn();
  const restoreIdle = window.requestIdleCallback;
  const restoreCancel = window.cancelIdleCallback;
  Object.defineProperty(window, 'requestIdleCallback', {
    configurable: true,
    value: (cb: IdleRequestCallback) => {
      window.setTimeout(() => cb({ didTimeout: false, timeRemaining: () => 50 }), 0);
      return 7;
    },
  });
  Object.defineProperty(window, 'cancelIdleCallback', { configurable: true, value: cancelIdle });

  const cancel = requestDelayedRefreshIdleCallback(callback, 1_500, 1_000, 800, 'selection-orchestrator');
  cancel();
  await vi.advanceTimersByTimeAsync(1_000);

  expect(callback).not.toHaveBeenCalled();
  expect(cancelIdle).toHaveBeenCalledWith(7);

  Object.defineProperty(window, 'requestIdleCallback', { configurable: true, value: restoreIdle });
  Object.defineProperty(window, 'cancelIdleCallback', { configurable: true, value: restoreCancel });
});
```

### Step 2: Run test，确认失败

Run:

```bash
pnpm test -- tests/unit/global-refresh-scheduler.test.ts
```

Expected:

- FAIL；
- 失败原因是 `requestDelayedRefreshIdleCallback` 未导出。

### Step 3: 实现 scheduler

修改 `src/shared/scheduler/global-refresh-scheduler.ts`，新增导出函数。

实现建议：

```ts
export function requestDelayedRefreshIdleCallback(
  callback: () => void,
  timeoutMs: number,
  fallbackDelayMs = timeoutMs,
  minDelayMs = 0,
  label = 'idle',
): () => void {
  let cancelled = false;
  let idleReady = false;
  let delayReady = minDelayMs <= 0;
  let delayHandle: number | undefined;
  let idleHandle: number | undefined;
  let timeoutFallbackHandle: number | undefined;

  const runIfReady = () => {
    if (cancelled || !idleReady || !delayReady) return;
    cancelled = true;
    if (__DEV_EVENT_LOG__) {
      logDevEvent('timer', 'idle:delayed-run', () => ({ label, timeoutMs, fallbackDelayMs, minDelayMs }));
    }
    callback();
  };

  if (__DEV_EVENT_LOG__) {
    logDevEvent('timer', 'idle:delayed-scheduled', () => ({ label, timeoutMs, fallbackDelayMs, minDelayMs }));
  }

  const markIdleReady = (mode: 'requestIdleCallback' | 'timeout-fallback') => {
    if (cancelled) return;
    idleReady = true;
    if (__DEV_EVENT_LOG__) {
      logDevEvent('timer', 'idle:delayed-ready', () => ({ label, reason: 'idle', mode }));
    }
    runIfReady();
  };

  if (typeof window.requestIdleCallback === 'function') {
    idleHandle = window.requestIdleCallback(() => markIdleReady('requestIdleCallback'), { timeout: timeoutMs });
  } else {
    timeoutFallbackHandle = window.setTimeout(() => markIdleReady('timeout-fallback'), fallbackDelayMs);
  }

  if (delayReady) {
    if (__DEV_EVENT_LOG__) {
      logDevEvent('timer', 'idle:delayed-ready', () => ({ label, reason: 'min-delay', minDelayMs }));
    }
  } else {
    delayHandle = window.setTimeout(() => {
      delayReady = true;
      if (__DEV_EVENT_LOG__) {
        logDevEvent('timer', 'idle:delayed-ready', () => ({ label, reason: 'min-delay', minDelayMs }));
      }
      runIfReady();
    }, minDelayMs);
  }

  runIfReady();

  return () => {
    if (cancelled) return;
    cancelled = true;
    if (idleHandle !== undefined) window.cancelIdleCallback?.(idleHandle);
    if (timeoutFallbackHandle !== undefined) window.clearTimeout(timeoutFallbackHandle);
    if (delayHandle !== undefined) window.clearTimeout(delayHandle);
    if (__DEV_EVENT_LOG__) {
      logDevEvent('timer', 'idle:delayed-cancel', () => ({ label, timeoutMs, fallbackDelayMs, minDelayMs }));
    }
  };
}
```

注意：

- 不改 `requestRefreshIdleCallback()` 的行为，避免影响已有调用点；
- 不用 `requestRefreshIdleCallback()` 包一层，否则它会提前打印 `idle:run`，日志语义不准确；
- `cancelled` 同时承担“已取消”和“已运行”状态，确保 callback 只跑一次。

### Step 4: Run test，确认通过

Run:

```bash
pnpm test -- tests/unit/global-refresh-scheduler.test.ts
```

Expected: PASS。

### Step 5: Commit

```bash
git add src/shared/scheduler/global-refresh-scheduler.ts tests/unit/global-refresh-scheduler.test.ts
git commit -m "feat: add delayed idle scheduler"
```

## Task 3: 延后首屏非必要 RPC

**Files:**

- Create: `src/shared/scheduler/idle-timing.ts`
- Modify: `src/features/swap/page/swap-page-helpers.ts`
- Modify: `src/app/layout/AppShell.tsx`
- Modify: `tests/unit/swap-page-helpers.test.ts`
- Modify: `tests/unit/app-shell.test.tsx`
- Modify: `docs/archive/temporary/temp-dev-event-timer-aggregate3.md`

### Step 1: 写 `scheduleSelectionOrchestratorIdle` 延迟测试

修改 `tests/unit/swap-page-helpers.test.ts`，新增 fake timer 测试：

```ts
it('delays selection orchestrator until first screen idle min delay passes', async () => {
  vi.useFakeTimers();
  const callback = vi.fn();
  const restore = window.requestIdleCallback;
  Object.defineProperty(window, 'requestIdleCallback', {
    configurable: true,
    value: (cb: IdleRequestCallback) => {
      window.setTimeout(() => cb({ didTimeout: false, timeRemaining: () => 50 }), 0);
      return 1;
    },
  });

  const cancel = scheduleSelectionOrchestratorIdle(callback);
  await vi.advanceTimersByTimeAsync(1);
  expect(callback).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(799);
  expect(callback).toHaveBeenCalledOnce();

  cancel();
  Object.defineProperty(window, 'requestIdleCallback', { configurable: true, value: restore });
  vi.useRealTimers();
});
```

### Step 2: 写 AppShell gas preload 延迟测试

在 `tests/unit/app-shell.test.tsx` 中 mock `preloadDefaultGasPriceWei`，新增测试：

```ts
vi.mock('../../src/domains/wallet/gas-price-cache', () => ({
  preloadDefaultGasPriceWei: vi.fn(async () => 1n),
}));
```

测试：

```ts
it('defers first screen gas preload through delayed idle', async () => {
  vi.useFakeTimers();
  const { preloadDefaultGasPriceWei } = await import('../../src/domains/wallet/gas-price-cache');
  const restore = window.requestIdleCallback;
  Object.defineProperty(window, 'requestIdleCallback', {
    configurable: true,
    value: (cb: IdleRequestCallback) => {
      window.setTimeout(() => cb({ didTimeout: false, timeRemaining: () => 50 }), 0);
      return 1;
    },
  });

  render(<AppShell />);

  await vi.advanceTimersByTimeAsync(1);
  expect(preloadDefaultGasPriceWei).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(799);
  expect(preloadDefaultGasPriceWei).toHaveBeenCalledWith(56);

  Object.defineProperty(window, 'requestIdleCallback', { configurable: true, value: restore });
  vi.useRealTimers();
});
```

如测试与现有 `app-shell.test.tsx` 的全局 mock 冲突，改为新建 `tests/unit/app-shell-idle.test.tsx`，只覆盖 gas preload 延迟。

### Step 3: Run tests，确认失败

Run:

```bash
pnpm test -- tests/unit/swap-page-helpers.test.ts tests/unit/app-shell.test.tsx
```

Expected:

- FAIL；
- `scheduleSelectionOrchestratorIdle` 当前仍直接使用 `requestRefreshIdleCallback()`；
- gas preload 当前仍直接使用 `requestRefreshIdleCallback()`。

### Step 4: 实现常量和调用点

新增 `src/shared/scheduler/idle-timing.ts`：

```ts
export const FIRST_SCREEN_IDLE_MIN_DELAY_MS = 800;
```

这个常量被 `AppShell` 和 Swap selection idle 同时使用，必须放在 `shared`，不要让 `app/layout` 反向依赖 `features/swap/page`。

修改 `src/features/swap/page/swap-page-helpers.ts`：

```ts
import { requestDelayedRefreshIdleCallback } from '../../../shared/scheduler/global-refresh-scheduler';
import { FIRST_SCREEN_IDLE_MIN_DELAY_MS } from '../../../shared/scheduler/idle-timing';
import {
  SEED_QUOTE_FALLBACK_DELAY_MS,
  SEED_QUOTE_IDLE_TIMEOUT_MS,
} from './swap-page-constants';

export function scheduleSelectionOrchestratorIdle(callback: () => void): () => void {
  return requestDelayedRefreshIdleCallback(
    callback,
    SEED_QUOTE_IDLE_TIMEOUT_MS,
    SEED_QUOTE_FALLBACK_DELAY_MS,
    FIRST_SCREEN_IDLE_MIN_DELAY_MS,
    'selection-orchestrator',
  );
}
```

修改 `src/app/layout/AppShell.tsx`：

```ts
import { requestDelayedRefreshIdleCallback } from '../../shared/scheduler/global-refresh-scheduler';
import { FIRST_SCREEN_IDLE_MIN_DELAY_MS } from '../../shared/scheduler/idle-timing';
```

gas preload effect 改为：

```ts
useEffect(() => {
  return requestDelayedRefreshIdleCallback(
    () => {
      void preloadDefaultGasPriceWei(chainId);
    },
    1_500,
    1_000,
    FIRST_SCREEN_IDLE_MIN_DELAY_MS,
    'idle-gas-preload',
  );
}, [chainId]);
```

暂不延后 `startRpcSelection()`。原因：

- 它决定 public read client endpoint；
- 如果用户已连接钱包，过晚选择可能影响后续读取使用的 endpoint；
- 本计划第一阶段目标是先移走首屏非必要 RPC，即 gas preload 和 selection aggregate3。

### Step 5: 更新临时事件文档

修改 `docs/archive/temporary/temp-dev-event-timer-aggregate3.md`：

- 将 `selection-orchestrator` idle 事件说明改为 delayed idle；
- 增加 `idle:delayed-*` 日志行；
- 标明首屏默认 BNB/USDT 无输入时，selection-orchestrator 会延后到 `FIRST_SCREEN_IDLE_MIN_DELAY_MS` 后。

### Step 6: 验证

Run:

```bash
pnpm test -- tests/unit/global-refresh-scheduler.test.ts tests/unit/swap-page-helpers.test.ts tests/unit/app-shell.test.tsx
pnpm run build
pnpm run measure:first-screen
```

Expected:

- 单测通过；
- build 通过；
- measure 输出中：
  - `idle-gas-preload` 不在首屏 500ms 内触发；
  - `selection-orchestrator aggregate3` 不在首屏 500ms 内触发；
  - heading visible 不回退超过 20ms。

### Step 7: Commit

```bash
git add src/shared/scheduler/global-refresh-scheduler.ts src/shared/scheduler/idle-timing.ts src/features/swap/page/swap-page-helpers.ts src/app/layout/AppShell.tsx tests/unit/global-refresh-scheduler.test.ts tests/unit/swap-page-helpers.test.ts tests/unit/app-shell.test.tsx docs/archive/temporary/temp-dev-event-timer-aggregate3.md
git commit -m "perf: defer first screen idle rpc"
```

## Task 4: 内盘 mode builder 按模式动态加载

**Files:**

- Create: `src/features/swap/page/internal-mode-loaders.ts`
- Create: `tests/unit/internal-mode-loaders.test.ts`
- Modify: `src/features/swap/page/SwapPage.tsx`
- Modify: `tests/unit/swap-page.test.tsx`

### Step 1: 写 loader 单测

新增 `tests/unit/internal-mode-loaders.test.ts`：

```ts
import { describe, expect, it } from 'vitest';
import { clearInternalModeLoaderCacheForTests, loadInternalMode } from '../../src/features/swap/page/internal-mode-loaders';

describe('internal mode loaders', () => {
  it('loads fourmeme mode lazily and caches the loaded promise', async () => {
    clearInternalModeLoaderCacheForTests();
    const first = loadInternalMode('fourmeme');
    const second = loadInternalMode('fourmeme');

    expect(first).toBe(second);
    const loaded = await first;

    expect(loaded.kind).toBe('fourmeme');
    expect(typeof loaded.module.buildFourMemeInitPlan).toBe('function');
  });

  it('loads flap mode', async () => {
    clearInternalModeLoaderCacheForTests();
    const loaded = await loadInternalMode('flap');

    expect(loaded.kind).toBe('flap');
    expect(typeof loaded.module.buildFlapAmountRefreshPlan).toBe('function');
  });

  it('loads openfour mode', async () => {
    clearInternalModeLoaderCacheForTests();
    const loaded = await loadInternalMode('openfour');

    expect(loaded.kind).toBe('openfour');
    expect(typeof loaded.module.buildOpenFourInitPlan).toBe('function');
  });
});
```

### Step 2: Run test，确认失败

Run:

```bash
pnpm test -- tests/unit/internal-mode-loaders.test.ts
```

Expected: FAIL，文件不存在。

### Step 3: 实现 loader

新增 `src/features/swap/page/internal-mode-loaders.ts`：

```ts
import type { InternalPoolKind } from '../../../domains/quotes/internal/internal-pool-types';

type FourMemeModeModule = typeof import('../modes/fourmeme/fourmeme-mode');
type FlapModeModule = typeof import('../modes/flap/flap-mode');
type OpenFourModeModule = typeof import('../modes/openfour/openfour-mode');

export type LoadedInternalMode =
  | { kind: 'fourmeme'; module: FourMemeModeModule }
  | { kind: 'flap'; module: FlapModeModule }
  | { kind: 'openfour'; module: OpenFourModeModule };

const cache: Partial<Record<InternalPoolKind, Promise<LoadedInternalMode>>> = {};

export function loadInternalMode(kind: InternalPoolKind): Promise<LoadedInternalMode> {
  cache[kind] ??=
    kind === 'fourmeme'
      ? import('../modes/fourmeme/fourmeme-mode').then((module) => ({ kind, module }))
      : kind === 'flap'
        ? import('../modes/flap/flap-mode').then((module) => ({ kind, module }))
        : import('../modes/openfour/openfour-mode').then((module) => ({ kind, module }));
  return cache[kind];
}

export function clearInternalModeLoaderCacheForTests(): void {
  delete cache.fourmeme;
  delete cache.flap;
  delete cache.openfour;
}
```

### Step 4: 修改 SwapPage 静态 import

从 `src/features/swap/page/SwapPage.tsx` 移除静态 import：

```ts
import {
  buildFourMemeAmountRefreshPlan,
  buildFourMemeInitPlan,
  buildFourMemeQuoteResultFromAggregate,
} from '../modes/fourmeme/fourmeme-mode';
import {
  buildFlapAmountRefreshPlan,
  buildFlapInitPlan,
  buildFlapQuoteResultFromAggregate,
  getFlapQuoteTokenAddressFromValue,
} from '../modes/flap/flap-mode';
import {
  buildOpenFourAmountRefreshPlan,
  buildOpenFourInitContextFromAggregate,
  buildOpenFourInitPlan,
  buildOpenFourQuoteResultFromAggregate,
} from '../modes/openfour/openfour-mode';
```

新增：

```ts
import { loadInternalMode } from './internal-mode-loaders';
```

在内盘 init 逻辑中改为：

```ts
const loadedMode = await loadInternalMode(mode.kind);
const initPlan =
  loadedMode.kind === 'fourmeme'
    ? loadedMode.module.buildFourMemeInitPlan(initInput)
    : loadedMode.kind === 'flap'
      ? loadedMode.module.buildFlapInitPlan(initInput)
      : loadedMode.module.buildOpenFourInitPlan(initInput);
```

在 init 结果解析中：

- `loadedMode.kind === 'openfour'` 时调用 `loadedMode.module.buildOpenFourInitContextFromAggregate(init.values)`；
- 后续仍复用当前 `SwapPage` 已有的 OpenFour init-context 写回逻辑；
- 不新增第二套 OpenFour 状态，不改变现有退出内盘模式逻辑。

在 amount-refresh 逻辑中改为：

```ts
const loadedMode = await loadInternalMode(internalModeKind);
const plan =
  loadedMode.kind === 'fourmeme'
    ? loadedMode.module.buildFourMemeAmountRefreshPlan(input)
    : loadedMode.kind === 'flap'
      ? loadedMode.module.buildFlapAmountRefreshPlan(input)
      : loadedMode.module.buildOpenFourAmountRefreshPlan(input);
```

quote result 构造：

```ts
const nextQuote =
  loadedMode.kind === 'fourmeme'
    ? loadedMode.module.buildFourMemeQuoteResultFromAggregate(output)
    : loadedMode.kind === 'flap'
      ? loadedMode.module.buildFlapQuoteResultFromAggregate(output)
      : loadedMode.module.buildOpenFourQuoteResultFromAggregate(output);
```

注意：

- `loadInternalMode()` 自带 promise cache，amount-refresh 每 tick 调用不会重复下载模块；
- 仍需保留当前 run key / abort / stale guard，动态 import 返回后必须再次检查当前 token pair 和 mode 是否仍一致；
- 动态 import 失败时使用现有错误展示和 RouteFi fallback，不新增单独错误 UI；
- 不修改 `fourmeme-mode.test.ts` / `flap-mode.test.ts` / `openfour-mode.test.ts` 的直接 import，它们继续测试 builder 纯逻辑。

### Step 5: 补 SwapPage 行为测试

在 `tests/unit/swap-page.test.tsx` 增加或调整断言：

- 默认 BNB/USDT 首屏不触发内盘模块加载；
- 模拟 internal mode 时，init 后仍能构造 aggregate read plan；
- amount-refresh tick 不重复加载同一个 internal mode promise。

如果当前测试环境难以直接观察 dynamic import，可先覆盖 `internal-mode-loaders.test.ts`，并在 build 产物中确认 chunk 拆分。

### Step 6: 验证

Run:

```bash
pnpm test -- tests/unit/internal-mode-loaders.test.ts tests/unit/fourmeme-mode.test.ts tests/unit/flap-mode.test.ts tests/unit/openfour-mode.test.ts tests/unit/swap-page.test.tsx
pnpm run build
```

Expected:

- 单测通过；
- build 通过；
- build 输出中内盘 mode 模块不再合并进 `App-*.js`；
- `App` gzip 有下降。

### Step 7: Commit

```bash
git add src/features/swap/page/internal-mode-loaders.ts src/features/swap/page/SwapPage.tsx tests/unit/internal-mode-loaders.test.ts tests/unit/swap-page.test.tsx
git commit -m "perf: lazy load internal swap mode modules"
```

## Task 5: QuoteDetails 按需加载

**Files:**

- Modify: `src/features/swap/page/SwapPage.tsx`
- Modify: `tests/unit/swap-page.test.tsx`
- Keep: `tests/unit/quote-details.test.tsx`

### Step 1: 写行为测试

目标：

- 首屏无金额时，不要求 `QuoteDetails` 出现在 DOM；
- 有金额或 seed internal details 时，`SwapPanel` 的 details 区域仍能展示详情；
- 懒加载未完成时不影响主按钮 disabled / loading 状态。

当前 `SwapPage` 使用：

```ts
const showSwapDetails = hasActiveAmount || Boolean(seedQuoteResult?.internalDetails);
```

所以懒加载触发条件应使用现有变量：

```ts
const QuoteDetailsLazy = useLazyComponent(showSwapDetails, loadQuoteDetails);
```

### Step 2: Run test，确认旧实现没有懒加载边界

Run:

```bash
pnpm test -- tests/unit/swap-page.test.tsx tests/unit/quote-details.test.tsx
```

Expected:

- 现有测试通过；
- 新增“未加载详情组件也不影响主按钮”的测试应先失败或需要调整。

### Step 3: 实现懒加载

从 `SwapPage.tsx` 移除：

```ts
import { QuoteDetails } from '../../../components/QuoteDetails';
```

在 lazy loader 区域新增：

```ts
const loadQuoteDetails = () => import('../../../components/QuoteDetails').then((module) => module.QuoteDetails);
```

组件内新增：

```ts
const QuoteDetails = useLazyComponent(showSwapDetails, loadQuoteDetails);
```

`SwapPanel` details 改为：

```tsx
details={
  QuoteDetails ? (
    <QuoteDetails
      preview={displayPreview}
      tokenIn={tokenIn}
      tokenOut={tokenOut}
      tokens={tokens}
      chainId={chainId}
      prices={prices}
      quoteResult={displayQuoteResult}
      priceRefreshIntervalMs={pricePollIntervalMs}
      priceRefreshKey={priceRefreshKey}
      slippageBps={slippageBps}
      internalDetails={displayQuoteResult?.internalDetails}
      taxDetails={handlerTaxDetails}
      taxLoading={handlerTaxLoading}
      onEditSlippage={() => setSettingsOpen(true)}
      onOpenRouteDetails={routeDetailsRoute ? () => setRouteDetailsOpen(true) : undefined}
    />
  ) : null
}
```

注意：

- `showDetails={showSwapDetails}` 保持不变；
- 当前 `SwapPanelProps.details` 已经是可选 `ComponentChildren`，`details` 为 `null` 时应正常渲染空详情，不需要改 `SwapPanel` 类型；
- 不改变 `QuoteDetails` 本身测试，`tests/unit/quote-details.test.tsx` 继续保留直接渲染。

### Step 4: 验证

Run:

```bash
pnpm test -- tests/unit/swap-page.test.tsx tests/unit/quote-details.test.tsx
pnpm run build
pnpm run measure:first-screen
```

Expected:

- 首屏不加载 `QuoteDetails` chunk；
- 输入金额出现 quote 后，详情区正常加载；
- 主按钮状态不依赖详情组件加载完成；
- `App` gzip 下降。

### Step 5: Commit

```bash
git add src/features/swap/page/SwapPage.tsx tests/unit/swap-page.test.tsx
git commit -m "perf: lazy load quote details"
```

## Task 6: GoPlus 风险客户端动态加载

**Files:**

- Modify: `src/features/swap/page/use-token-risk.ts`
- Modify: `src/features/swap/page/SwapPage.tsx`
- Modify: `tests/unit/token-risk.test.ts`
- Modify: `tests/unit/swap-page.test.tsx`

### Step 1: 先写 hook 测试

需要覆盖：

- 常用代币不触发 `getClient()`；
- native token 不触发 `getClient()`；
- 命中 risk cache 不触发 `getClient()`；
- 非常用 ERC20 且 cache miss 时才触发 `getClient()`；
- token 变化时仍遵守 ignore guard，避免过期请求写回。

测试结构建议：

```ts
it('does not load GoPlus client for common tokens', async () => {
  const getClient = vi.fn();
  renderHook(() => useTokenRisk({ chainId: 56, token: commonToken, getClient }));

  expect(getClient).not.toHaveBeenCalled();
});
```

如果当前项目没有 `renderHook` 工具，就用一个测试组件：

```tsx
function RiskProbe(props: Parameters<typeof useTokenRisk>[0]) {
  const result = useTokenRisk(props);
  return <div data-loading={String(result.loading)}>{result.risk?.severity ?? 'none'}</div>;
}
```

### Step 2: Run test，确认失败

Run:

```bash
pnpm test -- tests/unit/token-risk.test.ts tests/unit/swap-page.test.tsx
```

Expected:

- FAIL，因为 `useTokenRisk()` 仍要求 `client`，不是 `getClient`。

### Step 3: 修改 hook API

`src/features/swap/page/use-token-risk.ts` 修改入参：

```ts
export function useTokenRisk(input: {
  chainId: number;
  token?: Token;
  getClient: () => Promise<GoPlusClient>;
}): {
  risk: TokenRiskSummary | undefined;
  loading: boolean;
}
```

请求时改为：

```ts
setLoading(true);
input
  .getClient()
  .then((client) => client.getTokenSecurity(input.chainId, input.token.address))
  .then((payload) => {
    setCachedRisk(riskKey, payload);
    if (!ignore) setRisk(summarizeTokenRisk(payload));
  })
  .catch(() => {
    if (!ignore) setRisk(summarizeTokenRisk(null));
  })
  .finally(() => {
    if (!ignore) setLoading(false);
  });
```

不要保留旧写法。执行后 `src/features/swap/page/use-token-risk.ts` 内不应再出现 `input.client`。

effect dependency 改为：

```ts
}, [input.chainId, input.token, input.getClient]);
```

### Step 4: 修改 SwapPage

`SwapPage.tsx` 顶层移除运行时 import：

```ts
import { GoPlusClient } from '../../../domains/risk/goplus';
```

如需要类型，改成 type-only import：

```ts
import type { GoPlusClient } from '../../../domains/risk/goplus';
```

组件内新增动态 import factory：

```ts
const goPlusPromiseRef = useRef<Promise<GoPlusClient>>();
const getGoPlusClient = useMemo(
  () => async () => {
    goPlusPromiseRef.current ??= import('../../../domains/risk/goplus').then(({ GoPlusClient }) => {
      return new GoPlusClient(env.riskApiBaseUrl);
    });
    return goPlusPromiseRef.current;
  },
  [],
);
```

调用改为：

```ts
const { risk: tokenInRisk, loading: tokenInRiskLoading } = useTokenRisk({
  chainId,
  token: tokenIn,
  getClient: getGoPlusClient,
});
const { risk: tokenOutRisk, loading: tokenOutRiskLoading } = useTokenRisk({
  chainId,
  token: tokenOut,
  getClient: getGoPlusClient,
});
```

这样 `goplus.ts` 不再通过 `SwapPage` 静态进入主包，只有非常用 token 风险检测实际发生时才加载。

### Step 5: 验证

Run:

```bash
pnpm test -- tests/unit/token-risk.test.ts tests/unit/swap-page.test.tsx
pnpm run build
```

Expected:

- 常用代币不创建 client；
- 非常用 token 仍能查风险；
- 首屏不会顶层创建或静态加载 GoPlus client。

### Step 6: Commit

```bash
git add src/features/swap/page/use-token-risk.ts src/features/swap/page/SwapPage.tsx tests/unit/token-risk.test.ts tests/unit/swap-page.test.tsx
git commit -m "perf: lazy load token risk client"
```

## Task 7: 复测并决定是否延后 startRpcSelection

**Files:**

- Optional Modify: `src/app/layout/AppShell.tsx`
- Optional Modify: `tests/unit/app-shell.test.tsx`
- Modify: `docs/performance-budget.md`

### 决策条件

仅当 Task 1-6 完成后仍满足以下情况，才考虑延后 `startRpcSelection()`：

- 首屏 500ms 内只剩 `rpc-selection`，但用户仍希望进一步减少首屏 RPC；
- 无钱包冷启动时，延后 `startRpcSelection()` 不影响默认 public read client fallback；
- 有已保存钱包时必须保持立即恢复，不延后。

### 可选实现方案

使用 Task 3 新增的 shared 常量：

```ts
import { FIRST_SCREEN_IDLE_MIN_DELAY_MS } from '../../shared/scheduler/idle-timing';
import { requestDelayedRefreshIdleCallback } from '../../shared/scheduler/global-refresh-scheduler';
```

当前 `AppShell` 同一个 effect 还做钱包恢复，不能为了延后 `startRpcSelection()` 直接提前 `return`。实现时应把 rpc selection idle cancel handle 存起来，在 effect cleanup 里取消。

推荐结构：

```ts
useEffect(() => {
  const detected = detectWalletProviders();
  setWallets(detected);
  initLocale();
  const storedWalletId = getStoredWalletId();
  const target = detected.find((item) => item.id === storedWalletId);
  const cancelRpcSelection = target
    ? undefined
    : requestDelayedRefreshIdleCallback(
        () => void startRpcSelection({ chainId, injectedProvider: detected[0]?.provider }).catch(() => undefined),
        1_500,
        1_000,
        FIRST_SCREEN_IDLE_MIN_DELAY_MS,
        'rpc-selection',
      );

  if (target) {
    void startRpcSelection({ chainId, injectedProvider: detected[0]?.provider }).catch(() => undefined);
    // Keep the existing readWalletConnection target restore branch here without behavior changes.
  }

  return () => cancelRpcSelection?.();
}, []);
```

实现该可选项前，先把当前 `target` 钱包恢复分支抽成局部函数或保持原内联代码；只允许调整 `startRpcSelection()` 的触发时机，不允许同时改钱包恢复语义。

### 验证

Run:

```bash
pnpm test -- tests/unit/app-shell.test.tsx
pnpm run build
pnpm run measure:first-screen
```

Expected:

- 无已保存钱包冷启动：首屏 500ms 内 RPC 可降到 0 或接近 0；
- 有已保存钱包：钱包恢复行为不变；
- 如果任何 wallet restore / public read client 行为变差，放弃本可选项。

### Commit

只有执行该可选项才提交：

```bash
git add src/app/layout/AppShell.tsx tests/unit/app-shell.test.tsx docs/performance-budget.md
git commit -m "perf: defer rpc selection on cold launch"
```

## Task 8: 仅在前面稳定后拆分 SwapPage 大文件

**Files:**

- Create: `src/features/swap/page/use-selection-orchestrator-effect.ts`
- Create: `src/features/swap/page/use-swap-refresh-effect.ts`
- Create: `src/features/swap/page/use-internal-mode-init-effect.ts`
- Create: `src/features/swap/page/use-swap-submit.ts`
- Modify: `src/features/swap/page/SwapPage.tsx`
- Modify: `tests/unit/swap-page.test.tsx`

### 拆分原则

这是可维护性优化，不作为首屏 RPC 或主包体积的硬收益。只有 Task 1-6 全部稳定后执行。

规则：

- 一个 hook 只承接一个 effect 族；
- hook 参数必须显式，不从全局读写页面状态；
- 定时器、abort controller、run key、stale guard 必须保留；
- 不把所有状态塞进一个 `useSwapPageState()`；
- 每拆一个 hook 就跑一次 `swap-page.test.tsx`。

### 拆分顺序

#### 8.1 selection orchestrator effect

Create: `src/features/swap/page/use-selection-orchestrator-effect.ts`

职责：

- 首屏 idle 触发选币总事件；
- 代币切换后触发选币总事件；
- native-wrap 判断；
- Handler `detectTokenPoolTypes`、balance、metadata aggregate3；
- detect 失败 3 次重试，失败后 UI 提示并 fallback RouteFi；
- mode init 调度入口。

不要承接：

- amount-refresh；
- submit；
- risk；
- chart。

#### 8.2 swap-refresh effect

Create: `src/features/swap/page/use-swap-refresh-effect.ts`

职责：

- 金额输入 debounce；
- 有金额、init 完成、当前无运行中 1.5s 轮询时启动；
- 无金额停止轮询；
- RouteFi aggregate3: Handler price + RouteFi quote；
- internal aggregate3: mode token info/snapshot + estimator；
- stale result guard。

#### 8.3 internal mode init effect

Create: `src/features/swap/page/use-internal-mode-init-effect.ts`

职责：

- FourMeme init aggregate3；
- Flap init aggregate3；
- OpenFour init aggregate3；
- allowance cache 写入；
- init 完成后补触发 1.5s 轮询，避免遗漏。

#### 8.4 submit hook

Create: `src/features/swap/page/use-swap-submit.ts`

职责：

- allowance readiness；
- approve / swap / EIP-5792；
- final quote；
- tx notification；
- post-tx refresh；
- error formatting。

### 验证

每拆一个 hook 后运行：

```bash
pnpm test -- tests/unit/swap-page.test.tsx
pnpm run build
```

全部拆完运行：

```bash
pnpm test
pnpm run build
pnpm run measure:first-screen
```

### Commit

建议每个 hook 一个提交：

```bash
git commit -m "refactor: extract selection orchestrator effect"
git commit -m "refactor: extract swap refresh effect"
git commit -m "refactor: extract internal mode init effect"
git commit -m "refactor: extract swap submit flow"
```

## Task 9: 更新文档和归档

**Files:**

- Modify: `docs/performance-budget.md`
- Modify: `docs/frontend-reuse-guide.md`
- Modify: `docs/archive/temporary/temp-dev-event-timer-aggregate3.md`
- Modify: `docs/plans/README.md`
- Move: `docs/plans/2026-06-27-w-first-screen-load-follow-up-optimization.md` -> `docs/plans/archive/completed/2026-06-27-w-first-screen-load-follow-up-optimization.md`

### Step 1: 更新 performance budget

记录：

- 优化前 build 表；
- 优化后 build 表；
- `App` gzip 是否达到 `<= 142KB` / `<= 140KB`；
- 首屏 500ms RPC 数量；
- desktop/mobile heading/FCP/load 数据。

### Step 2: 更新 frontend reuse guide

新增规则：

- 首屏 idle 任务统一用 `requestDelayedRefreshIdleCallback()`；
- `SwapPage` 不允许静态 import FourMeme / Flap / OpenFour mode builder；
- 非首屏详情组件优先用 `useLazyComponent()`；
- 风险检测 client 延后到实际风险请求发生时创建。

### Step 3: 更新临时事件文档

同步：

- `idle:delayed-scheduled`
- `idle:delayed-ready`
- `idle:delayed-run`
- `idle:delayed-cancel`
- 延后后的 `selection-orchestrator` 和 `idle-gas-preload` 时序；
- 若执行 Task 7，也补 `rpc-selection` 延后规则。

### Step 4: 归档计划

更新 `docs/plans/README.md`：

- 从“当前待执行计划”移除本计划；
- 加入“已完成 / 废弃归档计划”；
- 说明实际执行范围，如果 Task 7 / Task 8 未执行，要明确写“未执行原因”。

### Step 5: Commit

```bash
git add docs/performance-budget.md docs/frontend-reuse-guide.md docs/archive/temporary/temp-dev-event-timer-aggregate3.md docs/plans/README.md docs/plans/archive/completed/2026-06-27-w-first-screen-load-follow-up-optimization.md
git commit -m "docs: update first screen optimization results"
```

## 最终总体验证

必须执行：

```bash
pnpm test
pnpm run build
pnpm run check
pnpm exec vite preview --host 127.0.0.1 --port 4173
pnpm run measure:first-screen
```

浏览器验收：

- 用当前打开的 Chrome 访问 `http://localhost:4173/`；
- 控制台无 error；
- 首屏默认 BNB/USDT 显示正常；
- 无输入金额时不启动 swap-refresh 1.5s 轮询；
- 首屏 500ms 内没有 `idle-gas-preload` 和 `selection-orchestrator aggregate3`；
- 输入金额后 RouteFi quote / Handler price / allowance 状态正常；
- 打开交易详情后 `QuoteDetails` 正常出现；
- 切换测试内盘 token 后，FourMeme / Flap / OpenFour init 和 amount-refresh 仍按 aggregate3 触发；
- 交易提交、approve、post-tx refresh 无回归。

## 风险处理

| 风险 | 处理 |
| --- | --- |
| delayed idle 导致默认 seed quote 变慢 | `FIRST_SCREEN_IDLE_MIN_DELAY_MS` 先设 `800ms`，以测量数据调整；不超过用户能明显感知的范围 |
| dynamic import 导致内盘首次 quote 慢一点 | 只影响内盘首次进入；模块 promise 缓存后后续 tick 不重复加载 |
| QuoteDetails 懒加载导致详情区短暂为空 | 主按钮和 quote 状态不依赖详情区；必要时只加轻量占位，不加 loading 大块 |
| GoPlus factory dependency 导致 effect 重跑 | `getGoPlusClient` 用 `useMemo` 保持稳定引用 |
| 延后 rpc-selection 影响 public client | Task 7 设为可选，只有测量和测试都支持才执行 |
| 拆分 SwapPage 引入状态同步 bug | Task 8 设为最后执行，每拆一个 hook 独立测试和提交 |

## 完成定义

满足以下条件才算完成：

- 文档中的 Task 1-6 完成并提交；
- `pnpm test`、`pnpm run build`、`pnpm run check` 通过；
- `pnpm run measure:first-screen` 产生优化后数据；
- `docs/performance-budget.md` 记录优化前后对比；
- `docs/archive/temporary/temp-dev-event-timer-aggregate3.md` 与代码时序一致；
- 计划归档或明确保持待执行状态；
- 工作区干净。
