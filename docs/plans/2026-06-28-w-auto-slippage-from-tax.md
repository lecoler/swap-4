# Auto Slippage From Tax Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 在 Swap 页面新增“自动滑点”模式，使用当前测税结果 + 1% 作为实际滑点，并把设置弹窗滑点选项调整为 `自动 / 0.5% / 1% / 5% / 自定义`；Liquidity 页面不显示“自动”。

**Architecture:** 保留现有手动滑点缓存，只新增 Swap 专属的自动滑点开关。报价、final quote、提交交易和交易详情使用 `effectiveSlippageBps`，该值由 `autoSlippageEnabled ? resolvedAutoSlippageBps ?? manualSlippageBps : manualSlippageBps` 派生，不把自动计算值写回手动滑点缓存，避免高频写入和污染 Liquidity 页面。

**Tech Stack:** Preact、TypeScript、Vite、Vitest、现有 `SwapSettingsDialog` / `QuoteDetails` / Handler tax runtime / i18n。

---

## 需求确认

- 设置弹窗滑点选项从 `0.3% / 1% / 2% / 5% / 自定义` 改为：
  - Swap 页面：`自动 / 0.5% / 1% / 5% / 自定义`
  - Liquidity 页面：`0.5% / 1% / 5% / 自定义`
- 只有 Swap 页面有自动滑点功能。
- 自动滑点值来源：
  - 优先使用 Handler 综合测税的当前方向税率：`handlerTaxDetails.buyTaxBps`
  - 内盘税率可使用 `internalDetails.taxRateText`
  - 自动滑点 = `税率 bps + 100 bps`
  - 常用代币当前默认测税为 `0%`，所以自动滑点为 `1%`
- 自动滑点必须经过 `clampSlippageBps()`，不能超过 `MAX_SLIPPAGE_BPS = 8000`。
- 自动滑点开启时，交易详情滑点栏显示 `3%（自动）` 这类标识。
- 自动滑点不得高频写入 storage，也不得把自动值保存为用户手动滑点。
- 自动模式没有可用税率时，临时使用手动滑点兜底。

## 关键边界

- `handlerTaxDetails.buyTaxBps` 是当前 `tokenIn -> tokenOut` 方向的综合税率：
  - `buyTaxBps = tokenIn.sellTax + tokenOut.buyTax`
  - 适合作为当前方向自动滑点来源。
- 不建议默认使用 `max(buyTaxBps, sellTaxBps, transferTaxBps)`：
  - `sellTaxBps` 表示反向理解。
  - `transferTaxBps` 不直接等价于 swap 执行滑点。
  - 全部取最大值会过度放大滑点。
- 当前 Handler 测税通常依赖有效 quote；如果自动模式开启但初始 quote 因兜底手动滑点过低失败，第一版不会凭空得到税率。这种情况下继续显示手动滑点兜底，后续如需“quote 失败时主动用更高 bootstrap 滑点探测”，应单独规划。

---

## Task 1: 新增 Swap 自动滑点 helper

**Files:**
- Create: `src/features/swap/page/auto-slippage.ts`
- Test: `tests/unit/auto-slippage.test.ts`

**Step 1: 写失败测试**

覆盖以下行为：

