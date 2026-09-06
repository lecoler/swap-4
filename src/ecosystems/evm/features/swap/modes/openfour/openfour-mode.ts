import { decodeFunctionResult, encodeFunctionData } from 'viem';
import type { InternalPoolMatch } from '../../../../domains/quotes/internal/internal-pool-types';
import { getOpenFourContracts } from '../../../../domains/quotes/internal/openfour-contracts';
import { openFourInitAbi } from '../../../../domains/quotes/internal/openfour-init-abi';
import {
  normalizeOpenFourRuntime,
  normalizeOpenFourSnapshot,
  type OpenFourRuntime,
  type OpenFourSnapshot,
} from '../../../../domains/quotes/internal/openfour-mapper';
import type { Address } from '../../../../domains/routefi/types';
import type { AggregateReadItem, AggregateReadPlan } from '../../../../domains/rpc/aggregate-read-plan';
import { buildAllowanceReadItem } from '../../../../domains/wallet/allowance';

export { buildOpenFourCapabilityRevision } from '../../../../domains/quotes/internal/openfour-mapper';
export { assertOpenFourBuyTransferable } from '../../../../domains/quotes/internal/openfour-transfer-liveness';

export interface OpenFourModeInput {
  chainId: number;
  match: InternalPoolMatch;
  owner?: Address;
  inputTokenAddress?: Address;
  approvalSpender?: Address;
}

function requireContracts(chainId: number): NonNullable<ReturnType<typeof getOpenFourContracts>> {
  const contracts = getOpenFourContracts(chainId);
  if (!contracts?.contract || !contracts.helper) throw new Error(`OpenFour contracts are not configured for chain ${chainId}`);
  return contracts;
}

export function buildOpenFourSnapshotItem(input: {
  chainId: number;
  match: InternalPoolMatch;
  id?: string;
}): AggregateReadItem<unknown> {
  const contracts = requireContracts(input.chainId);
  return {
    id: input.id ?? 'openfour.snapshot',
    target: contracts.helper,
    allowFailure: false,
    callData: encodeFunctionData({
      abi: openFourInitAbi,
      functionName: 'getCurveLiquiditySnapshot',
      args: [input.match.mainTokenAddress],
    }),
    decode: (returnData) => decodeFunctionResult({
      abi: openFourInitAbi,
      functionName: 'getCurveLiquiditySnapshot',
      data: returnData,
    }),
  };
}

export function buildOpenFourInitPlan(input: OpenFourModeInput): AggregateReadPlan {
  const contracts = requireContracts(input.chainId);
  const items: AggregateReadItem<unknown>[] = [
    {
      id: 'openfour.tokens',
      target: contracts.contract,
      allowFailure: false,
      callData: encodeFunctionData({
        abi: openFourInitAbi,
        functionName: 'tokens',
        args: [input.match.mainTokenAddress],
      }),
      decode: (returnData) => decodeFunctionResult({
        abi: openFourInitAbi,
        functionName: 'tokens',
        data: returnData,
      }),
    },
    {
      id: 'openfour.tokenPhase',
      target: input.match.mainTokenAddress,
      allowFailure: true,
      callData: encodeFunctionData({
        abi: openFourInitAbi,
        functionName: 'tokenPhase',
      }),
      decode: (returnData) => decodeFunctionResult({
        abi: openFourInitAbi,
        functionName: 'tokenPhase',
        data: returnData,
      }),
    },
    buildOpenFourSnapshotItem(input),
  ];
  const allowance = buildAllowanceReadItem({
    token: input.inputTokenAddress,
    owner: input.owner,
    spender: input.approvalSpender ?? contracts.contract,
    allowFailure: true,
  });
  if (allowance) items.push(allowance);
  return { items };
}

export function buildOpenFourInitContextFromAggregate(values: Record<string, unknown>): {
  runtime?: OpenFourRuntime;
  snapshot?: OpenFourSnapshot;
} {
  return {
    runtime: normalizeOpenFourRuntime(values['openfour.tokens']),
    snapshot: normalizeOpenFourSnapshot(values['openfour.snapshot']),
  };
}
