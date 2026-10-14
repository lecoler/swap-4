import { SourceHttp } from '../../../../shared/http/source-http';
import { isHoneypotSupported } from './honeypot-support';

export interface HoneypotPair {
  address: string; name?: string; tokens?: [string, string]; liquidity?: number;
}
export interface HoneypotPairsData { pairs: HoneypotPair[]; fetchedAt: number }
export type HoneypotPairsReader = (chainId: number, token: string, maxAgeMs: number, signal: AbortSignal) => Promise<HoneypotPairsData>;
const address = (value: unknown): value is string => typeof value === 'string' && /^0x[\da-f]{40}$/i.test(value) && !/^0x0{40}$/i.test(value);

export function createHoneypotPairsReader(http: SourceHttp, origin = 'https://api.honeypot.is'): HoneypotPairsReader {
  const cache = new Map<string, HoneypotPairsData>();
  return async (chainId, token, maxAgeMs, signal) => {
    if (!isHoneypotSupported(chainId) || !address(token) || !Number.isFinite(maxAgeMs) || maxAgeMs < 0 || maxAgeMs > 300_000)
      throw new Error('INVALID_HONEYPOT_REQUEST');
    const queried = token.toLowerCase();
    if (signal.aborted) throw new DOMException('Source request cancelled', 'AbortError');
    const key = `${chainId}:${queried}`, cached = cache.get(key);
    if (cached && Date.now() >= cached.fetchedAt && Date.now() - cached.fetchedAt < maxAgeMs) return cached;
    const response = await http.response(`${origin.replace(/\/+$/, '').replace(/\/v[12]$/i, '')}/v1/GetPairs?address=${queried}&chainID=${chainId}`, {}, signal, 0);
    const body: unknown = JSON.parse(response.text);
    if (!Array.isArray(body)) throw new Error('Invalid Honeypot pair response');
    const pairs: HoneypotPair[] = [];
    for (const row of body) {
      if (Number(row?.ChainID) !== chainId || !address(row?.Pair?.Address)) continue;
      const values = row.Pair.Tokens;
      let tokens: [string, string] | undefined;
      if (values !== undefined) {
        if (!Array.isArray(values) || values.length !== 2 || !values.every(address)) continue;
        tokens = values.map((v: string) => v.toLowerCase()).sort() as [string, string];
        if (tokens[0] === tokens[1] || !tokens.includes(queried)) continue;
      }
      pairs.push({ address: row.Pair.Address.toLowerCase(), tokens,
        name: typeof row.Pair.Name === 'string' ? row.Pair.Name : undefined,
        liquidity: typeof row.Liquidity === 'number' && Number.isFinite(row.Liquidity) && row.Liquidity >= 0 ? row.Liquidity : undefined });
    }
    // Numeric Reserves and Router are deliberately excluded; this is pool evidence, not an executable quote.
    const result = { pairs, fetchedAt: response.at };cache.set(key, result);
    while (cache.size > 256) cache.delete(cache.keys().next().value!);
    return result;
  };
}

/** Main-thread owner shared by risk and the pool Worker; cancellation is per consumer. */
export const readHoneypotPairs = createHoneypotPairsReader(new SourceHttp());
