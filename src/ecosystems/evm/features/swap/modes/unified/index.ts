export { TradeButton } from './TradeButton';
import type { OnchainSubmitDependencies } from '../../page/swap-onchain-submit-runtime';

export const preload = () => import('../../page/swap-unified-submit-runtime');

export async function submit(input: OnchainSubmitDependencies) {
  const { runUnifiedSubmitRuntime } = await preload();
  return runUnifiedSubmitRuntime(input);
}
