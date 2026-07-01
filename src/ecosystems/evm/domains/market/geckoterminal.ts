export interface GeckoTokenPriceResponse {
  data?: {
    id: string;
    type: string;
    attributes: {
      token_prices: Record<string, string>;
    };
  };
}

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
const RATE_LIMIT_COOLDOWN_MS = 60_000;

const wrappedNativeByNetwork: Record<string, `0x${string}`> = {
  eth: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
  bsc: '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c',
  base: '0x4200000000000000000000000000000000000006',
};

const inFlightPrices = new Map<string, Promise<Record<string, number>>>();
let rateLimitedUntil = 0;

export function resetGeckoTerminalClientState(): void {
  inFlightPrices.clear();
  rateLimitedUntil = 0;
}

function normalizeAddressForRequest(network: string, address: string): string {
  if (address.toLowerCase() !== ZERO_ADDRESS) return address.toLowerCase();
  return wrappedNativeByNetwork[network]?.toLowerCase() ?? address.toLowerCase();
}

function priceRequestKey(network: string, addresses: string[]): string {
  return `${network}|${addresses.map((address) => normalizeAddressForRequest(network, address)).sort().join(',')}`;
}

export class GeckoTerminalClient {
  constructor(
    private readonly baseUrl: string,
    private readonly fetcher: typeof fetch = (input, init) => globalThis.fetch(input, init),
  ) {}

  async getTokenPrices(network: string, addresses: string[]): Promise<Record<string, number>> {
    if (!network || addresses.length === 0) return {};
    const now = Date.now();
    if (now < rateLimitedUntil) throw new Error('GECKOTERMINAL_RATE_LIMITED');

    const normalizedNetwork = network.toLowerCase();
    const requestAddresses = Array.from(
      new Set(addresses.map((address) => normalizeAddressForRequest(normalizedNetwork, address))),
    );
    if (requestAddresses.length === 0) return {};

    const requestKey = priceRequestKey(normalizedNetwork, requestAddresses);
    const existing = inFlightPrices.get(requestKey);
    if (existing) return existing;

    const request = this.loadTokenPrices(normalizedNetwork, addresses, requestAddresses);
    inFlightPrices.set(requestKey, request);
    request.then(
      () => inFlightPrices.delete(requestKey),
      () => inFlightPrices.delete(requestKey),
    );
    return request;
  }

  private async loadTokenPrices(
    network: string,
    originalAddresses: string[],
    requestAddresses: string[],
  ): Promise<Record<string, number>> {
    const joined = requestAddresses.join(',');
    const response = await this.fetcher(`${this.baseUrl}/simple/networks/${network}/token_price/${joined}`);
    if (response.status === 429) {
      const retryAfter = Number(response.headers.get('retry-after'));
      // GeckoTerminal 免费公开接口有分钟级限制；命中 429 后冷却一段时间，避免前端继续刷请求。
      rateLimitedUntil = Date.now() + (Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : RATE_LIMIT_COOLDOWN_MS);
      throw new Error('GECKOTERMINAL_RATE_LIMITED');
    }
    if (!response.ok) throw new Error(`GeckoTerminal request failed: ${response.status}`);

    const body = (await response.json()) as GeckoTokenPriceResponse;
    const prices = Object.fromEntries(
      Object.entries(body.data?.attributes.token_prices ?? {}).map(([address, price]) => [address.toLowerCase(), Number(price)]),
    );
    const remapped: Record<string, number> = {};
    for (const originalAddress of originalAddresses) {
      const normalizedOriginal = originalAddress.toLowerCase();
      const requestAddress = normalizeAddressForRequest(network, originalAddress);
      if (prices[requestAddress] !== undefined) remapped[normalizedOriginal] = prices[requestAddress];
    }
    return remapped;
  }
}
