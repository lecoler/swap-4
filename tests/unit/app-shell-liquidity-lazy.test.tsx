import { render, screen, waitFor } from '@testing-library/preact';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from '../../src/app/layout/AppShell';

const liquidityModuleLoad = vi.hoisted(() => vi.fn());

vi.mock('../../src/pages/swap/SwapPage', () => ({
  SwapPage: () => <section aria-label="swap-page" />,
}));

vi.mock('../../src/features/liquidity/page/LiquidityPage', () => {
  liquidityModuleLoad();
  return {
    LiquidityPage: () => <section aria-label="liquidity-page" />,
  };
});

describe('AppShell liquidity lazy route', () => {
  beforeEach(() => {
    localStorage.clear();
    liquidityModuleLoad.mockClear();
  });

  it('does not load the liquidity page module on /swap first screen', async () => {
    window.history.replaceState(null, '', '/swap');

    render(<AppShell />);

    expect(screen.getByLabelText('swap-page')).toBeTruthy();
    await waitFor(() => expect(liquidityModuleLoad).not.toHaveBeenCalled());
  });

  it('loads the liquidity page module only on /liquidity', async () => {
    window.history.replaceState(null, '', '/liquidity');

    render(<AppShell />);

    await waitFor(() => expect(screen.getByLabelText('liquidity-page')).toBeTruthy());
    expect(liquidityModuleLoad).toHaveBeenCalledTimes(1);
  });
});