```ts
import { describe, expect, it, vi } from 'vitest';
import {
  AUTO_SLIPPAGE_EXTRA_BPS,
  getStoredAutoSlippageEnabled,
  resolveAutoSlippageBps,
  storeAutoSlippageEnabled,
} from '../../src/features/swap/page/auto-slippage';

describe('auto slippage', () => {
  it('uses current-direction Handler buy tax plus 1%', () => {
    expect(
      resolveAutoSlippageBps({
        fallbackBps: 50,
        handlerTaxDetails: {
          status: 'success',
          buyTaxBps: 250,
          sellTaxBps: 900,
          transferTaxBps: 400,
          failedStage: 0,
          statusBits: 7,
        },
      }),
    ).toBe(250 + AUTO_SLIPPAGE_EXTRA_BPS);
  });

  it('turns common token zero tax into 1% auto slippage', () => {
    expect(
      resolveAutoSlippageBps({
        fallbackBps: 50,
        handlerTaxDetails: {
          status: 'success',
          buyTaxBps: 0,
          sellTaxBps: 0,
          transferTaxBps: 0,
          failedStage: 0,
          statusBits: 7,
        },
      }),
    ).toBe(100);
  });

  it('falls back to manual slippage when tax is unavailable', () => {
    expect(resolveAutoSlippageBps({ fallbackBps: 500, handlerTaxDetails: null })).toBe(500);
  });

  it('uses internal tax text plus 1% when Handler tax is absent', () => {
    expect(resolveAutoSlippageBps({ fallbackBps: 50, internalTaxRateText: '2%' })).toBe(300);
  });

  it('clamps auto slippage to max slippage', () => {
    expect(
      resolveAutoSlippageBps({
        fallbackBps: 50,
        handlerTaxDetails: {
          status: 'success',
          buyTaxBps: 9000,
          sellTaxBps: 0,
          transferTaxBps: 0,
          failedStage: 0,
          statusBits: 7,
        },
      }),
    ).toBe(8000);
  });

  it('stores only the auto mode flag', () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: vi.fn((key: string) => values.get(key) ?? null),
      setItem: vi.fn((key: string, value: string) => values.set(key, value)),
    };

    expect(getStoredAutoSlippageEnabled(storage)).toBe(false);
    storeAutoSlippageEnabled(true, storage);
    expect(getStoredAutoSlippageEnabled(storage)).toBe(true);
    storeAutoSlippageEnabled(false, storage);
    expect(getStoredAutoSlippageEnabled(storage)).toBe(false);
  });
});
```

**Step 2: 运行失败测试**

Run:

```bash
pnpm vitest run tests/unit/auto-slippage.test.ts --reporter verbose
```

Expected: FAIL，提示 helper 文件或导出不存在。

**Step 3: 实现 helper**

实现建议：

```ts
import type { HandlerTaxResult } from '../../../domains/handler/handler-tax';
import { clampSlippageBps } from '../../../shared/settings/slippage';

export const AUTO_SLIPPAGE_EXTRA_BPS = 100;

const AUTO_SLIPPAGE_STORAGE_KEY = 'w:swap-auto-slippage:v1';

type AutoSlippageStorage = Pick<Storage, 'getItem' | 'setItem'>;

function resolveStorage(storage?: AutoSlippageStorage): AutoSlippageStorage | undefined {
  return storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
}

function parseTaxRateTextBps(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const numeric = Number(value.replace('%', ''));
  if (!Number.isFinite(numeric)) return undefined;
  return Math.max(0, Math.round(numeric * 100));
}

export function getStoredAutoSlippageEnabled(storage?: Pick<Storage, 'getItem'>): boolean {
  const targetStorage = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  return targetStorage?.getItem(AUTO_SLIPPAGE_STORAGE_KEY) === '1';
}

export function storeAutoSlippageEnabled(enabled: boolean, storage?: AutoSlippageStorage): void {
  resolveStorage(storage)?.setItem(AUTO_SLIPPAGE_STORAGE_KEY, enabled ? '1' : '0');
}

export function resolveAutoSlippageBps(input: {
  fallbackBps: number;
  handlerTaxDetails?: HandlerTaxResult | null;
  internalTaxRateText?: string;
}): number {
  const handlerTaxBps =
    input.handlerTaxDetails?.status === 'success' && input.handlerTaxDetails.buyTaxBps !== null
      ? input.handlerTaxDetails.buyTaxBps
      : undefined;
  const internalTaxBps = handlerTaxBps === undefined ? parseTaxRateTextBps(input.internalTaxRateText) : undefined;
  const taxBps = handlerTaxBps ?? internalTaxBps;
  return taxBps === undefined ? input.fallbackBps : clampSlippageBps(taxBps + AUTO_SLIPPAGE_EXTRA_BPS);
}
```

**Step 4: 运行通过测试**

Run:

```bash
pnpm vitest run tests/unit/auto-slippage.test.ts --reporter verbose
```

Expected: PASS。

---

## Task 2: 改造设置弹窗滑点选项

**Files:**
- Modify: `src/components/SwapSettingsDialog.tsx`
- Test: `tests/unit/swap-settings-dialog.test.tsx`

**Step 1: 写失败测试**

新增/更新断言：

