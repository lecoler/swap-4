// Generated from verified ca/swap/bsc/deployments/bsc-genius-v1.json.
import type { MarketDeployment } from '../market-types';
type GeniusDeployment = Pick<MarketDeployment, 'executor' | 'revision'> & { contracts: Required<Pick<MarketDeployment['contracts'], 'GeniusReader' | 'GeniusCurveAdapter'>> };
export const BSC_GENIUS_DEPLOYMENT: GeniusDeployment | undefined = {
  "executor": "0x650942A36cB611a50a8d518af301bb5220fFFAbc",
  "revision": "bsc-genius-cf7f8f86e70a:bsc-adapter-failures-4697f84972ef",
  "contracts": {
    "GeniusCurveAdapter": "0x277d51335424A20dcb131093cd24B4fd79424187",
    "GeniusReader": "0x92609fEa43b4d984867062Df1Cd8AB8394aE5613",
  },
};
