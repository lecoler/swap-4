const BASIS_POINTS = 10_000n;

export function sqrt(value: bigint): bigint {
  if (value < 0n) throw new Error('square root only supports positive integers');
  if (value < 2n) return value;
  let x0 = value / 2n;
  let x1 = (x0 + value / x0) / 2n;
  while (x1 < x0) {
    x0 = x1;
    x1 = (x0 + value / x0) / 2n;
  }
  return x0;
}

export function applySlippage(amount: bigint, slippageBps: number): bigint {
  const safeBps = BigInt(Math.max(0, Math.min(10000, Math.floor(slippageBps))));
  return (amount * (BASIS_POINTS - safeBps)) / BASIS_POINTS;
}

export function percentOf(amount: bigint, percentBps: number): bigint {
  const safeBps = BigInt(Math.max(0, Math.min(10000, Math.floor(percentBps))));
  return (amount * safeBps) / BASIS_POINTS;
}
