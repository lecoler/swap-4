export type NodeRealTransport = 'http' | 'wss';

export function getNodeRealRpcUrl(input: {
  chainId: number;
  key: string;
  transport: NodeRealTransport;
}): string | null {
  const key = input.key.trim();
  if (!key) return null;

  if (input.chainId !== 56) return null;
  if (input.transport === 'wss') return `wss://bsc-mainnet.nodereal.io/ws/v1/${key}`;
  return `https://bsc-mainnet.nodereal.io/v1/${key}`;
}
