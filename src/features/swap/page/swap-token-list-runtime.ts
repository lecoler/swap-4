import { loadTokenList } from '../../../domains/tokens/load-token-list';
import type { Token } from '../../../domains/routefi/types';

export function loadSwapTokenList(chainId: number): Promise<Token[]> {
  return loadTokenList(chainId);
}
