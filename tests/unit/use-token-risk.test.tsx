import { render, screen, waitFor } from '@testing-library/preact';
import { useEffect, useState } from 'preact/hooks';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';
import { buildHoneypotRiskCacheKey, clearHoneypotRiskCache, setCachedHoneypotRisk } from '../../src/ecosystems/evm/domains/risk/honeypot-cache';
import type { HoneypotClient } from '../../src/ecosystems/evm/domains/risk/honeypot';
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
  chainId?: number;
  token?: Token;
  enabled?: boolean;
  getGoPlusClient: () => Promise<GoPlusClient>;
  getHoneypotClient: () => Promise<HoneypotClient>;
}) {
  const result = useTokenRisk({
    chainId: props.chainId ?? 56,
    token: props.token,
    enabled: props.enabled,
    getGoPlusClient: props.getGoPlusClient,
    getHoneypotClient: props.getHoneypotClient,
  });
  return (
    <div>
      <span data-testid="loading">{String(result.loading)}</span>
      <span data-testid="severity">{result.risk?.severity ?? 'none'}</span>
      <span data-testid="sources">{result.risk?.sources?.map((source) => source.id).join(',') ?? 'none'}</span>
    </div>
  );
}

function ReplacedTokenRiskProbe(props: {
  getGoPlusClient: () => Promise<GoPlusClient>;
  getHoneypotClient: () => Promise<HoneypotClient>;
}) {
  const [token, setToken] = useState<Token>(taxedToken);
  useTokenRisk({
    chainId: 56,
    token,
    getGoPlusClient: props.getGoPlusClient,
    getHoneypotClient: props.getHoneypotClient,
  });

  useEffect(() => {
    setToken({ ...taxedToken });
  }, []);

  return null;
}

