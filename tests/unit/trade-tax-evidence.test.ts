import { describe, expect, it } from 'vitest';
import { resolveTradeSlippage } from '../../src/ecosystems/evm/domains/trading/tax-evidence';

describe('共同自动滑点规则', () => {
  it.each([
    [0, 100], [375, 475], [7900, 8000], [7901, 8001], [10000, 10100],
  ])('原始税率 %s 仅加一次缓冲，保留超限原值', (bps, expected) => {
    const result = resolveTradeSlippage({ enabled: true, manualBps: 50,
      totalTax: { bps, source: 'path-simulation' }, thirdPartyTaxBps: 0 });
    expect(result.slippageBps).toBe(expected);
    expect(result.blocked).toBe(expected > 8000 ? 'slippage-too-high' : undefined);
  });
  it('总税率优先，第三方有独立来源，失败回退不加缓冲', () => {
    expect(resolveTradeSlippage({ enabled: true, manualBps: 50,
      totalTax: { bps: 200, source: 'internal' }, thirdPartyTaxBps: 700 }))
      .toMatchObject({ slippageBps: 300, source: 'internal' });
    expect(resolveTradeSlippage({ enabled: true, manualBps: 50, thirdPartyTaxBps: 0 }))
      .toMatchObject({ slippageBps: 100, source: 'third-party' });
    expect(resolveTradeSlippage({ enabled: true, manualBps: 50 }))
      .toEqual({ slippageBps: 50, source: 'manual-fallback' });
  });
  it.each([NaN, Infinity, -1, 10001])('拒绝无效税率 %s', (bps) => {
    expect(resolveTradeSlippage({ enabled: true, manualBps: 50,
      totalTax: { bps, source: 'path-simulation' } }).source).toBe('manual-fallback');
  });
  it('明确阻断不能通过第三方零税或手动回退绕过；主动手动保留设置', () => {
    expect(resolveTradeSlippage({ enabled: true, manualBps: 50, thirdPartyTaxBps: 0,
      blocked: 'zero-output' })).toMatchObject({ source: 'blocked', blocked: 'zero-output' });
    expect(resolveTradeSlippage({ enabled: false, manualBps: 50,
      totalTax: { bps: 9000, source: 'account-simulation' } }))
      .toEqual({ slippageBps: 50, source: 'manual' });
  });
});
