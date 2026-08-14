import { getAddress, isAddress } from 'viem';
import { decimalToUnits } from '../../../../../shared/amount';
import type { InternalQuoteDetails, QuoteRequestContext, QuoteResult } from '../quote-source';
import type { Address, Token } from '../../routefi/types';
import { ZERO_ADDRESS } from '../../../config/chains';
import { getCheeseContracts } from './cheese-contracts';
import { applySlippageValue } from './internal-quote-math';
import type { InternalPoolMatch } from './internal-pool-types';
import { buildInternalTaxDetails } from './internal-token-tax';
import { resolveCheeseTokenTaxRates } from './cheese-token-tax';

const CHEESE_ACTIVE_STATE = 0;

export interface CheesePool {
  index: bigint;
  owner: Address;
  token: Address;
  quoteToken: Address;
  fundManager: Address;
  router: Address;
  initialBase: bigint;
  initialQuote: bigint;
  totalSellingBase: bigint;
  reserveBase: bigint;
  reserveQuote: bigint;
  state: number;
  listedAt: bigint;
  tokenType: number;
  vault: Address;
  vaultFactory: Address;
  poolDetails: string;
}

export type CheeseRuntime = Pick<
  CheesePool,
  | 'index'
  | 'token'
  | 'quoteToken'
  | 'fundManager'
  | 'initialBase'
  | 'initialQuote'
  | 'totalSellingBase'
  | 'reserveBase'
  | 'reserveQuote'
  | 'state'
  | 'listedAt'
  | 'tokenType'
>;

export interface CheeseRawQuote {
  kind: 'cheese';
  quoteSide: 'exactIn';
  match: InternalPoolMatch;
  contracts: NonNullable<ReturnType<typeof getCheeseContracts>>;
  runtime: CheeseRuntime;
  inputAmount: bigint;
  outputAmount: bigint;
  minOutputAmount: bigint;
}

function field(value: unknown, name: string, index: number): unknown {
  if (Array.isArray(value)) return value[index];
  if (!value || typeof value !== 'object') return undefined;
  return (value as Record<string, unknown>)[name] ?? (value as Record<number, unknown>)[index];
}

function addressField(value: unknown, name: string, index: number): Address {
  const result = field(value, name, index);
  if (typeof result !== 'string' || !isAddress(result)) throw new Error('CHEESE_POOL_INVALID');
  return getAddress(result) as Address;
}

function bigintField(value: unknown, name: string, index: number): bigint {
  const result = field(value, name, index);
  if (typeof result !== 'bigint' || result < 0n) throw new Error('CHEESE_POOL_INVALID');
  return result;
}

function uint8Field(value: unknown, name: string, index: number): number {
  const result = field(value, name, index);
  const numeric = typeof result === 'bigint' ? Number(result) : result;
  if (!Number.isInteger(numeric) || Number(numeric) < 0 || Number(numeric) > 255) {
    throw new Error('CHEESE_POOL_INVALID');
  }
  return Number(numeric);
}

function sameAddress(left: string, right: string): boolean {
  return left.toLowerCase() === right.toLowerCase();
}

function safeTimestamp(value: bigint): number | undefined {
  return value <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(value) : undefined;
}

function mainTokenFromContext(context: QuoteRequestContext, match: InternalPoolMatch): Token {
  return sameAddress(context.inputToken.address, match.mainTokenAddress)
    ? context.inputToken
    : context.outputToken;
}

function assertCheesePairIdentity(
  context: QuoteRequestContext,
  match: InternalPoolMatch,
  raisedToken: Token,
): void {
  const contextMain = match.isSell ? context.inputToken : context.outputToken;
  const contextRaised = match.isSell ? context.outputToken : context.inputToken;
  if (
    match.kind !== 'cheese'
    || contextMain.chainId !== context.chainId
    || contextRaised.chainId !== context.chainId
    || !sameAddress(contextMain.address, match.mainTokenAddress)
    || !sameAddress(contextRaised.address, match.raisedTokenAddress)
    || !sameAddress(raisedToken.address, contextRaised.address)
  ) {
    throw new Error('CHEESE_PAIR_CHANGED');
  }
}

