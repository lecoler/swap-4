import { decodeFunctionResult, encodeFunctionData } from 'viem';
import { getCheeseContracts } from '../../../../domains/quotes/internal/cheese-contracts';
import { cheeseInitAbi } from '../../../../domains/quotes/internal/cheese-init-abi';
import {
  requireTradeableCheeseRuntime,
  type CheeseRuntime,
} from '../../../../domains/quotes/internal/cheese-quote-model';
import type { InternalPoolMatch } from '../../../../domains/quotes/internal/internal-pool-types';
import type { Address } from '../../../../domains/trading/types';
import type { AggregateReadItem, AggregateReadPlan } from '../../../../domains/rpc/aggregate-read-plan';
import { buildAllowanceReadItem } from '../../../../domains/wallet/allowance';

export interface CheeseModeInput {
  chainId: number;
  match: InternalPoolMatch;
  owner?: Address;
  inputTokenAddress?: Address;
  approvalSpender?: Address;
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

export function buildCheeseInitContextFromAggregate(input: {
  match: InternalPoolMatch;
  values: Record<string, unknown>;
}): { runtime: CheeseRuntime; quoteTokenAddress: Address } {
  const runtime = requireTradeableCheeseRuntime(input.values['cheese.pool'], input.match.mainTokenAddress);
  return { runtime, quoteTokenAddress: runtime.quoteToken };
}
