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

export class HoneypotClient {
  constructor(
    private readonly baseUrl = 'https://api.honeypot.is/v2',
    private readonly fetcher: typeof fetch = (input, init) => globalThis.fetch(input, init),
  ) {}

  async getTokenSecurity(chainId: number, address: string): Promise<HoneypotIsHoneypotPayload | null> {
    const baseUrl = this.baseUrl.replace(/\/$/, '');
    const url = `${baseUrl}/IsHoneypot?address=${encodeURIComponent(address)}&forceSimulateLiquidity=true&chainID=${chainId}`;
    const response = await this.fetcher(url);
    const body = await response.json().catch(() => undefined);
    if (!response.ok) {
      const errorBody = body as HoneypotErrorResponse | undefined;
      throw new Error(errorBody?.message || errorBody?.error || `Honeypot request failed: ${response.status}`);
    }
    return (body ?? null) as HoneypotIsHoneypotPayload | null;
  }
}
