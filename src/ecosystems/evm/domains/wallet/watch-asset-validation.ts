import type { Token } from '../trading/types';

export const WALLET_WATCH_ASSET_SYMBOL_MAX_CHARACTERS = 64;

export function hasValidWalletWatchAssetMetadata(
  token: Pick<Token, 'symbol' | 'decimals'>,
): boolean {
  const symbol = token.symbol.trim();
  const symbolLength = Array.from(symbol).length;
  return (
    symbol === token.symbol
    && symbolLength > 0
    && symbolLength <= WALLET_WATCH_ASSET_SYMBOL_MAX_CHARACTERS
    && Number.isInteger(token.decimals)
    && token.decimals >= 0
    && token.decimals <= 36
  );
}
