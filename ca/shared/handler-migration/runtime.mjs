import { getHandlerMigrationChain } from './chains.mjs';

export function handlerMigrationAction(config, operation) {
  const migrationId = config.migrationId ?? `${config.slug}-handler-price-v2`;
  return `${operation}-${migrationId}`;
}

export function sanitizeMigrationError(error) {
  const message = error instanceof Error ? error.message : String(error);
  return message
    .replace(/https?:\/\/\S+/giu, '[redacted-url]')
    .replace(/0x[0-9a-fA-F]{128,}/gu, '[redacted-calldata]');
}

export function takeChainArgument(args) {
  const remaining = [];
  let slug = null;
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] !== '--chain') {
      remaining.push(args[index]);
      continue;
    }
    if (slug !== null) throw new Error('--chain may only be supplied once');
    const value = args[index + 1];
    if (!value || value.startsWith('--')) {
      throw new Error('--chain requires a chain slug');
    }
    slug = value;
    index += 1;
  }
  if (!slug) throw new Error('--chain <slug> is required');
  return { config: getHandlerMigrationChain(slug), args: remaining };
}

export function requiredPrivateKey(env) {
  const privateKey = env.PRIVATE_KEY?.trim();
  if (!privateKey || !/^0x[0-9a-fA-F]{64}$/.test(privateKey)) {
    throw new Error('PRIVATE_KEY must be available to the process as 32-byte hex');
  }
  return privateKey;
}

export function transactionFeeFields(fee) {
  return fee.type === 'legacy'
    ? { gasPrice: fee.gasPrice }
    : {
        maxFeePerGas: fee.maxFeePerGas,
        maxPriorityFeePerGas: fee.maxPriorityFeePerGas,
      };
}

export async function assertNetworkFeeWithinCap(publicClient, config) {
  if (config.fee.type === 'legacy') {
    const requiredGasPrice = await publicClient.getGasPrice();
    if (requiredGasPrice > config.fee.gasPrice) {
      throw new Error(
        `Current gas price ${requiredGasPrice} exceeds the fixed ${config.name} cap ${config.fee.gasPrice}`,
      );
    }
    return;
  }
  const required = await publicClient.estimateFeesPerGas();
  if (
    (required.maxFeePerGas ?? 0n) > config.fee.maxFeePerGas
      || (required.maxPriorityFeePerGas ?? 0n) > config.fee.maxPriorityFeePerGas
  ) {
    throw new Error(`Current ${config.name} EIP-1559 fee requirement exceeds the fixed cap`);
  }
}

export function feePreview(fee, gasLimit) {
  const price = fee.type === 'legacy' ? fee.gasPrice : fee.maxFeePerGas;
  return fee.type === 'legacy'
    ? {
        feeType: 'legacy',
        gasPrice: fee.gasPrice.toString(),
        maxGasCostWei: (gasLimit * price).toString(),
      }
    : {
        feeType: 'eip1559',
        maxFeePerGas: fee.maxFeePerGas.toString(),
        maxPriorityFeePerGas: fee.maxPriorityFeePerGas.toString(),
        maxGasCostWei: (gasLimit * price).toString(),
      };
}
