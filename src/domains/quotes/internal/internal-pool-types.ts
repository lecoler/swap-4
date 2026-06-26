import type { Token } from '../../routefi/types';

export type InternalPoolKind = 'fourmeme' | 'flap' | 'openfour';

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
