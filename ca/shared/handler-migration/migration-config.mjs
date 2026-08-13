import fs from 'node:fs';

import { getAddress } from 'viem';

function assertObject(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label} must be an object`);
  }
}

function address(value, label) {
  let parsed;
  try {
    parsed = getAddress(value);
  } catch {
    throw new Error(`${label} must be a valid EVM address`);
  }
  if (parsed !== value) {
    throw new Error(`${label} must use its exact EIP-55 checksum: ${parsed}`);
  }
  return parsed;
}

function hash(value, label, { optional = false } = {}) {
  if (optional && value === null) return null;
  if (typeof value !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(value)) {
    throw new Error(`${label} must be a 32-byte hash`);
  }
  return value;
}

function positiveDecimal(value, label, { optional = false } = {}) {
  if (optional && value === null) return null;
  if (typeof value !== 'string' || !/^[1-9][0-9]*$/.test(value)) {
    throw new Error(`${label} must be a positive decimal string`);
  }
  return value;
}

function optionalIsoDate(value, label) {
  if (value === null) return null;
  if (typeof value !== 'string' || Number.isNaN(Date.parse(value))) {
    throw new Error(`${label} must be an ISO date or null`);
  }
  return value;
}

function parseStabilityWindow(value, config) {
  if (value === undefined || value === null) return null;
  assertObject(value, `${config.name} Handler stabilityWindow`);
  if (!['not-started', 'observing', 'completed'].includes(value.status)) {
    throw new Error(`${config.name} Handler stabilityWindow status is invalid`);
  }
  if (!Number.isInteger(value.minimumHours) || value.minimumHours <= 0) {
    throw new Error(`${config.name} Handler stabilityWindow minimumHours is invalid`);
  }
  const startedAt = optionalIsoDate(
    value.startedAt,
    `${config.name} Handler stabilityWindow startedAt`,
  );
  const completedAt = optionalIsoDate(
    value.completedAt,
    `${config.name} Handler stabilityWindow completedAt`,
  );
  const evidenceCommit = value.evidenceCommit;
  if (
    evidenceCommit !== null
      && (typeof evidenceCommit !== 'string' || !/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/.test(evidenceCommit))
  ) {
    throw new Error(`${config.name} Handler stabilityWindow evidenceCommit is invalid`);
  }
  if (value.status === 'not-started' && (startedAt !== null || completedAt !== null || evidenceCommit !== null)) {
    throw new Error(`${config.name} Handler stabilityWindow has evidence before observation starts`);
  }
  if (value.status === 'observing' && (startedAt === null || completedAt !== null || evidenceCommit !== null)) {
    throw new Error(`${config.name} Handler observing stabilityWindow is invalid`);
  }
  if (value.status === 'completed') {
    if (startedAt === null || completedAt === null || evidenceCommit === null) {
      throw new Error(`${config.name} completed stabilityWindow requires timestamps and evidenceCommit`);
    }
    const elapsedMs = Date.parse(completedAt) - Date.parse(startedAt);
    if (elapsedMs < value.minimumHours * 60 * 60 * 1000) {
      throw new Error(`${config.name} Handler stabilityWindow completed before minimumHours elapsed`);
    }
  }
  return {
    status: value.status,
    minimumHours: value.minimumHours,
    startedAt,
    completedAt,
    evidenceCommit,
  };
}

function parseNewHandler(value, config) {
  if (value === null) return null;
  assertObject(value, `${config.name} new Handler`);
  const fundingTxHash = value.fundingTxHash === null
    ? null
    : hash(value.fundingTxHash, `${config.name} new Handler fundingTxHash`);
  const fundedAmountWei = value.fundedAmountWei === null
    ? null
    : positiveDecimal(
        value.fundedAmountWei,
        `${config.name} new Handler fundedAmountWei`,
      );
  if ((fundingTxHash === null) !== (fundedAmountWei === null)) {
    throw new Error(
      `${config.name} new Handler fundingTxHash and fundedAmountWei must both be null or both be set`,
    );
  }
  if (typeof value.sourceSha256 !== 'string' || !/^[0-9a-f]{64}$/.test(value.sourceSha256)) {
    throw new Error(`${config.name} new Handler sourceSha256 is invalid`);
  }
  if (!Number.isInteger(value.runtimeBytes) || value.runtimeBytes <= 0) {
    throw new Error(`${config.name} new Handler runtimeBytes is invalid`);
  }
  return {
    address: address(value.address, `${config.name} new Handler address`),
    deploymentTxHash: hash(
      value.deploymentTxHash,
      `${config.name} new Handler deploymentTxHash`,
    ),
    deploymentBlock: positiveDecimal(
      value.deploymentBlock,
      `${config.name} new Handler deploymentBlock`,
    ),
    owner: address(value.owner, `${config.name} new Handler owner`),
    creationHash: hash(
      value.creationHash,
      `${config.name} new Handler creationHash`,
    ),
    runtimeHash: hash(
      value.runtimeHash,
      `${config.name} new Handler runtimeHash`,
    ),
    runtimeBytes: value.runtimeBytes,
    sourceSha256: value.sourceSha256,
    fundingTxHash,
    fundedAmountWei,
  };
}

export function parseHandlerMigration(value, config) {
  assertObject(value, `${config.name} Handler migration`);
  if (value.schemaVersion !== 1) {
    throw new Error(`${config.name} Handler migration schemaVersion must be 1`);
  }
  const expectedMigrationId = config.migrationId ?? `${config.slug}-handler-price-v2`;
  if (value.migrationId !== expectedMigrationId) {
    throw new Error(`${config.name} Handler migrationId is invalid`);
  }
  if (value.chainId !== config.chainId) {
    throw new Error(`${config.name} Handler migration chainId is invalid`);
  }
  positiveDecimal(value.fixedTaxSampleWei, `${config.name} fixedTaxSampleWei`);
  assertObject(value.oldHandler, `${config.name} old Handler`);
  const oldHandler = {
    address: address(value.oldHandler.address, `${config.name} old Handler address`),
    deploymentTxHash: hash(
      value.oldHandler.deploymentTxHash,
      `${config.name} old Handler deploymentTxHash`,
      { optional: true },
    ),
    deploymentBlock: positiveDecimal(
      value.oldHandler.deploymentBlock,
      `${config.name} old Handler deploymentBlock`,
      { optional: true },
    ),
    owner: address(value.oldHandler.owner, `${config.name} old Handler owner`),
    runtimeBytes: value.oldHandler.runtimeBytes,
    runtimeHash: hash(
      value.oldHandler.runtimeHash,
      `${config.name} old Handler runtimeHash`,
    ),
    balanceWeiAtSnapshot: positiveDecimal(
      value.oldHandler.balanceWeiAtSnapshot,
      `${config.name} old Handler balanceWeiAtSnapshot`,
    ),
    snapshotBlock: positiveDecimal(
      value.oldHandler.snapshotBlock,
      `${config.name} old Handler snapshotBlock`,
    ),
    snapshotAt: value.oldHandler.snapshotAt,
  };
  if (!Number.isInteger(oldHandler.runtimeBytes) || oldHandler.runtimeBytes <= 0) {
    throw new Error(`${config.name} old Handler runtimeBytes is invalid`);
  }
  if (typeof oldHandler.snapshotAt !== 'string' || Number.isNaN(Date.parse(oldHandler.snapshotAt))) {
    throw new Error(`${config.name} old Handler snapshotAt is invalid`);
  }
  if ((oldHandler.deploymentTxHash === null) !== (oldHandler.deploymentBlock === null)) {
    throw new Error(
      `${config.name} old Handler deployment hash and block must both be null or both be set`,
    );
  }
  assertObject(value.withdrawal, `${config.name} Handler withdrawal`);
  if (!['not-ready', 'pending-user-command', 'completed'].includes(value.withdrawal.status)) {
    throw new Error(`${config.name} Handler withdrawal status is invalid`);
  }
  const withdrawalTxHash = value.withdrawal.txHash === null
    ? null
    : hash(value.withdrawal.txHash, `${config.name} Handler withdrawal txHash`);
  const withdrawalCompleted = value.withdrawal.status === 'completed';
  if (withdrawalCompleted && !withdrawalTxHash) {
    throw new Error(`${config.name} completed withdrawal requires txHash`);
  }
  const withdrawalBlockNumber = withdrawalCompleted
    ? positiveDecimal(value.withdrawal.blockNumber, `${config.name} withdrawal blockNumber`)
    : null;
  const withdrawalAmountWei = withdrawalCompleted
    ? positiveDecimal(value.withdrawal.amountWei, `${config.name} withdrawal amountWei`)
    : null;
  const withdrawalCompletedAt = withdrawalCompleted ? value.withdrawal.completedAt : null;
  if (
    withdrawalCompleted
      && (typeof withdrawalCompletedAt !== 'string'
        || Number.isNaN(Date.parse(withdrawalCompletedAt)))
  ) {
    throw new Error(`${config.name} withdrawal completedAt is invalid`);
  }
  return {
    schemaVersion: 1,
    migrationId: value.migrationId,
    chainId: value.chainId,
    fixedTaxSampleWei: value.fixedTaxSampleWei,
    oldHandler,
    newHandler: parseNewHandler(value.newHandler, config),
    frontendSwitch: value.frontendSwitch ?? null,
    stabilityWindow: parseStabilityWindow(value.stabilityWindow, config),
    withdrawal: {
      status: value.withdrawal.status,
      txHash: withdrawalTxHash,
      blockNumber: withdrawalBlockNumber,
      amountWei: withdrawalAmountWei,
      completedAt: withdrawalCompletedAt,
    },
  };
}

export function readHandlerMigration(config, filePath = config.migrationFile) {
  let value;
  try {
    value = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Unable to read ${config.name} Handler migration: ${message}`,
      { cause: error },
    );
  }
  return parseHandlerMigration(value, config);
}
