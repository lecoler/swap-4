import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';
import type { SelectionOrchestratorRuntimeInput } from '../../src/ecosystems/evm/features/swap/page/selection-orchestrator-runtime';

const runtimeMocks = vi.hoisted(() => ({
  runSelection: vi.fn(),
  quoteReadItem: vi.fn(),
  bestRefresh: vi.fn(),
  aggregateRead: vi.fn(async () => ({ items: {}, values: {} })),
  selectionRate: vi.fn(), selectionWarmup: vi.fn(),
}));

vi.mock('../../src/ecosystems/evm/features/swap/modes/quote-registry', () => ({
  getSwapQuoteRegistry: () => ({
    get: async () => ({ selection: { readRate: runtimeMocks.selectionRate, warmup: runtimeMocks.selectionWarmup } }),
  }),
}));

vi.mock('../../src/ecosystems/evm/features/swap/orchestration/swap-mode-orchestrator', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/ecosystems/evm/features/swap/orchestration/swap-mode-orchestrator')>();
  return { ...actual, runSelectionOrchestrator: runtimeMocks.runSelection };
});

vi.mock('../../src/ecosystems/evm/domains/quotes/cache/routefi-route-cache', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/ecosystems/evm/domains/quotes/cache/routefi-route-cache')>();
  return {
    ...actual,
    requestRouteFiBestRefresh: (input: Parameters<typeof actual.requestRouteFiBestRefresh>[0]) => {
      runtimeMocks.bestRefresh(input);
      return actual.requestRouteFiBestRefresh(input);
    },
  };
});

vi.mock('../../src/ecosystems/evm/domains/rpc/aggregate-read-plan', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/ecosystems/evm/domains/rpc/aggregate-read-plan')>();
  return {
    ...actual,
    executeAggregateReadPlan: runtimeMocks.aggregateRead,
  };
});

import { clearRouteFiRouteCacheForTests } from '../../src/ecosystems/evm/domains/quotes/cache/routefi-route-cache';
import { recoverSelectionFailure } from '../../src/ecosystems/evm/features/swap/page/selection-failure';
import { runSelectionOrchestratorRuntime } from '../../src/ecosystems/evm/features/swap/page/selection-orchestrator-runtime';

const bnb: Token = {
  chainId: 56,
  address: '0x0000000000000000000000000000000000000000',
  symbol: 'BNB',
  name: 'BNB',
  decimals: 18,
};

const usdt: Token = {
  chainId: 56,
  address: '0x55d398326f99059ff775485246999027b3197955',
  symbol: 'USDT',
  name: 'Tether USD',
  decimals: 18,
};

const taxedToken: Token = {
  chainId: 56,
  address: '0x1111111111111111111111111111111111111112',
  symbol: 'TAX',
  name: 'Tax Token',
  decimals: 18,
};

function createRuntimeInput(activeAmountRef: { current: string }): SelectionOrchestratorRuntimeInput {
  return {
    activeAmountRef,
    balanceDirtyKey: '',
    balanceDirtyKeyRef: { current: '' },
    chainId: 56,
    isCancelled: () => false,
    quoteSide: 'exactIn',
    selectionPoolTypeKey: 'selection-pool',
    slippageBps: 100,
    tokenIn: bnb,
    tokenOut: usdt,
    setActiveSwapMode: vi.fn(),
    setError: vi.fn(),
    setPayBalance: vi.fn(),
    setQuoteRate: vi.fn(),
    setReceiveBalance: vi.fn(),
    setSelectionPoolKindReadyKey: vi.fn(),
    setSelectionPoolKinds: vi.fn(),
  };
}

