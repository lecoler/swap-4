# W Simple V3 Liquidity Add Implementation Plan

> **Current Boundary (2026-06-26):** 本计划只对当前 V3 添加流动性流程有效；历史文本中提到的 V4/Bin 兼容已不再适用，V4 / Pancake Infinity 流动性管理已废弃并从代码移除。

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 将 V3 添加流动性改成“小白可用”的简洁流程：强默认、少选择、桌面两栏、普通模式隐藏复杂设置。

**Architecture:** 保留现有 V3 交易构造、价格到 Tick 换算、价格可靠时的总金额自动拆分和设置弹层；只重组添加流动性的状态、组件和布局。新增轻量 V3 普通模式组件，把“系统推荐 / 全区间 / 手动设置”作为主入口，手动价格和协议 Tick 默认收进高级区。

**Tech Stack:** Preact、TypeScript、Viem、Vitest、Testing Library、现有 `LiquidityPage`、`AddLiquidityPanel`、`AmountBox`、`calculateV3AutoAmounts`、`getFullRangeTicks`、`priceToUsableTick`。

---

## Product Scope

### 保留

- V3 添加流动性现有链上能力：授权、mint、初始化新池、gas 档位、滑点设置、交易历史和全局交易提示。
- 价格可靠时，总投入金额自动拆分 tokenA/tokenB；无可靠价格时隐藏总投入金额模块。
- 两个 token 数量仍可被高级用户单独编辑。
- 全区间和手动价格区间。
- Tick 输入，但只在高级区域展示。
- 移动端单列流程。

### 不做

- 不做 K 线图。
- 不做 APR。
- 不做费率档位池状态、热度、流动性占比。
- 不引入新依赖或重型图表库。
- 不重写 V3 adapter 或交易 calldata。

### 默认策略

- V3 已有池且能读取当前 tick：默认 `50%`，并提供 `10% / 20% / 50% / 全区间 / 自定义(0,100]百分比输入 / 手动设置` 入口；固定和自定义百分比都按当前价上下对应百分比生成区间。
- 无法读取当前 tick：默认退回 `全区间`。
- V3 新池：顶部只展示“该 V3 池还未创建。”短提示；初始价格输入内嵌在简化区间组件中，布局为 `初始价格` 子标题与 `1 base = 输入值 quote` 两行，子标题右侧支持无边框汇率分母图标切换显示方向，“使用市价”按钮与子标题两端对齐；市场价不可用时用户可直接手动输入，未输入初始价格时全部价格范围入口不可点。
- 普通模式金额区先展示 `输入金额` 子标题；价格可靠时显示 `总投入金额`，输入框内固定 `$` 前缀，空值时前缀跟随输入提示色；价格不可靠时不展示总投入金额模块。
- 普通模式保留 tokenA / tokenB 金额输入；用户直接输入任一边时，系统按当前价格和价格区间自动计算另一边。

## Task 1: Add Pure V3 Simple Flow Model

**Files:**

- Create: `src/liquidity/v3-simple-add-flow.ts`
- Test: `src/tests/v3-simple-add-flow.test.ts`

**Step 1: Write the failing test**

Create `src/tests/v3-simple-add-flow.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import {
  V3_RECOMMENDED_RANGE_PERCENT,
  getDefaultV3RangeMode,
  shouldUseCompactV3AddFlow,
} from '../liquidity/v3-simple-add-flow';

describe('v3-simple-add-flow', () => {
  it('uses a conservative recommended range for simple V3 adds', () => {
    expect(V3_RECOMMENDED_RANGE_PERCENT).toBe(50);
  });

  it('defaults to recommended only when a current pool price is available', () => {
    expect(getDefaultV3RangeMode({ canBuildV3Action: true, hasCurrentPrice: true })).toBe('recommended');
    expect(getDefaultV3RangeMode({ canBuildV3Action: true, hasCurrentPrice: false })).toBe('full');
  });

  it('enables the compact flow only for V3 add liquidity', () => {
    expect(shouldUseCompactV3AddFlow({ canBuildV3Action: true })).toBe(true);
    expect(shouldUseCompactV3AddFlow({ canBuildV3Action: false })).toBe(false);
  });
});
```

**Step 2: Run test to verify it fails**

Run:

```bash
pnpm run test:unit -- v3-simple-add-flow --reporter verbose
```

Expected: FAIL because `src/liquidity/v3-simple-add-flow.ts` does not exist.

**Step 3: Implement the pure helper**

Create `src/liquidity/v3-simple-add-flow.ts`:

