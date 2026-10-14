// Built only by the explicit live browser check; never part of the product bundle.
import { SourceHttp } from '../../src/shared/http/source-http';
import { marketSourceOptions } from '../../src/shared/http/market-source-options';
import { createGeckoKlineClient } from '../../src/shared/market/gecko-kline-client';
import { KLINE_WINDOWS } from '../../src/shared/market/kline';

export async function probe(base: string, candles = false) {
  const original = globalThis.fetch;
  const calls: { channel: string; status?: number }[] = [];
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    const proxy = url.hostname === 'api.muskswap.club';
    const entry: { channel: string; status?: number } = { channel: proxy ? 'proxy' : 'direct' };
    calls.push(entry);
    const response = await original(proxy ? new URL(`${url.pathname}${url.search}`, base) : url, init);
    entry.status = response.status;return response;
  };
  const http = new SourceHttp();
  const token = '0x7168563b0e70124f0c7c0cf2f13a8d1861baf4a5';
  try {
    const dex = `https://api.dexscreener.com/token-pairs/v1/robinhood/${token}`;
    const gecko = `https://api.geckoterminal.com/api/v2/networks/robinhood/tokens/${token}/pools?page=1`;
    const read = async (url: string) => JSON.parse((await http.response(url, {}, new AbortController().signal, 0, undefined, marketSourceOptions(url))).text);
    const pairs = await read(dex);
    const pools = await read(gecko);
    let candleCount: number | undefined;
    if (candles) {
      const address = pools.data?.find((pool: { attributes?: { address?: string } }) => /^0x[\da-f]{40,64}$/i.test(pool.attributes?.address ?? ''))?.attributes.address;
      if (!address) throw new Error('NO_SAMPLE_POOL');
      const client = createGeckoKlineClient();
      try { candleCount = (await client.fetchCandles('robinhood', address, KLINE_WINDOWS[0])).length; } finally { client.reset(); }
    }
    return { calls, dexValid: Array.isArray(pairs), geckoValid: Array.isArray(pools.data), candleCount };
  } finally { http.reset();globalThis.fetch = original; }
}
