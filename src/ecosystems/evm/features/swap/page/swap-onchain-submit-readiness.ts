import { swapSubmitContextKey } from './swap-submit-context';
import { t } from '../../../../../shared/i18n';
import type { UseSwapSubmitInput } from './swap-submit-runtime';
import { buildExpectedSwapSubmitQuoteKey } from './swap-submit-quote-key';
import { isOnchainTradeQuote } from '../../../domains/quotes/quote-source';
import { isSwapAccountProtectionCurrent } from './swap-account-protection';

export const ONCHAIN_SUBMIT_WAIT_MS = 15_000;

export function hasExecutableOnchainQuote(input: UseSwapSubmitInput): boolean {
  const expectedQuoteKey = buildExpectedSwapSubmitQuoteKey(input);
  return Boolean(
    expectedQuoteKey
      && input.currentQuoteKey === expectedQuoteKey
      && input.executablePreviewKey === expectedQuoteKey
      && input.preview
      && isOnchainTradeQuote(input.quoteResult)
      && input.quoteResult.requestKey === expectedQuoteKey,
  );
}

export async function waitForExecutableOnchainQuote(
  getCurrent: () => UseSwapSubmitInput,
  expectedContextKey: string,
  deadline = Date.now() + ONCHAIN_SUBMIT_WAIT_MS,
): Promise<boolean> {
  let requestedQuoteKey = '';
  while (Date.now() < deadline) {
    const current = getCurrent();
    if (swapSubmitContextKey(current) !== expectedContextKey) return false;
    if (hasExecutableOnchainQuote(current)) return true;
    const expectedQuoteKey = buildExpectedSwapSubmitQuoteKey(current);
    if (expectedQuoteKey && requestedQuoteKey !== expectedQuoteKey) {
      requestedQuoteKey = expectedQuoteKey;
      current.setStatus('previewLoading');
      current.requestExecutableQuoteRefresh(expectedQuoteKey);
    }
    await new Promise<void>((resolve) => window.setTimeout(resolve, 16));
  }
  return false;
}

export async function prepareOnchainQuoteSubmit(
  getCurrent: () => UseSwapSubmitInput,
  deadline = Date.now() + ONCHAIN_SUBMIT_WAIT_MS,
): Promise<boolean> {
  const initial = getCurrent();
  const expectedContextKey = swapSubmitContextKey(initial);
  const ready = await waitForExecutableOnchainQuote(getCurrent, expectedContextKey, deadline);
  if (!ready && swapSubmitContextKey(getCurrent()) === expectedContextKey) {
    getCurrent().setStatus('previewReady');
    getCurrent().setError(t('Latest quote refresh timed out. Please retry.'));
  }
  return ready;
}

export async function preparePostApprovalOnchainSubmit(
  getCurrent: () => UseSwapSubmitInput,
  deadline = Date.now() + ONCHAIN_SUBMIT_WAIT_MS,
): Promise<boolean> {
  const initial = getCurrent();
  const expectedContextKey = swapSubmitContextKey(initial);
  const quoteReady = await waitForExecutableOnchainQuote(
    getCurrent,
    expectedContextKey,
    deadline,
  );
  if (!quoteReady) {
    if (swapSubmitContextKey(getCurrent()) === expectedContextKey) {
      getCurrent().setStatus('previewReady');
      getCurrent().setError(t('Latest quote refresh timed out. Please retry.'));
    }
    return false;
  }

  while (Date.now() < deadline) {
    const current = getCurrent();
    if (swapSubmitContextKey(current) !== expectedContextKey) return false;
    // 标准链上报价与 receipt 后 allowance/final decision 是两个连续阶段。
    // 报价一旦通过同上下文校验就应被本次提交会话认领，避免后续静默刷新清空
    // 瞬时 quote 状态后反复重启第一阶段并最终耗尽等待窗口。
    if (
      current.allowanceReady !== false
      && isSwapAccountProtectionCurrent(current)
      && current.finalQuote
    ) return true;
    await new Promise<void>((resolve) => window.setTimeout(resolve, 16));
  }

  const current = getCurrent();
  if (swapSubmitContextKey(current) === expectedContextKey) {
    current.setStatus('previewReady');
    current.setError(t('Trade preparation timed out. Please retry.'));
  }
  return false;
}