```ts
export type V3RangeMode = 'recommended' | 'full' | 'manual';

export const V3_RECOMMENDED_RANGE_PERCENT = 50;

export function shouldUseCompactV3AddFlow(options: { canBuildV3Action: boolean }): boolean {
  return options.canBuildV3Action;
}

export function getDefaultV3RangeMode(options: {
  canBuildV3Action: boolean;
  hasCurrentPrice: boolean;
}): V3RangeMode {
  if (!options.canBuildV3Action) return 'full';
  return options.hasCurrentPrice ? 'recommended' : 'full';
}
```

**Step 4: Run test to verify it passes**

Run:

```bash
pnpm run test:unit -- v3-simple-add-flow --reporter verbose
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/liquidity/v3-simple-add-flow.ts src/tests/v3-simple-add-flow.test.ts
git commit -m "feat: add simple v3 liquidity flow model"
```

## Task 2: Add Simple V3 Range Selector Component

**Files:**

- Create: `src/liquidity/components/V3SimpleRangeSelector.tsx`
- Test: `src/tests/v3-simple-range-selector.test.tsx`

**Step 1: Write the failing tests**

Create `src/tests/v3-simple-range-selector.test.tsx`:

```tsx
import { fireEvent, render, screen } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import { V3SimpleRangeSelector } from '../liquidity/components/V3SimpleRangeSelector';

function defaultProps() {
  return {
    mode: 'recommended' as const,
    recommendedRangePercent: 50,
    currentPriceText: '1,000',
    rangeLabel: '价格区间',
    priceLowerInput: '500',
    priceUpperInput: '1500',
    tickLowerInput: '-100',
    tickUpperInput: '100',
    onMode: vi.fn(),
    onPriceLowerInput: vi.fn(),
    onPriceUpperInput: vi.fn(),
    onTickLowerInput: vi.fn(),
    onTickUpperInput: vi.fn(),
  };
}

describe('V3SimpleRangeSelector', () => {
  it('shows simple range choices and hides advanced inputs by default', () => {
    render(<V3SimpleRangeSelector {...defaultProps()} />);

    expect(screen.getByRole('button', { name: '系统推荐' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '全区间' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '手动设置' })).toBeTruthy();
    expect(screen.getByText('当前价格')).toBeTruthy();
    expect(screen.getByText('1,000')).toBeTruthy();
    expect(screen.queryByLabelText('最低价格')).toBeNull();
    expect(screen.queryByText('协议价格刻度')).toBeNull();
  });

  it('calls back when the user changes range mode', () => {
    const props = defaultProps();
    render(<V3SimpleRangeSelector {...props} />);

    fireEvent.click(screen.getByRole('button', { name: '全区间' }));
    expect(props.onMode).toHaveBeenCalledWith('full');
  });

  it('shows manual price and tick controls only in manual mode', () => {
    const props = { ...defaultProps(), mode: 'manual' as const };
    render(<V3SimpleRangeSelector {...props} />);

    fireEvent.input(screen.getByLabelText('最低价格'), { target: { value: '800' } });
    fireEvent.input(screen.getByLabelText('最高价格'), { target: { value: '1200' } });

    expect(props.onPriceLowerInput).toHaveBeenCalledWith('800');
    expect(props.onPriceUpperInput).toHaveBeenCalledWith('1200');
    expect(screen.getByText('协议价格刻度')).toBeTruthy();
  });
});
```

**Step 2: Run test to verify it fails**

Run:

```bash
pnpm run test:unit -- v3-simple-range-selector --reporter verbose
```

Expected: FAIL because the component does not exist.

**Step 3: Implement the component**

Create `src/liquidity/components/V3SimpleRangeSelector.tsx`:

```tsx
import { t } from '../../i18n';
import type { V3RangeMode } from '../v3-simple-add-flow';

interface V3SimpleRangeSelectorProps {
  mode: V3RangeMode;
  recommendedRangePercent: number;
  currentPriceText: string;
  rangeLabel: string;
  priceLowerInput?: string;
  priceUpperInput?: string;
  tickLowerInput?: string;
  tickUpperInput?: string;
  recommendedDisabled?: boolean;
  onMode: (mode: V3RangeMode) => void;
  onPriceLowerInput: (value: string) => void;
  onPriceUpperInput: (value: string) => void;
  onTickLowerInput: (value: string) => void;
  onTickUpperInput: (value: string) => void;
}

export function V3SimpleRangeSelector(props: V3SimpleRangeSelectorProps) {
  return (
    <section class="v3-simple-range">
      <div class="v3-simple-section-heading">
        <strong>{t('liquidity.simpleRangeTitle')}</strong>
        <span>{props.rangeLabel}</span>
      </div>
      <div class="v3-simple-current-price">
        <span>{t('liquidity.currentPrice')}</span>
        <strong>{props.currentPriceText}</strong>
      </div>
      <div class="v3-simple-range-modes" role="group" aria-label={t('liquidity.simpleRangeTitle')}>
        <button type="button" class={props.mode === 'recommended' ? 'active' : ''} disabled={props.recommendedDisabled} onClick={() => props.onMode('recommended')}>
          {t('liquidity.rangeRecommended')}
        </button>
        <button type="button" class={props.mode === 'full' ? 'active' : ''} onClick={() => props.onMode('full')}>
          {t('liquidity.fullRange')}
        </button>
        <button type="button" class={props.mode === 'manual' ? 'active' : ''} onClick={() => props.onMode('manual')}>
          {t('liquidity.rangeManual')}
        </button>
      </div>
      <p class="v3-simple-range-hint">
        {props.mode === 'recommended'
          ? t('liquidity.rangeRecommendedHint', { percent: props.recommendedRangePercent })
          : props.mode === 'full'
            ? t('liquidity.rangeFullHint')
            : t('liquidity.rangeManualHint')}
      </p>

      {props.mode === 'manual' ? (
        <>
          <div class="liquidity-price-card-grid">
            <label class="liquidity-price-card">
              <span>{t('liquidity.priceLower')}</span>
              <input value={props.priceLowerInput} inputMode="decimal" aria-label={t('liquidity.priceLower')} onInput={(event) => props.onPriceLowerInput(event.currentTarget.value)} />
            </label>
            <label class="liquidity-price-card">
              <span>{t('liquidity.priceUpper')}</span>
              <input value={props.priceUpperInput} inputMode="decimal" aria-label={t('liquidity.priceUpper')} onInput={(event) => props.onPriceUpperInput(event.currentTarget.value)} />
            </label>
          </div>
          <details class="liquidity-advanced-range">
            <summary>{t('liquidity.protocolPriceTicks')}</summary>
            <p>{t('liquidity.protocolPriceTicksHint')}</p>
            <div class="liquidity-action-grid">
              <label>
                <span>{t('liquidity.protocolTickLower')}</span>
                <input value={props.tickLowerInput} inputMode="numeric" onInput={(event) => props.onTickLowerInput(event.currentTarget.value)} />
              </label>
              <label>
                <span>{t('liquidity.protocolTickUpper')}</span>
                <input value={props.tickUpperInput} inputMode="numeric" onInput={(event) => props.onTickUpperInput(event.currentTarget.value)} />
              </label>
            </div>
          </details>
        </>
      ) : null}
    </section>
  );
}
```

**Step 4: Run test to verify it passes**

Run:

```bash
pnpm run test:unit -- v3-simple-range-selector --reporter verbose
```

Expected: PASS after i18n keys are added in Task 5; before Task 5, expected failure may be missing text keys.

**Step 5: Commit**

After Task 5 adds text keys:

```bash
git add src/liquidity/components/V3SimpleRangeSelector.tsx src/tests/v3-simple-range-selector.test.tsx
git commit -m "feat: add simple v3 range selector"
```

## Task 3: Simplify AddLiquidityPanel V3 Add UI

**Files:**

- Modify: `src/liquidity/components/AddLiquidityPanel.tsx`
- Test: `src/tests/add-liquidity-panel.test.tsx`

**Step 1: Write failing tests**

Add tests to `src/tests/add-liquidity-panel.test.tsx`:

```tsx
it('renders V3 simple mode with total budget as the primary input', () => {
  const props = {
    ...defaultProps(),
    tokenA: bnb,
    tokenB: usdt,
    dexType: 'pancake-v3' as const,
    canBuildClRangeAction: true,
    canBuildV3Action: true,
    v3RangeMode: 'recommended' as const,
    v3RecommendedRangePercent: 50,
    v3RangeCurrentPrice: 100,
    priceRangeLabel: '价格区间',
    amountA: '0.1',
    amountB: '60',
    autoBudgetInput: '120',
    canUseAutoBudget: true,
    onAutoBudgetInput: vi.fn(),
    onV3RangeMode: vi.fn(),
  };

  render(<AddLiquidityPanel {...props} />);

  expect(screen.getByText('设置价格范围')).toBeTruthy();
  fireEvent.input(screen.getByLabelText('总投入金额'), { target: { value: '200' } });
  expect(props.onAutoBudgetInput).toHaveBeenCalledWith('200');
  expect(screen.getByText(/预计使用/)).toBeTruthy();
  expect(screen.queryByText('协议价格刻度')).toBeNull();
});

it('reveals manual V3 price controls only when manual range is selected', () => {
  const props = {
    ...defaultProps(),
    tokenA: bnb,
    tokenB: usdt,
    dexType: 'pancake-v3' as const,
    canBuildClRangeAction: true,
    canBuildV3Action: true,
    v3RangeMode: 'manual' as const,
    v3RecommendedRangePercent: 50,
    v3RangeCurrentPrice: 100,
    priceLowerInput: '80',
    priceUpperInput: '120',
    tickLowerInput: '-120',
    tickUpperInput: '120',
  };

  render(<AddLiquidityPanel {...props} />);

  expect(screen.getByLabelText('最低价格')).toBeTruthy();
  expect(screen.getByLabelText('最高价格')).toBeTruthy();
  expect(screen.getByText('协议价格刻度')).toBeTruthy();
});
```

