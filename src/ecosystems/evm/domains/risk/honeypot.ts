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

export interface HoneypotPair {
  Name?: string;
  Tokens?: string[];
  Address?: string;
}

export interface HoneypotPairResult {
  ChainID?: number;
  Pair?: HoneypotPair;
  Reserves?: Array<number | string>;
  Liquidity?: number;
  Router?: string;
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

function isPairAddress(value: unknown): value is string {
  return typeof value === 'string' && /^0x[0-9a-fA-F]{40}$/.test(value);
}

export class HoneypotClient {
  constructor(
    private readonly baseUrl = 'https://api.honeypot.is',
    private readonly fetcher: typeof fetch = (input, init) => globalThis.fetch(input, init),
  ) {}

  private async getPairAddress(chainId: number, address: string): Promise<string | undefined> {
    const apiOrigin = resolveApiOrigin(this.baseUrl);
    const url = `${apiOrigin}/v1/GetPairs?address=${encodeURIComponent(address)}&chainID=${chainId}`;
    const response = await this.fetcher(url);
    const body: unknown = await response.json().catch(() => undefined);
    if (!response.ok) {
      throw resolveHoneypotError(body, `Honeypot pair request failed: ${response.status}`);
    }
    if (!Array.isArray(body)) {
      throw new Error('Invalid Honeypot pair response');
    }

    const pair = (body as HoneypotPairResult[])
      .filter((candidate) => Number(candidate.ChainID) === chainId && isPairAddress(candidate.Pair?.Address))
      .sort((left, right) => (right.Liquidity ?? 0) - (left.Liquidity ?? 0))[0];
    const pairAddress = pair?.Pair?.Address;
    return isPairAddress(pairAddress) ? pairAddress : undefined;
  }

  async getTokenSecurity(chainId: number, address: string): Promise<HoneypotIsHoneypotPayload | null> {
    const apiOrigin = resolveApiOrigin(this.baseUrl);
    const pairAddress = await this.getPairAddress(chainId, address);
    const pairQuery = pairAddress
      ? `pair=${encodeURIComponent(pairAddress)}`
      : 'forceSimulateLiquidity=true';
    const url = `${apiOrigin}/v2/IsHoneypot?address=${encodeURIComponent(address)}&${pairQuery}&chainID=${chainId}`;
    const response = await this.fetcher(url);
    const body: unknown = await response.json().catch(() => undefined);
    if (!response.ok) {
      throw resolveHoneypotError(body, `Honeypot request failed: ${response.status}`);
    }
    return (body ?? null) as HoneypotIsHoneypotPayload | null;
  }
}
