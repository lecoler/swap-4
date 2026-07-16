import type { Token } from '../routefi/types';
import { getCommonTokens } from '../tokens/common-tokens';
import { tokenKey } from '../tokens/token-selector-model';
import { getTokenBalanceSnapshot, loadTokenBalances } from './token-balances';

const TOKEN_BALANCE_PREFETCH_BATCH_SIZE = 40;

export interface TokenListBalancePrefetchInput {
  owner: `0x${string}`;
  tokens: Token[];
  preferredTokens?: Array<Token | undefined>;
  rankingAddresses?: string[];
  force?: boolean;
  isCancelled?: () => boolean;
}

function appendUnique(target: Token[], known: Set<string>, token: Token | undefined): void {
  if (!token) return;
  const key = tokenKey(token);
  if (known.has(key)) return;
  known.add(key);
  target.push(token);
}

export function prioritizeTokenBalanceTokens(input: {
  tokens: Token[];
  preferredTokens?: Array<Token | undefined>;
  rankingAddresses?: string[];
  includeCommonTokens?: boolean;
}): Token[] {
  const ordered: Token[] = [];
  const known = new Set<string>();
  const tokenByAddress = new Map(input.tokens.map((token) => [token.address.toLowerCase(), token]));

  for (const token of input.preferredTokens ?? []) appendUnique(ordered, known, token);
  if (input.includeCommonTokens !== false) {
    for (const token of getCommonTokens(input.tokens[0]?.chainId ?? 0)) {
      appendUnique(ordered, known, tokenByAddress.get(token.address.toLowerCase()) ?? token);
    }
  }
  for (const token of input.tokens
    .filter((item) => item.imported)
    .sort((left, right) => (right.importedAt ?? 0) - (left.importedAt ?? 0))) {
    appendUnique(ordered, known, token);
  }
  for (const address of input.rankingAddresses ?? []) {
    appendUnique(ordered, known, tokenByAddress.get(address.toLowerCase()));
  }
  for (const token of input.tokens) appendUnique(ordered, known, token);

  return ordered;
}

export async function prefetchTokenListBalances(input: TokenListBalancePrefetchInput): Promise<void> {
  const ordered = prioritizeTokenBalanceTokens({ ...input, includeCommonTokens: !input.force });
  const snapshot = getTokenBalanceSnapshot(input.owner, ordered);
  const pending = input.force
    ? ordered
    : ordered.filter((token) => snapshot.states[tokenKey(token)] !== 'fresh' && snapshot.states[tokenKey(token)] !== 'error');

  for (let index = 0; index < pending.length; index += TOKEN_BALANCE_PREFETCH_BATCH_SIZE) {
    if (input.isCancelled?.()) return;
    const batch = pending.slice(index, index + TOKEN_BALANCE_PREFETCH_BATCH_SIZE);
    await loadTokenBalances(input.owner, batch, { force: input.force });
  }
}