**Step 2: Run tests to verify failure**

Run:

```bash
pnpm run test:unit -- add-liquidity-panel --reporter verbose
```

Expected: FAIL because `AddLiquidityPanel` does not accept `v3RangeMode`, `v3RecommendedRangePercent`, or `onV3RangeMode`.

**Step 3: Extend props**

In `src/liquidity/components/AddLiquidityPanel.tsx`:

- Import `V3SimpleRangeSelector`.
- Import `type V3RangeMode`.
- Add props:

```ts
v3RangeMode?: V3RangeMode;
v3RecommendedRangePercent?: number;
v3RecommendedDisabled?: boolean;
onV3RangeMode?: (mode: V3RangeMode) => void;
```

**Step 4: Replace V3 range editor in V3 path only**

For `props.canBuildV3Action`, replace the old `liquidity-range-editor` block with a compact V3 layout:

```tsx
<div class="liquidity-simple-add-layout">
  <div class="liquidity-simple-range-column">
    <V3SimpleRangeSelector
      mode={props.v3RangeMode ?? 'full'}
      recommendedRangePercent={props.v3RecommendedRangePercent ?? 50}
      recommendedDisabled={props.v3RecommendedDisabled}
      currentPriceText={formatRangePrice(props.v3RangeCurrentPrice)}
      rangeLabel={props.priceRangeLabel ?? t('liquidity.v3PriceRange')}
      priceLowerInput={props.priceLowerInput}
      priceUpperInput={props.priceUpperInput}
      tickLowerInput={props.tickLowerInput}
      tickUpperInput={props.tickUpperInput}
      onMode={(mode) => props.onV3RangeMode?.(mode)}
      onPriceLowerInput={props.onPriceLowerInput}
      onPriceUpperInput={props.onPriceUpperInput}
      onTickLowerInput={props.onTickLowerInput}
      onTickUpperInput={props.onTickUpperInput}
    />
  </div>
  <div class="liquidity-simple-deposit-column">
    <label class="liquidity-auto-budget-field liquidity-total-budget-field">
      <span>{t('liquidity.totalBudgetUsd')}</span>
      <input
        value={props.autoBudgetInput}
        inputMode="decimal"
        disabled={!props.canUseAutoBudget || !props.onAutoBudgetInput}
        placeholder="0"
        aria-label={t('liquidity.totalBudgetUsd')}
        onInput={(event) => props.onAutoBudgetInput?.(event.currentTarget.value)}
      />
      {props.autoBudgetDisabledReason ? <em>{props.autoBudgetDisabledReason}</em> : null}
    </label>
    <div class="liquidity-split-summary">
      <span>{t('liquidity.estimatedTokenSplit')}</span>
      <strong>{formatSplitSummary(props)}</strong>
    </div>
    <details class="liquidity-advanced-deposit">
      <summary>{t('liquidity.advancedTokenAmounts')}</summary>
      <div class="liquidity-amount-stack">
        {/* keep existing AmountBox pair here */}
      </div>
    </details>
  </div>
</div>
```

Add a local formatter:

```ts
function formatSplitSummary(props: Pick<AddLiquidityPanelProps, 'amountA' | 'amountB' | 'tokenA' | 'tokenB'>): string {
  const tokenAText = props.tokenA ? `${props.amountA || '0'} ${props.tokenA.symbol}` : '--';
  const tokenBText = props.tokenB ? `${props.amountB || '0'} ${props.tokenB.symbol}` : '--';
  return `${tokenAText} + ${tokenBText}`;
}
```

For V2, V4 CL, and Bin paths, keep the current UI unchanged.

**Step 5: Run tests**

Run:

```bash
pnpm run test:unit -- add-liquidity-panel v3-simple-range-selector --reporter verbose
```

Expected: PASS after Task 5 i18n keys are available.

**Step 6: Commit**

```bash
git add src/liquidity/components/AddLiquidityPanel.tsx src/tests/add-liquidity-panel.test.tsx
git commit -m "feat: simplify v3 add liquidity panel"
```

## Task 4: Wire Range Modes and Strong Defaults in LiquidityPage

**Files:**

- Modify: `src/pages/liquidity/LiquidityPage.tsx`
- Test: `src/tests/liquidity-page.test.tsx`

**Step 1: Write failing tests**

Add tests to `src/tests/liquidity-page.test.tsx`:

