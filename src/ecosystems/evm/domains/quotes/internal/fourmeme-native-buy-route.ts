import { decodeFunctionResult, encodeFunctionData } from 'viem';
import { BSC_WBNB_ADDRESS, ZERO_ADDRESS } from '../../../config/chain-addresses';
import { QUOTE_ENGINE_ABI } from '../../routefi/onchain/abi';
import { getRouteFiOnchainConfig } from '../../routefi/onchain/config';
import { createRouteFiQuoteRpcClient } from '../../routefi/onchain/quote-rpc-client';
import { FeeMode, type RouteFiOnchainQuoteResult } from '../../routefi/onchain/types';
import type { Address } from '../../routefi/types';
import { getFourMemeContracts } from './fourmeme-contracts';
import { createInternalPublicClient } from './internal-public-client';

const BPS_DENOMINATOR = 10_000n;
const STOCK_ROUTER_INPUT_FEE_BPS = 100n;
const PANCAKE_V3_PROTOCOL_TYPE = 1;

const pancakeV3PoolIdentityAbi = [
  {
    type: 'function',
    name: 'factory',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ name: '', type: 'address' }],
  },
  {
    type: 'function',
    name: 'token0',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ name: '', type: 'address' }],
  },
  {
    type: 'function',
    name: 'token1',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ name: '', type: 'address' }],
  },
  {
    type: 'function',
    name: 'fee',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ name: '', type: 'uint24' }],
  },
] as const;

const pancakeV3FactoryAbi = [
  {
    type: 'function',
    name: 'getPool',
    stateMutability: 'view',
    inputs: [
      { name: 'tokenA', type: 'address' },
      { name: 'tokenB', type: 'address' },
      { name: 'fee', type: 'uint24' },
    ],
    outputs: [{ name: 'pool', type: 'address' }],
  },
] as const;

export type FourMemeNativeBuyRoute =
  | { kind: 'helper3' }
  | {
      kind: 'pancake-v3-stock';
      router: Address;
      factory: Address;
      pool: Address;
      fee: number;
      tokenMiddle: Address;
    };

interface PancakeV3PoolIdentity {
  pool: Address;
  canonicalPool: Address;
  factory: Address;
  token0: Address;
  token1: Address;
  fee: number;
}

export interface FourMemeStockNativeBuyQuote {
  quoteAmount: bigint;
  route: Extract<FourMemeNativeBuyRoute, { kind: 'pancake-v3-stock' }>;
}

function sameAddress(left: string, right: string): boolean {
  return left.toLowerCase() === right.toLowerCase();
}

export function applyFourMemeStockRouterInputFee(amountIn: bigint): bigint {
  return amountIn * (BPS_DENOMINATOR - STOCK_ROUTER_INPUT_FEE_BPS) / BPS_DENOMINATOR;
}

export function resolveFourMemePancakeV3StockQuote(input: {
  quote: RouteFiOnchainQuoteResult;
  raisedTokenAddress: Address;
  router: Address;
  expectedFactory: Address;
  poolIdentity: PancakeV3PoolIdentity;
  expectedAmountIn: bigint;
}): FourMemeStockNativeBuyQuote {
  const { quote } = input;
  const [leg] = quote.route.legs;
  const poolTokensMatch = (
    sameAddress(input.poolIdentity.token0, BSC_WBNB_ADDRESS)
    && sameAddress(input.poolIdentity.token1, input.raisedTokenAddress)
  ) || (
    sameAddress(input.poolIdentity.token1, BSC_WBNB_ADDRESS)
    && sameAddress(input.poolIdentity.token0, input.raisedTokenAddress)
  );
  if (
    !quote.ok
    || quote.amountIn !== input.expectedAmountIn
    || quote.amountOut <= 0n
    || quote.feeAmount !== 0n
    || quote.route.legs.length !== 1
    || quote.route.poolHopCount !== 1
    || !leg
    || leg.protocolType !== PANCAKE_V3_PROTOCOL_TYPE
    || leg.poolHops !== 1
    || !sameAddress(leg.tokenIn, BSC_WBNB_ADDRESS)
    || !sameAddress(leg.tokenOut, input.raisedTokenAddress)
    || !sameAddress(leg.pool, input.poolIdentity.pool)
    || !sameAddress(leg.pool, input.poolIdentity.canonicalPool)
    || !sameAddress(input.poolIdentity.factory, input.expectedFactory)
    || !poolTokensMatch
    || input.poolIdentity.fee !== leg.fee
    || leg.fee <= 0
  ) {
    throw new Error('FOURMEME_STOCK_ROUTE_UNAVAILABLE');
  }

  return {
    quoteAmount: quote.amountOut,
    route: {
      kind: 'pancake-v3-stock',
      router: input.router,
      factory: input.expectedFactory,
      pool: leg.pool,
      fee: leg.fee,
      tokenMiddle: input.raisedTokenAddress,
    },
  };
}

