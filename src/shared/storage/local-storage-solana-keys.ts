export const SOLANA_STORAGE_CHAIN_ID = -1;

export const SOLANA_LOCAL_STORAGE_PREFIXES = {
  swapTokenSelection: 'w.solana.swapTokens.v1:',
  tradeHistory: 'w:solana-tx-history:',
} as const;

export function solanaSwapTokenSelectionKey(account?: string): string {
  const prefix = `${SOLANA_LOCAL_STORAGE_PREFIXES.swapTokenSelection}${SOLANA_STORAGE_CHAIN_ID}`;
  return account ? `${prefix}:${account}` : prefix;
}

export function solanaTradeHistoryKey(account: string): string {
  return `${SOLANA_LOCAL_STORAGE_PREFIXES.tradeHistory}${SOLANA_STORAGE_CHAIN_ID}:${account}`;
}
