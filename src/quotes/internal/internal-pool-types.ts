import type { Token } from '../../routefi/types';

export type InternalPoolKind = 'fourmeme' | 'flap';

export interface InternalPoolMatch {
  kind: InternalPoolKind;
  mainTokenAddress: `0x${string}`;
  raisedTokenAddress: `0x${string}`;
  isSell: boolean;
}

export interface InternalPoolToken extends Token {
  internalPoolKind?: InternalPoolKind;
  poolType?: string;
  isInternalPool?: boolean;
  ownerAddress?: string;
}

export interface InternalPoolContext {
  chainId: number;
  inputToken: InternalPoolToken;
  outputToken: InternalPoolToken;
}
