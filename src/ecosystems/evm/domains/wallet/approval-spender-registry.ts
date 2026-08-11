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
    | 'v2-swap-router'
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

// Verified BSC BscRouter runtime: https://bscscan.com/address/0xc0e6EEF914d7BB0D4e6F72bc64ed69383fDb06E4#code
const BSC_MUSKSWAP_V2_ROUTER = '0xc0e6EEF914d7BB0D4e6F72bc64ed69383fDb06E4';
// Retained only for discovering and revoking approvals granted before the BSC RouteFi migration.
const BSC_LEGACY_ROUTEFI_SWAP_EXECUTORS = [
  '0x9120704eC1BB8c4A003a6C4ff2F5121A185a62cc',
  '0xCdC4ed21b5C3E9E9524C886501fA323EA1726eD6',
] as const satisfies readonly Address[];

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
  const routeFiLabel = 'MuskSwap交易路由';
  addSpender(spenders, chainId, profiles.routeFi?.contracts.swapExecutor, {
    scope: 'swap',
    kind: 'routefi-swap-executor',
    label: routeFiLabel,
  });
  if (chainId === 56) {
    for (const address of BSC_LEGACY_ROUTEFI_SWAP_EXECUTORS) {
      addSpender(spenders, chainId, address, {
        scope: 'swap',
        kind: 'routefi-swap-executor',
        label: routeFiLabel,
      });
    }
    addSpender(spenders, chainId, BSC_MUSKSWAP_V2_ROUTER, {
      scope: 'swap',
      kind: 'v2-swap-router',
      label: 'MuskSwap V2交易路由',
    });
  }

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
