import { describeUnifiedTrade } from '../../src/ecosystems/evm/domains/unified/core/trade-presentation';
import { render, waitFor } from '@testing-library/preact';
import { act } from 'preact/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  useTradeTransferTaxes,
} from '../../src/ecosystems/evm/components/use-trade-transfer-taxes';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';
import type { UnifiedV7RawQuote } from '../../src/ecosystems/evm/domains/unified/core/types';

const simulateTransferTaxMock = vi.hoisted(() => vi.fn());

vi.mock('../../src/ecosystems/evm/domains/unified/chains/bsc/tax-simulator-client', () => ({
  simulateBscUnifiedTransferTax: simulateTransferTaxMock,
}));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const tokenA: Token = {
  chainId: 56,
  address: '0x1111111111111111111111111111111111111111',
  symbol: 'A',
  decimals: 18,
};
const tokenB: Token = {
  chainId: 56,
  address: '0x2222222222222222222222222222222222222222',
  symbol: 'B',
  decimals: 18,
};
const tokenC: Token = {
  chainId: 56,
  address: '0x3333333333333333333333333333333333333333',
  symbol: 'C',
  decimals: 18,
};
const accountA = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' as const;
const accountB = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' as const;

function raw(account: typeof accountA | typeof accountB): UnifiedV7RawQuote {
  return {
    kind: 'unified-single-plan-v7',
    account,
    profileRevision: 'bsc-v7-r3',
    abiAdapterRevision: 'v7-r1',
    mode: 'standard',
    quoteFacade: '0x4444444444444444444444444444444444444444',
    executor: '0x5555555555555555555555555555555555555555',
  } as unknown as UnifiedV7RawQuote;
}

function Harness(props: {
  enabled: boolean;
  account: typeof accountA | typeof accountB;
  raw: UnifiedV7RawQuote;
  tokenIn?: Token;
  tokenOut: Token;
}) {
  const state = useTradeTransferTaxes({
    enabled: props.enabled,
    chainId: 56,
    account: props.account,
    presentation: describeUnifiedTrade(props.raw),
    tokenIn: props.tokenIn ?? tokenA,
    tokenOut: props.tokenOut,
  });
  return <div data-observed-at={state.observedAt}>{state.tokenIn.status}:{state.tokenIn.status === 'ready' ? state.tokenIn.transferTaxBps : '-'}|{state.tokenOut.status}:{state.tokenOut.status === 'ready' ? state.tokenOut.transferTaxBps : '-'}</div>;
}

beforeEach(() => {
  simulateTransferTaxMock.mockReset();
});

