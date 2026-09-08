export { TradeButton } from './TradeButton';
export { protection } from './protection';
import type { TradeExecutionContext } from '../execution';

export const preload = () => import('./submit');

export async function describeError(error: unknown) {
  const { describeUnifiedFailure } = await import('./failure');
  return describeUnifiedFailure(error);
}

export async function submit(input: TradeExecutionContext) {
  const { runUnifiedSubmitRuntime } = await preload();
  return runUnifiedSubmitRuntime(input);
}