describe('selection orchestrator runtime', () => {
  it('blocks Robinhood classification failure instead of publishing an ordinary ready selection', async () => {
    const input = { ...createRuntimeInput({ current: '1' }), chainId: 4663 };
    expect(await recoverSelectionFailure(input)).toBe(false);
    expect(input.setSelectionPoolKindReadyKey).toHaveBeenCalledWith('');
    expect(input.setActiveSwapMode).not.toHaveBeenCalled();
    expect(input.setQuoteRate).toHaveBeenCalledWith(undefined);
  });
  it('blocks BSC classification failure and ignores a cancelled recovery', async () => {
    const input = createRuntimeInput({ current: '1' });
    expect(await recoverSelectionFailure(input)).toBe(false);
    expect(input.setSelectionPoolKindReadyKey).toHaveBeenCalledWith('');
    const stale = { ...createRuntimeInput({ current: '' }), isCancelled: () => true };
    expect(await recoverSelectionFailure(stale)).toBe(false);
    expect(stale.setSelectionPoolKindReadyKey).not.toHaveBeenCalled();
  });
  afterEach(async () => {
    runtimeMocks.runSelection.mockReset();
    runtimeMocks.quoteReadItem.mockReset();
    runtimeMocks.bestRefresh.mockReset();
    runtimeMocks.aggregateRead.mockClear();
    runtimeMocks.selectionRate.mockReset();runtimeMocks.selectionWarmup.mockReset();
    await clearRouteFiRouteCacheForTests();
  });

  it.each(['swap-aggregator', 'swap-aggregator-internal'])('prequotes an empty selected %s through the mode capability', async (mode) => {
    const signal = new AbortController().signal;
    const input = { ...createRuntimeInput({ current: '' }), chainId: 4663, signal,
      tokenIn: { ...bnb, chainId: 4663, symbol: 'ETH' }, tokenOut: { ...taxedToken, chainId: 4663 } };
    runtimeMocks.runSelection.mockResolvedValue({ mode, poolKinds: {}, balances: {}, executionReady: true });
    await runSelectionOrchestratorRuntime(input);
    await vi.waitFor(() => expect(runtimeMocks.selectionWarmup).toHaveBeenCalledOnce());
    const [context, options] = runtimeMocks.selectionWarmup.mock.calls[0];
    expect(context).toMatchObject({ chainId: 4663, payAmount: '0.1', quoteSide: 'exactIn' });expect(options.signal).toBe(signal);
    expect(input.setSelectionPoolKindReadyKey).toHaveBeenCalledWith('selection-pool');
    expect(runtimeMocks.quoteReadItem).not.toHaveBeenCalled();
    const rate = { chainId: 4663, tokenIn: input.tokenIn.address, tokenOut: input.tokenOut.address, source: 'seed' };
    options.onRate(rate);expect(input.setQuoteRate).toHaveBeenCalledWith(rate);
    input.activeAmountRef.current = '2';vi.mocked(input.setQuoteRate).mockClear();options.onRate(rate);
    expect(input.setQuoteRate).not.toHaveBeenCalled();
  });

  it('does not launch a seed when the user has already entered an amount', async () => {
    const input = { ...createRuntimeInput({ current: '2' }), chainId: 4663, signal: new AbortController().signal };
    runtimeMocks.runSelection.mockResolvedValue({ mode: 'swap-aggregator', poolKinds: {}, balances: {}, executionReady: true });
    await runSelectionOrchestratorRuntime(input);await new Promise((resolve) => setTimeout(resolve, 0));
    expect(runtimeMocks.selectionWarmup).not.toHaveBeenCalled();expect(runtimeMocks.quoteReadItem).not.toHaveBeenCalled();
  });

  it('does not finish a dirty balance read or erase a value when selection returns a partial result', async () => {
    const input = createRuntimeInput({ current: '' });
    input.balanceDirtyKey = 'current-pair';
    runtimeMocks.runSelection.mockResolvedValue({
      mode: 'swap-aggregator', balances: { [`56:${bnb.address}`]: { raw: 0n, formatted: '0' } },
      poolKinds: {},
    });
    await runSelectionOrchestratorRuntime(input);
    expect(input.setPayBalance).toHaveBeenCalledWith('0');
    expect(input.setReceiveBalance).not.toHaveBeenCalled();
    expect(input.balanceDirtyKeyRef.current).toBe('');
  });

  it.each(['exactIn', 'exactOut'] as const)('prequotes the full %s wallet balance without rounding or another balance read', async (quoteSide) => {
    const input = { ...createRuntimeInput({ current: '' }), quoteSide, signal: new AbortController().signal,
      owner: '0x1111111111111111111111111111111111111111' as const, tokenOut: { ...usdt, decimals: 6 } };
    runtimeMocks.runSelection.mockResolvedValue({ mode: 'swap-aggregator', poolKinds: {}, balances: {
      [`56:${bnb.address}`]: { raw: 1234567890123456789n, formatted: '1.234567890123456789' },
      [`56:${usdt.address}`]: { raw: 123456789n, formatted: '123.456789' },
    } });
    await runSelectionOrchestratorRuntime(input);
    await vi.waitFor(() => expect(runtimeMocks.selectionWarmup).toHaveBeenCalledOnce());
    expect(runtimeMocks.selectionWarmup.mock.calls[0][0]).toMatchObject({
      account: input.owner, quoteSide,
      payAmount: quoteSide === 'exactIn' ? '1.234567890123456789' : '',
      receiveAmount: quoteSide === 'exactOut' ? '123.456789' : '',
    });
    expect(runtimeMocks.runSelection).toHaveBeenCalledOnce();
    expect(runtimeMocks.aggregateRead).not.toHaveBeenCalled();
  });

  it.each(['exactIn', 'exactOut'] as const)('does not substitute the other side or a fixed seed for a missing/zero %s balance', async (quoteSide) => {
    const input = { ...createRuntimeInput({ current: '' }), quoteSide, signal: new AbortController().signal,
      owner: '0x1111111111111111111111111111111111111111' as const };
    const token = quoteSide === 'exactOut' ? usdt : bnb;
    const other = quoteSide === 'exactOut' ? bnb : usdt;
    for (const balance of [undefined, { raw: 0n, formatted: '0' }]) {
      runtimeMocks.runSelection.mockResolvedValue({ mode: 'swap-aggregator', poolKinds: {}, balances: {
        [`56:${other.address}`]: { raw: 10n ** 18n, formatted: '1' },
        ...(balance ? { [`56:${token.address}`]: balance } : {}),
      } });
      await runSelectionOrchestratorRuntime(input);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(runtimeMocks.selectionWarmup).not.toHaveBeenCalled();
    }
  });

  it('keeps the fixed EO seed when disconnected, even if a previous balance is present', async () => {
    const input = { ...createRuntimeInput({ current: '' }), quoteSide: 'exactOut' as const,
      signal: new AbortController().signal };
    runtimeMocks.runSelection.mockResolvedValue({ mode: 'swap-aggregator', poolKinds: {}, balances: {
      [`56:${usdt.address}`]: { raw: 5n * 10n ** 18n, formatted: '5' },
    } });
    await runSelectionOrchestratorRuntime(input);
    await vi.waitFor(() => expect(runtimeMocks.selectionWarmup).toHaveBeenCalledOnce());
    expect(runtimeMocks.selectionWarmup.mock.calls[0][0]).toMatchObject({ payAmount: '', receiveAmount: '100', quoteSide: 'exactOut' });
  });

  it('ignores a balance that arrives after the wallet or token selection was cancelled', async () => {
    let cancelled = false;
    const input = { ...createRuntimeInput({ current: '' }), signal: new AbortController().signal,
      owner: '0x1111111111111111111111111111111111111111' as const, isCancelled: () => cancelled };
    runtimeMocks.runSelection.mockImplementation(async () => {
      cancelled = true;
      return { mode: 'swap-aggregator', poolKinds: {}, balances: {
        [`56:${bnb.address}`]: { raw: 10n ** 18n, formatted: '1' },
      } };
    });
    await runSelectionOrchestratorRuntime(input);
    expect(runtimeMocks.selectionWarmup).not.toHaveBeenCalled();
    expect(input.setPayBalance).not.toHaveBeenCalled();
  });
});