describe('Unified transfer-tax UI gate', () => {
  it('reuses transfer taxes by token address when the pair is reversed, including an in-flight response', async () => {
    const pendingA = deferred<{ transferTaxBps: number }>();
    const pendingB = deferred<{ transferTaxBps: number }>();
    simulateTransferTaxMock.mockReturnValueOnce(pendingA.promise).mockReturnValueOnce(pendingB.promise);
    const view = render(<Harness enabled account={accountA} raw={raw(accountA)} tokenOut={tokenB} />);
    await waitFor(() => expect(simulateTransferTaxMock).toHaveBeenCalledTimes(2));
    view.rerender(<Harness enabled account={accountA} raw={raw(accountA)} tokenIn={tokenB} tokenOut={tokenA} />);
    pendingA.resolve({ transferTaxBps: 0 });
    pendingB.resolve({ transferTaxBps: 250 });
    await waitFor(() => expect(view.container.textContent).toBe('ready:250|ready:0'));
    view.rerender(<Harness enabled account={accountA} raw={raw(accountA)} tokenOut={tokenB} />);
    expect(view.container.textContent).toBe('ready:0|ready:250');
    expect(simulateTransferTaxMock).toHaveBeenCalledTimes(2);
  });

  it('refreshes an open panel on schedule without clearing zero tax or replacing it after a failed probe', async () => {
    vi.useFakeTimers();
    try {
      simulateTransferTaxMock.mockResolvedValue({ transferTaxBps: 0 });
      let rendered!: ReturnType<typeof render>;
      await act(async () => { rendered = render(<Harness enabled account={accountA} raw={raw(accountA)} tokenOut={tokenB} />); });
      await vi.waitFor(() => expect(rendered.container.textContent).toBe('ready:0|ready:0'));
      expect(simulateTransferTaxMock).toHaveBeenCalledTimes(2);
      const firstObservedAt = Number(rendered.container.firstElementChild?.getAttribute('data-observed-at'));
      const refreshed = deferred<{ transferTaxBps: number } | undefined>();
      simulateTransferTaxMock.mockReturnValue(refreshed.promise);
      await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
      expect(simulateTransferTaxMock).toHaveBeenCalledTimes(4);
      expect(rendered.container.textContent).toBe('ready:0|ready:0');
      await act(async () => { refreshed.resolve(undefined); });
      await vi.waitFor(() => expect(Number(rendered.container.firstElementChild?.getAttribute('data-observed-at'))).toBeGreaterThan(firstObservedAt));
      expect(rendered.container.textContent).toBe('ready:0|ready:0');
      simulateTransferTaxMock.mockResolvedValue({ transferTaxBps: 25 });
      await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
      await vi.waitFor(() => expect(rendered.container.textContent).toBe('ready:25|ready:25'));
      expect(simulateTransferTaxMock).toHaveBeenCalledTimes(6);
      rendered.unmount();
    } finally {
      vi.useRealTimers();
    }
  });

  it('ignores an old pair response and waits for the new pair to be explicitly enabled', async () => {
    const oldA = deferred<{ transferTaxBps: number }>();
    const oldB = deferred<{ transferTaxBps: number }>();
    simulateTransferTaxMock
      .mockReturnValueOnce(oldA.promise)
      .mockReturnValueOnce(oldB.promise);

    const rendered = render(
      <Harness enabled account={accountA} raw={raw(accountA)} tokenOut={tokenB} />,
    );
    await waitFor(() => expect(simulateTransferTaxMock).toHaveBeenCalledTimes(2));

    rendered.rerender(
      <Harness enabled={false} account={accountB} raw={raw(accountB)} tokenOut={tokenC} />,
    );
    oldA.resolve({ transferTaxBps: 100 });
    oldB.resolve({ transferTaxBps: 200 });
    await Promise.resolve();

    expect(rendered.container.textContent).toBe('idle:-|idle:-');
    expect(simulateTransferTaxMock).toHaveBeenCalledTimes(2);

    simulateTransferTaxMock
      .mockResolvedValueOnce({ transferTaxBps: 300 })
      .mockResolvedValueOnce({ transferTaxBps: 400 });
    rendered.rerender(
      <Harness enabled account={accountB} raw={raw(accountB)} tokenOut={tokenC} />,
    );

    await waitFor(() => expect(rendered.container.textContent).toBe('ready:300|ready:400'));
    expect(simulateTransferTaxMock).toHaveBeenCalledTimes(4);
  });

  it('keeps old evidence visible while a stale identity revalidates after reopening', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000);
    simulateTransferTaxMock
      .mockResolvedValueOnce({ transferTaxBps: 10 })
      .mockResolvedValueOnce({ transferTaxBps: 20 });
    const rendered = render(
      <Harness enabled account={accountA} raw={raw(accountA)} tokenOut={tokenB} />,
    );
    await waitFor(() => expect(rendered.container.textContent).toBe('ready:10|ready:20'));

    rendered.rerender(
      <Harness enabled={false} account={accountA} raw={raw(accountA)} tokenOut={tokenB} />,
    );
    now.mockReturnValue(17_001);
    const refreshedA = deferred<{ transferTaxBps: number }>();
    const refreshedB = deferred<{ transferTaxBps: number }>();
    simulateTransferTaxMock
      .mockReturnValueOnce(refreshedA.promise)
      .mockReturnValueOnce(refreshedB.promise);
    rendered.rerender(
      <Harness enabled account={accountA} raw={raw(accountA)} tokenOut={tokenB} />,
    );

    await waitFor(() => expect(simulateTransferTaxMock).toHaveBeenCalledTimes(4));
    expect(rendered.container.textContent).toBe('ready:10|ready:20');
    refreshedA.resolve({ transferTaxBps: 30 });
    refreshedB.resolve({ transferTaxBps: 40 });
    await waitFor(() => expect(rendered.container.textContent).toBe('ready:30|ready:40'));
    now.mockRestore();
  });
});
