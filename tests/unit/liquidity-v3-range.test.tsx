import { useLiquidityV3Range } from '../../src/ecosystems/evm/features/liquidity/page/use-liquidity-v3-range';
import { act, cleanup, render } from '@testing-library/preact';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveV3Range, type V3RangeInput } from '../../src/ecosystems/evm/features/liquidity/math/v3-range';
import { getFullRangeTicks } from '../../src/ecosystems/evm/features/liquidity/math/tick-price';
import { getLiquidityDexConfig } from '../../src/ecosystems/evm/features/liquidity/config/dex-config';
import { V3LiquidityAdapter } from '../../src/ecosystems/evm/features/liquidity/adapters/v3/v3-adapter-base';
import { sortV3Tokens } from '../../src/ecosystems/evm/features/liquidity/math/v3-price';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';

const bnb: Token = { chainId: 56, address: '0x0000000000000000000000000000000000000000', symbol: 'BNB', decimals: 18 };
const usdt: Token = { chainId: 56, address: '0x55d398326f99059ff775485246999027b3197955', symbol: 'USDT', decimals: 18 };
const config = getLiquidityDexConfig(56, 'pancake-v3')!;
const sorted = sortV3Tokens(bnb, usdt, config.wrappedNative);
const priceInput: V3RangeInput = {
  mode: 'manual',
  manualSource: 'price',
  priceLowerInput: '0.001',
  priceUpperInput: '0.002',
  tickLowerInput: '-100',
  tickUpperInput: '100',
  tickSpacing: 1,
  token0Decimals: 18,
  token1Decimals: 18,
};
let current!: ReturnType<typeof useLiquidityV3Range>;

function Harness({ price = 0.0015, paused = false }: { price?: number; paused?: boolean; }) {
  current = useLiquidityV3Range({
    key: 'bnb-usdt-100',
    enabled: true,
    tokens: sorted,
    tickSpacing: 1,
    marketPrice: price,
    paused,
    poolStatus: 'exists',
    needsInitialization: false,
  });
  return null;
}

function currentRange() {
  return resolveV3Range({
    ...priceInput,
    mode: current.draft.mode,
    manualSource: current.draft.source,
    priceLowerInput: current.draft.lowerPrice,
    priceUpperInput: current.draft.upperPrice,
    tickLowerInput: current.draft.lowerTick,
    tickUpperInput: current.draft.upperTick,
  });
}

afterEach(cleanup);

describe('V3 executable range', () => {
  it.each(['', '-1', '0', 'NaN', 'Infinity'])('invalidates a cleared or invalid visible price %j instead of using old ticks', async (invalid) => {
    render(<Harness />);
    await act(async () => { current.chooseMode('manual'); });
    await act(async () => { current.editPrice('lower', '0.001'); current.editPrice('upper', '0.002'); });
    const validRange = currentRange();
    expect(validRange).toBeDefined();
    const adapter = new V3LiquidityAdapter({ config, client: { readContract: vi.fn(), call: vi.fn() }, now: () => 1_000_000 });
    const tx = await adapter.buildAddLiquidityTx({
      chainId: 56,
      dexType: 'pancake-v3',
      tokenA: bnb,
      tokenB: usdt,
      fee: 100,
      account: '0x1111111111111111111111111111111111111111',
      amountA: '0.0005',
      amountB: '0.5',
      slippageBps: 100,
      ...validRange,
    });
    expect(tx.data).toMatch(/^0x/);
    await act(async () => { current.editPrice('lower', invalid); });
    expect(current.draft.lowerPrice).toBe(invalid);
    expect(current.draft.lowerTick).toBe('');
    expect(currentRange()).toBeUndefined();
  });

  it.each([['0.002', '0.001'], ['1.00002', '1.00001'], ['1', '1']])('rejects reversed/equal prices %s..%s before tick rounding', (lower, upper) => {
    expect(resolveV3Range({ ...priceInput, tickSpacing: 200, priceLowerInput: lower, priceUpperInput: upper })).toBeUndefined();
  });

  it('keeps explicit full range valid while switching to blank manual prices invalidates execution', async () => {
    render(<Harness />);
    await act(async () => { current.chooseMode('full'); });
    expect(currentRange()).toEqual(getFullRangeTicks(1));
    await act(async () => { current.chooseMode('manual'); });
    expect(current.draft.lowerPrice).toBe('');
    expect(currentRange()).toBeUndefined();
  });

  it('preserves the recommended 100% zero boundary as an explicit protocol minimum tick', async () => {
    render(<Harness />);
    await act(async () => { current.chooseMode('recommended', 100); });
    expect(current.draft.lowerPrice).toBe('0');
    expect(currentRange()?.tickLower).toBe(getFullRangeTicks(1).tickLower);
    expect(currentRange()?.tickUpper).toBeGreaterThan(currentRange()!.tickLower);
  });

  it('uses exact advanced ticks, including zero, and keeps their visible prices synchronized', async () => {
    render(<Harness />);
    await act(async () => { current.chooseMode('manual'); });
    await act(async () => { current.editTick('lower', '0'); current.editTick('upper', '100'); });
    expect(current.draft.source).toBe('ticks');
    expect(current.draft.lowerPrice).toBe('1');
    expect(Number(current.draft.upperPrice)).toBeGreaterThan(1);
    expect(currentRange()).toEqual({ tickLower: 0, tickUpper: 100 });
    await act(async () => { current.editTick('upper', ''); });
    expect(current.draft.upperPrice).toBe('');
    expect(currentRange()).toBeUndefined();
  });

  it.each([['', '100'], ['100', '0'], ['0.1', '100'], ['1', '100'], ['-887280', '100'], ['0', '887280']])(
    'rejects incomplete, reversed, unaligned, or out-of-bounds advanced ticks %s..%s', (lower, upper) => {
      expect(resolveV3Range({
        ...priceInput, manualSource: 'ticks', tickSpacing: 10,
        tickLowerInput: lower, tickUpperInput: upper,
      })).toBeUndefined();
    },
  );

  it('keeps the chosen range stable during submission and resumes automatic updates afterwards', async () => {
    const view = render(<Harness />);
    await act(async () => { });
    const before = currentRange();
    view.rerender(<Harness price={0.002} paused />);
    await act(async () => { });
    expect(currentRange()).toEqual(before);
    view.rerender(<Harness price={0.002} />);
    await act(async () => { });
    expect(currentRange()).not.toEqual(before);
  });
});
