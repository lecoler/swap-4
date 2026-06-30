# W GeckoTerminal K-Line Rework Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 将 Swap K 线重做为点击弹层后才加载、只依赖当前选择的两个代币合约地址、只使用 GeckoTerminal Public API 的 K 线能力，并在未找到交易对池子时显示 `暂未找到该交易对池子`。

**Architecture:** 保留 `SwapPage` 里的 `SwapChartDialog` dynamic import，让 K 线 UI、hook 和 GeckoTerminal 请求继续隔离在弹层打开之后。删除 RouteFi route/pool、MuskSwap K 线接口和 `/musk-api` 代理在 K 线路径里的参与；数据层先用两个选中 token 地址在 GeckoTerminal 池列表中双向发现真实交易对池，再按 base/quote 方向拉取 OHLCV。hook 明确区分 `not-found`、`empty`、`error`，避免把“没池子”显示成路线或后端错误。

**Tech Stack:** Preact、TypeScript、Vite dynamic import、GeckoTerminal Public REST API、Vitest、Testing Library、现有 SVG `CandleChart`。

---

## 已复核事实

- 当前首屏已经通过 `src/features/swap/page/SwapPage.tsx` 的 `loadSwapChartDialog = () => import('../../../components/SwapChartDialog')` 延迟加载 K 线弹层；重做时必须保留这个边界，不能把 `SwapChartDialog`、`useKlineData` 或 `kline.ts` 静态导回 Swap 首屏。
- 当前 `SwapChartDialog` 从 `preview` 中解析 `routeFiPool`，输出币视角会优先走 `fetchKlineData` 调 `/api/openapi/kcharts/getChart`，失败后才 fallback GeckoTerminal；这会受到 RouteFi route、多跳首池和 MuskSwap 后端数据干扰。
- 当前没找到池子时展示的是 `当前路线暂未找到可用池地址，无法读取K线数据。`，该文案绑定了 RouteFi 路线语义，应替换为 `暂未找到该交易对池子`。
- Context7 已按 GeckoTerminal API 文档复核：GeckoTerminal Public API 可用 token 或 pool address 查询链上市场数据，支持“查某 token 的 pools”和“对 pool 读取 OHLCV candlestick 数据”；`/pools` 类接口支持 `order=h24_volume_usd_desc` 等排序参数。参考：`https://apiguide.geckoterminal.com/`。

## 执行结果

- 已执行完成：K 线弹层继续通过 `SwapPage` dynamic import 按需加载，数据层改为 GeckoTerminal-only。
- 已移除 active code 中的 RouteFi K 线池解析、MuskSwap K 线接口、`/musk-api` 代理和 `VITE_KLINE_API_BASE_URL`。
- 已新增 `not-found` 状态，没找到交易对池子时显示 `暂未找到该交易对池子`，并确认 `loading` 会在该状态下结束。
- 已新增 GeckoTerminal 429 冷却，避免命中公开 API 限流后继续刷请求。

## 不做事项

- 不从 RouteFi `preview.route`、`route.legs[]`、`poolAddress` 或 `poolId` 推断 K 线池子。
- 不再调用 MuskSwap K 线接口 `https://app.muskcloud.club/api/openapi/kcharts/getChart`。
- 不把 GeckoTerminal 请求放到首屏、输入框输入时或 swap-refresh 定时器里；只在 K 线弹层打开且 token/周期/方向变化时请求。
- 不引入新图表库或新请求库；继续复用当前 SVG 图表和现有 `fetch`。
- 不为了查池子无限翻页；池发现最多查固定页数，避免公开 API 429。

---

### Task 1: 写 Gecko-only 数据层失败用例

**Files:**
- Modify: `tests/unit/kline.test.ts`
- Read: `src/domains/market/kline.ts`
- Read: `src/config/chains.ts`

**Step 1: 删除 RouteFi/MuskSwap 专属测试期望**

从 `tests/unit/kline.test.ts` 中移除这些导入和用例：

```ts
extractChartPoolAddress
fetchKlineData
type PreviewQuote
```

Expected: 测试文件不再断言 `preview.route`、`/api/openapi/kcharts/getChart` 或 `/musk-api`。

