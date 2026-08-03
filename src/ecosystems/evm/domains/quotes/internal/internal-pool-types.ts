import type { Token } from '../../routefi/types';
import type { InternalPoolKind } from '../../../config/chain-registration';

export type { InternalPoolKind } from '../../../config/chain-registration';

export type InternalTradeExecution = 'direct' | 'native-buy';

export interface InternalPoolMatch {
  kind: InternalPoolKind;
  mainTokenAddress: `0x${string}`;
  raisedTokenAddress: `0x${string}`;
  isSell: boolean;
}

export type InternalPoolToken = Token;

export interface InternalPoolContext {
  chainId: number;
  inputToken: InternalPoolToken;
  outputToken: InternalPoolToken;
}
