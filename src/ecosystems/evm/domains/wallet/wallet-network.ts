import type { Eip1193Provider } from './wallet-types';

function normalizedNetworkName(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const name = value.trim().replace(/\s+/g, ' ');
  if (!name || name.length > 64 || /^(?:0x[\da-f]+|\d+)$/i.test(name)) return undefined;
  return name;
}

function readObjectName(value: unknown): string | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const record = value as Record<string, unknown>;
  return normalizedNetworkName(record.name) ?? normalizedNetworkName(record.chainName);
}

export function readWalletNetworkName(provider: Eip1193Provider): string | undefined {
  const record = provider as unknown as Record<string, unknown>;
  return (
    normalizedNetworkName(record.chainName)
    ?? normalizedNetworkName(record.networkName)
    ?? readObjectName(record.network)
    ?? readObjectName(record.currentNetwork)
    ?? readObjectName(record.networkDetails)
  );
}

function parseChainId(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) return value;
  if (typeof value !== 'string') return undefined;
  const normalized = value.trim();
  if (!normalized) return undefined;
  const chainId = Number.parseInt(normalized, normalized.startsWith('0x') ? 16 : 10);
  return Number.isSafeInteger(chainId) && chainId > 0 ? chainId : undefined;
}

export async function readWalletChainId(provider: Eip1193Provider): Promise<number | undefined> {
  const exposedChainId = parseChainId(provider.chainId);
  if (exposedChainId) return exposedChainId;
  try {
    return parseChainId(await provider.request({ method: 'eth_chainId' }));
  } catch {
    return undefined;
  }
}
