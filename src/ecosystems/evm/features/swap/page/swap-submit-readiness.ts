import { t } from '../../../../../shared/i18n';
import type { QuoteSourceId } from '../../../domains/quotes/quote-source';
import { hasInsufficientSwapBalance } from '../tx/swap-action-model';
import type { UseSwapSubmitInput } from './swap-submit-runtime';
import { buildExpectedSwapSubmitQuoteKey } from './swap-submit-quote-key';

const READINESS_POLL_INTERVAL_MS = 16;
export const POST_APPROVAL_SUBMIT_WAIT_MS = 15_000;

function submitContextKey(input: UseSwapSubmitInput): string {
  const activeAmount = input.editedSide === 'pay' ? input.payAmount : input.receiveAmount;
  return [
    input.chainId,
    input.wallet?.account?.toLowerCase() ?? '',
    input.tokenIn?.address.toLowerCase() ?? '',
    input.tokenOut?.address.toLowerCase() ?? '',
    input.editedSide,
    activeAmount,
    input.routeFiRecipient?.toLowerCase() ?? '',
    input.internalIntentKey ?? '',
  ].join(':');
}

function hasExecutableSubmitQuote(input: UseSwapSubmitInput, expectedSourceId?: QuoteSourceId): boolean {
  const expectedQuoteKey = buildExpectedSwapSubmitQuoteKey(input);
  return Boolean(
    expectedQuoteKey
    && input.currentQuoteKey === expectedQuoteKey
    && input.executablePreviewKey === expectedQuoteKey
    && input.preview
    && input.quoteResult?.requestKey === expectedQuoteKey
    && (!expectedSourceId || input.quoteResult.sourceId === expectedSourceId),
  );
}

function readinessReady(input: UseSwapSubmitInput): boolean {
  const accountProtectionReady = input.submitIntent !== 'swap'
    || !input.accountProtectionRequired
    || input.accountProtectionReady !== false;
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

export async function preparePostApprovalSwapSubmit(
  getCurrent: () => UseSwapSubmitInput,
  expectedSourceId?: QuoteSourceId,
  deadline = Date.now() + POST_APPROVAL_SUBMIT_WAIT_MS,
): Promise<boolean> {
  const expectedContextKey = submitContextKey(getCurrent());
  let requestedQuoteKey = '';
  while (Date.now() < deadline) {
    const current = getCurrent();
    if (submitContextKey(current) !== expectedContextKey) return false;
    const expectedQuoteKey = buildExpectedSwapSubmitQuoteKey(current);
    const quoteReady = hasExecutableSubmitQuote(current, expectedSourceId);
    const accountProtectionReady = current.submitIntent !== 'swap'
      || !current.accountProtectionRequired
      || current.accountProtectionReady !== false;
    if (
      quoteReady
      && current.allowanceReady !== false
      && accountProtectionReady
      && current.finalQuote
    ) return true;
    if (!quoteReady && expectedQuoteKey && requestedQuoteKey !== expectedQuoteKey) {
      requestedQuoteKey = expectedQuoteKey;
      current.setStatus('previewLoading');
      current.requestExecutableQuoteRefresh(expectedQuoteKey);
    }
    await new Promise<void>((resolve) => window.setTimeout(resolve, READINESS_POLL_INTERVAL_MS));
  }

  const current = getCurrent();
  if (submitContextKey(current) === expectedContextKey) {
    current.setStatus('previewReady');
    current.setError(t('Trade preparation timed out. Please retry.'));
  }
  return false;
}
