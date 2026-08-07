import fs from 'node:fs';
import path from 'node:path';

import { getAddress } from 'viem';

const DEFAULT_DEPLOYMENT_FILE = path.join(
  process.cwd(),
  'ca',
  'robinhood',
  'deployments',
  'robinhood-mainnet.json',
);

function assertObject(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label} must be an object`);
  }
}

function parseOptionalTransactionHash(value, label) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(value)) {
    throw new Error(`Robinhood Handler deployment ${label} must be a 32-byte transaction hash`);
  }
  return value;
}

export function parseRobinhoodHandlerDeployment(value) {
  assertObject(value, 'Robinhood Handler deployment config');
  if (value.schemaVersion !== 1) {
    throw new Error('Robinhood Handler deployment schemaVersion must be 1');
  }
  if (value.chainId !== 4663) {
    throw new Error('Robinhood Handler deployment chainId must be 4663');
  }
  if (value.handlerAddress === null) {
    if (
      (value.deploymentTxHash !== undefined && value.deploymentTxHash !== null)
        || (value.fundingTxHash !== undefined && value.fundingTxHash !== null)
    ) {
      throw new Error(
        'Robinhood Handler transaction hashes must be null or omitted before deployment',
      );
    }
    return {
      schemaVersion: 1,
      chainId: 4663,
      handlerAddress: null,
      deploymentTxHash: null,
      fundingTxHash: null,
    };
  }
  if (typeof value.handlerAddress !== 'string') {
    throw new Error('Robinhood Handler deployment handlerAddress must be a string or null');
  }

  let handlerAddress;
  try {
    handlerAddress = getAddress(value.handlerAddress);
  } catch {
    throw new Error('Robinhood Handler deployment handlerAddress must be a valid Robinhood address');
  }
  if (handlerAddress !== value.handlerAddress) {
    throw new Error(
      `Robinhood Handler deployment handlerAddress must use its exact EIP-55 checksum: ${handlerAddress}`,
    );
  }
  if (
    typeof value.deploymentTxHash !== 'string'
      || !/^0x[0-9a-fA-F]{64}$/.test(value.deploymentTxHash)
  ) {
    throw new Error(
      'Robinhood Handler deployment deploymentTxHash must be a 32-byte transaction hash',
    );
  }
  return {
    schemaVersion: 1,
    chainId: 4663,
    handlerAddress,
    deploymentTxHash: value.deploymentTxHash,
    fundingTxHash: parseOptionalTransactionHash(value.fundingTxHash, 'fundingTxHash'),
  };
}

export function readRobinhoodHandlerDeployment(filePath = DEFAULT_DEPLOYMENT_FILE) {
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Unable to read Robinhood Handler deployment config: ${message}`,
      { cause: error },
    );
  }
  return parseRobinhoodHandlerDeployment(parsed);
}

export { DEFAULT_DEPLOYMENT_FILE };
