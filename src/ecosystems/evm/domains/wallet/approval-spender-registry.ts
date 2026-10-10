import { getAddress } from 'viem';
import { loadEvmChainFeatureProfiles } from '../../config/chain-feature-profiles';
import { getFlapContracts } from '../quotes/internal/flap-contracts';
import { getFourMemeContracts } from '../quotes/internal/fourmeme-contracts';
import { getOpenFourContracts } from '../quotes/internal/openfour-contracts';
import { getCheeseContracts } from '../quotes/internal/cheese-contracts';
import type { Address } from '../trading/types';
import { BSC_UNIFIED_V7_PROFILE } from '../unified/chains/bsc/profile';
import { getAggregatorCoreDeployment } from '../swap-aggregator/deployments';

export interface ApprovalSpenderRole {
  scope: 'swap' | 'liquidity';
  kind:
    | 'routefi-swap-executor'
    | 'swap-aggregator-executor'
    | 'v2-swap-router'
    | 'internal-swap'
    | 'internal-aggregator-swap-executor'
    | 'liquidity-v2-router'
    | 'liquidity-v3-position-manager';
  label: string;
}

export interface ApprovalSpenderDescriptor {
  chainId: number;
  address: Address;
  label?: string;
  trustLevel: 'musk-official' | 'known-protocol' | 'unknown';
  roles: readonly ApprovalSpenderRole[];
}

// Verified BSC BscRouter runtime: https://bscscan.com/address/0xc0e6EEF914d7BB0D4e6F72bc64ed69383fDb06E4#code
const BSC_MUSKSWAP_V2_ROUTER = '0xc0e6EEF914d7BB0D4e6F72bc64ed69383fDb06E4';
// Official Four.meme V1 Manager; V1 curve tokens can still retain ERC-20 allowances here.
// Verified on BscScan: https://bscscan.com/address/0xEC4549caDcE5DA21Df6E6422d448034B5233bFbC#code
const BSC_FOURMEME_V1_MANAGER = '0xEC4549caDcE5DA21Df6E6422d448034B5233bFbC';
// Retained only for discovering and revoking approvals granted before RouteFi migrations.
const LEGACY_ROUTEFI_SWAP_EXECUTORS: Readonly<
  Partial<Record<number, readonly Address[]>>
> = {
  56: [
    '0x7DFF5d775C1cAf95797F465fc09E1982F87a59e9',
    '0x9120704eC1BB8c4A003a6C4ff2F5121A185a62cc',
    '0xCdC4ed21b5C3E9E9524C886501fA323EA1726eD6',
    '0xFfb3342C7f9d652ba94dC3828dAe522A36833Be7',
  ],
  1: ['0xA0307F12D66F114465fFAE0De33041E22587812B'],
  196: ['0xADf8b491D43E0Fce4596927427c51d263D4B61cb'],
  8453: ['0x351D9bD045917cF41DC9BEbb14fdB0cE9b76e4c3'],
  42161: ['0x4fF8077C12DAF666555C5f7d0a2f2BbC13F88a36'],
  860621: ['0xa08a53d67AD7e5Ede12EE0De8c583D567dF4779e'],
};

function addSpender(
  map: Map<string, ApprovalSpenderDescriptor>,
  chainId: number,
  address: Address | undefined,
  role: ApprovalSpenderRole,
  trustLevel: ApprovalSpenderDescriptor['trustLevel'] = 'known-protocol',
): void {
  if (!address) return;
  const checksummed = getAddress(address);
  const key = checksummed.toLowerCase();
  const existing = map.get(key);
  if (existing) {
    const roles = existing.roles.some((item) => item.kind === role.kind && item.label === role.label)
      ? existing.roles
      : [...existing.roles, role];
    const nextTrustLevel = existing.trustLevel === 'musk-official' || trustLevel === 'musk-official'
      ? 'musk-official'
      : existing.trustLevel === 'known-protocol' || trustLevel === 'known-protocol'
        ? 'known-protocol'
        : 'unknown';
    if (roles !== existing.roles || nextTrustLevel !== existing.trustLevel) {
      map.set(key, { ...existing, roles, trustLevel: nextTrustLevel });
    }
    return;
  }
  map.set(key, { chainId, address: checksummed, trustLevel, roles: [role] });
}

export async function loadApprovalSpenderRegistry(
  chainId: number,
): Promise<ApprovalSpenderDescriptor[]> {
  const profileKeys = chainId === 56
    ? ['routeFi', 'liquidity', 'internalMarketAggregator'] as const
    : ['routeFi', 'liquidity'] as const;
  const profiles = await loadEvmChainFeatureProfiles(chainId, profileKeys);
  const spenders = new Map<string, ApprovalSpenderDescriptor>();
  addSpender(spenders, chainId, getAggregatorCoreDeployment(chainId)?.contracts.SwapExecutor, {
    scope: 'swap',
    kind: 'swap-aggregator-executor',
    label: 'MuskSwap交易路由合约 V4',
  }, 'musk-official');
  const routeFiLabel = 'MuskSwap交易路由';
  addSpender(spenders, chainId, profiles.routeFi?.contracts.swapExecutor, {
    scope: 'swap',
    kind: 'routefi-swap-executor',
    label: routeFiLabel,
  }, 'musk-official');
  for (const address of LEGACY_ROUTEFI_SWAP_EXECUTORS[chainId] ?? []) {
    addSpender(spenders, chainId, address, {
      scope: 'swap',
      kind: 'routefi-swap-executor',
      label: routeFiLabel,
    }, 'musk-official');
  }
  if (chainId === 56) {
    addSpender(spenders, chainId, BSC_UNIFIED_V7_PROFILE.executor, {
      scope: 'swap',
      kind: 'routefi-swap-executor',
      label: routeFiLabel,
    }, 'musk-official');
    for (const address of BSC_UNIFIED_V7_PROFILE.historicalSpenders) {
      addSpender(spenders, chainId, address, {
        scope: 'swap',
        kind: 'routefi-swap-executor',
        label: routeFiLabel,
      }, 'musk-official');
    }
    addSpender(spenders, chainId, BSC_MUSKSWAP_V2_ROUTER, {
      scope: 'swap',
      kind: 'v2-swap-router',
      label: 'MuskSwap V2交易路由',
    }, 'musk-official');
  }

  const internal = [
    ['FourMeme', getFourMemeContracts(chainId)?.contract],
    ['Flap', getFlapContracts(chainId)?.contract],
    ['OpenFour', getOpenFourContracts(chainId)?.contract],
    ['Cheese', getCheeseContracts(chainId)?.contract],
  ] as const;
  for (const [label, address] of internal) {
    addSpender(spenders, chainId, address, {
      scope: 'swap',
      kind: 'internal-swap',
      label,
    });
  }
  if (chainId === 56) {
    addSpender(spenders, chainId, BSC_FOURMEME_V1_MANAGER, {
      scope: 'swap',
      kind: 'internal-swap',
      label: 'FourMeme',
    });
    if (profiles.internalMarketAggregator?.enabled) {
      addSpender(
        spenders,
        chainId,
        profiles.internalMarketAggregator.contracts.approvalSpender,
        {
          scope: 'swap',
          kind: 'internal-aggregator-swap-executor',
          label: '内盘聚合交易',
        },
        'musk-official',
      );
    }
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