**Step 2: 增加池发现会双向查找并匹配交易对的测试**

新增用例：

```ts
it('finds the highest-volume GeckoTerminal pool for the selected token pair without RouteFi data', async () => {
  const fetcher = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input).toLowerCase();
    if (url.includes('/tokens/0x1111111111111111111111111111111111111111/pools')) {
      return new Response(JSON.stringify({ data: [] }));
    }
    if (url.includes('/tokens/0x2222222222222222222222222222222222222222/pools')) {
      return new Response(
        JSON.stringify({
          data: [
            {
              attributes: { address: '0x3333333333333333333333333333333333333333' },
              relationships: {
                base_token: { data: { id: 'bsc_0x2222222222222222222222222222222222222222' } },
                quote_token: { data: { id: 'bsc_0x1111111111111111111111111111111111111111' } },
              },
            },
          ],
        }),
      );
    }
    throw new Error(`Unexpected request: ${url}`);
  });
  vi.stubGlobal('fetch', fetcher);

  const pool = await findGeckoPoolForPair(56, tokenA, tokenB, {
    baseUrl: 'https://api.geckoterminal.com/api/v2',
  });

  expect(pool).toMatchObject({
    address: '0x3333333333333333333333333333333333333333',
    source: 'geckoterminal',
    chartToken: 'quote',
  });
  expect(fetcher).toHaveBeenCalledWith(
    expect.objectContaining({ search: expect.stringContaining('order=h24_volume_usd_desc') }),
    expect.any(Object),
  );
});
```

Expected: 当前实现失败，因为它只查 chart token 的 pools，且没有统一加排序/include/page 策略。

**Step 3: 增加未找到交易对池子返回 undefined 的测试**

新增用例：

```ts
it('returns undefined when GeckoTerminal has no pool for the selected pair', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ data: [] }))));

  await expect(findGeckoPoolForPair(56, tokenA, tokenB, { baseUrl: 'https://api.geckoterminal.com/api/v2' })).resolves.toBeUndefined();
});
```

Expected: 之后 UI 负责把该状态展示为 `暂未找到该交易对池子`。

**Step 4: 增加原生币映射 wrapped native 的测试**

新增 BNB/USDT 用例，断言请求地址使用 BSC WBNB：

```ts
expect(String(fetcher.mock.calls[0]?.[0]).toLowerCase()).toContain('/tokens/0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c/pools');
```

Expected: `ZERO_ADDRESS` 不直接传给 GeckoTerminal。

**Step 5: 增加 OHLCV 参数测试**

更新 `fetchGeckoKlineData` 用例，断言：

```ts
expect(url).toContain('/networks/bsc/pools/0x3333333333333333333333333333333333333333/ohlcv/minute');
expect(url).toContain('token=quote');
expect(url).toContain('aggregate=1');
expect(url).toContain('limit=100');
expect(url).toContain('currency=token');
```

Expected: 当前实现失败，因为它使用 `currency=usd`。

**Step 6: 运行失败测试**

Run:

```bash
pnpm run test:unit -- tests/unit/kline.test.ts
```

Expected: 新增 Gecko-only 断言失败，旧 RouteFi/MuskSwap 断言已移除。

---

### Task 2: 写 hook 和 UI 状态失败用例

**Files:**
- Modify: `tests/unit/use-kline-data.test.tsx`
- Modify: `tests/unit/swap-page.test.tsx`
- Read: `src/domains/market/use-kline-data.ts`
- Read: `src/components/SwapChartDialog.tsx`

**Step 1: 更新 hook harness 输入**

从 `HookHarness` 删除 `poolAddress`，只保留：

```ts
function HookHarness(props: { enabled?: boolean; tokenBase?: Token; tokenQuote?: Token }) {
  const result = useKlineData({
    enabled: props.enabled ?? true,
    chainId: 56,
    tokenBase: props.tokenBase ?? usdt,
    tokenQuote: props.tokenQuote ?? bnb,
    window: KLINE_WINDOWS[0],
  });

  return (
    <div>
      <span data-testid="status">{result.status}</span>
      <span data-testid="error">{result.error}</span>
      <span data-testid="pool">{result.pool?.address ?? ''}</span>
      <span data-testid="close">{result.data[result.data.length - 1]?.close ?? ''}</span>
    </div>
  );
}
```

