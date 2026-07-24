const HONEYPOT_SUPPORTED_CHAIN_IDS = new Set<number>([1, 56, 8453]);

export function isHoneypotRiskSupported(chainId: number | undefined): boolean {
  return chainId !== undefined && HONEYPOT_SUPPORTED_CHAIN_IDS.has(chainId);
}
