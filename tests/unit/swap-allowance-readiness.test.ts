import { describe, expect, it } from 'vitest';
import type { QuoteResult } from '../../src/ecosystems/evm/domains/quotes/quote-source';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';
import {
  buildSwapAllowanceReadinessKey,
  resolveSwapAllowanceContext,
  resolveSwapAllowanceReadinessKey,
  shouldPreloadOnchainAllowance,
} from '../../src/ecosystems/evm/features/swap/page/swap-allowance-readiness';

const owner = '0x1111111111111111111111111111111111111111' as const;
const token: Token = {
  chainId: 56,
  address: '0x2222222222222222222222222222222222222222',
  symbol: 'TEST',
  decimals: 18,
};
const spender = '0x3333333333333333333333333333333333333333' as const;

function quote(requestKey: string): QuoteResult {
  return { presentation: { market: 'ordinary', executionKind: 'onchain', revision: 'fixture', approvalSpender: spender },
    sourceId: 'routefi',
    requestKey,
    inputAmount: requestKey,
    outputAmount: '1',
    routeLabel: 'fixture',
    routeTokens: [token.address],
    raw: {
      config: { enabled: true, contracts: { swapExecutor: spender } },
    },
  } as QuoteResult;
}

function v2Quote(requestKey: string): QuoteResult {
  return {
    sourceId: 'evm-v2-child',
    presentation: { market: 'ordinary', executionKind: 'router', revision: 'fixture', approvalSpender: spender },
    requestKey,
    inputAmount: requestKey,
    outputAmount: '1',
    routeLabel: 'fixture',
    routeTokens: [token.address],
    raw: {
      kind: 'evm-v2-child',
      contracts: { contract: spender },
    },
  } as QuoteResult;
}

describe('swap allowance readiness key', () => {
  it('loads the RouteFi allowance runtime only for an enabled ready ERC20 context', () => {
    const base = {
      activeSwapMode: 'routefi' as const,
      owner,
      token,
      onchainEnabled: true,
      selectionPoolTypeKey: '56:pool',
      selectionPoolKindReadyKey: '56:pool',
    };

    expect(shouldPreloadOnchainAllowance(base)).toBe(true);
    expect(shouldPreloadOnchainAllowance({ ...base, owner: undefined })).toBe(false);
    expect(shouldPreloadOnchainAllowance({
      ...base,
      token: { ...token, address: '0x0000000000000000000000000000000000000000' },
    })).toBe(false);
    expect(shouldPreloadOnchainAllowance({ ...base, activeSwapMode: 'fourmeme' })).toBe(false);
    expect(shouldPreloadOnchainAllowance({ ...base, onchainEnabled: false })).toBe(false);
    expect(shouldPreloadOnchainAllowance({ ...base, selectionPoolKindReadyKey: '' })).toBe(false);
  });

  it('preloads a Unified profile spender before pool classification completes', () => {
    const base = {
      activeSwapMode: 'fourmeme' as const,
      owner,
      token,
      onchainEnabled: true,
      unified: true,
      selectionPoolTypeKey: '56:pool',
      selectionPoolKindReadyKey: '',
    };

    expect(shouldPreloadOnchainAllowance(base)).toBe(true);
    expect(shouldPreloadOnchainAllowance({ ...base, unified: false })).toBe(false);
    expect(shouldPreloadOnchainAllowance({ ...base, owner: undefined })).toBe(false);
  });

  it('stays stable when only the quote amount and request key change', () => {
    const first = buildSwapAllowanceReadinessKey({ chainId: 56, owner, token, quote: quote('1') });
    const second = buildSwapAllowanceReadinessKey({ chainId: 56, owner, token, quote: quote('2') });

    expect(second).toBe(first);
    expect(first).toBe(`56:${owner}:${token.address}:${spender}`);
  });

  it('keeps the ready key while the next amount quote is loading for the same token context', () => {
    const readyKey = buildSwapAllowanceReadinessKey({ chainId: 56, owner, token, quote: quote('1') });

    expect(resolveSwapAllowanceReadinessKey({
      chainId: 56,
      owner,
      token,
      previousReadyKey: readyKey,
    })).toBe(readyKey);
    expect(resolveSwapAllowanceReadinessKey({
      chainId: 56,
      owner,
      token: { ...token, address: '0x4444444444444444444444444444444444444444' },
      previousReadyKey: readyKey,
    })).toBe('');
    expect(resolveSwapAllowanceReadinessKey({
      chainId: 8453,
      owner,
      token,
      previousReadyKey: readyKey,
    })).toBe('');
    expect(resolveSwapAllowanceReadinessKey({
      chainId: 56,
      owner: '0x5555555555555555555555555555555555555555',
      token,
      previousReadyKey: readyKey,
    })).toBe('');
  });

  it('builds V2 ERC-20 readiness from its own router spender', () => {
    const currentQuote = v2Quote('1');
    const allowanceContext = resolveSwapAllowanceContext({
      chainId: 56,
      owner,
      token,
      quote: currentQuote,
    });
    const allowanceReadinessKey = buildSwapAllowanceReadinessKey({
      chainId: 56,
      owner,
      token,
      quote: currentQuote,
    });

    expect(allowanceContext).toEqual({
      chainId: 56,
      account: owner,
      token: token.address,
      spender,
    });
    expect(allowanceReadinessKey).toBe(`56:${owner}:${token.address}:${spender}`);
  });
});
