import type { HoneypotPairsReader } from '../token-security/honeypot-pairs-source';

export interface HoneypotTokenInfo {
  name?: string;
  symbol?: string;
  decimals?: number;
  address?: string;
  totalHolders?: number | string;
}

export interface HoneypotSummaryFlag {
  flag?: string;
  description?: string;
  severity?: string;
  severityIndex?: number;
}

export interface HoneypotSummary {
  risk?: string;
  riskLevel?: number;
  flags?: HoneypotSummaryFlag[];
}

export interface HoneypotResult {
  isHoneypot?: boolean;
  honeypotReason?: string;
}

export interface HoneypotSimulationAmount {
  token?: number;
  tokenWei?: string;
  withToken?: number;
  withTokenWei?: string;
}

export interface HoneypotSimulationResult {
  maxBuy?: HoneypotSimulationAmount;
  maxSell?: HoneypotSimulationAmount;
  buyTax?: number | string;
  sellTax?: number | string;
  transferTax?: number | string;
  buyGas?: string;
  sellGas?: string;
}

export interface HoneypotHolderAnalysis {
  holders?: string;
  successful?: string;
  failed?: string;
  siphoned?: string;
  averageTax?: number;
  averageGas?: number;
  highestTax?: number;
  highTaxWallets?: string;
}

export interface HoneypotContractCode {
  openSource?: boolean;
  rootOpenSource?: boolean;
  isProxy?: boolean;
  hasProxyCalls?: boolean;
}

export interface HoneypotPairInfo {
  liquidity?: number;
}

export interface HoneypotIsHoneypotPayload {
  token?: HoneypotTokenInfo;
  summary?: HoneypotSummary;
  simulationSuccess?: boolean;
  simulationError?: string;
  honeypotResult?: HoneypotResult;
  simulationResult?: HoneypotSimulationResult;
  holderAnalysis?: HoneypotHolderAnalysis;
  flags?: string[];
  contractCode?: HoneypotContractCode;
  pair?: HoneypotPairInfo;
  pairAddress?: string;
}

interface HoneypotErrorResponse {
  error?: string;
  message?: string;
}

function resolveApiOrigin(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, '').replace(/\/v[12]$/i, '');
}

function resolveHoneypotError(body: unknown, fallback: string): Error {
  const errorBody = body as HoneypotErrorResponse | undefined;
  return new Error(errorBody?.message || errorBody?.error || fallback);
}

export class HoneypotClient {
  private pairs?: Promise<HoneypotPairsReader>;
  constructor(
    private readonly baseUrl?: string,
    private readonly fetcher?: typeof fetch,
  ) {}

  private async getPairAddress(chainId: number, address: string): Promise<string | undefined> {
    this.pairs ??= import('../token-security/honeypot-pairs-source').then(async (source) => {
      if (!this.baseUrl && !this.fetcher) return source.readHoneypotPairs;
      const { SourceHttp } = await import('../../../../shared/http/source-http');
      return source.createHoneypotPairsReader(new SourceHttp(this.fetcher), this.baseUrl);
    });
    const result = await (await this.pairs)(chainId, address, 300_000, new AbortController().signal);
    return [...result.pairs].sort((a, b) => (b.liquidity ?? 0) - (a.liquidity ?? 0))[0]?.address;
  }

  async getTokenSecurity(chainId: number, address: string): Promise<HoneypotIsHoneypotPayload | null> {
    const apiOrigin = resolveApiOrigin(this.baseUrl ?? 'https://api.honeypot.is');
    const pairAddress = await this.getPairAddress(chainId, address);
    const pairQuery = pairAddress
      ? `pair=${encodeURIComponent(pairAddress)}`
      : 'forceSimulateLiquidity=true';
    const url = `${apiOrigin}/v2/IsHoneypot?address=${encodeURIComponent(address)}&${pairQuery}&chainID=${chainId}`;
    const response = await (this.fetcher ?? globalThis.fetch)(url);
    const body: unknown = await response.json().catch(() => undefined);
    if (!response.ok) {
      throw resolveHoneypotError(body, `Honeypot request failed: ${response.status}`);
    }
    return (body ?? null) as HoneypotIsHoneypotPayload | null;
  }
}
