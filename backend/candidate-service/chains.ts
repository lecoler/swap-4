import { getAggregatorProfile } from '../../src/ecosystems/evm/domains/swap-aggregator/config/profiles';
import { getAggregatorDeployment } from '../../src/ecosystems/evm/domains/swap-aggregator/config';
import { bscSourceProfile,BSC_DISCOVERY_POLICY } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/config/bsc';
import { ethereumSourceProfile,ETHEREUM_DISCOVERY_POLICY } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/config/ethereum';
import { baseSourceProfile,BASE_DISCOVERY_POLICY } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/config/base';
import { arbitrumSourceProfile,ARBITRUM_DISCOVERY_POLICY } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/config/arbitrum';
import { robinhoodSourceProfile,ROBINHOOD_DISCOVERY_POLICY } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/config/robinhood';
import { xlayerSourceProfile,XLAYER_DISCOVERY_POLICY } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/config/xlayer';
import { ROBINHOOD_TOKEN_PROFILE,ROBINHOOD_HOT_TOKENS } from '../../src/ecosystems/evm/config/profiles/robinhood/tokens';
import type { HookFormulaRules } from './formula';
// Only reviewed swap-callback rules belong here; no active callback profiles
// have been established yet. Passive Hooks are identified from their permissions.
const hookFormulaRules:Readonly<Record<number,HookFormulaRules>>={};
const entries={56:[bscSourceProfile,BSC_DISCOVERY_POLICY],1:[ethereumSourceProfile,ETHEREUM_DISCOVERY_POLICY],8453:[baseSourceProfile,BASE_DISCOVERY_POLICY],42161:[arbitrumSourceProfile,ARBITRUM_DISCOVERY_POLICY],4663:[robinhoodSourceProfile,ROBINHOOD_DISCOVERY_POLICY],196:[xlayerSourceProfile,XLAYER_DISCOVERY_POLICY]} as const;
export function candidateChain(chainId:number){
  const entry=entries[chainId as keyof typeof entries];if(!entry)throw Error('CANDIDATE_CHAIN_UNSUPPORTED');
  const deployment=getAggregatorDeployment(chainId);if(!deployment)throw Error('CANDIDATE_DEPLOYMENT_MISSING');
  const source=entry[0]();
  // The browser registry is lazy-loaded; a Node process uses the same static profile directly.
  if(chainId===4663){
    source.common=ROBINHOOD_TOKEN_PROFILE.commonTokens.map(t=>t.address);
    source.hot=ROBINHOOD_HOT_TOKENS.map(t=>t.address);
    source.tokenDecimals=Object.fromEntries([...ROBINHOOD_TOKEN_PROFILE.commonTokens,...ROBINHOOD_HOT_TOKENS].map(t=>[t.address.toLowerCase(),t.decimals]));
  }
  return {profile:getAggregatorProfile(chainId),source,policy:entry[1],deployment,hookFormulaRules:hookFormulaRules[chainId]??{}};
}
export type CandidateChain=ReturnType<typeof candidateChain>;
