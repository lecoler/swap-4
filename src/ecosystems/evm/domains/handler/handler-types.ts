import type { RouteFiOnchainQuoteResult, RouteFiOnchainRoute } from '../routefi/onchain/types';
import type { Token } from '../routefi/types';

export type HandlerPriceKind = 0 | 1 | 2 | 3;

export const HandlerPriceKind = {
  RouteFi: 0,
  FourMeme: 1,
  OpenFour: 2,
  Flap: 3,
} as const satisfies Record<string, HandlerPriceKind>;

export type HandlerPoolKind = 'routefi' | 'fourmeme' | 'openfour' | 'flap' | 'unknown';

export interface HandlerPriceRequest {
  kind: HandlerPriceKind;
  token: `0x${string}`;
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
