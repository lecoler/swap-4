export interface GeckoTokenPriceResponse {
  data?: {
    id: string;
    type: string;
    attributes: {
      token_prices: Record<string, string>;
    };
  };
}

export class GeckoTerminalClient {
  constructor(
    private readonly baseUrl: string,
    private readonly fetcher: typeof fetch = (input, init) => globalThis.fetch(input, init),
  ) {}

  async getTokenPrices(network: string, addresses: string[]): Promise<Record<string, number>> {
    if (!network || addresses.length === 0) return {};
    const joined = addresses.map((address) => address.toLowerCase()).join(',');
    const response = await this.fetcher(
      `${this.baseUrl}/simple/networks/${network}/token_price/${joined}`,
    );
    if (!response.ok) throw new Error(`GeckoTerminal request failed: ${response.status}`);
    const body = (await response.json()) as GeckoTokenPriceResponse;
    const prices = body.data?.attributes.token_prices ?? {};
    return Object.fromEntries(
      Object.entries(prices).map(([address, price]) => [address.toLowerCase(), Number(price)]),
    );
  }
}
