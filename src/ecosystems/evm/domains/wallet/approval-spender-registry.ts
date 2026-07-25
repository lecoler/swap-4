import { getAddress } from 'viem';
import { loadEvmChainFeatureProfiles } from '../../config/chain-feature-profiles';
import { getFlapContracts } from '../quotes/internal/flap-contracts';
import { getFourMemeContracts } from '../quotes/internal/fourmeme-contracts';
import { getOpenFourContracts } from '../quotes/internal/openfour-contracts';
import type { Address } from '../routefi/types';

export interface ApprovalSpenderRole {
  scope: 'swap' | 'liquidity';
  kind:
    | 'routefi-swap-executor'
    | 'internal-swap'
    | 'liquidity-v2-router'
    | 'liquidity-v3-position-manager';
  label: string;
}

export interface ApprovalSpenderDescriptor {
  chainId: number;
  address: Address;
  roles: readonly ApprovalSpenderRole[];
}

function addSpender(
  map: Map<string, ApprovalSpenderDescriptor>,
  chainId: number,
  address: Address | undefined,
  role: ApprovalSpenderRole,
): void {
  if (!address) return;
  const checksummed = getAddress(address);
  const key = checksummed.toLowerCase();
  const existing = map.get(key);
  if (existing) {
    if (!existing.roles.some((item) => item.kind === role.kind && item.label === role.label)) {
      map.set(key, { ...existing, roles: [...existing.roles, role] });
    }
    return;
  }
  map.set(key, { chainId, address: checksummed, roles: [role] });
}

export async function loadApprovalSpenderRegistry(
  chainId: number,
): Promise<ApprovalSpenderDescriptor[]> {
  const profiles = await loadEvmChainFeatureProfiles(chainId, ['routeFi', 'liquidity']);
  const spenders = new Map<string, ApprovalSpenderDescriptor>();
  addSpender(spenders, chainId, profiles.routeFi?.contracts.swapExecutor, {
    scope: 'swap',
    kind: 'routefi-swap-executor',
    label: 'RouteFi SwapExecutor',
  });

  const internal = [
    ['FourMeme', getFourMemeContracts(chainId)?.contract],
    ['Flap', getFlapContracts(chainId)?.contract],
    ['OpenFour', getOpenFourContracts(chainId)?.contract],
  ] as const;
  for (const [label, address] of internal) {
    addSpender(spenders, chainId, address, {
      scope: 'swap',
      kind: 'internal-swap',
      label,
    });
  }

  for (const dex of profiles.liquidity?.dexConfigs ?? []) {
    if (!dex.enabled) continue;
    addSpender(spenders, chainId, dex.router, {
      scope: 'liquidity',
      kind: 'liquidity-v2-router',
      label: `${dex.label} Router`,
    });
    addSpender(spenders, chainId, dex.positionManager, {
      scope: 'liquidity',
      kind: 'liquidity-v3-position-manager',
      label: `${dex.label} Position Manager`,
    });
  }
  return [...spenders.values()];
}
