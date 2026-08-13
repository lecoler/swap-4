import { t } from '../../../../../shared/i18n';
import type { UseSwapSubmitInput } from './swap-submit-runtime';
import { buildExpectedSwapSubmitQuoteKey } from './swap-submit-quote-key';

export const ROUTEFI_SUBMIT_WAIT_MS = 15_000;

export function routeFiSubmitContextKey(input: UseSwapSubmitInput): string {
  const activeAmount = input.editedSide === 'pay' ? input.payAmount : input.receiveAmount;
  const keyParts = [
    input.chainId,
    input.wallet?.account,
    input.tokenIn?.address,
    input.tokenOut?.address,
    input.editedSide,
    activeAmount,
  ];
  if (input.routeFiRecipient) keyParts.push(input.routeFiRecipient);
  return keyParts.join(':').toLowerCase();
}

export function hasExecutableRouteFiQuote(input: UseSwapSubmitInput): boolean {
  const expectedQuoteKey = buildExpectedSwapSubmitQuoteKey(input);
  return Boolean(
    expectedQuoteKey
      && input.currentQuoteKey === expectedQuoteKey
      && input.executablePreviewKey === expectedQuoteKey
      && input.preview
      && input.quoteResult?.sourceId === 'routefi'
      && input.quoteResult.requestKey === expectedQuoteKey,
  );
}

export async function waitForExecutableRouteFiQuote(
  getCurrent: () => UseSwapSubmitInput,
  expectedContextKey: string,
  deadline = Date.now() + ROUTEFI_SUBMIT_WAIT_MS,
): Promise<boolean> {
  let requestedQuoteKey = '';
  while (Date.now() < deadline) {
    const current = getCurrent();
    if (routeFiSubmitContextKey(current) !== expectedContextKey) return false;
    if (hasExecutableRouteFiQuote(current)) return true;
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

export async function prepareRouteFiQuoteSubmit(
  getCurrent: () => UseSwapSubmitInput,
  deadline = Date.now() + ROUTEFI_SUBMIT_WAIT_MS,
): Promise<boolean> {
  const initial = getCurrent();
  const expectedContextKey = routeFiSubmitContextKey(initial);
  const ready = await waitForExecutableRouteFiQuote(getCurrent, expectedContextKey, deadline);
  if (!ready && routeFiSubmitContextKey(getCurrent()) === expectedContextKey) {
    getCurrent().setStatus('previewReady');
    getCurrent().setError(t('Latest quote refresh timed out. Please retry.'));
  }
  return ready;
}

export async function preparePostApprovalRouteFiSubmit(
  getCurrent: () => UseSwapSubmitInput,
  deadline = Date.now() + ROUTEFI_SUBMIT_WAIT_MS,
): Promise<boolean> {
  const initial = getCurrent();
  const expectedContextKey = routeFiSubmitContextKey(initial);
  const quoteReady = await waitForExecutableRouteFiQuote(
    getCurrent,
    expectedContextKey,
    deadline,
  );
  if (!quoteReady) {
    if (routeFiSubmitContextKey(getCurrent()) === expectedContextKey) {
      getCurrent().setStatus('previewReady');
      getCurrent().setError(t('Latest quote refresh timed out. Please retry.'));
    }
    return false;
  }

  while (Date.now() < deadline) {
    const current = getCurrent();
    if (routeFiSubmitContextKey(current) !== expectedContextKey) return false;
    // receipt 后不仅要等 executable quote，还要等同一 allowance revision 派生出的
    // final decision。否则 controller 会先结束，旧 required plan 会再次覆盖 CTA。
    const accountProtectionReady = current.submitIntent !== 'swap'
      || !current.accountProtectionRequired
      || (
        current.accountProtectionReady !== false
        && (current.accountProtectionExpiresAt === undefined || current.accountProtectionExpiresAt > Date.now())
      );
    if (current.allowanceReady !== false && accountProtectionReady && current.finalQuote) return true;
    await new Promise<void>((resolve) => window.setTimeout(resolve, 16));
  }

  const current = getCurrent();
  if (routeFiSubmitContextKey(current) === expectedContextKey) {
    current.setStatus('previewReady');
    current.setError(t('Trade preparation timed out. Please retry.'));
  }
  return false;
}
