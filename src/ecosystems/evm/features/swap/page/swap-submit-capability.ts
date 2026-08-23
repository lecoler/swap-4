export function resolveSwapSubmitCapabilityReady(input: {
  finalQuoteNeedApprove: boolean;
  atomicApprovalBatchEligible: boolean;
  gasSavingChecking: boolean;
}): boolean | undefined {
  if (!input.finalQuoteNeedApprove || !input.atomicApprovalBatchEligible) return undefined;
  return !input.gasSavingChecking;
}