```tsx
it('defaults V3 add liquidity to system recommended range when current price exists', async () => {
  registerLiquidityAdapter('pancake-v3', async () => ({
    dexType: 'pancake-v3',
    getPool: vi.fn(async () => ({
      status: 'exists' as const,
      poolAddress: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' as const,
      token0: '0x0000000000000000000000000000000000000000' as const,
      token1: '0x55d398326f99059ff775485246999027b3197955' as const,
      currentTick: 0,
    })),
    getUserPosition: vi.fn(),
    buildAddLiquidityTx: vi.fn(),
    buildRemoveLiquidityTx: vi.fn(),
  }));

  render(<LiquidityPage chainId={56} />);
  fireEvent.click(screen.getByRole('button', { name: 'DEX 类型' }));
  fireEvent.click(await screen.findByRole('option', { name: 'PancakeSwap V3' }));
  await selectBnbUsdtPair();
  openAddLiquidityTab();

  expect(await screen.findByRole('button', { name: '系统推荐' })).toHaveClass('active');
});

it('lets V3 users switch to full range without seeing tick controls', async () => {
  render(<LiquidityPage chainId={56} />);
  fireEvent.click(screen.getByRole('button', { name: 'DEX 类型' }));
  fireEvent.click(await screen.findByRole('option', { name: 'PancakeSwap V3' }));
  await selectBnbUsdtPair();
  openAddLiquidityTab();

  fireEvent.click(await screen.findByRole('button', { name: '全区间' }));
  expect(screen.queryByText('协议价格刻度')).toBeNull();
});

it('auto-fills new V3 pool initial price from market price when available', async () => {
  vi.mocked(fetch).mockImplementation(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/v1/tokens')) return new Response(JSON.stringify({ tokens: [] }), { status: 200 });
    if (url.includes('/simple/networks/bsc/token_price/')) {
      return new Response(JSON.stringify({
        data: { attributes: { token_prices: {
          '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c': '600',
          '0x55d398326f99059ff775485246999027b3197955': '1',
        } } },
      }), { status: 200 });
    }
    return new Response('{}', { status: 200 });
  });
  registerLiquidityAdapter('pancake-v3', async () => ({
    dexType: 'pancake-v3',
    getPool: vi.fn(async () => ({ status: 'missing' as const })),
    getUserPosition: vi.fn(),
    buildAddLiquidityTx: vi.fn(),
    buildRemoveLiquidityTx: vi.fn(),
  }));

  render(<LiquidityPage chainId={56} />);
  fireEvent.click(screen.getByRole('button', { name: 'DEX 类型' }));
  fireEvent.click(await screen.findByRole('option', { name: 'PancakeSwap V3' }));
  await selectBnbUsdtPair();
  openAddLiquidityTab();

  await waitFor(() => expect((screen.getByLabelText(/起始兑换比例/) as HTMLInputElement).value).toBe('0.0016666667'));
});
```

**Step 2: Run tests to verify failure**

Run:

```bash
pnpm run test:unit -- liquidity-page --reporter verbose
```

Expected: FAIL because range mode state and auto initial price defaults do not exist.

**Step 3: Add V3 range mode state**

In `src/pages/liquidity/LiquidityPage.tsx`:

- Import:

```ts
import {
  V3_RECOMMENDED_RANGE_PERCENT,
  getDefaultV3RangeMode,
  type V3RangeMode,
} from '../../liquidity/v3-simple-add-flow';
```

- Add state near other add-liquidity states:

```ts
const [v3RangeMode, setV3RangeMode] = useState<V3RangeMode>('full');
```

- Reset it when chain, dex, fee, or pair changes:

```ts
setV3RangeMode('full');
```

inside the existing reset effect.

**Step 4: Add a range mode application function**

Place this function before the return and before any new effect that uses it:

```ts
const applyV3RangeMode = (mode: V3RangeMode) => {
  setV3RangeMode(mode);
  if (mode === 'manual') return;
  if (!selectedFeeTier?.tickSpacing) return;
  if (mode === 'full' || !v3RangeCurrentPrice) {
    const fullRange = getFullRangeTicks(selectedFeeTier.tickSpacing);
    setPriceLowerInput('');
    setPriceUpperInput('');
    setTickLowerInput(String(fullRange.tickLower));
    setTickUpperInput(String(fullRange.tickUpper));
    return;
  }
  const ratio = V3_RECOMMENDED_RANGE_PERCENT / 100;
  syncV3PriceTick('lower', formatRangePriceInput(v3RangeCurrentPrice * (1 - ratio)));
  syncV3PriceTick('upper', formatRangePriceInput(v3RangeCurrentPrice * (1 + ratio)));
};
```