export function normalizeCheesePool(value: unknown): CheesePool {
  const poolDetails = field(value, 'poolDetails', 16);
  if (typeof poolDetails !== 'string') throw new Error('CHEESE_POOL_INVALID');
  return {
    index: bigintField(value, 'index', 0),
    owner: addressField(value, 'owner', 1),
    token: addressField(value, 'token', 2),
    quoteToken: addressField(value, 'quoteToken', 3),
    fundManager: addressField(value, 'fundManager', 4),
    router: addressField(value, 'router', 5),
    initialBase: bigintField(value, 'initialBase', 6),
    initialQuote: bigintField(value, 'initialQuote', 7),
    totalSellingBase: bigintField(value, 'totalSellingBase', 8),
    reserveBase: bigintField(value, 'reserveBase', 9),
    reserveQuote: bigintField(value, 'reserveQuote', 10),
    state: uint8Field(value, 'state', 11),
    listedAt: bigintField(value, 'listedAt', 12),
    tokenType: uint8Field(value, 'tokenType', 13),
    vault: addressField(value, 'vault', 14),
    vaultFactory: addressField(value, 'vaultFactory', 15),
    poolDetails,
  };
}

export function toCheeseRuntime(pool: CheesePool): CheeseRuntime {
  return {
    index: pool.index,
    token: pool.token,
    quoteToken: pool.quoteToken,
    fundManager: pool.fundManager,
    initialBase: pool.initialBase,
    initialQuote: pool.initialQuote,
    totalSellingBase: pool.totalSellingBase,
    reserveBase: pool.reserveBase,
    reserveQuote: pool.reserveQuote,
    state: pool.state,
    listedAt: pool.listedAt,
    tokenType: pool.tokenType,
  };
}

export function requireTradeableCheeseRuntime(value: unknown, mainTokenAddress: string): CheeseRuntime {
  const pool = normalizeCheesePool(value);
  if (
    !sameAddress(pool.token, mainTokenAddress)
    || sameAddress(pool.token, ZERO_ADDRESS)
    || sameAddress(pool.fundManager, ZERO_ADDRESS)
    || pool.state !== CHEESE_ACTIVE_STATE
  ) {
    throw new Error('CHEESE_POOL_NOT_TRADEABLE');
  }
  return toCheeseRuntime(pool);
}

export function assertCheeseRuntimeFresh(pool: CheesePool, runtime: CheeseRuntime): void {
  if (
    pool.index !== runtime.index
    || !sameAddress(pool.token, runtime.token)
    || !sameAddress(pool.quoteToken, runtime.quoteToken)
    || !sameAddress(pool.fundManager, runtime.fundManager)
    || pool.state !== CHEESE_ACTIVE_STATE
    || runtime.state !== CHEESE_ACTIVE_STATE
  ) {
    throw new Error('CHEESE_POOL_CHANGED');
  }
}

export function cheeseAvailableAmount(pool: CheesePool): bigint {
  const unsoldVirtualBase = pool.initialBase > pool.totalSellingBase
    ? pool.initialBase - pool.totalSellingBase
    : 0n;
  return pool.reserveBase > unsoldVirtualBase ? pool.reserveBase - unsoldVirtualBase : 0n;
}

export function cheeseRaisedAmount(pool: CheesePool): bigint {
  return pool.reserveQuote > pool.initialQuote ? pool.reserveQuote - pool.initialQuote : 0n;
}

export function buildCheeseProgressRate(progressBps: bigint): number {
  const bounded = progressBps > 10_000n ? 10_000n : progressBps;
  return Number(bounded) / 100;
}

