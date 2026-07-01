import { render, screen, waitFor } from '@testing-library/preact';
import { useEffect, useState } from 'preact/hooks';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';
import { buildRiskCacheKey, clearRiskCache, setCachedRisk } from '../../src/ecosystems/evm/domains/risk/risk-cache';
import type { GoPlusClient } from '../../src/ecosystems/evm/domains/risk/goplus';
import { useTokenRisk } from '../../src/ecosystems/evm/features/swap/page/use-token-risk';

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
  address: '0x02bcc4c181b83a8c0a342bc003389cbecb4bc54d',
  symbol: 'TAX',
  name: 'Tax Token',
  decimals: 18,
};

function RiskProbe(props: {
  token?: Token;
  getClient: () => Promise<GoPlusClient>;
}) {
  const result = useTokenRisk({ chainId: 56, token: props.token, getClient: props.getClient });
  return (
    <div>
      <span data-testid="loading">{String(result.loading)}</span>
      <span data-testid="severity">{result.risk?.severity ?? 'none'}</span>
    </div>
  );
}

function ReplacedTokenRiskProbe(props: {
  getClient: () => Promise<GoPlusClient>;
}) {
  const [token, setToken] = useState<Token>(taxedToken);
  useTokenRisk({ chainId: 56, token, getClient: props.getClient });

  useEffect(() => {
    setToken({ ...taxedToken });
  }, []);

  return null;
}

describe('useTokenRisk', () => {
  afterEach(() => {
    clearRiskCache();
  });

  it('does not load GoPlus client for common tokens', () => {
    const getClient = vi.fn<() => Promise<GoPlusClient>>();

    render(<RiskProbe token={usdt} getClient={getClient} />);

    expect(getClient).not.toHaveBeenCalled();
    expect(screen.getByTestId('severity').textContent).toBe('none');
  });

  it('does not load GoPlus client for native token', () => {
    const getClient = vi.fn<() => Promise<GoPlusClient>>();

    render(<RiskProbe token={bnb} getClient={getClient} />);

    expect(getClient).not.toHaveBeenCalled();
  });

  it('does not load GoPlus client when risk cache is hit', async () => {
    const getClient = vi.fn<() => Promise<GoPlusClient>>();
    setCachedRisk(buildRiskCacheKey(56, taxedToken.address), { is_honeypot: '0', trust_list: '1' });

    render(<RiskProbe token={taxedToken} getClient={getClient} />);

    await waitFor(() => expect(screen.getByTestId('severity').textContent).toBe('low'));
    expect(getClient).not.toHaveBeenCalled();
  });

  it('loads GoPlus client only for non-common token cache misses', async () => {
    const getTokenSecurity = vi.fn(async () => ({ is_honeypot: '1' }));
    const getClient = vi.fn(async () => ({ getTokenSecurity }) as unknown as GoPlusClient);

    render(<RiskProbe token={taxedToken} getClient={getClient} />);

    await waitFor(() => expect(screen.getByTestId('severity').textContent).toBe('critical'));
    expect(getClient).toHaveBeenCalledOnce();
    expect(getTokenSecurity).toHaveBeenCalledWith(56, taxedToken.address);
  });

  it('does not duplicate requests when the same token address is replaced before the first request settles', async () => {
    const pending: Array<(payload: { is_honeypot: string }) => void> = [];
    const getTokenSecurity = vi.fn(
      () =>
        new Promise<{ is_honeypot: string }>((resolve) => {
          pending.push(resolve);
        }),
    );
    const getClient = vi.fn(async () => ({ getTokenSecurity }) as unknown as GoPlusClient);

    render(<ReplacedTokenRiskProbe getClient={getClient} />);

    await waitFor(() => expect(getTokenSecurity).toHaveBeenCalledOnce());
    pending.forEach((resolve) => resolve({ is_honeypot: '0' }));
  });
});
