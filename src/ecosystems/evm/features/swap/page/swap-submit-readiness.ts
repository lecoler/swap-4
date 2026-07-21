import { t } from '../../../../../shared/i18n';
import type { UseSwapSubmitInput } from './swap-submit-runtime';

const READINESS_POLL_INTERVAL_MS = 16;

function readinessReady(input: UseSwapSubmitInput): boolean {
  return [
    input.balanceReady,
    input.allowanceReady,
    input.capabilityReady,
    input.gasPriceReady,
  ].every((value) => value !== false);
}

export async function waitForExistingSubmitReadiness(
  getCurrent: () => UseSwapSubmitInput,
  deadline = Date.now() + 15_000,
): Promise<boolean> {
  while (Date.now() <= deadline) {
    if (readinessReady(getCurrent())) return true;
    await new Promise<void>((resolve) => window.setTimeout(resolve, READINESS_POLL_INTERVAL_MS));
  }
  const current = getCurrent();
  current.setStatus('previewReady');
  current.setError(t('Trade preparation timed out. Please retry.'));
  return false;
}
