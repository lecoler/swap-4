import { describe, expect, it } from 'vitest';
import {
  combinePairTax,
  commonTokenTaxResult,
  type HandlerTaxResult,
} from '../../src/ecosystems/evm/domains/handler/handler-tax';
import {
  grossUpRouteFiExactOutput,
  isRouteFiTaxCompensatedExactOutput,
} from '../../src/ecosystems/evm/domains/routefi/onchain/exact-output-compat';

const trustedTokenTax: HandlerTaxResult = {
  status: 'success',
  buyTaxBps: 280,
  sellTaxBps: 280,
  transferTaxBps: 0,
  failedStage: 0,
  statusBits: 7,
  freshness: 'fresh',
  readiness: 'trusted-exact',
};

const partialTrustedBuyTax: HandlerTaxResult = {
  status: 'failed',
  buyTaxBps: 100,
  sellTaxBps: null,
  transferTaxBps: 0,
  failedStage: 2,
  statusBits: 5,
  freshness: 'fresh',
  readiness: 'trusted-exact',
};

describe('RouteFi taxed Exact Output compatibility', () => {
  it('rounds the gross target up so the requested net amount is never underfunded', () => {
    const requested = 57_072_347_492_000_000_000n;

    expect(grossUpRouteFiExactOutput(requested, 280)).toBe(58_716_406_884_773_662_552n);
  });

  it('accepts a trusted tax identity with a separately supplied market buffer', () => {
    const input = {
      quoteSide: 'exactOut' as const,
      slippageBps: 100,
      exactOutTaxBps: 280,
    };

    expect(isRouteFiTaxCompensatedExactOutput(input)).toBe(true);
  });

  it('certifies only fresh trusted Handler pair evidence for execution', () => {
    const pairTax = combinePairTax({
      tokenInTax: commonTokenTaxResult(),
      tokenOutTax: trustedTokenTax,
    });

    expect(pairTax.trustedBuyTaxBps).toBe(280);
  });

  it('certifies a completed buy stage when an unrelated sell stage failed', () => {
    const pairTax = combinePairTax({
      tokenInTax: commonTokenTaxResult(),
      tokenOutTax: partialTrustedBuyTax,
    });

    expect(pairTax).toMatchObject({
      status: 'failed',
      buyTaxBps: 100,
      sellTaxBps: null,
      trustedBuyTaxBps: 100,
    });
  });

  it('does not put bootstrap, stale, zero, or incomplete directional evidence into executable identity', () => {
    const resolve = (overrides: Partial<HandlerTaxResult>) => combinePairTax({
      tokenInTax: commonTokenTaxResult(),
      tokenOutTax: { ...trustedTokenTax, ...overrides },
    }).trustedBuyTaxBps;

    expect(resolve({ readiness: 'bootstrap' })).toBeUndefined();
    expect(resolve({ freshness: 'stale' })).toBeUndefined();
    expect(resolve({ freshness: undefined })).toBeUndefined();
    expect(resolve({ buyTaxBps: 0 })).toBeUndefined();
    expect(resolve({ status: 'failed', failedStage: 2, statusBits: 4 })).toBeUndefined();
  });
});
