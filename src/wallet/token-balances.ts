import type { Token } from '../routefi/types';
import { tokenKey } from '../tokens/token-selector-model';
import {
  readTokenBalanceInfo,
  readTokenBalancesInfoMulticall,
  type TokenBalanceInfo,
} from './balances';

export type { TokenBalanceInfo } from './balances';

export const TOKEN_BALANCE_TTL_MS = 30_000;

type BalanceReader = (owner: `0x${string}`, token: Token) => Promise<TokenBalanceInfo>;
type BatchBalanceReader = (owner: `0x${string}`, tokens: Token[]) => Promise<Record<string, TokenBalanceInfo>>;

interface LoadTokenBalancesOptions {
  reader?: BalanceReader;
  batchReader?: BatchBalanceReader;
  now?: number;
  concurrency?: number;
}

const cache = new Map<string, { value: TokenBalanceInfo; expiresAt: number }>();

function cacheKey(owner: `0x${string}`, token: Token): string {
  return `${owner.toLowerCase()}:${tokenKey(token)}`;
}

export function clearTokenBalanceCache() {
  cache.clear();
}

export async function loadTokenBalances(
  owner: `0x${string}`,
  tokens: Token[],
  options: LoadTokenBalancesOptions = {},
): Promise<Record<string, TokenBalanceInfo>> {
  const now = options.now ?? Date.now();
  const reader = options.reader ?? readTokenBalanceInfo;
  const batchReader = options.batchReader ?? (options.reader ? undefined : readTokenBalancesInfoMulticall);
  const concurrency = Math.max(1, options.concurrency ?? 4);
  const result: Record<string, TokenBalanceInfo> = {};
  const pending = tokens.filter((token) => {
    const cached = cache.get(cacheKey(owner, token));
    if (cached && cached.expiresAt > now) {
      result[tokenKey(token)] = cached.value;
      return false;
    }
    return true;
  });
  if (batchReader && pending.length) {
    try {
      const values = await batchReader(owner, pending);
      for (const token of pending) {
        const value = values[tokenKey(token)] ?? { raw: 0n, formatted: '0' };
        cache.set(cacheKey(owner, token), { value, expiresAt: now + TOKEN_BALANCE_TTL_MS });
        result[tokenKey(token)] = value;
      }
      return result;
    } catch {
      // Multicall 可能被 RPC 限制或链配置异常；失败时回退到单 token 并发读取，保证弹层可用。
    }
  }

  let index = 0;

  const worker = async () => {
    while (index < pending.length) {
      const token = pending[index++];
      try {
        const value = await reader(owner, token);
        cache.set(cacheKey(owner, token), { value, expiresAt: now + TOKEN_BALANCE_TTL_MS });
        result[tokenKey(token)] = value;
      } catch {
        // 单个余额读取失败不能影响选择代币，失败 token 按 0 处理并继续渲染列表。
        result[tokenKey(token)] = { raw: 0n, formatted: '0' };
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(concurrency, pending.length) }, worker));
  return result;
}
