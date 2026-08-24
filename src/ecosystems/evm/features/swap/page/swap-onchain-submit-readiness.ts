import { t } from '../../../../../shared/i18n';
import type { UseSwapSubmitInput } from './swap-submit-runtime';
import { buildExpectedSwapSubmitQuoteKey } from './swap-submit-quote-key';
import { isOnchainStandardQuoteSourceId } from '../../../domains/quotes/quote-source';

export const ONCHAIN_SUBMIT_WAIT_MS = 15_000;

export function onchainSubmitContextKey(input: UseSwapSubmitInput): string {
  const activeAmount = input.editedSide === 'pay' ? input.payAmount : input.receiveAmount;
  const keyParts = [
    input.chainId,
    input.wallet?.account,
    input.tokenIn?.address,
    input.tokenOut?.address,
    input.editedSide,
    activeAmount,
  ];
  if (input.onchainRecipient) keyParts.push(input.onchainRecipient);
  return keyParts.join(':').toLowerCase();
}

export function hasExecutableOnchainQuote(input: UseSwapSubmitInput): boolean {
  const expectedQuoteKey = buildExpectedSwapSubmitQuoteKey(input);
  return Boolean(
    expectedQuoteKey
      && input.currentQuoteKey === expectedQuoteKey
      && input.executablePreviewKey === expectedQuoteKey
      && input.preview
      && isOnchainStandardQuoteSourceId(input.quoteResult?.sourceId)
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
    if (onchainSubmitContextKey(current) !== expectedContextKey) return false;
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
  const expectedContextKey = onchainSubmitContextKey(initial);
  const ready = await waitForExecutableOnchainQuote(getCurrent, expectedContextKey, deadline);
  if (!ready && onchainSubmitContextKey(getCurrent()) === expectedContextKey) {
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
  const expectedContextKey = onchainSubmitContextKey(initial);
  const quoteReady = await waitForExecutableOnchainQuote(
    getCurrent,
    expectedContextKey,
    deadline,
  );
  if (!quoteReady) {
    if (onchainSubmitContextKey(getCurrent()) === expectedContextKey) {
      getCurrent().setStatus('previewReady');
      getCurrent().setError(t('Latest quote refresh timed out. Please retry.'));
    }
    return false;
  }

  while (Date.now() < deadline) {
    const current = getCurrent();
    if (onchainSubmitContextKey(current) !== expectedContextKey) return false;
    // 标准链上报价与 receipt 后 allowance/final decision 是两个连续阶段。
    // 报价一旦通过同上下文校验就应被本次提交会话认领，避免后续静默刷新清空
    // 瞬时 quote 状态后反复重启第一阶段并最终耗尽等待窗口。
    const accountProtectionReady = current.submitIntent !== 'swap'
      || !current.accountProtectionRequired
      || current.accountProtectionReady !== false;
    if (current.allowanceReady !== false && accountProtectionReady && current.finalQuote) return true;
    await new Promise<void>((resolve) => window.setTimeout(resolve, 16));
  }

  const current = getCurrent();
  if (onchainSubmitContextKey(current) === expectedContextKey) {
    current.setStatus('previewReady');
    current.setError(t('Trade preparation timed out. Please retry.'));
  }
  return false;
}
