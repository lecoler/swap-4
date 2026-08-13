import { t } from '../../../../../shared/i18n';
import { hasInsufficientSwapBalance } from '../tx/swap-action-model';
import type { UseSwapSubmitInput } from './swap-submit-runtime';

const READINESS_POLL_INTERVAL_MS = 16;

function readinessReady(input: UseSwapSubmitInput): boolean {
  const accountProtectionReady = input.submitIntent !== 'swap'
    || !input.accountProtectionRequired
    || (
      input.accountProtectionReady !== false
      && (input.accountProtectionExpiresAt === undefined || input.accountProtectionExpiresAt > Date.now())
    );
  return [
    input.balanceReady,
    input.allowanceReady,
    input.capabilityReady,
    input.gasPriceReady,
    accountProtectionReady,
  ].every((value) => value !== false);
}

export async function waitForExistingSubmitReadiness(
  getCurrent: () => UseSwapSubmitInput,
  deadline = Date.now() + 15_000,
): Promise<boolean> {
  while (Date.now() <= deadline) {
    const current = getCurrent();
    if (readinessReady(current)) {
      // 用户可以在余额读取中表达提交意图；读取完成后必须在构造交易和 Gas 预估前
      // 使用同一份当前金额重新校验，不能把余额不足留给合约 revert。
      if (hasInsufficientSwapBalance(current.payAmount, current.payBalance)) {
        current.setStatus('previewReady');
        current.setError('');
        return false;
      }
      return true;
    }
    await new Promise<void>((resolve) => window.setTimeout(resolve, READINESS_POLL_INTERVAL_MS));
  }
  const current = getCurrent();
  current.setStatus('previewReady');
  current.setError(t('Trade preparation timed out. Please retry.'));
  return false;
}
