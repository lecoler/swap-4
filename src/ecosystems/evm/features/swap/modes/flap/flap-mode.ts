import { decodeFunctionResult, encodeFunctionData } from 'viem';
import { getFlapContracts } from '../../../../domains/quotes/internal/flap-contracts';
import { flapInitAbi } from '../../../../domains/quotes/internal/flap-init-abi';
import {
  normalizeFlapTokenInfo,
  resolveFlapContractQuoteToken,
} from '../../../../domains/quotes/internal/flap-quote-model';
import {
  buildInternalCapabilityRevision,
} from '../../../../domains/quotes/internal/internal-execution';
import type { InternalPoolMatch } from '../../../../domains/quotes/internal/internal-pool-types';
import type { Address } from '../../../../domains/routefi/types';
import type { AggregateReadItem, AggregateReadPlan } from '../../../../domains/rpc/aggregate-read-plan';
import { buildAllowanceReadItem } from '../../../../domains/wallet/allowance';

export interface FlapModeInput {
  chainId: number;
  match: InternalPoolMatch;
  owner?: Address;
  inputTokenAddress?: Address;
  approvalSpender?: Address;
}

function requireContracts(chainId: number): NonNullable<ReturnType<typeof getFlapContracts>> {
  const contracts = getFlapContracts(chainId);
  if (!contracts?.contract) throw new Error(`Flap contracts are not configured for chain ${chainId}`);
  return contracts;
}

export function buildFlapTokenInfoItem(input: {
  chainId: number;
  match: InternalPoolMatch;
  id?: string;
}): AggregateReadItem<unknown> {
  const contracts = requireContracts(input.chainId);
  return {
    id: input.id ?? 'flap.getTokenV8Safe',
    target: contracts.contract,
    allowFailure: false,
    callData: encodeFunctionData({
      abi: flapInitAbi,
      functionName: 'getTokenV8Safe',
      args: [input.match.mainTokenAddress],
    }),
    decode: (returnData) => decodeFunctionResult({
      abi: flapInitAbi,
      functionName: 'getTokenV8Safe',
      data: returnData,
    }),
  };
}

export function buildFlapInitPlan(input: FlapModeInput): AggregateReadPlan {
  const contracts = requireContracts(input.chainId);
  const items: AggregateReadItem<unknown>[] = [buildFlapTokenInfoItem(input)];
  const allowance = buildAllowanceReadItem({
    token: input.inputTokenAddress,
    owner: input.owner,
    spender: input.approvalSpender ?? contracts.contract,
    allowFailure: true,
  });
  if (allowance) items.push(allowance);
  return { items };
}

export function getFlapQuoteTokenAddressFromValue(input: {
  match: InternalPoolMatch;
  value: unknown;
}): Address {
  return resolveFlapContractQuoteToken(input.match, normalizeFlapTokenInfo(input.value));
}

export function getFlapTokenInfoFromValue(value: unknown): ReturnType<typeof normalizeFlapTokenInfo> {
  return normalizeFlapTokenInfo(value);
}

export function buildFlapCapabilityRevision(input: {
  chainId: number;
  match: InternalPoolMatch;
  tokenInfo: ReturnType<typeof normalizeFlapTokenInfo>;
}): string {
  const contracts = requireContracts(input.chainId);
  return buildInternalCapabilityRevision({
    kind: 'flap',
    contract: contracts.contract,
    mainTokenAddress: input.match.mainTokenAddress,
    actualRaisedTokenAddress: input.tokenInfo.quoteTokenAddress,
    status: input.tokenInfo.status,
    templateOrVersion: input.tokenInfo.tokenVersion,
    nativeToQuoteSwapEnabled: input.tokenInfo.nativeToQuoteSwapEnabled,
    buyTaxRate: input.tokenInfo.buyTaxRate,
    sellTaxRate: input.tokenInfo.sellTaxRate,
  });
}
