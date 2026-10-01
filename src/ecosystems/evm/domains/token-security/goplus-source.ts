import { SourceHttp } from '../../../../shared/http/source-http';
import { freshGoPlusData, goPlusDataStore, type GoPlusData } from './goplus-cache';
export type { GoPlusData } from './goplus-cache';

export type GoPlusReader = (chainId: number, token: string, maxAgeMs: number, signal: AbortSignal) => Promise<GoPlusData>;
const DEFAULT_URL = 'https://api.gopluslabs.io/api/v1';
export function createGoPlusReader(http: SourceHttp, baseUrl = DEFAULT_URL, store = new Map<string, GoPlusData>()): GoPlusReader {
  return async (chainId, token, maxAgeMs, signal) => {
    if (!Number.isSafeInteger(chainId) || chainId < 1 || !/^0x[\da-f]{40}$/i.test(token)
      || !Number.isFinite(maxAgeMs) || maxAgeMs < 0 || maxAgeMs > 300_000) throw new Error('INVALID_GOPLUS_REQUEST');
    const address = token.toLowerCase();
    if (signal.aborted) throw new DOMException('Source request cancelled', 'AbortError');
    const key = `${chainId}|${address}`, cached = freshGoPlusData(store, key, maxAgeMs);
    if (cached) return cached;
    // HTTP shares in-flight work; only validated token payloads enter this store.
    const raw = await http.response(`${baseUrl}/token_security/${chainId}?contract_addresses=${address}`, {}, signal, 0);
    const body = JSON.parse(raw.text);
    if (Number(body?.code) !== 1 || !body.result || typeof body.result !== 'object' || Array.isArray(body.result)) throw new Error('GOPLUS_DATA_UNAVAILABLE');
    const entry = Object.entries(body.result).find(([key]) => key.toLowerCase() === address)?.[1];
    if (entry != null && (typeof entry !== 'object' || Array.isArray(entry))) throw new Error('GOPLUS_INVALID_TOKEN');
    const result = { payload: entry as Record<string, unknown> | undefined ?? null, fetchedAt: raw.at };
    store.set(key, result);
    while (store.size > 256) store.delete(store.keys().next().value!);
    return result;
  };
}

/** One owner on the main thread; the pool Worker reaches it through its private message bridge. */
export const readGoPlusToken = createGoPlusReader(new SourceHttp(), DEFAULT_URL, goPlusDataStore);