Existing `applyV3PriceRangePreset` can be reduced to call `applyV3RangeMode` after V3 replacements pass; V4/Bin compatibility is no longer required.

**Step 5: Apply strong defaults after pool price is known**

Add an effect after `applyV3RangeMode`:

```ts
useEffect(() => {
  if (!canBuildV3Action) return;
  const defaultMode = getDefaultV3RangeMode({
    canBuildV3Action,
    hasCurrentPrice: Boolean(v3RangeCurrentPrice),
  });
  if (v3RangeMode === 'manual') return;
  applyV3RangeMode(defaultMode);
}, [canBuildV3Action, selectedFeeTier?.tickSpacing, v3RangeCurrentPrice]);
```

If this causes repeated state updates, guard with a `useRef` key:

```ts
const lastAppliedV3DefaultKey = useRef('');
const nextKey = `${chainId}:${dexType}:${feeTier}:${tokenA?.address ?? ''}:${tokenB?.address ?? ''}:${v3RangeCurrentPrice ?? 'none'}`;
```

Only apply when `nextKey !== lastAppliedV3DefaultKey.current`.

**Step 6: Auto-fill initial price for new V3 pools**

Add an effect:

```ts
useEffect(() => {
  if (!v3PoolNeedsInitialization) return;
  if (!marketInitialPriceInput || initialPriceInput.trim()) return;
  setInitialPriceInput(marketInitialPriceInput);
}, [initialPriceInput, marketInitialPriceInput, v3PoolNeedsInitialization]);
```

Do not overwrite a non-empty manual value.

**Step 7: Pass new props into AddLiquidityPanel**

Add props:

```tsx
v3RangeMode={v3RangeMode}
v3RecommendedRangePercent={V3_RECOMMENDED_RANGE_PERCENT}
v3RecommendedDisabled={!v3RangeCurrentPrice}
onV3RangeMode={applyV3RangeMode}
```

Keep `onV3PriceRangePreset={applyV3PriceRangePreset}` only if old tests still need it; otherwise migrate tests to range mode.

**Step 8: Run tests**

Run:

```bash
pnpm run test:unit -- liquidity-page add-liquidity-panel v3-simple-add-flow --reporter verbose
```

Expected: PASS.

**Step 9: Commit**

```bash
git add src/pages/liquidity/LiquidityPage.tsx src/tests/liquidity-page.test.tsx
git commit -m "feat: apply simple v3 liquidity defaults"
```

## Task 5: Add Beginner-Friendly Copy and i18n

**Files:**

- Modify: `src/i18n/locales/zh-CN.ts`
- Modify: `src/i18n/locales/zh-TW.ts`
- Modify: `src/i18n/locales/en-US.ts`
- Test: `src/tests/i18n.test.ts`

**Step 1: Write failing test**

If `src/tests/i18n.test.ts` already checks locale parity, add only explicit assertions for the new key family:

```ts
it('includes simple V3 liquidity add copy in all locales', () => {
  for (const locale of ['zh-CN', 'zh-TW', 'en-US'] as const) {
    expect(locales[locale].liquidity.simpleRangeTitle).toBeTruthy();
    expect(locales[locale].liquidity.totalBudgetUsd).toBeTruthy();
    expect(locales[locale].liquidity.estimatedTokenSplit).toBeTruthy();
  }
});
```

Adjust import style to match the existing test file.

**Step 2: Run test to verify failure**

Run:

```bash
pnpm run test:unit -- i18n --reporter verbose
```

Expected: FAIL because keys are missing.

**Step 3: Add zh-CN keys**

Add to `liquidity` in `src/i18n/locales/zh-CN.ts`:

```ts
simpleRangeTitle: '设置价格范围',
rangeRecommended: '系统推荐',
rangeManual: '手动设置',
rangeCustomPercent: '自定义',
rangeRecommendedHint: '系统会按当前价格上下 {{percent}}% 设置区间。',
rangeFullHint: '全区间更省心，但资金效率较低。',
rangeManualHint: '手动设置适合熟悉 V3 区间流动性的用户。',
totalBudgetUsd: '总投入金额',
estimatedTokenSplit: '预计使用',
advancedTokenAmounts: '高级：单独编辑代币数量',
initialRatioTitle: '起始兑换比例',
initialRatioHint: '这是一个新池子，需要设置初始兑换比例。',
marketPriceApplied: '已使用当前市场价',
```

**Step 4: Add zh-TW and en-US equivalents**

Use concise wording:

- zh-TW: `系統推薦`、`總投入金額`、`預計使用`
- en-US: `Recommended`、`Total deposit`、`Estimated use`

**Step 5: Run tests**

Run:

```bash
pnpm run test:unit -- i18n v3-simple-range-selector add-liquidity-panel --reporter verbose
```

Expected: PASS.

**Step 6: Commit**

