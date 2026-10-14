import { toHex } from 'viem';

// This node accepts overrides for eth_call, but eth_estimateGas accepts only a transaction.
// Find a successful upper bound (10k gas precision) without broadcasting or suppressing RPC failures.
export async function estimateWithOverrides(client, tx, overrides) {
  const run = (gas) => client.request({ method: 'eth_call', params: [{ ...tx, gas: toHex(gas) }, 'latest', overrides] });
  let lower = 21_000n, upper = 12_000_000n;
  await run(upper);
  while (upper - lower > 10_000n) {
    const gas = (lower + upper) / 2n;
    try { await run(gas);upper = gas; }
    catch (error) {
      if (!/out of gas|intrinsic gas|code storage out of gas|gas required exceeds/i.test(error.details ?? error.cause?.message ?? '')) throw error;
      lower = gas;
    }
  }
  return upper;
}
