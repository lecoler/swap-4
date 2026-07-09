interface TxGasFields {
  data?: `0x${string}`;
  gas?: string;
  gasLimit?: string;
}

const BASIC_NATIVE_TRANSFER_GAS = 21_000n;

export function toOptionalBigInt(value?: string | bigint): bigint | undefined {
  if (value === undefined) return undefined;
  if (typeof value === 'string' && !value.trim()) return undefined;
  const parsed = typeof value === 'bigint' ? value : BigInt(value.trim());
  return parsed === 0n ? undefined : parsed;
}

export function toOptionalHexQuantity(value?: string | bigint): `0x${string}` | undefined {
  const parsed = toOptionalBigInt(value);
  return parsed === undefined ? undefined : `0x${parsed.toString(16)}`;
}

function hasContractCallData(data?: `0x${string}`): boolean {
  return Boolean(data && data !== '0x');
}

export function resolveSubmittedGasLimit(tx: TxGasFields): bigint | undefined {
  const gas = toOptionalBigInt(tx.gas ?? tx.gasLimit);
  if (!gas) return undefined;
  // 21000 is only valid for a no-data native transfer. Contract calls should let the wallet estimate.
  if (hasContractCallData(tx.data) && gas <= BASIC_NATIVE_TRANSFER_GAS) return undefined;
  return gas;
}
