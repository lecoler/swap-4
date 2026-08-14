import { ZERO_ADDRESS } from '../../../config/chains';
import { getFlapContracts } from '../../../domains/quotes/internal/flap-contracts';
import { getFourMemeContracts } from '../../../domains/quotes/internal/fourmeme-contracts';
import { getOpenFourContracts } from '../../../domains/quotes/internal/openfour-contracts';
import { getCheeseContracts } from '../../../domains/quotes/internal/cheese-contracts';
import type { InternalPoolKind } from '../../../domains/quotes/internal/internal-pool-types';
import type { Address, Token } from '../../../domains/routefi/types';
import {
  writeSwapAllowanceSnapshot,
  writeSwapAllowanceUnknown,
} from '../../../domains/wallet/swap-allowance-snapshot';

function sameTokenAddress(a: string | undefined, b: string | undefined): boolean {
  return Boolean(a && b && a.toLowerCase() === b.toLowerCase());
}

function internalModeSpender(chainId: number, mode: InternalPoolKind): Address | undefined {
  if (mode === 'fourmeme') return getFourMemeContracts(chainId)?.contract;
  if (mode === 'flap') return getFlapContracts(chainId)?.contract;
  if (mode === 'openfour') return getOpenFourContracts(chainId)?.contract;
  if (mode === 'cheese') return getCheeseContracts(chainId)?.contract;
  const exhaustive: never = mode;
  return exhaustive;
}

export function writeInternalInitAllowance(input: {
  chainId: number;
  mode: InternalPoolKind;
  token?: Token;
  owner?: Address;
  resultItems: Record<string, { success: boolean }>;
  values: Record<string, unknown>;
  spenderOverride?: Address;
}): void {
  if (!input.token || !input.owner || sameTokenAddress(input.token.address, ZERO_ADDRESS)) return;
  const spender = input.spenderOverride ?? internalModeSpender(input.chainId, input.mode);
  if (!spender) return;
  const id = `allowance.${input.token.address.toLowerCase()}.${spender.toLowerCase()}`;
  const item = input.resultItems[id];
  if (!item) return;
  if (!item.success || typeof input.values[id] !== 'bigint') {
    writeSwapAllowanceUnknown({
      chainId: input.chainId,
      token: input.token.address,
      account: input.owner,
      spender,
    });
    return;
  }
  writeSwapAllowanceSnapshot({
    chainId: input.chainId,
    token: input.token.address,
    account: input.owner,
    spender,
    allowance: input.values[id] as bigint,
  });
}
