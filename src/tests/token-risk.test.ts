import { describe, expect, it } from 'vitest';
import { vi } from 'vitest';
import { GoPlusClient } from '../risk/goplus';
import { summarizeTokenRisk } from '../risk/token-risk';

describe('token risk summary', () => {
  it('calls the GoPlus token security endpoint shape', async () => {
    const fetcher = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ result: {} }), { status: 200 }),
    );
    const client = new GoPlusClient('https://api.gopluslabs.io/api/v1', fetcher);

    await client.getTokenSecurity(56, '0x55d398326f99059ff775485246999027b3197955');

    expect(fetcher).toHaveBeenCalledWith(
      'https://api.gopluslabs.io/api/v1/token_security/56?contract_addresses=0x55d398326f99059ff775485246999027b3197955',
    );
  });

  it('returns unknown when third-party risk data is missing', () => {
    expect(summarizeTokenRisk(null).severity).toBe('unknown');
  });

  it('marks honeypot as critical', () => {
    const summary = summarizeTokenRisk({ is_honeypot: '1', buy_tax: '0.05', sell_tax: '0.1' });

    expect(summary.severity).toBe('critical');
    expect(summary.flags).toContain('疑似貔貅盘');
    expect(summary.buyTax).toBe('0.05');
  });

  it('marks multiple medium flags as high', () => {
    const summary = summarizeTokenRisk({ is_proxy: '1', is_mintable: '1' });

    expect(summary.severity).toBe('high');
  });
});
