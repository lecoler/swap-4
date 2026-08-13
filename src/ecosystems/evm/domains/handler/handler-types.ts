import type { RouteFiOnchainQuoteResult, RouteFiOnchainRoute } from '../routefi/onchain/types';
import type { Token } from '../routefi/types';

export type HandlerPriceKind = 0 | 1 | 2 | 3 | 4;

export const HandlerPriceKind = {
  RouteFi: 0,
  FourMeme: 1,
  OpenFour: 2,
  Flap: 3,
  Cheese: 4,
} as const satisfies Record<string, HandlerPriceKind>;

export type HandlerPoolKind = 'routefi' | 'fourmeme' | 'openfour' | 'flap' | 'cheese' | 'unknown';

export interface HandlerPriceRequest {
  kind: HandlerPriceKind;
  token: `0x${string}`;
}

export const HandlerPriceStatus = {
  Unavailable: 0,
  Ok: 1,
  InvalidRequest: 2,
  InvalidRoute: 3,
  UnsupportedRoute: 4,
  OracleUnavailable: 5,
  PoolReadFailed: 6,
  QualityRejected: 7,
  SequencerUnavailable: 8,
} as const;

export const HandlerInternalAnchorPriceSource = {
  None: 0,
  Oracle: 1,
  PoolSpot: 2,
  QuoteEstimate: 3,
} as const;

export interface HandlerInternalAnchorPriceResult {
  status: number;
  source: number;
  priceUsdX18: bigint;
  quoteSpotDeviationBps: bigint;
}

export interface HandlerScientificPriceResult {
  status: number;
  source: number;
  priceUsdMantissa: bigint;
  priceUsdExponent10: number;
  quoteSpotDeviationBps: bigint;
}

export interface HandlerQuoteParams {
  tokenIn: `0x${string}`;
  tokenOut: `0x${string}`;
  amountIn: bigint;
  amountOut: bigint;
  feeMode: number;
}

export interface HandlerTaxSimulationRequest {
  buyParams: HandlerQuoteParams;
  sellParams: HandlerQuoteParams;
  buyMinOut: bigint;
  sellMinOut: bigint;
  transferBps: bigint;
  transferProbe: `0x${string}`;
  flags: number;
  deadline: bigint;
}

export interface HandlerTaxSimulationResult {
  statusBits: number;
  failedStage: number;
  expectedBuyOut: bigint;
  actualBuyOut: bigint;
  expectedSellOut: bigint;
  actualSellOut: bigint;
  transferSent: bigint;
  transferReceived: bigint;
}

export interface HandlerRoutedTaxSimulationRequest {
  base: HandlerTaxSimulationRequest;
  buyRoute: RouteFiOnchainRoute;
  sellRoute: RouteFiOnchainRoute;
  buyExpectedOut: bigint;
}

export interface HandlerPreparedTaxRoutes {
  buyQuote: RouteFiOnchainQuoteResult;
  sellQuote?: RouteFiOnchainQuoteResult;
}

export interface HandlerTaxReverseRouteHashEntry {
  token: Token;
  buyQuote: RouteFiOnchainQuoteResult;
  reverseRoute: RouteFiOnchainRoute;
  routeHash: `0x${string}`;
}

export interface HandlerTaxReverseRouteCacheValue {
  reverseRoute: RouteFiOnchainRoute;
  routeHash: `0x${string}`;
}

export type HandlerTaxReverseRouteCache = Map<string, HandlerTaxReverseRouteCacheValue>;
