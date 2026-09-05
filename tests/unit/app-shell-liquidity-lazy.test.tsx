import { render, screen, waitFor } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from '../../src/app/layout/AppShell';
import type { Eip1193Provider } from '../../src/ecosystems/evm/domains/wallet/wallet-types';

const liquidityModuleLoad = vi.hoisted(() => vi.fn());

vi.mock('../../src/ecosystems/evm/features/swap/page/SwapPage', () => ({
  SwapPage: () => <section aria-label="swap-page" />,
}));

vi.mock('../../src/ecosystems/evm/runtime/rpc-selection-runtime', () => ({
  refreshAppRpcSelection: vi.fn(async () => undefined),
  startAppRpcSelection: vi.fn(async () => undefined),
  startAppRpcStartupSelection: vi.fn(async ({ chainId }: { chainId?: number }) => ({
    chainId: chainId ?? 56,
    timedOut: false,
  })),
}));

vi.mock('../../src/ecosystems/evm/features/liquidity/page/LiquidityPage', () => {
  liquidityModuleLoad();
  return {
    LiquidityPage: () => <section aria-label="liquidity-page" />,
  };
});

describe('AppShell liquidity lazy route', () => {
  beforeEach(() => {
    localStorage.clear();
    liquidityModuleLoad.mockClear();
    Object.defineProperty(window, 'ethereum', {
      configurable: true,
      value: {
        chainId: '0x38',
        isMetaMask: true,
        on: vi.fn(),
        removeListener: vi.fn(),
        request: vi.fn(async ({ method }) => {
          if (method === 'eth_chainId') return '0x38';
          return null;
        }) as Eip1193Provider['request'],
      },
    });
  });

  afterEach(() => {
    Object.defineProperty(window, 'ethereum', {
      configurable: true,
      value: undefined,
    });
  });

  it('does not load the liquidity page module on /swap first screen', async () => {
    window.history.replaceState(null, '', '/swap');

    render(<AppShell />);

    expect(await screen.findByLabelText('swap-page')).toBeTruthy();
    await waitFor(() => expect(liquidityModuleLoad).not.toHaveBeenCalled());
  });

  it('loads the liquidity page module only on /liquidity', async () => {
    window.history.replaceState(null, '', '/liquidity');

    render(<AppShell />);

    await waitFor(() => expect(screen.getByLabelText('liquidity-page')).toBeTruthy());
    expect(liquidityModuleLoad).toHaveBeenCalledTimes(1);
  });
});
