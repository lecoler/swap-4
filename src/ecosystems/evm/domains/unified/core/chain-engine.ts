export type EvmSwapEngine = 'legacy' | 'unified';

const EVM_SWAP_ENGINE_BY_CHAIN: Readonly<Partial<Record<number, EvmSwapEngine>>> = {
  56: 'unified',
};

export function getEvmSwapEngine(chainId: number): EvmSwapEngine {
  return EVM_SWAP_ENGINE_BY_CHAIN[chainId] ?? 'legacy';
}

export function isUnifiedSwapChain(chainId: number): boolean {
  return getEvmSwapEngine(chainId) === 'unified';
}

/**
 * Unified 的完整寻路由合约决定币对是否可交易，前端不再要求常用币锚点。
 * 后续链只有切换到 Unified 引擎后才会自动获得该能力，Legacy RouteFi 不受影响。
 */
export function allowsArbitraryUnifiedTokenPairs(chainId: number): boolean {
  return isUnifiedSwapChain(chainId);
}

export function isUnifiedSwapRuntime(chainId: number): boolean {
  return import.meta.env.MODE !== 'test' && isUnifiedSwapChain(chainId);
}