describe('useTokenRisk', () => {
  afterEach(() => {
    clearRiskCache();
    clearHoneypotRiskCache();
  });

  it('does not load GoPlus client for common tokens', () => {
    const getGoPlusClient = vi.fn<() => Promise<GoPlusClient>>();
    const getHoneypotClient = vi.fn<() => Promise<HoneypotClient>>();

    render(<RiskProbe token={usdt} getGoPlusClient={getGoPlusClient} getHoneypotClient={getHoneypotClient} />);

    expect(getGoPlusClient).not.toHaveBeenCalled();
    expect(getHoneypotClient).not.toHaveBeenCalled();
    expect(screen.getByTestId('severity').textContent).toBe('none');
  });

  it('does not load risk clients for native token', () => {
    const getGoPlusClient = vi.fn<() => Promise<GoPlusClient>>();
    const getHoneypotClient = vi.fn<() => Promise<HoneypotClient>>();

    render(<RiskProbe token={bnb} getGoPlusClient={getGoPlusClient} getHoneypotClient={getHoneypotClient} />);

    expect(getGoPlusClient).not.toHaveBeenCalled();
    expect(getHoneypotClient).not.toHaveBeenCalled();
  });

  it('does not read caches, load runtime, or create clients when explicitly disabled', async () => {
    const getGoPlusClient = vi.fn<() => Promise<GoPlusClient>>();
    const getHoneypotClient = vi.fn<() => Promise<HoneypotClient>>();
    setCachedRisk(buildRiskCacheKey(860621, taxedToken.address), {
      is_honeypot: '1',
    });

    render(
      <RiskProbe
        chainId={860621}
        token={{ ...taxedToken, chainId: 860621 }}
        enabled={false}
        getGoPlusClient={getGoPlusClient}
        getHoneypotClient={getHoneypotClient}
      />,
    );

    await waitFor(() => expect(screen.getByTestId('loading').textContent).toBe('false'));
    expect(screen.getByTestId('severity').textContent).toBe('none');
    expect(getGoPlusClient).not.toHaveBeenCalled();
    expect(getHoneypotClient).not.toHaveBeenCalled();
  });

  it('does not load risk clients when both risk caches are hit', async () => {
    const getGoPlusClient = vi.fn<() => Promise<GoPlusClient>>();
    const getHoneypotClient = vi.fn<() => Promise<HoneypotClient>>();
    setCachedRisk(buildRiskCacheKey(56, taxedToken.address), { is_honeypot: '0', trust_list: '1' });
    setCachedHoneypotRisk(buildHoneypotRiskCacheKey(56, taxedToken.address), {
      summary: { risk: 'low', riskLevel: 1 },
      honeypotResult: { isHoneypot: false },
    });

    render(<RiskProbe token={taxedToken} getGoPlusClient={getGoPlusClient} getHoneypotClient={getHoneypotClient} />);

    await waitFor(() => expect(screen.getByTestId('severity').textContent).toBe('low'));
    expect(getGoPlusClient).not.toHaveBeenCalled();
    expect(getHoneypotClient).not.toHaveBeenCalled();
  });

  it('loads both risk clients for non-common token cache misses', async () => {
    const getTokenSecurity = vi.fn(async () => ({ is_honeypot: '1' }));
    const getHoneypotTokenSecurity = vi.fn(async () => ({
      summary: { risk: 'low', riskLevel: 1 },
      honeypotResult: { isHoneypot: false },
    }));
    const getGoPlusClient = vi.fn(async () => ({ getTokenSecurity }) as unknown as GoPlusClient);
    const getHoneypotClient = vi.fn(async () => ({ getTokenSecurity: getHoneypotTokenSecurity }) as unknown as HoneypotClient);

    render(<RiskProbe token={taxedToken} getGoPlusClient={getGoPlusClient} getHoneypotClient={getHoneypotClient} />);

    await waitFor(() => expect(screen.getByTestId('severity').textContent).toBe('critical'));
    expect(getGoPlusClient).toHaveBeenCalledOnce();
    expect(getHoneypotClient).toHaveBeenCalledOnce();
    expect(getTokenSecurity).toHaveBeenCalledWith(56, taxedToken.address);
    expect(getHoneypotTokenSecurity).toHaveBeenCalledWith(56, taxedToken.address);
  });

  it.each([
    ['Arbitrum One', 42161],
    ['X Layer', 196],
  ])('does not load or expose Honeypot risk on %s', async (_networkName, chainId) => {
    const chainToken = { ...taxedToken, chainId };
    const getTokenSecurity = vi.fn(async () => ({ is_honeypot: '0', trust_list: '1' }));
    const getHoneypotTokenSecurity = vi.fn();
    const getGoPlusClient = vi.fn(async () => ({ getTokenSecurity }) as unknown as GoPlusClient);
    const getHoneypotClient = vi.fn(async () => ({
      getTokenSecurity: getHoneypotTokenSecurity,
    }) as unknown as HoneypotClient);

    render(
      <RiskProbe
        chainId={chainId}
        token={chainToken}
        getGoPlusClient={getGoPlusClient}
        getHoneypotClient={getHoneypotClient}
      />,
    );

    await waitFor(() => expect(screen.getByTestId('sources').textContent).toBe('goplus'));
    expect(getTokenSecurity).toHaveBeenCalledWith(chainId, chainToken.address);
    expect(getHoneypotClient).not.toHaveBeenCalled();
    expect(getHoneypotTokenSecurity).not.toHaveBeenCalled();
  });

  it('does not duplicate requests when the same token address is replaced before the first request settles', async () => {
    const pending: Array<(payload: { is_honeypot: string }) => void> = [];
    const getTokenSecurity = vi.fn(
      () =>
        new Promise<{ is_honeypot: string }>((resolve) => {
          pending.push(resolve);
        }),
    );
    const getHoneypotTokenSecurity = vi.fn(async () => ({
      summary: { risk: 'low', riskLevel: 1 },
      honeypotResult: { isHoneypot: false },
    }));
    const getGoPlusClient = vi.fn(async () => ({ getTokenSecurity }) as unknown as GoPlusClient);
    const getHoneypotClient = vi.fn(async () => ({ getTokenSecurity: getHoneypotTokenSecurity }) as unknown as HoneypotClient);

    render(<ReplacedTokenRiskProbe getGoPlusClient={getGoPlusClient} getHoneypotClient={getHoneypotClient} />);

    await waitFor(() => expect(getTokenSecurity).toHaveBeenCalledOnce());
    expect(getHoneypotTokenSecurity).toHaveBeenCalledOnce();
    pending.forEach((resolve) => resolve({ is_honeypot: '0' }));
  });
});
