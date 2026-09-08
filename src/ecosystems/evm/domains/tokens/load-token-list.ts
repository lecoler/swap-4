import type { Token } from '../trading/types';
import { loadCachedTokenList, refreshTokenList } from './static-token-list';

export function loadTokenList(chainId: number): Promise<Token[]> {
  return loadCachedTokenList(chainId);
}

export { loadCachedTokenList, refreshTokenList };
