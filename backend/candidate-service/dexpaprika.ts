import type { Address } from 'viem';
import { orderedTokens } from '../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import type { SourcePool } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/pool-sources/types';

const address = (value:unknown):value is Address => typeof value === 'string' && /^0x[\da-f]{40}$/i.test(value);

/** Address hints only. CREATE2/Algebra validation and live depth use the existing pool pipeline. */
export function parseDexPaprika(body:any, token:Address, network:string, fetchedAt:number):SourcePool[] {
  if (!Array.isArray(body?.results) || typeof body.has_next_page !== 'boolean') throw Error('DEXPAPRIKA_INVALID_RESPONSE');
  const pools:SourcePool[] = [];
  for (const row of body.results) {
    if (row?.chain !== network || !address(row.id) || !Array.isArray(row.tokens) || row.tokens.length !== 2 ||
      !row.tokens.every((t:any) => t?.chain === network && address(t.id))) continue;
    const [token0, token1] = orderedTokens(row.tokens[0].id, row.tokens[1].id);
    if (token0 === token1 || ![token0, token1].includes(token.toLowerCase() as Address)) continue;
    const pool:SourcePool = { id: row.id.toLowerCase() as Address, token0, token1, queriedTokens: [token], sources: ['dexpaprika'], observations: [] };
    // USD TVL is only a ranking hint, not V2 reserves or concentrated active liquidity.
    // Do not treat the API's nullable fee as Algebra's identity fee or default it to zero.
    if (typeof row.liquidity_usd === 'number' && Number.isFinite(row.liquidity_usd) && row.liquidity_usd >= 0)
      pool.observations.push({ source: 'dexpaprika', metric: 'usd', value: String(row.liquidity_usd), fetchedAt });
    pools.push(pool);
  }
  return pools;
}
