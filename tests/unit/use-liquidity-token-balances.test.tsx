import { fireEvent, render, waitFor } from '@testing-library/preact';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useLiquidityTokenBalances } from '../../src/ecosystems/evm/features/liquidity/use-liquidity-token-balances';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';
import { tokenKey } from '../../src/ecosystems/evm/domains/tokens/token-selector-model';
import type { loadTokenBalances } from '../../src/ecosystems/evm/domains/wallet/token-balances';

const owner = '0x1111111111111111111111111111111111111111' as const;

const bnb: Token = {
  chainId: 56,
  address: '0x0000000000000000000000000000000000000000',
  symbol: 'BNB',
  decimals: 18,
};

const usdt: Token = {
  chainId: 56,
  address: '0x55d398326f99059ff775485246999027b3197955',
  symbol: 'USDT',
  decimals: 18,
};

const cake: Token = {
  chainId: 56,
  address: '0x0e09fabb73bd3ade0a17ecc321fd13a19e81ce82',
  symbol: 'CAKE',
  decimals: 18,
};

type Loader = typeof loadTokenBalances;

function Harness(props: {
  tokenA?: Token;
  tokenB?: Token;
  account?: `0x${string}`;
  loadBalances: Loader;
}) {
  const balances = useLiquidityTokenBalances({
    wallet: props.account ? ({ account: props.account } as never) : undefined,
    tokenA: props.tokenA,
    tokenB: props.tokenB,
    loadBalances: props.loadBalances,
  });

  return (
    <div>
      <output>
        {balances.tokenABalance ?? '-'}|{balances.tokenBBalance ?? '-'}|{balances.loading ? 'loading' : 'idle'}
      </output>
      <button type="button" onClick={balances.reloadBalances}>reload</button>
    </div>
  );
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((nextResolve) => {
    resolve = nextResolve;
  });
  return { promise, resolve };
}

describe('useLiquidityTokenBalances', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('loads token A and token B balances with the shared wallet balance loader', async () => {
    const loadBalances = vi.fn<Loader>(async () => ({
      [tokenKey(bnb)]: { raw: 15n, formatted: '1.5' },
      [tokenKey(usdt)]: { raw: 200n, formatted: '200' },
    }));

    render(<Harness account={owner} tokenA={bnb} tokenB={usdt} loadBalances={loadBalances} />);

    await waitFor(() => expect(document.body.textContent).toContain('1.5|200|idle'));
    expect(loadBalances).toHaveBeenCalledWith(owner, [bnb, usdt]);
  });

  it('resets balances and skips loading when no wallet is connected', () => {
    const loadBalances = vi.fn<Loader>();

    render(<Harness tokenA={bnb} tokenB={usdt} loadBalances={loadBalances} />);

    expect(document.body.textContent).toContain('-|-|idle');
    expect(loadBalances).not.toHaveBeenCalled();
  });

  it('ignores a stale balance request after the selected token changes', async () => {
    const first = deferred<Awaited<ReturnType<Loader>>>();
    const second = deferred<Awaited<ReturnType<Loader>>>();
    const loadBalances = vi
      .fn<Loader>()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);

    const { rerender } = render(<Harness account={owner} tokenA={bnb} tokenB={usdt} loadBalances={loadBalances} />);
    rerender(<Harness account={owner} tokenA={cake} tokenB={usdt} loadBalances={loadBalances} />);

    await act(async () => {
      second.resolve({
        [tokenKey(cake)]: { raw: 3n, formatted: '3' },
        [tokenKey(usdt)]: { raw: 100n, formatted: '100' },
      });
      await second.promise;
    });

    await waitFor(() => expect(document.body.textContent).toContain('3|100|idle'));

    await act(async () => {
      first.resolve({
        [tokenKey(bnb)]: { raw: 9n, formatted: '9' },
        [tokenKey(usdt)]: { raw: 900n, formatted: '900' },
      });
      await first.promise;
    });

    expect(document.body.textContent).toContain('3|100|idle');
  });

  it('reloads current token balances on demand', async () => {
    const loadBalances = vi
      .fn<Loader>()
      .mockResolvedValueOnce({
        [tokenKey(bnb)]: { raw: 15n, formatted: '1.5' },
        [tokenKey(usdt)]: { raw: 200n, formatted: '200' },
      })
      .mockResolvedValueOnce({
        [tokenKey(bnb)]: { raw: 20n, formatted: '2' },
        [tokenKey(usdt)]: { raw: 300n, formatted: '300' },
      });

    render(<Harness account={owner} tokenA={bnb} tokenB={usdt} loadBalances={loadBalances} />);

    await waitFor(() => expect(document.body.textContent).toContain('1.5|200|idle'));
    fireEvent.click(document.querySelector('button') as HTMLButtonElement);

    await waitFor(() => expect(document.body.textContent).toContain('2|300|idle'));
    expect(loadBalances).toHaveBeenCalledTimes(2);
    expect(loadBalances).toHaveBeenLastCalledWith(owner, [bnb, usdt], { force: true });
  });
});
