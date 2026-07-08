const TX_HASH_KEYS = ['txHash', 'transactionHash', 'hash'] as const;
const EVM_TX_HASH_PATTERN = /^0x[0-9a-fA-F]{64}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object');
}

function extractErrorMessage(value: unknown, depth = 0): string | undefined {
  if (depth > 3 || !isRecord(value)) return undefined;
  const message = value.message;
  if (typeof message === 'string' && message.trim()) return message.trim();
  return extractErrorMessage(value.error, depth + 1) ?? extractErrorMessage(value.cause, depth + 1);
}

export function extractEvmTxHash(value: unknown): `0x${string}` | undefined {
  if (typeof value === 'string') {
    return EVM_TX_HASH_PATTERN.test(value) ? value as `0x${string}` : undefined;
  }
  if (value instanceof String) return extractEvmTxHash(value.valueOf());
  if (Array.isArray(value)) return extractEvmTxHash(value[0]);
  if (!isRecord(value)) return undefined;

  for (const key of TX_HASH_KEYS) {
    const hash = extractEvmTxHash(value[key]);
    if (hash) return hash;
  }
  return undefined;
}

export function normalizeEvmTxHash(value: unknown): `0x${string}` {
  const hash = extractEvmTxHash(value);
  if (!hash) throw new Error(extractErrorMessage(value) ?? 'Wallet did not return a valid transaction hash');
  return hash;
}
