import fs from 'node:fs';
import path from 'node:path';

import { getAddress } from 'viem';

const DEFAULT_DEPLOYMENT_FILE = path.join(
  process.cwd(),
  'ca',
  'base',
  'deployments',
  'base-mainnet.json',
);

function assertObject(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label} must be an object`);
  }
}

export function parseBaseHandlerDeployment(value) {
  assertObject(value, 'Base Handler deployment config');
  if (value.schemaVersion !== 1) {
    throw new Error('Base Handler deployment schemaVersion must be 1');
  }
  if (value.chainId !== 8453) {
    throw new Error('Base Handler deployment chainId must be 8453');
  }
  if (value.handlerAddress === null) {
    return {
      schemaVersion: 1,
      chainId: 8453,
      handlerAddress: null,
    };
  }
  if (typeof value.handlerAddress !== 'string') {
    throw new Error('Base Handler deployment handlerAddress must be a string or null');
  }

  let handlerAddress;
  try {
    handlerAddress = getAddress(value.handlerAddress);
  } catch {
    throw new Error('Base Handler deployment handlerAddress must be a valid Ethereum address');
  }
  if (handlerAddress !== value.handlerAddress) {
    throw new Error(
      `Base Handler deployment handlerAddress must use its exact EIP-55 checksum: ${handlerAddress}`,
    );
  }
  return {
    schemaVersion: 1,
    chainId: 8453,
    handlerAddress,
  };
}

export function readBaseHandlerDeployment(filePath = DEFAULT_DEPLOYMENT_FILE) {
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Unable to read Base Handler deployment config: ${message}`,
      { cause: error },
    );
  }
  return parseBaseHandlerDeployment(parsed);
}

export { DEFAULT_DEPLOYMENT_FILE };
