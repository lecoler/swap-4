export { TradeButton } from './TradeButton';
export { protection } from './protection';
import type { TradeExecutionContext } from '../execution';
import type { TradePreparationContext } from '../preparation';

export const preload = () => import('./submit');

export async function describeError(error: unknown) {
  const { describeRouteFiFailure } = await import('./failure');
  return describeRouteFiFailure(error);
}

export async function prepare(context: TradePreparationContext) {
  if (context.waitForTaxEvidence && !await context.waitForTaxEvidence()) return false;
  return context.waitForQuote();
}

export async function submit(input: TradeExecutionContext) {
  const { runRouteFiSubmitRuntime } = await preload();
  return runRouteFiSubmitRuntime(input);
}
