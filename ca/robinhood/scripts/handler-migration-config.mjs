import fs from 'node:fs';
import path from 'node:path';

import { getAddress } from 'viem';

export const DEFAULT_MIGRATION_FILE = path.join(
  process.cwd(),
  'ca',
  'robinhood',
  'migrations',
  'handler-price-v2-mainnet.json',
);

function assertObject(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label} must be an object`);
  }
}

function parseChecksummedAddress(value, label) {
  let address;
  try {
    address = getAddress(value);
  } catch {
    throw new Error(`${label} must be a valid EVM address`);
  }
  if (address !== value) {
    throw new Error(`${label} must use its exact EIP-55 checksum: ${address}`);
  }
  return address;
}

function parseHash(value, label) {
  if (typeof value !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(value)) {
    throw new Error(`${label} must be a 32-byte hash`);
  }
  return value;
}

function parsePositiveDecimal(value, label) {
  if (typeof value !== 'string' || !/^[1-9][0-9]*$/.test(value)) {
    throw new Error(`${label} must be a positive decimal string`);
  }
  return value;
}

function parseOptionalNewHandler(value) {
  if (value === undefined || value === null) return null;
  assertObject(value, 'Robinhood new Handler');
  const fundingTxHash = value.fundingTxHash === null
    ? null
    : parseHash(value.fundingTxHash, 'Robinhood new Handler fundingTxHash');
  const fundedAmountWei = value.fundedAmountWei === null
    ? null
    : parsePositiveDecimal(
        value.fundedAmountWei,
        'Robinhood new Handler fundedAmountWei',
      );
  if ((fundingTxHash === null) !== (fundedAmountWei === null)) {
    throw new Error(
      'Robinhood new Handler fundingTxHash and fundedAmountWei must both be null or both be set',
    );
  }
  if (
    typeof value.sourceSha256 !== 'string'
      || !/^[0-9a-f]{64}$/.test(value.sourceSha256)
  ) {
    throw new Error('Robinhood new Handler sourceSha256 must be lowercase SHA-256 hex');
  }
  if (!Number.isInteger(value.runtimeBytes) || value.runtimeBytes <= 0) {
    throw new Error('Robinhood new Handler runtimeBytes must be a positive integer');
  }
  return {
    address: parseChecksummedAddress(
      value.address,
      'Robinhood new Handler address',
    ),
    deploymentTxHash: parseHash(
      value.deploymentTxHash,
      'Robinhood new Handler deploymentTxHash',
    ),
    deploymentBlock: parsePositiveDecimal(
      value.deploymentBlock,
      'Robinhood new Handler deploymentBlock',
    ),
    owner: parseChecksummedAddress(
      value.owner,
      'Robinhood new Handler owner',
    ),
    creationHash: parseHash(
      value.creationHash,
      'Robinhood new Handler creationHash',
    ),
    runtimeHash: parseHash(
      value.runtimeHash,
      'Robinhood new Handler runtimeHash',
    ),
    runtimeBytes: value.runtimeBytes,
    sourceSha256: value.sourceSha256,
    fundingTxHash,
    fundedAmountWei,
  };
}

function parseOptionalFrontendSwitch(value) {
  if (value === undefined || value === null) return null;
  assertObject(value, 'Robinhood Handler frontend switch');
  if (value.status !== 'completed') {
    throw new Error('Robinhood Handler frontend switch status must be completed');
  }
  if (
    typeof value.commit !== 'string'
      || !/^[0-9a-f]{7,40}$/.test(value.commit)
  ) {
    throw new Error('Robinhood Handler frontend switch commit is invalid');
  }
  if (typeof value.schemaVersion !== 'string' || !value.schemaVersion) {
    throw new Error('Robinhood Handler frontend switch schemaVersion is required');
  }
  if (typeof value.switchedAt !== 'string' || Number.isNaN(Date.parse(value.switchedAt))) {
    throw new Error('Robinhood Handler frontend switch switchedAt must be an ISO date');
  }
  return {
    status: 'completed',
    commit: value.commit,
    schemaVersion: value.schemaVersion,
    switchedAt: value.switchedAt,
  };
}

export function parseRobinhoodHandlerMigration(value) {
  assertObject(value, 'Robinhood Handler migration');
  if (value.schemaVersion !== 1) {
    throw new Error('Robinhood Handler migration schemaVersion must be 1');
  }
  if (value.migrationId !== 'robinhood-handler-price-v2') {
    throw new Error('Robinhood Handler migrationId is invalid');
  }
  if (value.chainId !== 4663) {
    throw new Error('Robinhood Handler migration chainId must be 4663');
  }
  if (value.fixedTaxSampleWei !== '100000000000000') {
    throw new Error('Robinhood Handler fixedTaxSampleWei must remain 0.0001 ETH');
  }

  assertObject(value.oldHandler, 'Robinhood old Handler');
  const oldHandler = {
    address: parseChecksummedAddress(
      value.oldHandler.address,
      'Robinhood old Handler address',
    ),
    deploymentTxHash: parseHash(
      value.oldHandler.deploymentTxHash,
      'Robinhood old Handler deploymentTxHash',
    ),
    deploymentBlock: parsePositiveDecimal(
      value.oldHandler.deploymentBlock,
      'Robinhood old Handler deploymentBlock',
    ),
    owner: parseChecksummedAddress(
      value.oldHandler.owner,
      'Robinhood old Handler owner',
    ),
    runtimeBytes: value.oldHandler.runtimeBytes,
    runtimeHash: parseHash(
      value.oldHandler.runtimeHash,
      'Robinhood old Handler runtimeHash',
    ),
    balanceWeiAtSnapshot: parsePositiveDecimal(
      value.oldHandler.balanceWeiAtSnapshot,
      'Robinhood old Handler balanceWeiAtSnapshot',
    ),
    snapshotBlock: parsePositiveDecimal(
      value.oldHandler.snapshotBlock,
      'Robinhood old Handler snapshotBlock',
    ),
    snapshotAt: value.oldHandler.snapshotAt,
  };
  if (!Number.isInteger(oldHandler.runtimeBytes) || oldHandler.runtimeBytes <= 0) {
    throw new Error('Robinhood old Handler runtimeBytes must be a positive integer');
  }
  if (
    typeof oldHandler.snapshotAt !== 'string'
      || Number.isNaN(Date.parse(oldHandler.snapshotAt))
  ) {
    throw new Error('Robinhood old Handler snapshotAt must be an ISO date');
  }

  assertObject(value.withdrawal, 'Robinhood Handler withdrawal');
  if (!['pending-user-command', 'completed'].includes(value.withdrawal.status)) {
    throw new Error('Robinhood Handler withdrawal status is invalid');
  }
  const withdrawalTxHash = value.withdrawal.txHash === null
    ? null
    : parseHash(value.withdrawal.txHash, 'Robinhood Handler withdrawal txHash');
  const withdrawalCompleted = value.withdrawal.status === 'completed';
  if (withdrawalCompleted && !withdrawalTxHash) {
    throw new Error('Completed Robinhood Handler withdrawal requires txHash');
  }
  const withdrawalBlockNumber = withdrawalCompleted
    ? parsePositiveDecimal(
        value.withdrawal.blockNumber,
        'Robinhood Handler withdrawal blockNumber',
      )
    : null;
  const withdrawalAmountWei = withdrawalCompleted
    ? parsePositiveDecimal(
        value.withdrawal.amountWei,
        'Robinhood Handler withdrawal amountWei',
      )
    : null;
  const withdrawalCompletedAt = withdrawalCompleted
    ? value.withdrawal.completedAt
    : null;
  if (
    withdrawalCompleted
      && (typeof withdrawalCompletedAt !== 'string'
        || Number.isNaN(Date.parse(withdrawalCompletedAt)))
  ) {
    throw new Error('Robinhood Handler withdrawal completedAt must be an ISO date');
  }

  return {
    schemaVersion: 1,
    migrationId: value.migrationId,
    chainId: 4663,
    fixedTaxSampleWei: value.fixedTaxSampleWei,
    oldHandler,
    newHandler: parseOptionalNewHandler(value.newHandler),
    frontendSwitch: parseOptionalFrontendSwitch(value.frontendSwitch),
    withdrawal: {
      status: value.withdrawal.status,
      txHash: withdrawalTxHash,
      blockNumber: withdrawalBlockNumber,
      amountWei: withdrawalAmountWei,
      completedAt: withdrawalCompletedAt,
    },
  };
}

export function readRobinhoodHandlerMigration(
  filePath = DEFAULT_MIGRATION_FILE,
) {
  let value;
  try {
    value = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Unable to read Robinhood Handler migration: ${message}`, {
      cause: error,
    });
  }
  return parseRobinhoodHandlerMigration(value);
}
