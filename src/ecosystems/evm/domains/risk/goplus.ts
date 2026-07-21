export interface GoPlusSecurityPayload {
  buy_tax?: string;
  sell_tax?: string;
  is_honeypot?: string;
  is_blacklisted?: string;
  is_mintable?: string;
  is_proxy?: string;
  transfer_pausable?: string;
  hidden_owner?: string;
  is_anti_whale?: string;
  cannot_buy?: string;
  cannot_sell_all?: string;
  external_call?: string;
  trading_cooldown?: string;
  is_whitelisted?: string;
  owner_change_balance?: string;
  can_take_back_ownership?: string;
  is_open_source?: string;
  trust_list?: string;
  token_name?: string;
  token_symbol?: string;
}

interface GoPlusProxyResponse {
  result?: Record<string, GoPlusSecurityPayload>;
}

export class GoPlusClient {
  constructor(
    private readonly baseUrl = 'https://api.gopluslabs.io/api/v1',
    private readonly fetcher: typeof fetch = (input, init) => globalThis.fetch(input, init),
  ) {}

  async getTokenSecurity(chainId: number, address: string): Promise<GoPlusSecurityPayload | null> {
    const url = `${this.baseUrl}/token_security/${chainId}?contract_addresses=${address}`;
    const response = await this.fetcher(url);
    if (!response.ok) throw new Error(`GoPlus request failed: ${response.status}`);
    const body = (await response.json()) as GoPlusProxyResponse;
    return body.result?.[address.toLowerCase()] ?? body.result?.[address] ?? null;
  }
}
