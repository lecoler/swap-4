export interface SolanaToken {
  id: string;
  mint: string;
  symbol: string;
  name: string;
  decimals: number;
  logoUrl?: string;
  isNative?: boolean;
  isToken2022?: boolean;
  imported?: boolean;
  importedAt?: number;
}

export interface SolanaQuoteRoutePlanStep {
  swapInfo?: {
    ammKey?: string;
    label?: string;
    inputMint?: string;
    outputMint?: string;
    inAmount?: string;
    outAmount?: string;
    feeAmount?: string;
    feeMint?: string;
  };
  percent?: number;
}

export interface SolanaQuoteResponse {
  inputMint: string;
  outputMint: string;
  inAmount: string;
  outAmount: string;
  otherAmountThreshold?: string;
  swapMode?: 'ExactIn' | 'ExactOut';
  slippageBps?: number;
  priceImpactPct?: string;
  swapUsdValue?: string;
  platformFee?: unknown;
  routePlan?: SolanaQuoteRoutePlanStep[];
}

export interface SolanaTrade {
  inputToken: SolanaToken;
  outputToken: SolanaToken;
  inputAmount: string;
  outputAmount: string;
  minimumAmount?: string;
  priceImpactPct?: string;
  swapUsdValue?: string;
  routePlan?: SolanaQuoteRoutePlanStep[];
  hasToken2022?: boolean;
  quoteResponse?: SolanaQuoteResponse;
  quote?: SolanaQuoteResponse;
  signature?: string;
}

export type SolanaPriorityLevel = 'auto' | 'medium' | 'high' | 'veryHigh';