export function buildCheeseInternalDetails(input: {
  match: InternalPoolMatch;
  mainToken: Token;
  raisedToken?: Token;
  runtime: CheeseRuntime;
  poolValue: unknown;
  progressBps: unknown;
  graduationQuote: unknown;
  buyTaxBps?: unknown;
  sellTaxBps?: unknown;
}): InternalQuoteDetails {
  const pool = normalizeCheesePool(input.poolValue);
  assertCheeseRuntimeFresh(pool, input.runtime);
  if (typeof input.progressBps !== 'bigint' || typeof input.graduationQuote !== 'bigint') {
    throw new Error('CHEESE_DETAILS_UNAVAILABLE');
  }
  const taxDetails = buildInternalTaxDetails(resolveCheeseTokenTaxRates({
    tokenType: input.runtime.tokenType,
    buyTaxBps: input.buyTaxBps,
    sellTaxBps: input.sellTaxBps,
  }), input.match.isSell);
  return {
    kind: 'cheese',
    status: pool.state,
    launchTime: safeTimestamp(pool.listedAt),
    ...taxDetails,
    progressRate: buildCheeseProgressRate(input.progressBps),
    availableAmount: cheeseAvailableAmount(pool).toString(),
    availableSymbol: input.mainToken.symbol,
    availableTokenAddress: pool.token,
    raisedAmount: cheeseRaisedAmount(pool).toString(),
    saleRaisedAmount: input.graduationQuote.toString(),
    raisedSymbol: input.raisedToken?.symbol,
    raisedTokenAddress: pool.quoteToken,
  };
}

export function buildCheeseRouteLabel(): string {
  return 'Cheese';
}

export function buildCheeseQuoteResult(input: {
  context: QuoteRequestContext;
  requestKey: string;
  match: InternalPoolMatch;
  raisedToken: Token;
  runtime: CheeseRuntime;
  poolValue: unknown;
  quotedOutputAmount: unknown;
  progressBps: unknown;
  graduationQuote: unknown;
  buyTaxBps?: unknown;
  sellTaxBps?: unknown;
}): QuoteResult {
  if (input.context.quoteSide !== 'exactIn') throw new Error('Cheese exactOut is not supported');
  const contracts = getCheeseContracts(input.context.chainId);
  if (!contracts?.contract) throw new Error('Cheese contract missing');
  assertCheesePairIdentity(input.context, input.match, input.raisedToken);
  const pool = normalizeCheesePool(input.poolValue);
  assertCheeseRuntimeFresh(pool, input.runtime);
  if (!sameAddress(pool.quoteToken, input.raisedToken.address)) throw new Error('CHEESE_QUOTE_TOKEN_CHANGED');
  if (typeof input.quotedOutputAmount !== 'bigint' || input.quotedOutputAmount <= 0n) {
    throw new Error('CHEESE_QUOTE_UNAVAILABLE');
  }
  if (typeof input.progressBps !== 'bigint' || typeof input.graduationQuote !== 'bigint') {
    throw new Error('CHEESE_DETAILS_UNAVAILABLE');
  }

  const inputAmount = BigInt(decimalToUnits(input.context.payAmount, input.context.inputToken.decimals));
  const minOutputAmount = applySlippageValue(input.quotedOutputAmount, input.context.slippageBps);
  const routeLabel = buildCheeseRouteLabel();
  const currentRuntime = toCheeseRuntime(pool);
  const mainToken = mainTokenFromContext(input.context, input.match);
  const internalDetails = buildCheeseInternalDetails({
    match: input.match,
    mainToken,
    raisedToken: input.raisedToken,
    runtime: currentRuntime,
    poolValue: input.poolValue,
    progressBps: input.progressBps,
    graduationQuote: input.graduationQuote,
    buyTaxBps: input.buyTaxBps,
    sellTaxBps: input.sellTaxBps,
  });
  const raw: CheeseRawQuote = {
    kind: 'cheese',
    quoteSide: 'exactIn',
    match: input.match,
    contracts,
    runtime: currentRuntime,
    inputAmount,
    outputAmount: input.quotedOutputAmount,
    minOutputAmount,
  };

  return {
    sourceId: 'cheese',
    requestKey: input.requestKey,
    inputAmount: inputAmount.toString(),
    outputAmount: input.quotedOutputAmount.toString(),
    routeLabel,
    routeTokens: [input.context.inputToken.address, input.context.outputToken.address],
    dexType: routeLabel,
    minReceiveAmount: minOutputAmount.toString(),
    internalDetails,
    preview: {
      previewQuoteId: `internal-cheese-${input.requestKey}`,
      quoteSide: 'EXACT_INPUT',
      expectedAmountOut: input.quotedOutputAmount.toString(),
      amountOutMin: minOutputAmount.toString(),
      route: {
        label: routeLabel,
        path: [input.context.inputToken.address, input.context.outputToken.address],
        protocols: [routeLabel],
      },
      source: 'cheese',
    },
    raw,
  };
}
