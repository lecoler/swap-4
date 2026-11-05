import './adapter-config';
import { getAggregatorProfile } from '../../src/ecosystems/evm/domains/swap-aggregator/config/profiles';
import { getAggregatorDeployment } from '../../src/ecosystems/evm/domains/swap-aggregator/config';
import { bscSourceProfile, BSC_DISCOVERY_POLICY } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/config/bsc';
import { ethereumSourceProfile, ETHEREUM_DISCOVERY_POLICY } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/config/ethereum';
import { baseSourceProfile, BASE_DISCOVERY_POLICY } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/config/base';
import { arbitrumSourceProfile, ARBITRUM_DISCOVERY_POLICY } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/config/arbitrum';
import { robinhoodSourceProfile, ROBINHOOD_DISCOVERY_POLICY } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/config/robinhood';
import { xlayerSourceProfile, XLAYER_DISCOVERY_POLICY } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/config/xlayer';
import { ROBINHOOD_TOKEN_PROFILE, ROBINHOOD_HOT_TOKENS } from '../../src/ecosystems/evm/config/profiles/robinhood/tokens';
import type { HookFormulaRules } from './formula';
import { CANDIDATE_SERVICES } from '../../src/ecosystems/evm/domains/swap-aggregator/deployments/candidate-services';
// Only reviewed swap-callback rules belong here; no active callback profiles
// have been established yet. Passive Hooks are identified from their permissions.
const hookFormulaRules:Readonly<Record<number, HookFormulaRules>> = {};
const entries = { 56: [bscSourceProfile, BSC_DISCOVERY_POLICY], 1: [ethereumSourceProfile, ETHEREUM_DISCOVERY_POLICY], 8453: [baseSourceProfile, BASE_DISCOVERY_POLICY], 42161: [arbitrumSourceProfile, ARBITRUM_DISCOVERY_POLICY], 4663: [robinhoodSourceProfile, ROBINHOOD_DISCOVERY_POLICY], 196: [xlayerSourceProfile, XLAYER_DISCOVERY_POLICY] } as const;
export function candidateChain(chainId:number,metric=true) {
  const entry = entries[chainId as keyof typeof entries];if (!entry) throw Error('CANDIDATE_CHAIN_UNSUPPORTED');
  const configured = getAggregatorDeployment(chainId);if (!configured) throw Error('CANDIDATE_DEPLOYMENT_MISSING');
  const deployment=metric?configured:{...configured,metric:undefined};
  const original = entry[0](), source = { ...original, networks: { ...original.networks } };
  // Browser profiles intentionally omit some direct APIs. Server support is
  // independent: use the adapters validated for this chain, without proxy URLs.
  const networkIds:Partial<Record<number,readonly [string,string]>> = { 1: ['ethereum', 'eth'], 56: ['bsc', 'bsc'], 8453: ['base', 'base'],
    42161: ['arbitrum', 'arbitrum'], 4663: ['robinhood', 'robinhood'] };
  const networks = networkIds[chainId];
  if (networks) Object.assign(source.networks, { dexscreener: networks[0], geckoterminal: networks[1], goplus: String(chainId) });
  if ([1, 8453, 4663].includes(chainId)) source.quote3 = { endpoint: 'https://api.muskswap.club/pools/quote3' };
  // Server source support follows verified pool metadata, not the browser API list.
  // Arbitrum/X Layer quote endpoints currently omit the identities needed here.
  if (chainId === 42161 || chainId === 196) { source.transit = undefined;source.quote3 = undefined; }
  if (chainId !== 56)source.pancake = undefined;
  if (chainId === 196) { delete source.networks.dexscreener;delete source.networks.goplus;source.networks.dexpaprika = 'x_layer'; }
  if (chainId !== 4663) delete source.networks.rhpools;
  // The browser registry is lazy-loaded; a Node process uses the same static profile directly.
  if (chainId === 4663) {
    source.common = ROBINHOOD_TOKEN_PROFILE.commonTokens.map((t) => t.address);
    source.hot = ROBINHOOD_HOT_TOKENS.map((t) => t.address);
    source.tokenDecimals = Object.fromEntries([...ROBINHOOD_TOKEN_PROFILE.commonTokens, ...ROBINHOOD_HOT_TOKENS].map((t) => [t.address.toLowerCase(), t.decimals]));
  }
  return { profile: getAggregatorProfile(chainId), source, policy: entry[1], deployment, hookFormulaRules: hookFormulaRules[chainId] ?? {} };
}
export type CandidateChain = ReturnType<typeof candidateChain>;
export function quoteDeployment(chainId:number,metric=true) {
  const deployment=candidateChain(chainId,metric).deployment,quoter=CANDIDATE_SERVICES[chainId]?.quoter;
  if(!quoter)throw Error('LAYERED_QUOTER_NOT_CONFIGURED');
  return {...deployment,contracts:{...deployment.contracts,LayeredPathQuoter:quoter}};
}
