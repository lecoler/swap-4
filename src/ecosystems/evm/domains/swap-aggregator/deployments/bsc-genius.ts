// Generated from verified ca/swap/bsc/deployments/bsc-genius-v1.json.
import type { MarketDeployment } from '../market-types';
type GeniusDeployment = Pick<MarketDeployment, 'executor' | 'revision'> & { contracts: Required<Pick<MarketDeployment['contracts'], 'GeniusReader' | 'GeniusCurveAdapter'>> };
export const BSC_GENIUS_DEPLOYMENT: GeniusDeployment | undefined = {
  "executor": "0x650942A36cB611a50a8d518af301bb5220fFFAbc",
  "revision": "bsc-genius-cf7f8f86e70a",
  "contracts": {
    "GeniusCurveAdapter": "0x631C2c6928a7815A23f38644461c058E84436E4b",
    "GeniusReader": "0x92609fEa43b4d984867062Df1Cd8AB8394aE5613",
  },
};