- 默认预设为 `0.5% / 1% / 5%`。
- 传入 `onAutoSlippageChange` 时显示 `自动`。
- 未传 `onAutoSlippageChange` 时不显示 `自动`。
- 点击 `自动` 只触发自动开关，不触发 `onSlippage`。
- 点击手动预设时会关闭自动模式并更新手动滑点。

示例断言：

```ts
it('shows auto slippage only when host opts in', () => {
  const onAutoSlippageChange = vi.fn();
  render(
    <SwapSettingsDialog
      {...defaultSettingsProps}
      autoSlippageEnabled={false}
      onAutoSlippageChange={onAutoSlippageChange}
    />,
  );

  expect(screen.getByRole('button', { name: '自动' })).toBeTruthy();
  expect(screen.getByRole('button', { name: '0.5%' })).toBeTruthy();
  expect(screen.getByRole('button', { name: '1%' })).toBeTruthy();
  expect(screen.getByRole('button', { name: '5%' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: '0.3%' })).toBeNull();
  expect(screen.queryByRole('button', { name: '2%' })).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: '自动' }));
  expect(onAutoSlippageChange).toHaveBeenCalledWith(true);
});

it('hides auto slippage when host page does not opt in', () => {
  render(<SwapSettingsDialog {...defaultSettingsProps} />);
  expect(screen.queryByRole('button', { name: '自动' })).toBeNull();
  expect(screen.getByRole('button', { name: '0.5%' })).toBeTruthy();
});
```

**Step 2: 运行失败测试**

Run:

```bash
pnpm vitest run tests/unit/swap-settings-dialog.test.tsx --reporter verbose
```

Expected: FAIL。

**Step 3: 修改组件**

实现要点：

- `presetSlippageBps` 改为：

```ts
const presetSlippageBps = [50, 100, 500];
```

- `SwapSettingsDialogProps` 新增可选：

```ts
autoSlippageEnabled?: boolean;
onAutoSlippageChange?: (enabled: boolean) => void;
```

- active 状态：

```ts
const autoSlippageChecked = Boolean(props.autoSlippageEnabled && props.onAutoSlippageChange);
const activePreset = !autoSlippageChecked && isPreset && !customEditing ? props.slippageBps : null;
const customActive = !autoSlippageChecked && (customEditing || !isPreset);
```

- `useEffect` 中自动模式时清空自定义框，避免显示自动计算值像“自定义值”：

```ts
if (autoSlippageChecked) {
  setCustomValue('');
  return;
}
```

- 在滑点 group 里先渲染：

```tsx
{props.onAutoSlippageChange ? (
  <button
    class={`slippage-option${autoSlippageChecked ? ' active' : ''}`}
    type="button"
    onClick={() => props.onAutoSlippageChange?.(true)}
  >
    {t('Auto')}
  </button>
) : null}
```

- 手动预设点击时：

```ts
props.onAutoSlippageChange?.(false);
props.onSlippage(bps);
```

- 自定义输入 focus/input 时也先关闭自动：

```ts
props.onAutoSlippageChange?.(false);
```

**Step 4: 运行通过测试**

Run:

```bash
pnpm vitest run tests/unit/swap-settings-dialog.test.tsx --reporter verbose
```

Expected: PASS。

---

## Task 3: 在 SwapPage 接入自动滑点状态和 effective slippage

**Files:**
- Modify: `src/features/swap/page/SwapPage.tsx`
- Test: `tests/unit/swap-page.test.tsx`

**Step 1: 写失败测试**

新增覆盖：

- 点击设置弹窗 `自动` 后，输入金额时 preview request 使用测税结果 + 1%。
- 自动模式下手动滑点缓存不被自动值覆盖。
- 点击手动预设会关闭自动模式。
- 自动模式下交易详情显示 `（自动）`。

建议测试场景：

```ts
it('uses tax plus 1% as effective slippage when auto slippage is enabled', async () => {
  saveCustomToken(taxedToken);
  storeTokenSelection(56, bnb, taxedToken, localStorage);
  const fetcher = createFetchMock([bnb, taxedToken]);
  vi.stubGlobal('fetch', fetcher);
  render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
  await flushEffects();

  fireEvent.click(screen.getByRole('button', { name: '设置' }));
  fireEvent.click(await screen.findByRole('button', { name: '自动' }));
  fireEvent.click(screen.getByRole('button', { name: '关闭设置' }));

  fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
  await advanceTimersAndFlush(250);
  await advanceTimersAndFlush(350);
  await flushDynamicImports();

  // 测税 mock 当前方向 5%，自动滑点应变为 6%。
  await waitFor(() => expect(screen.getByText('6%（自动）')).toBeTruthy());
  expect(previewCalls().at(-1)?.[1].slippageBps).toBe(600);
  expect(window.localStorage.getItem('w:slippage-bps:v1')).not.toBe('600');
});
```

