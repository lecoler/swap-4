import fs from 'node:fs';
import path from 'node:path';

import { getAddress } from 'viem';

const DEFAULT_DEPLOYMENT_FILE = path.join(
  process.cwd(),
  'ca',
  'ethereum',
  'deployments',
  'ethereum-mainnet.json',
);

function assertObject(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label} must be an object`);
  }
}

function parseOptionalTransactionHash(value, label) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(value)) {
    throw new Error(`Ethereum Handler deployment ${label} must be a 32-byte transaction hash`);
  }
  return value;
}

export function parseEthereumHandlerDeployment(value) {
  assertObject(value, 'Ethereum Handler deployment config');
  if (value.schemaVersion !== 1) {
    throw new Error('Ethereum Handler deployment schemaVersion must be 1');
  }
  if (value.chainId !== 1) {
    throw new Error('Ethereum Handler deployment chainId must be 1');
  }
  if (value.handlerAddress === null) {
    if (
      (value.deploymentTxHash !== undefined && value.deploymentTxHash !== null)
        || (value.fundingTxHash !== undefined && value.fundingTxHash !== null)
    ) {
      throw new Error(
        'Ethereum Handler transaction hashes must be null or omitted before deployment',
      );
    }
    return {
      schemaVersion: 1,
      chainId: 1,
      handlerAddress: null,
      deploymentTxHash: null,
      fundingTxHash: null,
    };
  }
  if (typeof value.handlerAddress !== 'string') {
    throw new Error('Ethereum Handler deployment handlerAddress must be a string or null');
  }

  let handlerAddress;
  try {
    handlerAddress = getAddress(value.handlerAddress);
  } catch {
    throw new Error('Ethereum Handler deployment handlerAddress must be a valid Ethereum address');
  }
  if (handlerAddress !== value.handlerAddress) {
    throw new Error(
      `Ethereum Handler deployment handlerAddress must use its exact EIP-55 checksum: ${handlerAddress}`,
    );
  }
  if (
    typeof value.deploymentTxHash !== 'string'
      || !/^0x[0-9a-fA-F]{64}$/.test(value.deploymentTxHash)
  ) {
    throw new Error(
      'Ethereum Handler deployment deploymentTxHash must be a 32-byte transaction hash',
    );
  }
  return {
    schemaVersion: 1,
    chainId: 1,
    handlerAddress,
    deploymentTxHash: value.deploymentTxHash,
    fundingTxHash: parseOptionalTransactionHash(value.fundingTxHash, 'fundingTxHash'),
  };
}

export function readEthereumHandlerDeployment(filePath = DEFAULT_DEPLOYMENT_FILE) {
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Unable to read Ethereum Handler deployment config: ${message}`,
      { cause: error },
    );
  }
  return parseEthereumHandlerDeployment(parsed);
}

export { DEFAULT_DEPLOYMENT_FILE };