Expected: 当前 hook 类型不支持 `status`，测试失败。

**Step 2: 增加“不调用 MuskSwap K 线接口”的测试**

新增用例：

```ts
it('loads GeckoTerminal data without requesting the MuskSwap kline API', async () => {
  const fetcher = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    expect(url).not.toContain('/api/openapi/kcharts/getChart');
    if (url.includes('/tokens/') && url.includes('/pools')) return geckoPoolsResponse('0x3333333333333333333333333333333333333333');
    return geckoOhlcvResponse(1.8);
  });
  vi.stubGlobal('fetch', fetcher);

  render(<HookHarness />);

  await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('ready'));
  expect(screen.getByTestId('close').textContent).toBe('1.8');
});
```

Expected: 当前实现如果传入 explicit pool 才会走 MuskSwap，重做后不应保留该入口。

**Step 3: 增加没池子的状态测试**

新增用例：

```ts
it('marks a selected pair as not found when GeckoTerminal has no matching pool', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ data: [] }))));

  render(<HookHarness />);

  await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('not-found'));
  expect(screen.getByTestId('error').textContent).toBe('');
});
```

Expected: hook 必须把没池子和网络失败分开。

**Step 4: 更新 Swap 页面弹层文案测试**

在 `tests/unit/swap-page.test.tsx` 当前 K 线测试里，把旧断言：

```ts
当前路线暂未找到可用池地址，无法读取K线数据。
```

替换为：

```ts
暂未找到该交易对池子
```

Expected: 当前 UI 失败，直到文案和 i18n 更新。

**Step 5: 运行失败测试**

Run:

```bash
pnpm run test:unit -- tests/unit/use-kline-data.test.tsx tests/unit/swap-page.test.tsx
```

Expected: 与 `status`、新文案、无 MuskSwap 路径相关的测试失败。

---

### Task 3: 重写 `kline.ts` 为 GeckoTerminal-only

**Files:**
- Modify: `src/domains/market/kline.ts`
- Test: `tests/unit/kline.test.ts`

**Step 1: 删除 RouteFi/MuskSwap 导入和类型**

删除：

```ts
import type { PreviewQuote, Token } from '../routefi/types';
export function extractChartPoolAddress(...)
export function resolveRouteFiKlinePool(...)
export async function fetchKlineData(...)
```

新增 K 线自己的轻量 token 引用类型，避免 `domains/market` 反向依赖 RouteFi 命名空间：

```ts
export interface KlineTokenRef {
  chainId?: number;
  address: `0x${string}`;
  symbol?: string;
}
```

**Step 2: 收窄 KlinePool 类型**

改为：

```ts
export interface KlinePool {
  address: `0x${string}`;
  source: 'geckoterminal';
  chartToken: 'base' | 'quote';
  baseTokenAddress?: `0x${string}`;
  quoteTokenAddress?: `0x${string}`;
}
```

Expected: K 线数据层不再出现 `routefi` source。

**Step 3: 实现 token 地址规范化**

保留并导出内部可测的原生币映射逻辑：

```ts
function normalizeGeckoAddress(chainId: number, token: Token | undefined): `0x${string}` | undefined {
  if (!token) return undefined;
  if (token.address.toLowerCase() === ZERO_ADDRESS) return wrappedNativeByChain[chainId];
  return token.address;
}
```

Expected: BNB/ETH 等原生币在 GeckoTerminal 请求中使用 wrapped native。

**Step 4: 实现固定上限的 pools 查询**

新增 helper：

