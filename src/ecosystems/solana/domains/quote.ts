import { normalizeSolanaMintForApi } from './address';
import { SOLANA_PLATFORM_FEE_BPS, SOLANA_QUOTE_URL } from './config';
import { solanaPairHasToken2022 } from './mint-program';
import type { SolanaQuoteResponse, SolanaToken, SolanaTrade } from './types';

export interface SolanaQuoteRequest {
  inputMint: string;
  outputMint: string;
  rawAmount: string;
  slippageBps?: number;
  dynamicSlippage?: boolean;
  inputToken: SolanaToken;
  outputToken: SolanaToken;
  hasToken2022?: boolean;
}

export interface FetchSolanaQuoteOptions {
  fetcher?: typeof fetch;
  tokenProgramFetcher?: typeof fetch;
}

function readErrorMessage(value: unknown): string | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const record = value as Record<string, unknown>;
  return typeof record.error === 'string'
    ? record.error
    : typeof record.message === 'string'
      ? record.message
      : undefined;
}

export function buildSolanaQuoteUrl(request: SolanaQuoteRequest): string {
  const url = new URL(SOLANA_QUOTE_URL);
  url.searchParams.set('inputMint', normalizeSolanaMintForApi(request.inputMint));
  url.searchParams.set('outputMint', normalizeSolanaMintForApi(request.outputMint));
  url.searchParams.set('amount', request.rawAmount);
  if (request.dynamicSlippage) {
    url.searchParams.set('dynamicSlippage', 'true');
  } else if (typeof request.slippageBps === 'number') {
    url.searchParams.set('slippageBps', String(request.slippageBps));
  }
  if (request.hasToken2022 !== true) {
    url.searchParams.set('platformFeeBps', String(SOLANA_PLATFORM_FEE_BPS));
  }
  return url.toString();
}

export async function fetchSolanaQuote(
  request: SolanaQuoteRequest,
  options: FetchSolanaQuoteOptions = {},
): Promise<SolanaTrade> {
  const fetcher = options.fetcher ?? fetch;
  const hasToken2022 = request.hasToken2022 ?? await solanaPairHasToken2022(
    request.inputMint,
    request.outputMint,
    options.tokenProgramFetcher,
  );
  const resolvedRequest = { ...request, hasToken2022 };
  const response = await fetcher(buildSolanaQuoteUrl(resolvedRequest));
  const body = await response.json().catch(() => undefined) as SolanaQuoteResponse | Record<string, unknown> | undefined;

  if (!response.ok) {
    throw new Error(readErrorMessage(body) ?? `Solana quote failed: ${response.status}`);
  }
  if (!body || typeof body !== 'object' || typeof (body as SolanaQuoteResponse).outAmount !== 'string') {
    throw new Error('Invalid Solana quote response');
  }

  const quoteResponse = body as SolanaQuoteResponse;
  return {
    inputToken: request.inputToken,
    outputToken: request.outputToken,
    inputAmount: quoteResponse.inAmount,
    outputAmount: quoteResponse.outAmount,
    minimumAmount: quoteResponse.otherAmountThreshold,
    priceImpactPct: quoteResponse.priceImpactPct,
    swapUsdValue: quoteResponse.swapUsdValue,
    routePlan: quoteResponse.routePlan,
    hasToken2022,
    quoteResponse,
    quote: quoteResponse,
  };
}