具体期望值按当前 `createFetchMock` / `handlerTaxMock` 的默认税率修正。

**Step 2: 运行失败测试**

Run:

```bash
pnpm vitest run tests/unit/swap-page.test.tsx --reporter verbose
```

Expected: FAIL。

**Step 3: 修改 SwapPage 状态**

导入：

```ts
import {
  getStoredAutoSlippageEnabled,
  resolveAutoSlippageBps,
  storeAutoSlippageEnabled,
} from './auto-slippage';
```

替换原 `slippageBps` 状态：

```ts
const [manualSlippageBps, setManualSlippageBps] = useState(() => getStoredSlippageBps());
const [autoSlippageEnabled, setAutoSlippageEnabled] = useState(() => getStoredAutoSlippageEnabled());
```

新增派生值：

```ts
const autoSlippageBps = resolveAutoSlippageBps({
  fallbackBps: manualSlippageBps,
  handlerTaxDetails,
  internalTaxRateText: displayQuoteResult?.internalDetails?.taxRateText,
});
const effectiveSlippageBps = autoSlippageEnabled ? autoSlippageBps : manualSlippageBps;
```

注意：

- 不需要 `setAutoSlippageBps`。
- `resolveAutoSlippageBps()` 返回 primitive number，相同值不会造成 React/Preact 状态写入。
- 高频 quote 刷新不会写 storage。

**Step 4: 替换业务路径使用 effective slippage**

所有用于报价、final quote、submit、selection orchestrator、swap-refresh、quote key、QuoteDetails 展示的 `slippageBps` 改为 `effectiveSlippageBps`。

重点位置：

- `pollingQuoteContext`
- `useSelectionOrchestratorEffect`
- `useEffect` 中 `buildPreviewRequest`
- `useSwapSubmit`
- `useSwapRefreshEffect`
- `QuoteDetails` props

保留手动值的位置：

- `SwapSettingsDialog` 的手动缓存更新入口。
- `storeSlippageBps()` 只写手动值。

**Step 5: 增加更新函数**

```ts
function updateManualSlippageBps(bps: number): void {
  const nextBps = clampSlippageBps(bps);
  clearQuoteBlockingMessage();
  setAutoSlippageEnabled(false);
  storeAutoSlippageEnabled(false);
  setManualSlippageBps(nextBps);
  storeSlippageBps(nextBps);
}

function updateAutoSlippageEnabled(enabled: boolean): void {
  clearQuoteBlockingMessage();
  setAutoSlippageEnabled(enabled);
  storeAutoSlippageEnabled(enabled);
}
```

传给设置弹窗：

```tsx
<SwapSettingsDialog
  slippageBps={effectiveSlippageBps}
  autoSlippageEnabled={autoSlippageEnabled}
  onAutoSlippageChange={updateAutoSlippageEnabled}
  onSlippage={updateManualSlippageBps}
  ...
/>
```

**Step 6: 运行通过测试**

Run:

```bash
pnpm vitest run tests/unit/swap-page.test.tsx --reporter verbose
```

Expected: PASS。

---

## Task 4: QuoteDetails 显示“自动”标识

**Files:**
- Modify: `src/components/QuoteDetails.tsx`
- Test: `tests/unit/quote-details.test.tsx`

**Step 1: 写失败测试**

新增：

```ts
it('marks slippage as automatic when auto mode is enabled', () => {
  const { container } = render(<QuoteDetails slippageBps={300} slippageAuto />);
  expect(container.textContent).toContain('3%（自动）');
});
```

**Step 2: 修改组件**

`QuoteDetailsProps` 增加：

```ts
slippageAuto?: boolean;
```

滑点展示：

```tsx
{formatPercentFromBps(props.slippageBps)}
{props.slippageAuto ? <span class="detail-auto-mode">{t('Auto suffix')}</span> : null}
```