```bash
git add src/i18n/locales/zh-CN.ts src/i18n/locales/zh-TW.ts src/i18n/locales/en-US.ts src/tests/i18n.test.ts
git commit -m "feat: add simple v3 liquidity copy"
```

## Task 6: Desktop Two-Column Layout Without Adding Visual Noise

**Files:**

- Modify: `src/pages/liquidity/LiquidityPage.tsx`
- Modify: `src/styles/index.css`
- Test: `src/tests/liquidity-page.test.tsx`

**Step 1: Write failing test for layout class**

Add to `src/tests/liquidity-page.test.tsx`:

```tsx
it('uses the wide simple add layout for V3 add liquidity only', async () => {
  render(<LiquidityPage chainId={56} />);
  fireEvent.click(screen.getByRole('button', { name: 'DEX 类型' }));
  fireEvent.click(await screen.findByRole('option', { name: 'PancakeSwap V3' }));
  await selectBnbUsdtPair();
  openAddLiquidityTab();

  expect(document.querySelector('.liquidity-panel.simple-v3-add')).toBeTruthy();
});
```

**Step 2: Run test to verify failure**

Run:

```bash
pnpm run test:unit -- liquidity-page --reporter verbose
```

Expected: FAIL because the class is not present.

**Step 3: Add conditional panel class**

In `src/pages/liquidity/LiquidityPage.tsx`, change:

```tsx
<div class="liquidity-panel">
```

to:

```tsx
<div class={`liquidity-panel${activeTab === 'add' && canBuildV3Action ? ' simple-v3-add' : ''}`}>
```

**Step 4: Add responsive CSS**

In `src/styles/index.css`, near the liquidity styles:

```css
.liquidity-panel.simple-v3-add {
  max-width: 980px;
  width: min(100%, 980px);
}

.liquidity-simple-add-layout {
  display: grid;
  gap: 16px;
}

.liquidity-simple-range-column,
.liquidity-simple-deposit-column {
  min-width: 0;
}

.liquidity-simple-deposit-column {
  align-content: start;
  display: grid;
  gap: 12px;
}

.liquidity-split-summary {
  background: var(--panel);
  border: 1px solid var(--line);
  border-radius: 14px;
  display: grid;
  gap: 6px;
  padding: 12px;
}

.liquidity-split-summary span {
  color: var(--muted);
  font-size: 12px;
}

.liquidity-split-summary strong {
  color: var(--text);
  font-size: 14px;
  overflow-wrap: anywhere;
}

.liquidity-advanced-deposit {
  background: var(--panel);
  border: 1px solid var(--line);
  border-radius: 14px;
  padding: 10px 12px;
}

@media (min-width: 900px) {
  .liquidity-simple-add-layout {
    align-items: start;
    grid-template-columns: minmax(0, 1fr) minmax(320px, 380px);
  }
}
```

Do not add charts, decorative images, or extra palette complexity.

**Step 5: Run tests**

Run:

```bash
pnpm run test:unit -- liquidity-page add-liquidity-panel --reporter verbose
```

Expected: PASS.

**Step 6: Visual check**

Run dev server if not already running:

```bash
pnpm run dev -- --host 127.0.0.1 --port 5173
```

Open `/liquidity` in browser and check:

- Desktop V3 add is two columns.
- Mobile remains single column.
- No text overlaps.
- Advanced token amount section is collapsed by default.
- Manual price and Tick controls are not visible unless `手动设置` is selected.

**Step 7: Commit**

```bash
git add src/pages/liquidity/LiquidityPage.tsx src/styles/index.css src/tests/liquidity-page.test.tsx
git commit -m "feat: add wide simple v3 liquidity layout"
```

## Task 7: Simplify New-Pool Initial Price UI

**Files:**

- Modify: `src/liquidity/components/AddLiquidityPanel.tsx`
- Modify: `src/pages/liquidity/LiquidityPage.tsx`
- Test: `src/tests/add-liquidity-panel.test.tsx`
- Test: `src/tests/liquidity-page.test.tsx`

**Step 1: Write failing AddLiquidityPanel test**

Add:

```tsx
it('explains missing V3 pool initialization as an initial ratio', () => {
  render(
    <AddLiquidityPanel
      {...defaultProps()}
      tokenA={bnb}
      tokenB={usdt}
      dexType="pancake-v3"
      canBuildClRangeAction
      canBuildV3Action
      initialPriceTokens={{ token0: usdt, token1: bnb }}
      initialPriceInput="0.0016666667"
      canUseMarketInitialPrice
    />,
  );

  expect(screen.getByText('这是一个新池子，需要设置初始兑换比例。')).toBeTruthy();
  expect(screen.getByLabelText(/起始兑换比例/)).toBeTruthy();
});
```

