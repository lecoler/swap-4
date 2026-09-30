import { cleanup, render, waitFor } from '@testing-library/preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useGasSpeedSettings } from '../../src/ecosystems/evm/domains/wallet/use-gas-speed-settings';
import type { Eip1193Provider, WalletState } from '../../src/ecosystems/evm/domains/wallet/wallet-types';
import { installEvmChainProfilesForTest } from '../../src/ecosystems/evm/config/chain-feature-profiles';
import { ETHEREUM_GAS_PROFILE } from '../../src/ecosystems/evm/config/profiles/ethereum/gas';
import { ETHEREUM_EVM_CHAIN_REGISTRATION } from '../../src/ecosystems/evm/config/registrations/ethereum';
import { storeGasSpeedKey } from '../../src/ecosystems/evm/domains/wallet/gas-speed';

const gasPriceCache = vi.hoisted(() => ({
  getCachedWalletGasPriceWei: vi.fn(),
  loadWalletGasPriceWei: vi.fn(),
  refreshWalletGasPriceWei: vi.fn(),
}));

vi.mock('../../src/ecosystems/evm/domains/wallet/wallet-gas-price', () => gasPriceCache);

const baseFeeCache = vi.hoisted(() => ({
  getCachedWalletBaseFeeWei: vi.fn(),
  loadWalletBaseFeeWei: vi.fn(),
}));