如果不想新增样式，可直接拼接：

```tsx
{props.slippageAuto ? t('{{value}} (Auto)', { value: formatPercentFromBps(props.slippageBps) }) : formatPercentFromBps(props.slippageBps)}
```

推荐组件化显示，避免未来样式调整困难。

**Step 3: 增加样式**

Modify: `src/styles/index.css`

```css
.detail-auto-mode {
  color: var(--muted);
  font-size: 11px;
  font-weight: 650;
}
```

**Step 4: 运行测试**

Run:

```bash
pnpm vitest run tests/unit/quote-details.test.tsx --reporter verbose
```

Expected: PASS。

---

## Task 5: 补充 i18n

**Files:**
- Modify: `src/shared/i18n/locales/zh-CN.ts`
- Modify: `src/shared/i18n/locales/zh-TW.ts`
- Test: i18n key check

**新增 key 建议：**

```ts
"Auto": "自动",
"Auto suffix": "（自动）",
```

繁体：

```ts
"Auto": "自動",
"Auto suffix": "（自動）",
```

Run:

```bash
pnpm run check:i18n
```

Expected: PASS。

---

## Task 6: 更新文档

**Files:**
- Modify: `docs/frontend-reuse-guide.md`
- Modify: `docs/project-status.md`
- Modify: `docs/performance-budget.md`（如涉及首屏/RPC 行为说明）
- Modify: `docs/plans/README.md`（执行完成后归档时更新）

**需要写清楚：**

- `SwapSettingsDialog` 可选支持自动滑点；只有传入 `onAutoSlippageChange` 的页面显示自动。
- Swap 的自动滑点只保存开关，不保存自动计算值。
- Liquidity 继续使用手动滑点，不显示自动。
- 自动滑点来源为当前方向测税 `buyTaxBps + 1%`，内盘使用 `internalDetails.taxRateText + 1%`。
- 自动滑点无法获取税率时使用手动滑点兜底。

---

## Task 7: 全量验证

**Run:**

```bash
pnpm vitest run tests/unit/auto-slippage.test.ts tests/unit/swap-settings-dialog.test.tsx tests/unit/quote-details.test.tsx tests/unit/swap-page.test.tsx --reporter verbose
pnpm run check:i18n
pnpm exec tsc --noEmit --noUnusedLocals --noUnusedParameters
pnpm run check
pnpm run check:prod-logs
git diff --check
```

**Expected:**

- 定向测试通过。
- i18n key check 通过。
- TypeScript strict check 通过。
- 全量 `pnpm run check` 通过。
- 生产日志检查通过。
- `git diff --check` 无错误；允许项目既有 CRLF warning。

---

## Task 8: 浏览器调试验收

**前提：**

- 如果用户已打开带钱包环境的项目页面，必须连接既有 Chrome 标签页，不新开标签页。
- 当前用户常用调试地址可能为 `http://192.168.31.200:3000/`。

**验收清单：**

1. 打开 Swap 设置弹窗。
2. 确认滑点选项为 `自动 / 0.5% / 1% / 5% / 自定义`。
3. 切换到 Liquidity 设置弹窗，确认没有 `自动`，只有 `0.5% / 1% / 5% / 自定义`。
4. Swap 开启 `自动`。
5. 输入普通 RouteFi 金额。
6. 等测税完成后确认交易详情滑点显示 `税率 + 1%` 且带 `（自动）`。
7. 确认刷新/轮询期间没有高频写入 `w:slippage-bps:v1`。
8. 点击 `0.5% / 1% / 5% / 自定义` 任一手动项，确认自动模式关闭。

---

## Commit

完成实现和验证后提交：

```bash
git add src tests docs
git commit -m "feat: add auto slippage from tax"
```

---

## 风险与后续可选增强

- 第一版自动滑点依赖已有测税结果；如果没有 quote 就没有测税，自动模式会临时使用手动滑点兜底。
- 如果后续希望“自动模式在 quote 失败时仍主动探测税率”，需要额外设计 bootstrap quote 或独立测税入口，避免引入额外 RPC 或循环重试。
- 如果后续用户希望更保守，可增加设置项使用 `max(buy/sell/transfer) + 1%`，但第一版不建议默认这样做。
