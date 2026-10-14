import { xlayerSourceProfile } from '../config/xlayer';
import { arbitrumSourceProfile } from '../config/arbitrum';
import { ethereumSourceProfile } from '../config/ethereum';
import { baseSourceProfile } from '../config/base';
import { robinhoodSourceProfile } from '../config/robinhood';
import { bscSourceProfile } from '../config/bsc';
import type { SourceProfile } from './types';

const PROFILES: Partial<Record<number, () => SourceProfile>> = {
  196: xlayerSourceProfile,
  42161: arbitrumSourceProfile,
  56: bscSourceProfile,
  8453: baseSourceProfile,
  1: ethereumSourceProfile,
  4663: robinhoodSourceProfile,
};

export function getPoolSourceProfile(chainId: number): SourceProfile | undefined {
  return PROFILES[chainId]?.();
}
