const GAS_LIMIT_BUFFER_NUMERATOR = 120n;
const GAS_LIMIT_BUFFER_DENOMINATOR = 100n;

export function bufferEvmGasLimit(estimatedGas: bigint): bigint {
  return (
    estimatedGas * GAS_LIMIT_BUFFER_NUMERATOR
    + GAS_LIMIT_BUFFER_DENOMINATOR
    - 1n
  ) / GAS_LIMIT_BUFFER_DENOMINATOR;
}
