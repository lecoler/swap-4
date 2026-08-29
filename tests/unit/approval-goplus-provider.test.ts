import { describe, expect, it, vi } from 'vitest';
import {
  GoPlusApprovalClient,
  isGoPlusApprovalDiscoverySupported,
  parseGoPlusApprovalResponse,
} from '../../src/ecosystems/evm/features/approval-management/goplus-approval-provider';

const account = '0x1111111111111111111111111111111111111111' as const;
const token = '0x2222222222222222222222222222222222222222' as const;
const spender = '0x3333333333333333333333333333333333333333' as const;

function response(code = 1) {
  return {
    code,
    message: code === 1 ? 'ok' : 'partial data obtained',
    result: [{
      token_address: token,
      chain_id: '56',
      token_name: 'Example Token',
      token_symbol: 'EXM',
      decimals: 18,
      balance: '1',
      is_open_source: 1,
      malicious_address: 0,
      malicious_behavior: [] as string[],
      approved_list: [{
        approved_amount: 'Unlimited',
        approved_contract: spender,
        approved_time: 1_700_000_000,
        address_info: {
          contract_name: 'Unknown Router',
          doubt_list: '1',
          trust_list: '0',
          malicious_behavior: [] as string[],
        },
      }],
    }],
  };
}

describe('GoPlus approval provider', () => {
  it('only enables chains verified for the approval endpoint', () => {
    expect([1, 56, 42161, 8453].every(isGoPlusApprovalDiscoverySupported)).toBe(true);
    expect([196, 4663, 860621].some(isGoPlusApprovalDiscoverySupported)).toBe(false);
  });

  it('normalizes addresses, ignores provider allowance values and maps risk flags', () => {
    const parsed = parseGoPlusApprovalResponse(response(), 56);

    expect(parsed.status).toBe('complete');
    expect(parsed.candidates).toEqual([expect.objectContaining({
      key: `56:${token}:${spender}`,
      risk: 'risky',
      riskReasons: [{ kind: 'spender-doubt-list' }],
      approvedAt: 1_700_000_000,
      token: expect.objectContaining({ address: token, symbol: 'EXM', decimals: 18 }),
      spender: expect.objectContaining({
        address: spender,
        label: 'Unknown Router',
        trustLevel: 'unknown',
      }),
    })]);
    expect(JSON.stringify(parsed)).not.toContain('Unlimited');
  });

  it('keeps an externally clear approval unknown because only builtin spenders are trusted as safe', () => {
    const clearResponse = response();
    clearResponse.result[0].approved_list[0].address_info.doubt_list = '0';

    expect(parseGoPlusApprovalResponse(clearResponse, 56).candidates[0]).toMatchObject({
      risk: 'unknown',
      riskReasons: [],
    });
  });

  it('preserves sanitized provider risk behavior details for user-facing explanations', () => {
    const riskyResponse = response();
    riskyResponse.result[0].malicious_behavior = ['phishing_activities', ' phishing_activities '];
    riskyResponse.result[0].approved_list[0].address_info.malicious_behavior = ['blacklist_doubt'];

    expect(parseGoPlusApprovalResponse(riskyResponse, 56).candidates[0]?.riskReasons).toEqual([
      { kind: 'token-malicious-behavior', detail: 'phishing_activities' },
      { kind: 'spender-doubt-list' },
      { kind: 'spender-malicious-behavior', detail: 'blacklist_doubt' },
    ]);
  });

  it('accepts partial data but marks it for the generic partial-data warning', () => {
    const parsed = parseGoPlusApprovalResponse(response(2), 56);
    expect(parsed.status).toBe('partial');
    expect(parsed.candidates).toHaveLength(1);
  });

  it('rejects malformed and cross-chain records', () => {
    const malformed = response();
    malformed.result[0].chain_id = '1';
    Object.assign(malformed.result[0].approved_list[0], { approved_contract: 'not-an-address' });

    expect(parseGoPlusApprovalResponse(malformed, 56).candidates).toEqual([]);
  });

  it('calls the public endpoint without an Authorization header', async () => {
    const fetcher = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(
      async () => new Response(JSON.stringify(response()), { status: 200 }),
    );
    const client = new GoPlusApprovalClient('https://api.gopluslabs.io/api/v2', fetcher);

    await client.getTokenApprovals(56, account);

    expect(fetcher).toHaveBeenCalledOnce();
    const [url, init] = fetcher.mock.calls[0];
    expect(url).toBe(
      `https://api.gopluslabs.io/api/v2/token_approval_security/56?addresses=${account}`,
    );
    expect(new Headers(init?.headers).has('Authorization')).toBe(false);
  });

  it('preserves the browser receiver when using the default fetch implementation', async () => {
    const fetcher = vi.fn(function browserFetch(this: unknown) {
      if (this !== globalThis) throw new TypeError('Illegal invocation');
      return Promise.resolve(new Response(JSON.stringify(response()), { status: 200 }));
    });
    vi.stubGlobal('fetch', fetcher);

    try {
      await new GoPlusApprovalClient().getTokenApprovals(56, account);
      expect(fetcher).toHaveBeenCalledOnce();
      expect(fetcher.mock.contexts[0]).toBe(globalThis);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