```ts
const GECKO_POOL_DISCOVERY_PAGES = 2;

async function fetchGeckoTokenPools(
  network: string,
  tokenAddress: `0x${string}`,
  options?: { signal?: AbortSignal; baseUrl?: string },
) {
  const baseUrl = options?.baseUrl?.replace(/\/$/, '') || 'https://api.geckoterminal.com/api/v2';
  const pools: unknown[] = [];
  for (let page = 1; page <= GECKO_POOL_DISCOVERY_PAGES; page += 1) {
    const url = new URL(`${baseUrl}/networks/${network}/tokens/${tokenAddress}/pools`, globalThis.location?.origin ?? 'http://localhost');
    url.searchParams.set('include', 'base_token,quote_token');
    url.searchParams.set('order', 'h24_volume_usd_desc');
    url.searchParams.set('page', String(page));
    const response = await fetch(url, { method: 'GET', signal: options?.signal });
    if (response.status === 429) {
      applyRateLimitCooldown(response);
    }
    const payload = await response.json();
    if (!response.ok || !Array.isArray(payload?.data)) break;
    pools.push(...payload.data);
    if (payload.data.length === 0) break;
  }
  return pools;
}
```

Expected: 不无限翻页；公开 API 429 会进入明确错误并启动分钟级冷却，冷却期内不继续请求 GeckoTerminal。

**Step 5: 实现双向池发现**

`findGeckoPoolForPair` 流程：

1. 从 `getChain(chainId).geckoNetwork` 取 network；缺失则返回 `undefined`。
2. 用 `normalizeGeckoAddress` 取 chart token 和 counterpart token；任一缺失则返回 `undefined`。
3. 先查 chart token pools，再查 counterpart token pools；用 pool address 去重。
4. 只接受 relationships 中 base/quote 同时包含两个选择地址的 pool。
5. 按 GeckoTerminal 返回顺序选择第一个匹配项，因为请求已按 `h24_volume_usd_desc` 排序。
6. 依据 chart token 在 pool 关系中的位置返回 `chartToken: 'base' | 'quote'`。

Expected: K 线池子只由当前选择的两个合约地址决定。

**Step 6: 更新 OHLCV 请求为 pair-relative**

`fetchGeckoKlineData` 保持 endpoint：

```ts
GET /networks/{network}/pools/{poolAddress}/ohlcv/{timeframe}
```

参数必须为：

```ts
token=<base|quote>
aggregate=<1|15>
limit=100
currency=token
```

Expected: 图表价格单位是 counterpart token，而不是 USD；顶部文案 `1 A = x B` 才成立。

**Step 7: 运行数据层测试**

Run:

```bash
pnpm run test:unit -- tests/unit/kline.test.ts
```

Expected: `tests/unit/kline.test.ts` 通过。

**Step 8: Commit**

```bash
git add src/domains/market/kline.ts tests/unit/kline.test.ts
git commit -m "refactor: use geckoterminal only for kline data"
```

---

### Task 4: 重写 `useKlineData` 状态机

**Files:**
- Modify: `src/domains/market/use-kline-data.ts`
- Test: `tests/unit/use-kline-data.test.tsx`

**Step 1: 删除 RouteFi 和显式 pool 输入**

`UseKlineDataInput` 改为：

```ts
export interface UseKlineDataInput {
  enabled: boolean;
  chainId: number;
  window: KlineWindow;
  tokenBase?: Token;
  tokenQuote?: Token;
}
```

删除：

```ts
poolAddress?: `0x${string}`;
routeFiPool?: KlinePool;
fetchKlineData
env.klineApiBaseUrl
```

**Step 2: 增加明确状态**

新增：

```ts
export type KlineDataStatus = 'idle' | 'loading' | 'ready' | 'empty' | 'not-found' | 'error';
```

`UseKlineDataResult` 改为：

```ts
export interface UseKlineDataResult {
  data: KlinePoint[];
  pool?: KlinePool;
  loading: boolean;
  status: KlineDataStatus;
  error: string;
  refetch: () => void;
}
```

**Step 3: 实现加载流程**

effect 逻辑：

```ts
if (!input.enabled) {
  setData([]);
  setPool(undefined);
  setStatus('idle');
  setError('');
  setLoading(false);
  return;
}

setLoading(true);
setStatus('loading');
setError('');
setData([]);
setPool(undefined);

const geckoPool = await findGeckoPoolForPair(input.chainId, input.tokenBase, input.tokenQuote, {
  signal: controller.signal,
  baseUrl: env.geckoTerminalBaseUrl,
});
if (!geckoPool) {
  setStatus('not-found');
  return;
}

const geckoData = await fetchGeckoKlineData(input.chainId, geckoPool.address, input.window, {
  signal: controller.signal,
  baseUrl: env.geckoTerminalBaseUrl,
  chartToken: geckoPool.chartToken,
});

setPool(geckoPool);
setData(geckoData);
setStatus(geckoData.length ? 'ready' : 'empty');
```

