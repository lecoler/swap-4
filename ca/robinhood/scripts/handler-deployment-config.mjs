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

function parsePositiveWei(value, label) {
  if (typeof value !== 'string' || !/^[1-9][0-9]*$/.test(value)) {
    throw new Error(
      `Robinhood Handler deployment ${label} must be a positive decimal wei string`,
    );
  }
  return value;
}

function parseFunding(value, fundingTxHash) {
  if (value === undefined || value === null) {
    return null;
  }
  if (!fundingTxHash) {
    throw new Error(
      'Robinhood Handler deployment funding requires fundingTxHash',
    );
  }
  assertObject(value, 'Robinhood Handler deployment funding');
  if (value.kind !== 'routefi-exact-output') {
    throw new Error(
      'Robinhood Handler deployment funding.kind must be routefi-exact-output',
    );
  }

  let initiator;
  try {
    initiator = getAddress(value.initiator);
  } catch {
    throw new Error(
      'Robinhood Handler deployment funding.initiator must be a valid Robinhood address',
    );
  }
  if (initiator !== value.initiator) {
    throw new Error(
      `Robinhood Handler deployment funding.initiator must use its exact EIP-55 checksum: ${initiator}`,
    );
  }

  const requestedAmountWei = parsePositiveWei(
    value.requestedAmountWei,
    'funding.requestedAmountWei',
  );
  const receivedAmountWei = parsePositiveWei(
    value.receivedAmountWei,
    'funding.receivedAmountWei',
  );
  if (BigInt(receivedAmountWei) < BigInt(requestedAmountWei)) {
    throw new Error(
      'Robinhood Handler deployment funding.receivedAmountWei must cover requestedAmountWei',
    );
  }

  return {
    kind: value.kind,
    initiator,
    requestedAmountWei,
    receivedAmountWei,
  };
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
        || (value.funding !== undefined && value.funding !== null)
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
      funding: null,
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
  const fundingTxHash = parseOptionalTransactionHash(
    value.fundingTxHash,
    'fundingTxHash',
  );
  return {
    schemaVersion: 1,
    chainId: 4663,
    handlerAddress,
    deploymentTxHash: value.deploymentTxHash,
    fundingTxHash,
    funding: parseFunding(value.funding, fundingTxHash),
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
