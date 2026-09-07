export { TradeButton } from './TradeButton';
import type { OnchainSubmitDependencies } from '../../page/swap-onchain-submit-runtime';
import type { UseSwapSubmitInput } from '../../page/swap-submit-runtime';

export const preload = () => import('../../page/swap-routefi-submit-runtime');

export async function prepare(getCurrent: () => UseSwapSubmitInput, deadline: number) {
  if (getCurrent().taxKey !== undefined) {
    const { prepareHandlerTaxSubmit } = await import('../../page/swap-handler-tax-submit');
    return prepareHandlerTaxSubmit(getCurrent, deadline);
  }
  const { prepareOnchainQuoteSubmit } = await import('../../page/swap-onchain-submit-readiness');
  return prepareOnchainQuoteSubmit(getCurrent, deadline);
}

export async function submit(input: OnchainSubmitDependencies) {
  const { runRouteFiSubmitRuntime } = await preload();
  return runRouteFiSubmitRuntime(input);
}
