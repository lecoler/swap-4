const CHAINS = new Set([1, 56, 8453]);
export const isHoneypotSupported = (chainId: number | undefined) => chainId !== undefined && CHAINS.has(chainId);
