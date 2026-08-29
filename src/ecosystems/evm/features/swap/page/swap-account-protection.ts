import type { UseSwapSubmitInput } from './swap-submit-runtime';

export function isSwapAccountProtectionCurrent(input: UseSwapSubmitInput): boolean {
  return (input.submitIntent ?? 'swap') !== 'swap'
    || !input.accountProtectionRequired
    || (
      input.accountProtectionReady !== false
      && Boolean(input.accountProtectionIdentity)
      && input.latestAccountAwareOutputIdentityRef?.current === input.accountProtectionIdentity
    );
}