`load().finally()` 必须保留：

```ts
if (!controller.signal.aborted) setLoading(false);
```

catch 中：

```ts
if (!isAbortError(reason) && !controller.signal.aborted) {
  setStatus('error');
  setError(reason instanceof Error ? reason.message : 'KLINE_UNAVAILABLE');
}
```

**Step 4: 更新依赖数组**

只保留：

```ts
input.enabled
input.chainId
input.tokenBase?.address
input.tokenQuote?.address
input.window.apiValue
refetchKey
```

Expected: RouteFi route 或 preview 更新不会触发 K 线重载。

**Step 5: 运行 hook 测试**

Run:

```bash
pnpm run test:unit -- tests/unit/use-kline-data.test.tsx
```

Expected: `tests/unit/use-kline-data.test.tsx` 通过，并覆盖 `not-found` 时 `loading === false`。

**Step 6: Commit**

```bash
git add src/domains/market/use-kline-data.ts tests/unit/use-kline-data.test.tsx
git commit -m "refactor: isolate kline loading from route previews"
```

---

### Task 5: 更新 K 线弹层和 Swap lazy 边界

**Files:**
- Modify: `src/components/SwapChartDialog.tsx`
- Modify: `src/features/swap/page/SwapPage.tsx`
- Test: `tests/unit/swap-page.test.tsx`

**Step 1: 删除弹层 `preview` prop**

`SwapChartDialogProps` 改为：

```ts
interface SwapChartDialogProps {
  open: boolean;
  chainId: number;
  tokenIn?: Token;
  tokenOut?: Token;
  onClose: () => void;
}
```

删除导入：

```ts
useMemo
resolveRouteFiKlinePool
type PreviewQuote
```

**Step 2: 只用选中的 token 调 hook**

保持：

```ts
const chartToken = chartSide === 'out' ? props.tokenOut : props.tokenIn;
const counterpartToken = chartSide === 'out' ? props.tokenIn : props.tokenOut;
```

调用：

```ts
const { data, pool, loading, status, error } = useKlineData({
  enabled: props.open,
  chainId: props.chainId,
  window: KLINE_WINDOWS[windowIndex],
  tokenBase: chartToken,
  tokenQuote: counterpartToken,
});
```

**Step 3: 替换没池子文案**

渲染状态顺序：

```tsx
{loading ? (
  <div class="chart-state">{t('Loading K-line data')}</div>
) : status === 'not-found' ? (
  <div class="chart-state">{t('No pool found for this trading pair')}</div>
) : error ? (
  <div class="chart-state">{error === 'GECKOTERMINAL_RATE_LIMITED' ? t('Too many requests. Try again later.') : t('Failed to load K-line data')}</div>
) : !pool ? (
  <div class="chart-state">{t('No pool found for this trading pair')}</div>
) : data.length ? (
  <CandleChart data={data} />
) : (
  <div class="chart-state">{t('No K-line data yet')}</div>
)}
```

Expected: 简体中文显示为 `暂未找到该交易对池子`。

**Step 4: 从 SwapPage 移除 preview 传参**

在 `src/features/swap/page/SwapPage.tsx` 的 `<SwapChartDialog />` 删除：

```tsx
preview={preview}
```

Expected: `preview`、RouteFi quote 变化不影响 K 线弹层输入。

**Step 5: 确认 lazy import 边界**

Run:

```bash
rg -n "SwapChartDialog|useKlineData|domains/market/kline" src/features/swap/page src/app src/pages
```

Expected:

- `SwapPage.tsx` 只出现 `import('../../../components/SwapChartDialog')`。
- `src/app`、`src/pages` 没有静态导入 `useKlineData` 或 `domains/market/kline`。

**Step 6: 运行页面测试**

Run:

```bash
pnpm run test:unit -- tests/unit/swap-page.test.tsx
```

Expected: K 线弹层文案测试通过。

**Step 7: Commit**

