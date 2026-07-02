export interface AssetInfo {
  label: string;
  src: string;
}

export const DEFAULT_TOKEN_ASSET: AssetInfo = {
  label: 'Token',
  src: '/assets/fallback/token.svg',
};

export function getDefaultTokenAsset(symbol?: string): AssetInfo {
  return {
    label: symbol || DEFAULT_TOKEN_ASSET.label,
    src: DEFAULT_TOKEN_ASSET.src,
  };
}
