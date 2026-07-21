import type { UseSwapSubmitInput } from './swap-submit-runtime';

export async function runSwapSubmitController(getCurrent: () => UseSwapSubmitInput): Promise<void> {
  const currentQuoteResult = getCurrent().quoteResult;
  const routeFiSubmit = currentQuoteResult
    ? currentQuoteResult.sourceId === 'routefi'
    : getCurrent().activeSwapMode === 'routefi';
  let taxCoordinator: typeof import('./swap-handler-tax-submit') | undefined;
  if (
    routeFiSubmit &&
    getCurrent().taxKey !== undefined
  ) {
    taxCoordinator = await import('./swap-handler-tax-submit');
    if (!await taxCoordinator.prepareHandlerTaxSubmit(getCurrent)) return;
  } else if (routeFiSubmit) {
    const readiness = await import('./swap-routefi-submit-readiness');
    if (!await readiness.prepareRouteFiQuoteSubmit(getCurrent)) return;
  }
  const runtime = await import('./swap-submit-runtime');
  const runtimeInput: UseSwapSubmitInput = routeFiSubmit
    ? {
        ...getCurrent(),
        recoverHandlerTaxAfterGasFailure: async () => {
          taxCoordinator ??= await import('./swap-handler-tax-submit');
          return taxCoordinator.recoverHandlerTaxAfterGasFailure(getCurrent);
        },
      }
    : getCurrent();
  const outcome = await runtime.runSwapSubmit(runtimeInput);
  if (outcome !== 'tax-retry') return;
  taxCoordinator ??= await import('./swap-handler-tax-submit');
  const expectedContextKey = taxCoordinator.handlerTaxSubmitContextKey(getCurrent());
  if (await taxCoordinator.refreshAndWaitForExecutableHandlerTaxQuote(getCurrent, expectedContextKey)) {
    await runtime.runSwapSubmit(getCurrent());
  }
}
