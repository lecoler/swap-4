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

vi.mock('../../src/ecosystems/evm/domains/quotes/routefi-onchain-quote-source', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/ecosystems/evm/domains/quotes/routefi-onchain-quote-source')>();
  return {
    ...actual,
    buildRouteFiQuoteReadItem: (input: Parameters<typeof actual.buildRouteFiQuoteReadItem>[0]) => {
      runtimeMocks.quoteReadItem(input);
      return actual.buildRouteFiQuoteReadItem(input);
    },
  };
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
});
