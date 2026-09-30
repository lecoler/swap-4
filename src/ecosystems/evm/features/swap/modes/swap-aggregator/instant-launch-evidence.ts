import { decodeEventLog, encodeAbiParameters, keccak256, pad, parseAbi, parseAbiParameters, toHex, type Address, type Hex } from 'viem';
export interface InstantSource { strategy: Address;manager: Address;fromBlock: bigint;tickSpacing: number }
export interface InstantEvidence { chainId: number;manager: Address;poolId: Hex;token: Address;strategy: Address;blockNumber: Hex;blockHash: Hex;transactionHash: Hex }
interface Log { address: Address;topics: readonly Hex[];data: Hex;blockNumber: Hex;blockHash: Hex;transactionHash: Hex;removed?: boolean }
type Read = (method:string, params:unknown[]) => Promise<unknown>;
const ABI = parseAbi(['event TokenLaunched(bytes32 indexed poolId,address indexed token,address indexed finalPositionRecipient,(address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks) key)']);
const TOPIC = keccak256(toHex('TokenLaunched(bytes32,address,address,(address,address,uint24,int24,address))'));
const KEY = parseAbiParameters('(address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks)');
export function decodeInstantEvidence(log:Log, chainId:number, source:InstantSource, token:Address, poolId?:Hex):InstantEvidence | undefined {
  try {
    if (log.removed || log.address.toLowerCase() !== source.strategy.toLowerCase() || BigInt(log.blockNumber) < source.fromBlock) return undefined;
    const { args } = decodeEventLog({ abi: ABI, data: log.data, topics: log.topics as [Hex, ...Hex[]] });
    if (args.token.toLowerCase() !== token.toLowerCase() || args.key.currency1.toLowerCase() !== token.toLowerCase()
      || BigInt(args.key.currency0) !== 0n || BigInt(args.key.hooks) !== 0n || args.key.tickSpacing !== source.tickSpacing
      || keccak256(encodeAbiParameters(KEY, [args.key])) !== args.poolId || (poolId && poolId !== args.poolId)) return undefined;
    return { chainId, manager: source.manager, poolId: args.poolId, token, strategy: source.strategy, blockNumber: log.blockNumber, blockHash: log.blockHash, transactionHash: log.transactionHash };
  } catch { return undefined; }
}
/** One bounded page per source; callers retain cursors rather than scanning history in a quote. */
export async function readInstantEvidence(read:Read, chainId:number, source:InstantSource, token:Address, toBlock:bigint, poolId?:Hex) {
  const fromBlock = toBlock > source.fromBlock + 9_999_999n ? toBlock - 9_999_999n : source.fromBlock;
  if (toBlock < fromBlock) return { next: undefined, evidence: undefined };
  const logs = await read('eth_getLogs', [{ address: source.strategy, fromBlock: toHex(fromBlock), toBlock: toHex(toBlock), topics: [TOPIC, poolId ?? null, pad(token)] }]) as Log[];
  if (!Array.isArray(logs)) throw new Error('INVALID_LAUNCH_LOGS');
  for (const log of logs) {
    const evidence = decodeInstantEvidence(log, chainId, source, token, poolId);if (!evidence) continue;
    const receipt = await read('eth_getTransactionReceipt', [log.transactionHash]) as { status: Hex;blockHash: Hex;logs: Log[] } | null;
    if (receipt?.status === '0x1' && receipt.blockHash === log.blockHash && receipt.logs.some((l) => l.address.toLowerCase() === log.address.toLowerCase() && l.data === log.data && l.topics.join() === log.topics.join())) return { evidence, next: undefined };
  }
  return { evidence: undefined, next: fromBlock > source.fromBlock ? fromBlock - 1n : undefined };
}
