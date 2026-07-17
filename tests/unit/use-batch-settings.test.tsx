import { cleanup, render, waitFor } from '@testing-library/preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useBatchSettings } from '../../src/ecosystems/evm/domains/wallet/use-batch-settings';
import { clearWalletCapabilitiesCacheForTests } from '../../src/ecosystems/evm/domains/wallet/wallet-capabilities-cache';
import type { Eip1193Provider, WalletState } from '../../src/ecosystems/evm/domains/wallet/wallet-types';

function memoryStorage(initial: Record<string, string> = {}): Pick<Storage, 'getItem' | 'setItem'> {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
}

function storedBatchPreference(enabled: boolean): string {
  return JSON.stringify({ schemaVersion: 2, appearance: {}, navigation: {}, swap: { gasSavingBatchEnabled: enabled }, ui: {}, chainSettings: {}, walletHints: {} });
}

function createWallet(provider: Eip1193Provider, chainId = 56): WalletState {
  return {
    provider,
    chainId,
    walletId: 'injected',
    account: '0x1111111111111111111111111111111111111111',
  };
}

function Harness(props: { wallet?: WalletState; storage?: Pick<Storage, 'getItem' | 'setItem'> }) {
  const settings = useBatchSettings({
    wallet: props.wallet,
    storage: props.storage,
  });
  return (
    <section>
      <output>
        {settings.gasSavingEnabled ? 'enabled' : 'disabled'}|{settings.gasSavingSupported ? 'supported' : 'unsupported'}|
        {settings.gasSavingChecking ? 'checking' : 'idle'}|{settings.gasSavingDisabled ? 'locked' : 'ready'}
      </output>
      <button type="button" onClick={() => settings.onGasSavingChange(true)}>
        enable
      </button>
    </section>
  );
}

describe('useBatchSettings', () => {
  beforeEach(() => {
    clearWalletCapabilitiesCacheForTests();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('defaults to disabled without a wallet and persists the forced off state', () => {
    const storage = memoryStorage({ 'w.userPreferences.v2': storedBatchPreference(true) });

    render(<Harness storage={storage} />);

    expect(document.body.textContent).toContain('disabled|unsupported|idle|locked');
    expect(storage.getItem('w.userPreferences.v2')).toContain('"gasSavingBatchEnabled":false');
  });

  it('allows enabling when the connected wallet supports atomic batch', async () => {
    const storage = memoryStorage();
    const request = vi.fn(async ({ method }: { method: string }) => {
      if (method === 'wallet_getCapabilities') return { '0x38': { atomic: { status: 'supported' } } };
      throw new Error(`unexpected ${method}`);
    });

    render(<Harness wallet={createWallet({ request: request as Eip1193Provider['request'] })} storage={storage} />);

    await waitFor(() => expect(document.body.textContent).toContain('disabled|supported|idle|ready'));

    await act(async () => {
      document.querySelector('button')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(document.body.textContent).toContain('enabled|supported|idle|ready');
    expect(storage.getItem('w.userPreferences.v2')).toContain('"gasSavingBatchEnabled":true');
  });

  it('forces disabled when the connected wallet does not support atomic batch', async () => {
    const storage = memoryStorage({ 'w.userPreferences.v2': storedBatchPreference(true) });
    const request = vi.fn(async ({ method }: { method: string }) => {
      if (method === 'wallet_getCapabilities') return { '0x38': { atomic: { status: 'unsupported' } } };
      throw new Error(`unexpected ${method}`);
    });

    render(<Harness wallet={createWallet({ request: request as Eip1193Provider['request'] })} storage={storage} />);

    await waitFor(() => expect(document.body.textContent).toContain('disabled|unsupported|idle|locked'));
    expect(storage.getItem('w.userPreferences.v2')).toContain('"gasSavingBatchEnabled":false');
  });

  it('checks support again when the wallet chain changes', async () => {
    const storage = memoryStorage({ 'w.userPreferences.v2': storedBatchPreference(true) });
    const request = vi.fn(async ({ method, params }: { method: string; params?: unknown[] }) => {
      if (method !== 'wallet_getCapabilities') throw new Error(`unexpected ${method}`);
      const chains = params?.[1] as string[] | undefined;
      return chains?.[0] === '0x1'
        ? { '0x1': { atomic: { status: 'supported' } } }
        : { '0x38': { atomic: { status: 'unsupported' } } };
    });
    const provider = { request: request as Eip1193Provider['request'] };
    const { rerender } = render(<Harness wallet={createWallet(provider, 56)} storage={storage} />);

    await waitFor(() => expect(document.body.textContent).toContain('disabled|unsupported|idle|locked'));

    storage.setItem('w.userPreferences.v2', storedBatchPreference(true));
    rerender(<Harness wallet={createWallet(provider, 1)} storage={storage} />);

    await waitFor(() => expect(document.body.textContent).toContain('enabled|supported|idle|ready'));
    expect(request).toHaveBeenCalledTimes(2);
  });
});
