import fs from 'node:fs';
import path from 'node:path';

import { getAddress } from 'viem';

const DEFAULT_DEPLOYMENT_FILE = path.join(
  process.cwd(),
  'ca',
  'xlayer',
  'deployments',
  'x-layer-mainnet.json',
);

function assertObject(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label} must be an object`);
  }
}

function parseOptionalTransactionHash(value, label) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(value)) {
    throw new Error(`X Layer Handler deployment ${label} must be a 32-byte transaction hash`);
  }
  return value;
}

export function parseXLayerHandlerDeployment(value) {
  assertObject(value, 'X Layer Handler deployment config');
  if (value.schemaVersion !== 1) {
    throw new Error('X Layer Handler deployment schemaVersion must be 1');
  }
  if (value.chainId !== 196) {
    throw new Error('X Layer Handler deployment chainId must be 196');
  }
  if (value.handlerAddress === null) {
    if (
      (value.deploymentTxHash !== undefined && value.deploymentTxHash !== null)
        || (value.fundingTxHash !== undefined && value.fundingTxHash !== null)
    ) {
      throw new Error(
        'X Layer Handler transaction hashes must be null or omitted before deployment',
      );
    }
    return {
      schemaVersion: 1,
      chainId: 196,
      handlerAddress: null,
      deploymentTxHash: null,
      fundingTxHash: null,
    };
  }
  if (typeof value.handlerAddress !== 'string') {
    throw new Error('X Layer Handler deployment handlerAddress must be a string or null');
  }

  let handlerAddress;
  try {
    handlerAddress = getAddress(value.handlerAddress);
  } catch {
    throw new Error('X Layer Handler deployment handlerAddress must be a valid Ethereum address');
  }
  if (handlerAddress !== value.handlerAddress) {
    throw new Error(
      `X Layer Handler deployment handlerAddress must use its exact EIP-55 checksum: ${handlerAddress}`,
    );
  }
  return {
    schemaVersion: 1,
    chainId: 196,
    handlerAddress,
    deploymentTxHash: parseOptionalTransactionHash(
      value.deploymentTxHash,
      'deploymentTxHash',
    ),
    fundingTxHash: parseOptionalTransactionHash(value.fundingTxHash, 'fundingTxHash'),
  };
}

export function readXLayerHandlerDeployment(filePath = DEFAULT_DEPLOYMENT_FILE) {
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Unable to read X Layer Handler deployment config: ${message}`,
      { cause: error },
    );
  }
  return parseXLayerHandlerDeployment(parsed);
}

export { DEFAULT_DEPLOYMENT_FILE };
