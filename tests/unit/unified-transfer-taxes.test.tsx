import { describeUnifiedTrade } from '../../src/ecosystems/evm/domains/unified/core/trade-presentation';
import { render, waitFor } from '@testing-library/preact';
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
  tokenOut: Token;
}) {
  const state = useTradeTransferTaxes({
    enabled: props.enabled,
    chainId: 56,
    account: props.account,
    presentation: describeUnifiedTrade(props.raw),
    tokenIn: tokenA,
    tokenOut: props.tokenOut,
  });
  return <div>{state.tokenIn.status}:{state.tokenIn.status === 'ready' ? state.tokenIn.transferTaxBps : '-'}|{state.tokenOut.status}:{state.tokenOut.status === 'ready' ? state.tokenOut.transferTaxBps : '-'}</div>;
}

beforeEach(() => {
  simulateTransferTaxMock.mockReset();
});

describe('Unified transfer-tax UI gate', () => {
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
