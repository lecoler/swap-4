export type EvmSwapEngine = 'legacy' | 'unified';

const EVM_SWAP_ENGINE_BY_CHAIN: Readonly<Partial<Record<number, EvmSwapEngine>>> = {
  56: 'unified',
};

export function getEvmSwapEngine(chainId: number): EvmSwapEngine {
  if (isAggregatorChain(chainId)) return 'legacy';
  return EVM_SWAP_ENGINE_BY_CHAIN[chainId] ?? 'legacy';
}

export function isUnifiedSwapChain(chainId: number): boolean {
  return getEvmSwapEngine(chainId) === 'unified';
}

export function isUnifiedSwapRuntime(chainId: number): boolean {
  return isUnifiedSwapChain(chainId);
}
import { isAggregatorChain } from '../../swap-aggregator/chain-support';
