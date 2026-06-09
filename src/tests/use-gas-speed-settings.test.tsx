import { cleanup, render, waitFor } from '@testing-library/preact';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useGasSpeedSettings } from '../wallet/use-gas-speed-settings';
import type { Eip1193Provider, WalletState } from '../wallet/wallet-types';

function createWallet(provider: Eip1193Provider, chainId = 56): WalletState {
  return {
    provider,
    chainId,
    walletId: 'injected',
    account: '0x1111111111111111111111111111111111111111',
  };
}

function Harness(props: {
  chainId: number;
  wallet?: WalletState;
  storage?: Pick<Storage, 'getItem' | 'setItem'>;
}) {
  const settings = useGasSpeedSettings({
    chainId: props.chainId,
    wallet: props.wallet,
    storage: props.storage,
  });
  const defaultOption = settings.gasOptions[0];
  return (
    <section>
      <output>
        {defaultOption.label}|{settings.defaultGasPriceWei ?? '-'}|{settings.gasLoading ? 'loading' : 'idle'}|{settings.selectedGasSpeed}
      </output>
      <button type="button" onClick={() => settings.onGasSpeedChange('fast')}>
        fast
      </button>
    </section>
  );
}

function memoryStorage(): Pick<Storage, 'getItem' | 'setItem'> {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
}

describe('useGasSpeedSettings', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('queries the default gas price from the connected wallet node', async () => {
    const request = vi.fn(async ({ method }: { method: string }) => {
      if (method === 'eth_gasPrice') return '0x5f5e100';
      throw new Error(`unexpected ${method}`);
    });
    const provider = {
      request: request as Eip1193Provider['request'],
    };

    render(<Harness chainId={56} wallet={createWallet(provider)} />);

    await waitFor(() => expect(document.body.textContent).toContain('默认 (0.1)|100000000|idle|default'));
    expect(request).toHaveBeenCalledWith({ method: 'eth_gasPrice' }, undefined);
  });

  it('falls back to plain default when gas query fails', async () => {
    const request = vi.fn(async () => {
      throw new Error('rpc failed');
    });
    const provider = {
      request: request as Eip1193Provider['request'],
    };

    render(<Harness chainId={56} wallet={createWallet(provider)} />);

    await waitFor(() => expect(document.body.textContent).toContain('默认|-|idle|default'));
  });

  it('skips gas query without a connected wallet', () => {
    render(<Harness chainId={56} />);

    expect(document.body.textContent).toContain('默认|-|idle|default');
  });

  it('stores the selected gas speed per chain', async () => {
    const storage = memoryStorage();
    const request = vi.fn(async () => '0x5f5e100');
    const provider = {
      request: request as Eip1193Provider['request'],
    };

    render(<Harness chainId={56} wallet={createWallet(provider)} storage={storage} />);
    await waitFor(() => expect(document.body.textContent).toContain('|idle|default'));

    await act(async () => {
      document.querySelector('button')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(storage.getItem('momoswap.gasSpeed.v1:56')).toBe('fast');
    expect(document.body.textContent).toContain('|idle|fast');
  });
});
