import type { GoPlusReader } from '../token-security/goplus-source';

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

export class GoPlusClient {
  private read?: Promise<GoPlusReader>;
  constructor(
    private readonly baseUrl?: string,
    private readonly fetcher?: typeof fetch,
  ) {}

  async getTokenSecurity(chainId: number, address: string): Promise<GoPlusSecurityPayload | null> {
    this.read ??= import('../token-security/goplus-source').then(async (source) => {
      if (!this.baseUrl && !this.fetcher) return source.readGoPlusToken;
      const { SourceHttp } = await import('../../../../shared/http/source-http');
      return source.createGoPlusReader(new SourceHttp(this.fetcher), this.baseUrl);
    });
    return (await (await this.read)(chainId, address, 300_000, new AbortController().signal)).payload as GoPlusSecurityPayload | null;
  }
}
