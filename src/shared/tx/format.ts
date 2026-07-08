const TX_ID_KEYS = ['txHash', 'transactionHash', 'hash', 'signature'] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object');
}

export function normalizeTxId(txId: unknown): string | undefined {
  if (typeof txId === 'string') {
    const trimmed = txId.trim();
    return trimmed || undefined;
  }
  if (txId instanceof String) return normalizeTxId(txId.valueOf());
  if (Array.isArray(txId)) return normalizeTxId(txId[0]);
  if (!isRecord(txId)) return undefined;

  for (const key of TX_ID_KEYS) {
    const normalized = normalizeTxId(txId[key]);
    if (normalized) return normalized;
  }
  return undefined;
}

export function compactTxId(txId: string, head = 6, tail = 8): string {
  if (txId.length <= head + tail + 3) return txId;
  return `${txId.slice(0, head)}...${txId.slice(-tail)}`;
}

export function formatTradeTime(timestamp: number): string {
  const date = new Date(timestamp);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const hour = String(date.getHours()).padStart(2, '0');
  const minute = String(date.getMinutes()).padStart(2, '0');
  return `${month}-${day} ${hour}:${minute}`;
}