vi.mock('../../src/ecosystems/evm/domains/wallet/wallet-base-fee', () => baseFeeCache);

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
      <output aria-label="gas-safety">
        {settings.gasPriceWei ?? '-'}|{settings.minimumGasPriceWei ?? '-'}|{settings.gasPriceBlocked ? 'blocked' : 'allowed'}
      </output>
      <button type="button" onClick={() => settings.onGasSpeedChange('fast')}>
        fast
      </button>
      <button type="button" onClick={() => void settings.refreshDefaultGasPriceInBackground()}>
        background refresh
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
    gasPriceCache.getCachedWalletGasPriceWei.mockReset();
    gasPriceCache.loadWalletGasPriceWei.mockReset();
    gasPriceCache.refreshWalletGasPriceWei.mockReset();
    gasPriceCache.getCachedWalletGasPriceWei.mockReturnValue(undefined);
    gasPriceCache.loadWalletGasPriceWei.mockResolvedValue(undefined);
    gasPriceCache.refreshWalletGasPriceWei.mockResolvedValue(undefined);
    baseFeeCache.getCachedWalletBaseFeeWei.mockReset();
    baseFeeCache.loadWalletBaseFeeWei.mockReset();
    baseFeeCache.getCachedWalletBaseFeeWei.mockReturnValue(undefined);
    baseFeeCache.loadWalletBaseFeeWei.mockResolvedValue(undefined);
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
    gasPriceCache.getCachedWalletGasPriceWei.mockReturnValue('200000000');
    gasPriceCache.loadWalletGasPriceWei.mockResolvedValue('300000000');
    const provider = {
      request: vi.fn() as Eip1193Provider['request'],
    };

    render(<Harness chainId={56} wallet={createWallet(provider)} />);

    expect(document.body.textContent).toContain('默认 (0.2)|200000000|idle|default');
    expect(gasPriceCache.loadWalletGasPriceWei).not.toHaveBeenCalled();

    await runDelayedGasRefresh();

    await waitFor(() => expect(document.body.textContent).toContain('默认 (0.3)|300000000|idle|default'));
  });

  it('queries the default gas price through the active wallet cache service', async () => {
    gasPriceCache.loadWalletGasPriceWei.mockResolvedValue('100000000');
    const provider = {
      request: vi.fn() as Eip1193Provider['request'],
    };
    const wallet = createWallet(provider);

    render(<Harness chainId={56} wallet={wallet} />);

    expect(gasPriceCache.loadWalletGasPriceWei).not.toHaveBeenCalled();
    await runDelayedGasRefresh();

    await waitFor(() => expect(document.body.textContent).toContain('默认 (0.1)|100000000|idle|default'));
    expect(gasPriceCache.loadWalletGasPriceWei).toHaveBeenCalledWith(wallet);
  });

  it('updates default gas silently and preserves the latest value when background refresh fails', async () => {
    gasPriceCache.getCachedWalletGasPriceWei.mockReturnValue('100000000');
    gasPriceCache.loadWalletGasPriceWei
      .mockResolvedValueOnce('123456789')
      .mockRejectedValueOnce(new Error('rpc failed'));
    const wallet = createWallet({ request: vi.fn() as Eip1193Provider['request'] });

    render(<Harness chainId={56} wallet={wallet} />);

    await act(async () => {
      document.querySelectorAll('button')[1]?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitFor(() => expect(document.body.textContent).toContain('默认 (0.123)|123456789|idle|default'));

    await act(async () => {
      document.querySelectorAll('button')[1]?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitFor(() => expect(document.body.textContent).toContain('默认 (0.123)|123456789|idle|default'));
    expect(gasPriceCache.loadWalletGasPriceWei).toHaveBeenCalledTimes(2);
    expect(gasPriceCache.refreshWalletGasPriceWei).not.toHaveBeenCalled();
  });

  it('falls back to plain default when gas query fails', async () => {
    gasPriceCache.loadWalletGasPriceWei.mockRejectedValue(new Error('rpc failed'));
    const provider = {
      request: vi.fn() as Eip1193Provider['request'],
    };

    render(<Harness chainId={56} wallet={createWallet(provider)} />);

    await runDelayedGasRefresh();

    await waitFor(() => expect(document.body.textContent).toContain('默认|-|idle|default'));
  });

  it('does not load default gas without a connected wallet', async () => {
    gasPriceCache.loadWalletGasPriceWei.mockResolvedValue('100000000');

    render(<Harness chainId={56} />);

    expect(gasPriceCache.loadWalletGasPriceWei).not.toHaveBeenCalled();
    await runDelayedGasRefresh();

    await waitFor(() => expect(document.body.textContent).toContain('默认|-|idle|default'));
    expect(gasPriceCache.loadWalletGasPriceWei).not.toHaveBeenCalled();
  });

  it('stores the selected gas speed per chain', async () => {
    const storage = memoryStorage();
    gasPriceCache.loadWalletGasPriceWei.mockResolvedValue('100000000');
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

    expect(storage.getItem('w.userPreferences.v2')).toContain('"gasSpeed":"fast"');
    expect(document.body.textContent).toContain('|idle|fast');
  });

  it('keeps the same-chain gas speed when the wallet context changes', async () => {
    const storage = memoryStorage();
    storeGasSpeedKey(56, 'lowest', storage);
    const getItem = vi.spyOn(storage, 'getItem');
    const provider = { request: vi.fn() as Eip1193Provider['request'] };
    const wallet = createWallet(provider);
    const { rerender } = render(
      <Harness chainId={56} wallet={wallet} storage={storage} />,
    );

    await waitFor(() => expect(document.body.textContent).toContain('|idle|lowest'));
    getItem.mockImplementation(() => {
      throw new DOMException('temporarily unavailable', 'SecurityError');
    });

    rerender(
      <Harness
        chainId={56}
        wallet={{
          ...wallet,
          account: '0x2222222222222222222222222222222222222222',
        }}
        storage={storage}
      />,
    );

    await act(async () => undefined);
    expect(document.body.textContent).toContain('|idle|lowest');
  });

  it('blocks a selected Ethereum fixed price below the latest block base fee', async () => {
    installEvmChainProfilesForTest(
      ETHEREUM_EVM_CHAIN_REGISTRATION,
      { gas: ETHEREUM_GAS_PROFILE },
    );
    const storage = memoryStorage();
    storeGasSpeedKey(1, 'standard', storage);
    gasPriceCache.loadWalletGasPriceWei.mockResolvedValue('400000000');
    baseFeeCache.loadWalletBaseFeeWei.mockResolvedValue('300000000');
    const wallet = createWallet({ request: vi.fn() as Eip1193Provider['request'] }, 1);

    render(<Harness chainId={1} wallet={wallet} storage={storage} />);
    await runDelayedGasRefresh();

    await waitFor(() => {
      expect(document.querySelector('[aria-label="gas-safety"]')?.textContent)
        .toBe('-|300000000|blocked');
    });
  });
});
