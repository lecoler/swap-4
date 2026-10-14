import type { Address } from 'viem';
import { CHAIN as base, RPC as baseRpc, baseDeployment } from '../../base/scripts/deployment.mjs';
import { CHAIN as arbitrum, RPC as arbitrumRpc, arbitrumDeployment } from '../../arbitrum/scripts/deployment.mjs';
import { BASE_DISCOVERY_POLICY, baseSourceProfile } from '../../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/config/base';
import { ARBITRUM_DISCOVERY_POLICY, arbitrumSourceProfile } from '../../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/config/arbitrum';
import { computeV3PoolAddress } from '../../../../src/ecosystems/evm/domains/swap-aggregator/pool-address';
import { CHAIN as xlayer, RPC as xlayerRpc, xlayerDeployment, DEPLOYMENT as xlayerProfile } from '../../xlayer/scripts/deployment.mjs';
import { XLAYER_DISCOVERY_POLICY, xlayerSourceProfile } from '../../../../src/ecosystems/evm/features/swap/modes/swap-aggregator/config/xlayer';

const zero = '0x0000000000000000000000000000000000000000';
const key = (currency1: Address) => ({ currency0: zero, currency1, fee: 500, tickSpacing: 10, hooks: zero });
const baseStable = { address: '0x60a3e35cc302bfa44cb288bc5a4f316fdb1adb42' as Address, symbol: 'EURC', decimals: 6 };
const arbStable = { address: '0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9' as Address, symbol: 'USD₮0', decimals: 6 };
export const fixtures = {
  196: { slug: 'xlayer', CHAIN: xlayer, RPC: xlayerRpc, deploy: xlayerDeployment, sourceProfile: xlayerSourceProfile, policy: XLAYER_DISCOVERY_POLICY,
    configure: xlayerProfile.frontend, requestIntervalMs: 300,
    exactOutputSample: 10_000n,
    positionManager: '0xcf1eafc6928dc385a342e7c6491d371d2871458b', balanceSlot: 3n, allowanceSlot: 4n,
    v2: '0x50974759d958dbac777fb9d32a68b6aebcee2ee2', v3: '0xe3be6a0137f1b0602fc1a4841686f43b340a5082',
    v2Output: '0x74b7f16337b8972027f6196a17a631ac6de26d22', v3Output: '0x779ded0c9e1022225f8e0630b35a9b54be713736',
    v4: { ...key('0x779ded0c9e1022225f8e0630b35a9b54be713736'), fee: 100, tickSpacing: 1 },
    stable: { address: '0x779ded0c9e1022225f8e0630b35a9b54be713736' as Address, symbol: 'USDT0', decimals: 6 },
    cold: { address: '0x5a77f1443d16ee5761d310e38b62f77f726bc71c' as Address, symbol: 'WETH', decimals: 18 } },
  8453: { slug: 'base', CHAIN: base, RPC: baseRpc, deploy: baseDeployment, sourceProfile: baseSourceProfile, policy: BASE_DISCOVERY_POLICY,
    positionManager: '0x7c5f5a4bbd8fd63184577525326123b519429bdc', balanceSlot: 3n, allowanceSlot: 4n,
    v2: '0x88a43bbdf9d098eec7bceda4e2494615dfd9bb9c', v3: '0xd0b53d9277642d899df5c87a3966a349a798f224', v4: key(base.usdg), stable: baseStable,
    cold: { address: '0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf' as Address, symbol: 'cbBTC', decimals: 8 } },
  42161: { slug: 'arbitrum', CHAIN: arbitrum, RPC: arbitrumRpc, deploy: arbitrumDeployment, sourceProfile: arbitrumSourceProfile, policy: ARBITRUM_DISCOVERY_POLICY,
    positionManager: '0xd88f38f930b7952f2db2432cb002e7abbf3dd869', balanceSlot: 51n, allowanceSlot: 52n,
    v2: '0xf64dfe17c8b87f012fcf50fbda1d62bfa148366a',
    v3: computeV3PoolAddress(arbitrum.factory3, arbitrum.weth, arbitrum.usdg, 500, '0xe34f199b19b2b4f47f68442619d555527d244f78a3297ea89325f843f87b8b54'),
    v4: key(arbitrum.usdg), stable: arbStable,
    cold: { address: '0x912ce59144191c1204e64559fe8253a0e49e6548' as Address, symbol: 'ARB', decimals: 18 } },
} as const;
