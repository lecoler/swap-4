import { decodeFunctionResult, encodeFunctionData } from 'viem';
import { buildAllowanceReadItem } from '../../../../domains/wallet/allowance';
import { getCheeseContracts } from '../../../../domains/quotes/internal/cheese-contracts';
import { cheeseInitAbi } from '../../../../domains/quotes/internal/cheese-init-abi';
import {
  buildCheeseQuoteResult,
  requireTradeableCheeseRuntime,
  type CheeseRuntime,
} from '../../../../domains/quotes/internal/cheese-quote-model';
import { cheeseQuoteAbi } from '../../../../domains/quotes/internal/cheese-quote-abi';
import {
  cheeseTokenTaxAbi,
  isCheeseTaxTokenType,
} from '../../../../domains/quotes/internal/cheese-token-tax';
import type { InternalPoolMatch } from '../../../../domains/quotes/internal/internal-pool-types';
import type { QuoteRequestContext, QuoteResult } from '../../../../domains/quotes/quote-source';
import type { AggregateReadItem, AggregateReadPlan } from '../../../../domains/rpc/aggregate-read-plan';
import type { Address, Token } from '../../../../domains/routefi/types';

export interface CheeseModeInput {
  chainId: number;
  match: InternalPoolMatch;
  owner?: Address;
  inputTokenAddress?: Address;
  approvalSpender?: Address;
}

export interface CheeseAmountRefreshInput {
  chainId: number;
  match: InternalPoolMatch;
  runtime: CheeseRuntime;
  inputAmount: bigint;
}

function requireContracts(chainId: number): NonNullable<ReturnType<typeof getCheeseContracts>> {
  const contracts = getCheeseContracts(chainId);
  if (!contracts?.contract) throw new Error(`Cheese contracts are not configured for chain ${chainId}`);
  return contracts;
}

export function buildCheesePoolItem(input: {
  chainId: number;
  mainTokenAddress: Address;
  id?: string;
}): AggregateReadItem<unknown> {
  const contracts = requireContracts(input.chainId);
  return {
    id: input.id ?? 'cheese.pool',
    target: contracts.contract,
    allowFailure: false,
    callData: encodeFunctionData({
      abi: cheeseInitAbi,
      functionName: 'getBondingCurvePoolByToken',
      args: [input.mainTokenAddress],
    }),
    decode: (returnData) => decodeFunctionResult({
      abi: cheeseInitAbi,
      functionName: 'getBondingCurvePoolByToken',
      data: returnData,
    }),
  };
}

export function buildCheeseInitPlan(input: CheeseModeInput): AggregateReadPlan {
  const contracts = requireContracts(input.chainId);
  const items: AggregateReadItem<unknown>[] = [buildCheesePoolItem({
    chainId: input.chainId,
    mainTokenAddress: input.match.mainTokenAddress,
  })];
  const allowance = buildAllowanceReadItem({
    token: input.inputTokenAddress,
    owner: input.owner,
    spender: input.approvalSpender ?? contracts.contract,
    allowFailure: true,
  });
  if (allowance) items.push(allowance);
  return { items };
}

function buildCheeseQuoteItem(input: CheeseAmountRefreshInput): AggregateReadItem<unknown> {
  const contracts = requireContracts(input.chainId);
  const functionName = input.match.isSell ? 'quoteSellBondingCurve' : 'quoteBuyBondingCurve';
  return {
    id: 'cheese.quoteExactInput',
    target: contracts.contract,
    allowFailure: false,
    callData: encodeFunctionData({
      abi: cheeseQuoteAbi,
      functionName,
      args: [input.runtime.fundManager, input.inputAmount],
    }),
    decode: (returnData) => decodeFunctionResult({
      abi: cheeseQuoteAbi,
      functionName,
      data: returnData,
    }),
  };
}

function buildCheeseDetailItem(input: {
  chainId: number;
  runtime: CheeseRuntime;
  functionName: 'bondingCurveProgressBps' | 'bondingCurveGraduationQuote';
  id: string;
}): AggregateReadItem<unknown> {
  const contracts = requireContracts(input.chainId);
  return {
    id: input.id,
    target: contracts.contract,
    allowFailure: false,
    callData: encodeFunctionData({
      abi: cheeseInitAbi,
      functionName: input.functionName,
      args: [input.runtime.fundManager],
    }),
    decode: (returnData) => decodeFunctionResult({
      abi: cheeseInitAbi,
      functionName: input.functionName,
      data: returnData,
    }),
  };
}

function buildCheeseTaxItem(input: {
  runtime: CheeseRuntime;
  functionName: 'BUY_TAX_BPS' | 'SELL_TAX_BPS';
  id: string;
}): AggregateReadItem<unknown> {
  return {
    id: input.id,
    target: input.runtime.token,
    allowFailure: true,
    callData: encodeFunctionData({ abi: cheeseTokenTaxAbi, functionName: input.functionName }),
    decode: (returnData) => decodeFunctionResult({
      abi: cheeseTokenTaxAbi,
      functionName: input.functionName,
      data: returnData,
    }),
  };
}

export function buildCheeseAmountRefreshPlan(input: CheeseAmountRefreshInput): AggregateReadPlan {
  const items: AggregateReadItem<unknown>[] = [
    buildCheesePoolItem({
      chainId: input.chainId,
      mainTokenAddress: input.match.mainTokenAddress,
    }),
    buildCheeseQuoteItem(input),
    buildCheeseDetailItem({
      chainId: input.chainId,
      runtime: input.runtime,
      functionName: 'bondingCurveProgressBps',
      id: 'cheese.progressBps',
    }),
    buildCheeseDetailItem({
      chainId: input.chainId,
      runtime: input.runtime,
      functionName: 'bondingCurveGraduationQuote',
      id: 'cheese.graduationQuote',
    }),
  ];
  if (isCheeseTaxTokenType(input.runtime.tokenType)) {
    items.push(
      buildCheeseTaxItem({
        runtime: input.runtime,
        functionName: 'BUY_TAX_BPS',
        id: 'cheese.buyTaxBps',
      }),
      buildCheeseTaxItem({
        runtime: input.runtime,
        functionName: 'SELL_TAX_BPS',
        id: 'cheese.sellTaxBps',
      }),
    );
  }
  return { items };
}

export function buildCheeseInitContextFromAggregate(input: {
  match: InternalPoolMatch;
  values: Record<string, unknown>;
}): { runtime: CheeseRuntime; quoteTokenAddress: Address } {
  const runtime = requireTradeableCheeseRuntime(input.values['cheese.pool'], input.match.mainTokenAddress);
  return { runtime, quoteTokenAddress: runtime.quoteToken };
}

export function buildCheeseQuoteResultFromAggregate(input: {
  context: QuoteRequestContext;
  requestKey: string;
  match: InternalPoolMatch;
  raisedToken: Token;
  runtime: CheeseRuntime;
  values: Record<string, unknown>;
}): QuoteResult {
  return buildCheeseQuoteResult({
    context: input.context,
    requestKey: input.requestKey,
    match: input.match,
    raisedToken: input.raisedToken,
    runtime: input.runtime,
    poolValue: input.values['cheese.pool'],
    quotedOutputAmount: input.values['cheese.quoteExactInput'],
    progressBps: input.values['cheese.progressBps'],
    graduationQuote: input.values['cheese.graduationQuote'],
    buyTaxBps: input.values['cheese.buyTaxBps'],
    sellTaxBps: input.values['cheese.sellTaxBps'],
  });
}