```bash
git add src/components/SwapChartDialog.tsx src/features/swap/page/SwapPage.tsx tests/unit/swap-page.test.tsx
git commit -m "fix: show geckoterminal kline state by selected pair"
```

---

### Task 6: 更新 i18n、环境配置和代理边界

**Files:**
- Modify: `src/shared/i18n/locales/zh-CN.ts`
- Modify: `src/shared/i18n/locales/zh-TW.ts`
- Modify: `src/config/env.ts`
- Modify: `vite.config.ts`
- Test: `pnpm run check:i18n`

**Step 1: 新增池子未找到文案**

在 `zh-CN.ts` 添加：

```ts
"No pool found for this trading pair": "暂未找到该交易对池子",
```

在 `zh-TW.ts` 添加：

```ts
"No pool found for this trading pair": "暫未找到該交易對池子",
```

旧 key `No usable pool address was found for the current route, so K-line data cannot be loaded.` 如果源码不再使用，可以删除语言包条目。

**Step 2: 删除 K 线专用后端 env**

`src/config/env.ts` 删除：

```ts
klineApiBaseUrl: string;
VITE_KLINE_API_BASE_URL
https://app.muskcloud.club
/musk-api
```

Expected: `AppEnv` 只保留仍被源码使用的 base URL。

**Step 3: 删除 Vite `/musk-api` 代理**

从 `vite.config.ts` 删除：

```ts
proxy: {
  '/musk-api': { ... }
}
```

如果 `proxy` 为空，删除整个 `proxy` 字段。

**Step 4: 全局搜索确认旧路径不再被 active code 使用**

Run:

```bash
rg -n "musk-api|VITE_KLINE_API_BASE_URL|app\\.muskcloud\\.club|fetchKlineData|resolveRouteFiKlinePool|routeFiPool|No usable pool address was found" src tests vite.config.ts
```

Expected: 无匹配。若只在 archived docs 中出现，可以保留历史记录；active `src` / `tests` / `vite.config.ts` 必须无匹配。`rg` 在无匹配时退出码为 `1`，此处代表通过。

**Step 5: 运行 i18n 检查**

Run:

```bash
pnpm run check:i18n
```

Expected: 通过。

**Step 6: Commit**

```bash
git add src/shared/i18n/locales/zh-CN.ts src/shared/i18n/locales/zh-TW.ts src/config/env.ts vite.config.ts
git commit -m "chore: remove legacy kline backend config"
```

---

### Task 7: 更新文档和复用索引

**Files:**
- Modify: `docs/backend-integration-check.md`
- Modify: `docs/frontend-reuse-guide.md`
- Modify: `docs/performance-budget.md`
- Modify: `docs/project-status.md`
- Modify: `docs/plans/README.md`

**Step 1: 更新后端边界文档**

在 `docs/backend-integration-check.md` 中删除 `/musk-api/*` 作为开发 K 线代理的当前说明，改为：

- K 线历史数据不依赖项目后端。
- K 线弹层只在打开后请求 GeckoTerminal Public API。
- GeckoTerminal base URL 由 `VITE_GECKO_API_BASE_URL` 或默认 `https://api.geckoterminal.com/api/v2` 控制。

**Step 2: 更新复用索引**

在 `docs/frontend-reuse-guide.md` 中更新：

- `SwapChartDialog`：K 线弹层，打开后按选中 token pair 请求 GeckoTerminal。
- `useKlineData`：GeckoTerminal-only，状态包含 `not-found`，abort 防止过期请求覆盖。
- `findGeckoPoolForPair` / `fetchGeckoKlineData` / `KLINE_WINDOWS`：池发现和 OHLCV 获取，不再包含 `fetchKlineData`。

**Step 3: 更新性能预算**

在 `docs/performance-budget.md` 中确认：

- `assets/SwapChartDialog-*.js` 仍为按需加载。
- K 线相关代码没有进入 `App-*.js`。
- 如果构建体积变化，更新对应 chunk 体积。

**Step 4: 更新项目状态**

在 `docs/project-status.md` 中更新：

