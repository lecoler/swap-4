const EMPTY_PREFERENCES = {
  schemaVersion: 2,
  appearance: {},
  navigation: {},
  swap: {},
  ui: {},
  chainSettings: {},
  walletHints: {},
};

const STORED_FIELDS = new Set([
  'schemaVersion', 'appearance', 'theme', 'locale', 'navigation', 'networkKind', 'selectedEvmChainId',
  'swap', 'slippageBps', 'autoSlippageEnabled', 'gasSavingBatchEnabled', 'expertModeEnabled',
  'approvalMode', 'limitScanEnabled', 'ui', 'tokenRankingVisible', 'announcementLatestReadId', 'chainSettings', 'gasSpeed',
  'walletHints', 'lastEvmWalletId', 'lastSolanaWalletId',
]);

export function compactSerializedUserPreferences(serialized: string): string {
  let value: unknown;
  try {
    value = JSON.parse(serialized);
  } catch {
    value = EMPTY_PREFERENCES;
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || (value as { schemaVersion?: unknown }).schemaVersion !== 2) value = EMPTY_PREFERENCES;

  let storedChains = 0;
  return JSON.stringify(value, (key, item: unknown) => {
    if (typeof item === 'string' && item.length > 64) return undefined;
    if (!key || STORED_FIELDS.has(key)) return item;
    if (/^\d{1,10}$/.test(key) && storedChains < 32) {
      storedChains += 1;
      return item;
    }
    return undefined;
  });
}
