import type { UseSwapSubmitInput } from './swap-submit-runtime';

export async function runSwapSubmitController(getCurrent: () => UseSwapSubmitInput): Promise<void> {
  const routeFiSubmit = getCurrent().quoteResult?.sourceId === 'routefi';
  let taxCoordinator: typeof import('./swap-handler-tax-submit') | undefined;
  if (
    routeFiSubmit &&
    getCurrent().taxKey !== undefined
  ) {
    taxCoordinator = await import('./swap-handler-tax-submit');
    if (!await taxCoordinator.prepareHandlerTaxSubmit(getCurrent)) return;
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
