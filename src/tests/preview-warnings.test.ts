import { describe, expect, it } from 'vitest';
import { userFacingPreviewWarnings } from '../routefi/preview-warnings';

describe('preview warnings', () => {
  it('hides non-actionable RouteFi technical notices', () => {
    const warnings = userFacingPreviewWarnings([
      'Preview quote is not signed and does not include calldata.',
      'Preview quote is bucketed; final quote will use exact amountIn.',
      'Fast route mode returned early; background exploration may update future quotes.',
      'Final signed quote re-quotes the selected route before signing.',
      'Route memory was used; final quote will re-quote exact route.',
      'Desired-output preview uses exact-input execution; final output may be greater than requested amountOut.',
      'antiAbuseRiskLevel=LOW',
      'antiAbuseTrustLevel=SESSION_VERIFIED',
      'antiAbuseDegraded=false',
      'antiAbuseReason=OK',
    ]);

    expect(warnings).toEqual([]);
  });

  it('keeps actionable risk warnings in Chinese', () => {
    const warnings = userFacingPreviewWarnings([
      'antiAbuseRiskLevel=MEDIUM',
      'antiAbuseDegraded=true',
      'antiAbuseReason=RATE_LIMITED',
      'liquidity is low',
    ]);

    expect(warnings).toEqual([
      '当前交易触发风控复核，提交前会重新校验。',
      '风控服务暂时降级，提交前会重新校验。',
      '风控提示：RATE_LIMITED',
      'liquidity is low',
    ]);
  });
});
