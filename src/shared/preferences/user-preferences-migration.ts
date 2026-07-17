import { readUserPreferences, updateUserPreferences } from './user-preferences';

const LEGACY_KEYS = {
  theme: 'w.theme',
  locale: 'w.locale',
  networkKind: 'w.selectedNetworkKind.v1',
  chainId: 'w.selectedChain.v1',
  slippageBps: 'w:slippage-bps:v1',
  autoSlippage: 'w:swap-auto-slippage:v1',
  gasSavingBatch: 'w.gasSavingBatch.v1',
  tokenRankingVisible: 'w.tokenRanking.visible.v1',
  evmWallet: 'w:last-wallet-id',
  solanaWallet: 'w:solana:last-wallet-id',
} as const;

const LEGACY_GAS_SPEED_PREFIX = 'w.gasSpeed.v1:';

export function migrateLegacyUserPreferences(
  storage: Storage | undefined = typeof localStorage === 'undefined' ? undefined : localStorage,
): boolean {
  if (!storage) return false;
  const legacy = Object.fromEntries(Object.entries(LEGACY_KEYS).map(([name, key]) => [name, storage.getItem(key)]));
  const gasSpeeds: Record<string, string> = {};
  const migratedKeys: string[] = Object.values(LEGACY_KEYS).filter((key) => storage.getItem(key) !== null);
  for (let index = storage.length - 1; index >= 0; index -= 1) {
    const key = storage.key(index);
    if (!key?.startsWith(LEGACY_GAS_SPEED_PREFIX)) continue;
    migratedKeys.push(key);
    const chainId = key.slice(LEGACY_GAS_SPEED_PREFIX.length);
    const speed = storage.getItem(key);
    if (/^\d+$/.test(chainId) && speed && ['default', 'lowest', 'standard', 'fast', 'instant'].includes(speed)) {
      gasSpeeds[chainId] = speed;
    }
  }
  if (migratedKeys.length === 0) return false;

  try {
    const current = readUserPreferences(storage);
    updateUserPreferences((preferences) => {
      if (!current.appearance.theme && (legacy.theme === 'light' || legacy.theme === 'dark')) preferences.appearance.theme = legacy.theme;
      if (!current.appearance.locale && (legacy.locale === 'en-US' || legacy.locale === 'zh-CN' || legacy.locale === 'zh-TW')) preferences.appearance.locale = legacy.locale;
      if (!current.navigation.networkKind && (legacy.networkKind === 'evm' || legacy.networkKind === 'solana')) preferences.navigation.networkKind = legacy.networkKind;
      const chainId = Number(legacy.chainId);
      if (!current.navigation.selectedEvmChainId && legacy.chainId !== null && Number.isSafeInteger(chainId) && chainId > 0) preferences.navigation.selectedEvmChainId = chainId;
      const slippageBps = Number(legacy.slippageBps);
      if (current.swap.slippageBps === undefined && legacy.slippageBps !== null && Number.isFinite(slippageBps)) preferences.swap.slippageBps = slippageBps;
      if (current.swap.autoSlippageEnabled === undefined && (legacy.autoSlippage === '0' || legacy.autoSlippage === '1')) preferences.swap.autoSlippageEnabled = legacy.autoSlippage === '1';
      if (current.swap.gasSavingBatchEnabled === undefined && (legacy.gasSavingBatch === 'true' || legacy.gasSavingBatch === 'false')) preferences.swap.gasSavingBatchEnabled = legacy.gasSavingBatch === 'true';
      if (current.ui.tokenRankingVisible === undefined && (legacy.tokenRankingVisible === 'true' || legacy.tokenRankingVisible === 'false')) preferences.ui.tokenRankingVisible = legacy.tokenRankingVisible === 'true';
      if (!current.walletHints.lastEvmWalletId && legacy.evmWallet) preferences.walletHints.lastEvmWalletId = legacy.evmWallet;
      if (!current.walletHints.lastSolanaWalletId && legacy.solanaWallet) preferences.walletHints.lastSolanaWalletId = legacy.solanaWallet;
      for (const [chain, gasSpeed] of Object.entries(gasSpeeds)) {
        if (!current.chainSettings[chain]) preferences.chainSettings[chain] = { gasSpeed };
      }
    }, storage);
    for (const key of migratedKeys) storage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}
