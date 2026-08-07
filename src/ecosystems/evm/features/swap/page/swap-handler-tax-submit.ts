import { t } from '../../../../../shared/i18n';
import type { HandlerTaxResult } from '../../../domains/handler/handler-tax-rules';
import type { UseSwapSubmitInput } from './swap-submit-runtime';
import {
  waitForPendingRouteFiPairHandlerTax,
  waitForRouteFiPairHandlerTax,
} from './handler-tax-runtime';
import {
  routeFiSubmitContextKey,
  ROUTEFI_SUBMIT_WAIT_MS,
  waitForExecutableRouteFiQuote,
} from './swap-routefi-submit-readiness';

const HANDLER_TAX_SUBMIT_WAIT_MS = ROUTEFI_SUBMIT_WAIT_MS;

function handlerTaxRequestKey(input: UseSwapSubmitInput): string {
  return [
    input.chainId,
    input.wallet?.account?.toLowerCase() ?? '',
    input.tokenIn?.address.toLowerCase() ?? '',
    input.tokenOut?.address.toLowerCase() ?? '',
    `routefi-init:${input.taxKey ?? ''}`,
  ].join(':');
}

export const handlerTaxSubmitContextKey = routeFiSubmitContextKey;

function hasAppliedHandlerTaxResult(input: UseSwapSubmitInput, result: HandlerTaxResult): boolean {
  const applied = input.currentHandlerTaxDetails;
  return Boolean(
    applied
      && applied.status === result.status
      && applied.readiness === result.readiness
      && applied.freshness === result.freshness
      && applied.buyTaxBps === result.buyTaxBps
      && applied.sellTaxBps === result.sellTaxBps
      && applied.transferTaxBps === result.transferTaxBps
      && applied.failedStage === result.failedStage
      && applied.statusBits === result.statusBits,
  );
}

async function waitWithTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T | undefined> {
  return Promise.race([
    promise.then((value) => value, () => undefined),
    new Promise<undefined>((resolve) => window.setTimeout(resolve, Math.max(0, timeoutMs))),
  ]);
}

async function waitForRegisteredHandlerTax(
  getCurrent: () => UseSwapSubmitInput,
  expectedContextKey: string,
  deadline: number,
): Promise<{ promise: Promise<HandlerTaxResult> } | undefined> {
  while (Date.now() < deadline) {
    const current = getCurrent();
    if (handlerTaxSubmitContextKey(current) !== expectedContextKey || !current.taxKey) return undefined;
    const promise = waitForRouteFiPairHandlerTax(handlerTaxRequestKey(current));
    if (promise) return { promise };
    await new Promise<void>((resolve) => window.setTimeout(resolve, 16));
  }
  return undefined;
}

export async function waitForExecutableHandlerTaxQuote(
  getCurrent: () => UseSwapSubmitInput,
  expectedContextKey: string | undefined,
  deadline = Date.now() + HANDLER_TAX_SUBMIT_WAIT_MS,
): Promise<boolean> {
  if (!expectedContextKey) return false;
  return waitForExecutableRouteFiQuote(getCurrent, expectedContextKey, deadline);
}

export async function prepareHandlerTaxSubmit(
  getCurrent: () => UseSwapSubmitInput,
  deadline = Date.now() + HANDLER_TAX_SUBMIT_WAIT_MS,
): Promise<boolean> {
  const initial = getCurrent();
  const expectedContextKey = handlerTaxSubmitContextKey(initial);
  const registeredTax = await waitForRegisteredHandlerTax(getCurrent, expectedContextKey, deadline);
  if (!registeredTax) {
    initial.setStatus('previewReady');
    initial.setError(t('Tax check timed out. Please retry.'));
    return false;
  }
  let result = await waitWithTimeout(registeredTax.promise, deadline - Date.now());
  if (!result) {
    initial.setStatus('previewReady');
    initial.setError(t('Tax check timed out. Please retry.'));
    return false;
  }
  if (result.readiness !== undefined && result.readiness !== 'trusted-exact') {
    const refreshPromise = waitForRouteFiPairHandlerTax(handlerTaxRequestKey(getCurrent()));
    if (refreshPromise && refreshPromise !== registeredTax.promise) {
      result = await waitWithTimeout(refreshPromise, deadline - Date.now()) ?? result;
    }
  }
  const current = getCurrent();
  if (handlerTaxSubmitContextKey(current) !== expectedContextKey) return false;
  while (Date.now() < deadline && !hasAppliedHandlerTaxResult(getCurrent(), result)) {
    if (handlerTaxSubmitContextKey(getCurrent()) !== expectedContextKey) return false;
    await new Promise<void>((resolve) => window.setTimeout(resolve, 16));
  }
  if (!hasAppliedHandlerTaxResult(getCurrent(), result)) {
    getCurrent().setStatus('previewReady');
    getCurrent().setError(t('Tax check timed out. Please retry.'));
    return false;
  }
  const ready = await waitForExecutableHandlerTaxQuote(getCurrent, expectedContextKey, deadline);
  if (!ready && handlerTaxSubmitContextKey(getCurrent()) === expectedContextKey) {
    getCurrent().setStatus('previewReady');
    getCurrent().setError(t('Latest quote refresh timed out. Please retry.'));
  }
  return ready;
}

export async function refreshAndWaitForExecutableHandlerTaxQuote(
  getCurrent: () => UseSwapSubmitInput,
  expectedContextKey: string,
): Promise<boolean> {
  const current = getCurrent();
  if (handlerTaxSubmitContextKey(current) !== expectedContextKey) return false;
  return waitForExecutableHandlerTaxQuote(getCurrent, expectedContextKey);
}

export async function recoverHandlerTaxAfterGasFailure(getCurrent: () => UseSwapSubmitInput): Promise<boolean> {
  const current = getCurrent();
  if (!current.taxKey) return false;
  const pending = waitForPendingRouteFiPairHandlerTax(handlerTaxRequestKey(current));
  if (!pending) return false;
  const previousSlippageBps = current.slippageBps;
  const refreshed = await pending.catch(() => undefined);
  if (
    !refreshed
    || refreshed.readiness !== 'trusted-exact'
    || refreshed.freshness !== 'fresh'
    || refreshed.buyTaxBps === null
  ) return false;
  for (let index = 0; index < 15; index += 1) {
    await new Promise<void>((resolve) => window.setTimeout(resolve, 16));
    if (getCurrent().slippageBps !== previousSlippageBps) return true;
  }
  return false;
}