**Step 2: Run tests to verify failure**

Run:

```bash
pnpm run test:unit -- add-liquidity-panel liquidity-page --reporter verbose
```

Expected: FAIL because current text is `起始价格`.

**Step 3: Update UI copy and behavior**

In `AddLiquidityPanel`, when `initialPriceTokens` exists:

- Show `t('liquidity.initialRatioHint')`.
- Label input with `t('liquidity.initialRatioTitle')`.
- Keep `使用市价` button, but de-emphasize it if the value is already filled.
- Do not require users to understand `sqrtPriceX96` or protocol internals.

Use:

```tsx
<div class="liquidity-initial-price-field simple-initial-ratio">
  <p class="liquidity-action-hint">{t('liquidity.initialRatioHint')}</p>
  <label class="liquidity-percent-field">
    <span>
      {t('liquidity.initialRatioTitle')}（1 {props.initialPriceTokens.token0.symbol} = ? {props.initialPriceTokens.token1.symbol}）
    </span>
    <input value={props.initialPriceInput} inputMode="decimal" onInput={(event) => props.onInitialPriceInput(event.currentTarget.value)} />
  </label>
  <button ...>{props.initialPriceInput ? t('liquidity.marketPriceApplied') : t('liquidity.useMarketPrice')}</button>
</div>
```

**Step 4: Run tests**

Run:

```bash
pnpm run test:unit -- add-liquidity-panel liquidity-page --reporter verbose
```

Expected: PASS.

**Step 5: Commit**

```bash
git add src/liquidity/components/AddLiquidityPanel.tsx src/pages/liquidity/LiquidityPage.tsx src/tests/add-liquidity-panel.test.tsx src/tests/liquidity-page.test.tsx
git commit -m "feat: simplify v3 pool initialization"
```

## Task 8: Regression and Documentation

**Files:**

- Modify: `docs/frontend-reuse-guide.md`
- Modify: `docs/project-status.md`
- Modify: `docs/performance-budget.md`
- Test: `src/tests/*`

**Step 1: Run focused unit tests**

Run:

```bash
pnpm run test:unit -- v3-simple-add-flow v3-simple-range-selector add-liquidity-panel liquidity-page liquidity-ticks liquidity-v3-adapter i18n --reporter verbose
```

Expected: PASS.

**Step 2: Run full unit tests**

Run:

```bash
pnpm run test:unit
```

Expected: PASS.

**Step 3: Run build**

Run:

```bash
pnpm run build
```

Expected: PASS. Confirm there is no new dependency and no large chart chunk.

**Step 4: Update docs**

- `docs/frontend-reuse-guide.md`: mention `V3SimpleRangeSelector` and `v3-simple-add-flow`.
- `docs/project-status.md`: update liquidity page status to mention simplified V3 add flow.
- `docs/performance-budget.md`: update latest build table only if emitted chunk names or gzip sizes changed materially.

**Step 5: Commit**

```bash
git add docs/frontend-reuse-guide.md docs/project-status.md docs/performance-budget.md
git commit -m "docs: document simple v3 liquidity add flow"
```

## Acceptance Checklist

- V3 add page is easy to understand without reading Pancake-style professional controls.
- Desktop V3 add uses two columns: range choice on the left, amount and submit on the right.
- Mobile V3 add remains a single straightforward flow.
- Default V3 range is `系统推荐` when current price is available.
- If current price is unavailable, V3 defaults to `全区间`.
- `手动设置` is the only path that reveals minimum price, maximum price, and protocol Tick controls.
- Total deposit amount is the primary input in normal V3 mode.
- Token amount details remain available under advanced controls.
- New pool initial price is presented as “起始兑换比例”, not a protocol concept.
- No APR, no chart, no fee tier pool status, no additional dependencies.
- Existing V2, V4 CL, and V4 Bin flows still work.
- Full unit tests and build pass.

## Suggested Commit Sequence

1. `feat: add simple v3 liquidity flow model`
2. `feat: add simple v3 range selector`
3. `feat: simplify v3 add liquidity panel`
4. `feat: apply simple v3 liquidity defaults`
5. `feat: add simple v3 liquidity copy`
6. `feat: add wide simple v3 liquidity layout`
7. `feat: simplify v3 pool initialization`
8. `docs: document simple v3 liquidity add flow`

## Notes for Implementation

- Keep changes focused on add-liquidity UX; do not refactor manage-liquidity in the same pass.
- Do not remove existing V3 adapter tests; this is a UI and state-flow change, not a calldata rewrite.
- Prefer adding small components over making `LiquidityPage.tsx` larger.
- If tests become awkward because `AddLiquidityPanel` has too many props, extract V3-only UI into focused components rather than adding more page logic.
- Keep all new chunks small; no chart library, no remote font, no large image.
