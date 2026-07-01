import type { Token } from '../routefi/types';
import { getCustomTokens } from './custom-tokens';
import { getCommonTokens } from './common-tokens';
import { buildTokenRegistry } from './token-registry';

export function loadTokenList(chainId: number): Promise<Token[]> {
  return Promise.resolve(buildTokenRegistry(chainId, getCommonTokens(chainId), getCustomTokens(chainId)).tokens);
}
