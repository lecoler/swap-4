import { keccak256, toHex } from 'viem';

// Preserve the reviewed gas ceiling across harmless estimate changes. The caller
// must still compare the complete current deployment preview before signing.
export function reviewedUpgradeGas(saved, requestedHash, estimated) {
  if (!saved || saved.previewHash !== requestedHash) throw Error('Missing reviewed upgrade preview');
  const { previewHash, ...payload } = saved;
  if (keccak256(toHex(JSON.stringify(payload, (_key, value) => typeof value === 'bigint' ? value.toString() : value, 2) + '\n')) !== previewHash) {
    throw Error('Upgrade preview content changed');
  }
  const gas = BigInt(saved.row.gasLimit), originalEstimate = BigInt(saved.row.estimatedGas);
  if (estimated <= 0n || originalEstimate <= 0n || gas < originalEstimate || estimated > gas) throw Error('Gas estimate exceeds reviewed upgrade limit');
  return { gas, originalEstimate };
}
