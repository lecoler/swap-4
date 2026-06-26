export function applySlippageValue(amount: bigint, slippageBps: number): bigint {
  return (amount * BigInt(Math.max(0, 10000 - slippageBps))) / 10000n;
}

export function applyMaxSlippageValue(amount: bigint, slippageBps: number): bigint {
  return (amount * BigInt(10000 + Math.max(0, slippageBps))) / 10000n;
}

export function quoteSellExactOutByPrice(outputAmount: bigint, price: bigint): bigint {
  return price <= 0n ? 0n : (outputAmount * 10n ** 18n) / price;
}
