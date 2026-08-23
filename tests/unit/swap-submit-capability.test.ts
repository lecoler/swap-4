import { describe, expect, it } from 'vitest';
import { resolveSwapSubmitCapabilityReady } from '../../src/ecosystems/evm/features/swap/page/swap-submit-capability';

describe('swap submit capability readiness', () => {
  it('does not block an already-authorized sell while wallet batch capability is still loading', () => {
    expect(resolveSwapSubmitCapabilityReady({
      finalQuoteNeedApprove: false,
      atomicApprovalBatchEligible: true,
      gasSavingChecking: true,
    })).toBeUndefined();
  });

  it('waits for capability only when approve and swap may be batched', () => {
    expect(resolveSwapSubmitCapabilityReady({
      finalQuoteNeedApprove: true,
      atomicApprovalBatchEligible: true,
      gasSavingChecking: true,
    })).toBe(false);
    expect(resolveSwapSubmitCapabilityReady({
      finalQuoteNeedApprove: true,
      atomicApprovalBatchEligible: true,
      gasSavingChecking: false,
    })).toBe(true);
  });
});
