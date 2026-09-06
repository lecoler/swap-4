import type { Eip1193Provider } from './wallet-types';

const KNOWN_EVM_NETWORK_NAMES: Readonly<Record<number, string>> = {
  1: 'Ethereum',
  10: 'OP Mainnet',
  56: 'BSC',
  97: 'BSC Testnet',
  137: 'Polygon',
  196: 'X Layer',
  250: 'Fantom Opera',
  324: 'zkSync Era',
  1101: 'Polygon zkEVM',
  1284: 'Moonbeam',
  1285: 'Moonriver',
  4663: 'Robinhood',
  5000: 'Mantle',
  8453: 'Base',
  84532: 'Base Sepolia',
  42161: 'Arbitrum One',
  42170: 'Arbitrum Nova',
  43114: 'Avalanche C-Chain',
  59144: 'Linea',
  80002: 'Polygon Amoy',
  81457: 'Blast',
  421614: 'Arbitrum Sepolia',
  534352: 'Scroll',
  860621: 'PGP',
  11155111: 'Sepolia',
  11155420: 'OP Sepolia',
};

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

export function readWalletNetworkName(provider: Eip1193Provider, chainId?: number): string | undefined {
  const record = provider as unknown as Record<string, unknown>;
  return (
    normalizedNetworkName(record.chainName)
    ?? normalizedNetworkName(record.networkName)
    ?? readObjectName(record.network)
    ?? readObjectName(record.currentNetwork)
    ?? readObjectName(record.networkDetails)
    ?? (chainId ? KNOWN_EVM_NETWORK_NAMES[chainId] : undefined)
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

export async function readWalletChainId(
  provider: Eip1193Provider,
  options: { refresh?: boolean } = {},
): Promise<number | undefined> {
  const exposedChainId = options.refresh ? undefined : parseChainId(provider.chainId);
  if (exposedChainId) return exposedChainId;
  try {
    return parseChainId(await provider.request({ method: 'eth_chainId' }));
  } catch {
    return undefined;
  }
}
