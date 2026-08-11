import { describe, expect, it } from 'vitest';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import {
  resolveThirdPartyPairTaxBps,
  resolveThirdPartyTokenTaxBps,
} from '../../src/ecosystems/evm/domains/risk/risk-tax';
import type { TokenRiskSummary } from '../../src/ecosystems/evm/domains/risk/token-risk';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';

function risk(input: { goPlus?: string; honeypot?: string; simulationSuccess?: boolean }): TokenRiskSummary {
  return {
    severity: 'low',
    flags: [],
    trusted: false,
    items: [],
    sources: [
      {
        id: 'goplus',
        status: 'success',
        severity: 'low',
        flags: [],
        sellTax: input.goPlus,
        buyTax: input.goPlus,
        taxFormat: 'fraction',
        items: [],
      },
      {
        id: 'honeypot',
        status: 'success',
        severity: 'low',
        flags: [],
        sellTax: input.honeypot,
        buyTax: input.honeypot,
        taxFormat: 'percent',
        simulationSuccess: input.simulationSuccess,
        items: [],
      },
    ],
  };
}

const bnb: Token = { chainId: 56, address: ZERO_ADDRESS, symbol: 'BNB', decimals: 18 };
const token: Token = {
  chainId: 56,
  address: '0x9dC44ae5BE187ECA9e2A67e33f27A4c91cEA1223',
  symbol: 'POWER',
  decimals: 18,
};

describe('third-party risk tax', () => {
  it('normalizes fraction and percent values, then uses the highest valid source', () => {
    expect(resolveThirdPartyTokenTaxBps(risk({ goPlus: '0.0501', honeypot: '7' }), 'buy')).toBe(700);
  });

  it('keeps zero tax valid and uses a single available source', () => {
    expect(resolveThirdPartyTokenTaxBps(risk({ goPlus: '0', honeypot: undefined }), 'sell')).toBe(0);
    expect(resolveThirdPartyTokenTaxBps(risk({ goPlus: undefined, honeypot: '2.5' }), 'sell')).toBe(250);
    expect(resolveThirdPartyTokenTaxBps(risk({ goPlus: '0', honeypot: '2.5' }), 'sell')).toBe(250);
  });

  it('rejects invalid ranges and a failed Honeypot simulation', () => {
    expect(resolveThirdPartyTokenTaxBps(risk({ goPlus: '1.01', honeypot: '2', simulationSuccess: false }), 'buy'))
      .toBeUndefined();
  });

  it('combines tokenIn sell tax with tokenOut buy tax and treats common tokens as zero', () => {
    expect(resolveThirdPartyPairTaxBps({ tokenIn: bnb, tokenOut: token, tokenOutRisk: risk({ goPlus: '0.02', honeypot: '4' }) }))
      .toMatchObject({ buyTaxBps: 400, sellTaxBps: 400 });
  });
});