- “K 线”行改为：K 线弹层按需加载，数据源仅 GeckoTerminal，池子由当前选择的两个 token 地址发现。
- “轮询”行删除 `K 线历史仍可继续使用 GeckoTerminal/MuskSwap 数据源`，改成 K 线不参与 swap-refresh 轮询。
- 当前待执行计划在执行完成后清空。

**Step 5: 更新计划索引**

实现完成后将本文件移动到：

```text
docs/plans/archive/completed/2026-06-30-w-geckoterminal-kline-rework.md
```

并在 `docs/plans/README.md` 中记录已完成摘要。

**Step 6: Commit**

```bash
git add docs/backend-integration-check.md docs/frontend-reuse-guide.md docs/performance-budget.md docs/project-status.md docs/plans/README.md docs/plans/2026-06-30-w-geckoterminal-kline-rework.md docs/plans/archive/completed/2026-06-30-w-geckoterminal-kline-rework.md
git commit -m "docs: record geckoterminal kline behavior"
```

---

### Task 8: 验证首屏、构建和浏览器行为

**Files:**
- Modify only if verification exposes issues

**Step 1: 运行针对性测试**

Run:

```bash
pnpm run test:unit -- tests/unit/kline.test.ts tests/unit/use-kline-data.test.tsx tests/unit/swap-page.test.tsx
```

Expected: 通过。

**Step 2: 运行项目检查**

Run:

```bash
pnpm run check:i18n
pnpm run build
pnpm run check:first-screen-runtime
```

Expected:

- i18n key 完整。
- build 通过。
- first-screen runtime scan 通过。

**Step 3: 检查首屏 chunk 没被 K 线污染**

Run:

```bash
rg -n "SwapChartDialog|useKlineData|fetchGeckoKlineData|findGeckoPoolForPair|ohlcv" dist/assets/App-*.js
```

Expected: 无匹配。

**Step 4: 使用 Chrome 验收**

在用户已打开的项目标签页执行：

1. 刷新首页，确认首屏正常，无控制台新增 error。
2. 不打开 K 线时，Network 中不出现 GeckoTerminal `ohlcv` 或 `/tokens/{address}/pools` 请求。
3. 点击 `打开K线图` 后，确认才加载 `SwapChartDialog` chunk 并请求 GeckoTerminal。
4. 选择存在池子的 pair，确认展示 K 线，顶部价格单位为 `1 chartToken = close counterpartToken`。
5. 选择不存在池子的 pair，确认显示 `暂未找到该交易对池子`。
6. 快速切换输入/输出方向或周期，确认旧请求不会覆盖新图表。

**Step 5: 最终旧路径搜索**

Run:

```bash
rg -n "routeFiPool|resolveRouteFiKlinePool|extractChartPoolAddress|fetchKlineData|musk-api|VITE_KLINE_API_BASE_URL|app\\.muskcloud\\.club|No usable pool address was found" src tests vite.config.ts docs/backend-integration-check.md docs/frontend-reuse-guide.md docs/project-status.md docs/performance-budget.md
```

Expected: active code 和当前文档无旧 K 线路径；历史归档不要求清理。`rg` 在无匹配时退出码为 `1`，此处代表通过。

**Step 6: Commit**

若只做验收无改动，不提交。若修复验收发现的问题：

```bash
git add <changed-files>
git commit -m "fix: stabilize geckoterminal kline flow"
```

---

## 成功标准

- K 线弹层仍然只在点击 `打开K线图` 后加载，`App-*.js` 中不包含 K 线数据层符号。
- K 线数据源只使用 GeckoTerminal Public API，不再使用 RouteFi route/pool、MuskSwap K 线接口或 `/musk-api`。
- 池子发现只依赖当前选择的两个 token 合约地址；原生币会映射为对应链 wrapped native。
- 没有匹配交易对池子时，简体中文显示精确文案：`暂未找到该交易对池子`。
- `pnpm run test:unit -- tests/unit/kline.test.ts tests/unit/use-kline-data.test.tsx tests/unit/swap-page.test.tsx` 通过。
- `pnpm run check:i18n`、`pnpm run build`、`pnpm run check:first-screen-runtime` 通过。
- Chrome 验收中，未打开 K 线时无 GeckoTerminal K 线请求；打开 K 线后才请求 pools/OHLCV。
