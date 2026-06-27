import { cleanup, render, waitFor } from '@testing-library/preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useGasSpeedSettings } from '../../src/domains/wallet/use-gas-speed-settings';
import type { Eip1193Provider, WalletState } from '../../src/domains/wallet/wallet-types';

const gasPriceCache = vi.hoisted(() => ({
  getCachedDefaultGasPriceWei: vi.fn(),
  loadDefaultGasPriceWei: vi.fn(),
}));

vi.mock('../../src/domains/wallet/gas-price-cache', () => gasPriceCache);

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
  beforeEach(() => {
    vi.useFakeTimers();
    gasPriceCache.getCachedDefaultGasPriceWei.mockReset();
    gasPriceCache.loadDefaultGasPriceWei.mockReset();
    gasPriceCache.getCachedDefaultGasPriceWei.mockReturnValue(undefined);
    gasPriceCache.loadDefaultGasPriceWei.mockResolvedValue(undefined);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  async function runDelayedGasRefresh() {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
  }

  it('uses cached gas price before the refresh completes', async () => {
    gasPriceCache.getCachedDefaultGasPriceWei.mockReturnValue('200000000');
    gasPriceCache.loadDefaultGasPriceWei.mockResolvedValue('300000000');
    const provider = {
      request: vi.fn() as Eip1193Provider['request'],
    };

    render(<Harness chainId={56} wallet={createWallet(provider)} />);

    expect(document.body.textContent).toContain('默认 (0.2)|200000000|idle|default');
    expect(gasPriceCache.loadDefaultGasPriceWei).not.toHaveBeenCalled();

    await runDelayedGasRefresh();

    await waitFor(() => expect(document.body.textContent).toContain('默认 (0.3)|300000000|idle|default'));
  });

  it('queries the default gas price through the shared cache service', async () => {
    gasPriceCache.loadDefaultGasPriceWei.mockResolvedValue('100000000');
    const provider = {
      request: vi.fn() as Eip1193Provider['request'],
    };
    const wallet = createWallet(provider);

    render(<Harness chainId={56} wallet={wallet} />);

    expect(gasPriceCache.loadDefaultGasPriceWei).not.toHaveBeenCalled();
    await runDelayedGasRefresh();

    await waitFor(() => expect(document.body.textContent).toContain('默认 (0.1)|100000000|idle|default'));
    expect(gasPriceCache.loadDefaultGasPriceWei).toHaveBeenCalledWith({ chainId: 56, wallet });
  });

  it('falls back to plain default when gas query fails', async () => {
    gasPriceCache.loadDefaultGasPriceWei.mockRejectedValue(new Error('rpc failed'));
    const provider = {
      request: vi.fn() as Eip1193Provider['request'],
    };

    render(<Harness chainId={56} wallet={createWallet(provider)} />);

    await runDelayedGasRefresh();

    await waitFor(() => expect(document.body.textContent).toContain('默认|-|idle|default'));
  });

  it('loads public default gas without a connected wallet', async () => {
    gasPriceCache.loadDefaultGasPriceWei.mockResolvedValue('100000000');

    render(<Harness chainId={56} />);

    expect(gasPriceCache.loadDefaultGasPriceWei).not.toHaveBeenCalled();
    await runDelayedGasRefresh();

    await waitFor(() => expect(document.body.textContent).toContain('默认 (0.1)|100000000|idle|default'));
    expect(gasPriceCache.loadDefaultGasPriceWei).toHaveBeenCalledWith({ chainId: 56, wallet: undefined });
  });

  it('stores the selected gas speed per chain', async () => {
    const storage = memoryStorage();
    gasPriceCache.loadDefaultGasPriceWei.mockResolvedValue('100000000');
    const request = vi.fn();
    const provider = {
      request: request as Eip1193Provider['request'],
    };

    render(<Harness chainId={56} wallet={createWallet(provider)} storage={storage} />);
    await runDelayedGasRefresh();
    await waitFor(() => expect(document.body.textContent).toContain('|idle|default'));

    await act(async () => {
      document.querySelector('button')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(storage.getItem('w.gasSpeed.v1:56')).toBe('fast');
    expect(document.body.textContent).toContain('|idle|fast');
  });
});
