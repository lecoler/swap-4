import { decodeFunctionResult, encodeFunctionData } from 'viem';
import { getFourMemeContracts } from '../../../../domains/quotes/internal/fourmeme-contracts';
import { fourMemeInitAbi } from '../../../../domains/quotes/internal/fourmeme-init-abi';
import type { FourMemeTokenInfo } from '../../../../domains/quotes/internal/fourmeme-token-info';
import {
  buildInternalCapabilityRevision,
} from '../../../../domains/quotes/internal/internal-execution';
import type { InternalPoolMatch } from '../../../../domains/quotes/internal/internal-pool-types';
import type { Address } from '../../../../domains/trading/types';
import type { AggregateReadItem, AggregateReadPlan } from '../../../../domains/rpc/aggregate-read-plan';
import { buildAllowanceReadItem } from '../../../../domains/wallet/allowance';

export interface FourMemeModeInput {
  chainId: number;
  match: InternalPoolMatch;
  owner?: Address;
  inputTokenAddress?: Address;
  approvalSpender?: Address;
}

function requireContracts(chainId: number): NonNullable<ReturnType<typeof getFourMemeContracts>> {
  const contracts = getFourMemeContracts(chainId);
  if (!contracts?.contract || !contracts.helper) throw new Error(`FourMeme contracts are not configured for chain ${chainId}`);
  return contracts;
}

export function buildFourMemeTokenInfoItem(input: {
  chainId: number;
  match: InternalPoolMatch;
  id?: string;
}): AggregateReadItem<unknown> {
  const contracts = requireContracts(input.chainId);
  return {
    id: input.id ?? 'fourmeme.tokenInfo',
    target: contracts.contract,
    allowFailure: false,
    callData: encodeFunctionData({
      abi: fourMemeInitAbi,
      functionName: '_tokenInfos',
      args: [input.match.mainTokenAddress],
    }),
    decode: (returnData) => decodeFunctionResult({
      abi: fourMemeInitAbi,
      functionName: '_tokenInfos',
      data: returnData,
    }),
  };
}

export function buildFourMemeInitPlan(input: FourMemeModeInput): AggregateReadPlan {
  const contracts = requireContracts(input.chainId);
  const items: AggregateReadItem<unknown>[] = [buildFourMemeTokenInfoItem(input)];
  const allowance = buildAllowanceReadItem({
    token: input.inputTokenAddress,
    owner: input.owner,
    spender: input.approvalSpender ?? contracts.contract,
    allowFailure: true,
  });
  if (allowance) items.push(allowance);
  return { items };
}

export function buildFourMemeCapabilityRevision(input: {
  chainId: number;
  match: InternalPoolMatch;
  tokenInfo: FourMemeTokenInfo;
}): string {
  const contracts = requireContracts(input.chainId);
  return buildInternalCapabilityRevision({
    kind: 'fourmeme',
    contract: contracts.contract,
    helper: contracts.helper,
    mainTokenAddress: input.match.mainTokenAddress,
    actualRaisedTokenAddress: input.tokenInfo[1],
    status: input.tokenInfo[12],
    templateOrVersion: input.tokenInfo[2],
  });
}