async function readPancakeV3PoolIdentity(
  chainId: number,
  pool: Address,
  expectedFactory: Address,
  raisedTokenAddress: Address,
  expectedFee: number,
): Promise<PancakeV3PoolIdentity> {
  const client = createInternalPublicClient(chainId);
  const [factory, token0, token1, fee] = await client.multicall({
    allowFailure: false,
    contracts: [
      { address: pool, abi: pancakeV3PoolIdentityAbi, functionName: 'factory' },
      { address: pool, abi: pancakeV3PoolIdentityAbi, functionName: 'token0' },
      { address: pool, abi: pancakeV3PoolIdentityAbi, functionName: 'token1' },
      { address: pool, abi: pancakeV3PoolIdentityAbi, functionName: 'fee' },
    ],
  });
  const canonicalPool = await client.readContract({
    address: expectedFactory,
    abi: pancakeV3FactoryAbi,
    functionName: 'getPool',
    args: [BSC_WBNB_ADDRESS, raisedTokenAddress, expectedFee],
  });
  return {
    pool,
    canonicalPool,
    factory,
    token0,
    token1,
    fee,
  };
}

export async function quoteFourMemePancakeV3StockNativeBuy(input: {
  chainId: number;
  raisedTokenAddress: Address;
  inputAmount: bigint;
  slippageBps: number;
}): Promise<FourMemeStockNativeBuyQuote> {
  const contracts = getFourMemeContracts(input.chainId);
  const routeFi = getRouteFiOnchainConfig(input.chainId);
  if (!contracts?.stockRouter || !contracts.stockV3Factory || !routeFi.enabled) {
    throw new Error('FOURMEME_STOCK_ROUTE_UNAVAILABLE');
  }
  const effectiveInput = applyFourMemeStockRouterInputFee(input.inputAmount);
  if (effectiveInput <= 0n) throw new Error('FOURMEME_STOCK_ROUTE_UNAVAILABLE');

  const callData = encodeFunctionData({
    abi: QUOTE_ENGINE_ABI,
    functionName: 'quoteBestExactInput',
    args: [
      {
        tokenIn: ZERO_ADDRESS,
        tokenOut: input.raisedTokenAddress,
        amountIn: effectiveInput,
        amountOut: 0n,
        feeMode: FeeMode.FROM_INPUT,
      },
      input.slippageBps,
    ],
  });
  const result = await createRouteFiQuoteRpcClient(input.chainId).call({
    to: routeFi.contracts.quoteEngine,
    data: callData,
    batch: false,
  });
  if (!result.data) throw new Error('FOURMEME_STOCK_ROUTE_UNAVAILABLE');
  const quote = decodeFunctionResult({
    abi: QUOTE_ENGINE_ABI,
    functionName: 'quoteBestExactInput',
    data: result.data,
  }) as RouteFiOnchainQuoteResult;
  const pool = quote.route.legs[0]?.pool;
  if (!pool) throw new Error('FOURMEME_STOCK_ROUTE_UNAVAILABLE');
  const poolIdentity = await readPancakeV3PoolIdentity(
    input.chainId,
    pool,
    contracts.stockV3Factory,
    input.raisedTokenAddress,
    quote.route.legs[0].fee,
  );
  return resolveFourMemePancakeV3StockQuote({
    quote,
    raisedTokenAddress: input.raisedTokenAddress,
    router: contracts.stockRouter,
    expectedFactory: contracts.stockV3Factory,
    poolIdentity,
    expectedAmountIn: effectiveInput,
  });
}
