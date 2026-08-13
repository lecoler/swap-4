import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { getHandlerMigrationChain } from '../../shared/handler-migration/chains.mjs';
import { readHandlerMigration } from '../../shared/handler-migration/migration-config.mjs';
import { handlerMigrationAction } from '../../shared/handler-migration/runtime.mjs';
import { BSC_CHEESE_HANDLER_MIGRATION_CONFIG } from './cheese-handler-migration-config.mjs';
import { withdrawCheeseOldHandlerBnb } from './withdraw-cheese-old-handler-bnb.mjs';

test('Cheese migration freezes the current production Handler and keeps withdrawal locked', () => {
  const sharedConfig = getHandlerMigrationChain('bsc');
  assert.equal(BSC_CHEESE_HANDLER_MIGRATION_CONFIG.migrationFile, sharedConfig.migrationFile);
  assert.equal(BSC_CHEESE_HANDLER_MIGRATION_CONFIG.migrationId, sharedConfig.migrationId);
  assert.equal(
    sharedConfig.migrationFile,
    path.join(process.cwd(), 'ca', 'bsc', 'migrations', 'handler-price-v2-mainnet.json'),
  );
  assert.equal(
    fs.existsSync(path.join(process.cwd(), 'ca', 'bsc', 'migrations', 'handler-cheese-mainnet.json')),
    false,
  );
  assert.equal(handlerMigrationAction(sharedConfig, 'deploy'), 'deploy-bsc-handler-cheese-v1');
  assert.equal(handlerMigrationAction(sharedConfig, 'fund'), 'fund-bsc-handler-cheese-v1');
  const migration = readHandlerMigration(BSC_CHEESE_HANDLER_MIGRATION_CONFIG);
  assert.equal(migration.migrationId, 'bsc-handler-cheese-v1');
  assert.equal(migration.chainId, 56);
  assert.equal(
    migration.oldHandler.address,
    '0x0BD9D995703c0a28C355435Fe8daBbC6603b79E8',
  );
  assert.equal(migration.oldHandler.balanceWeiAtSnapshot, '1000000000000000');
  assert.equal(migration.newHandler, null);
  assert.equal(migration.frontendSwitch.status, 'not-started');
  assert.deepEqual(migration.stabilityWindow, {
    status: 'not-started',
    minimumHours: 24,
    startedAt: null,
    completedAt: null,
    evidenceCommit: null,
  });
  assert.equal(migration.withdrawal.status, 'not-ready');
  assert.equal(BSC_CHEESE_HANDLER_MIGRATION_CONFIG.requiresStabilityGate, true);
});

test('Cheese old Handler execution is locked before any signer or RPC is used', async () => {
  await assert.rejects(
    withdrawCheeseOldHandlerBnb({
      env: {},
      args: [
        '--native',
        '--confirm-handler',
        '0x0BD9D995703c0a28C355435Fe8daBbC6603b79E8',
        '--execute',
        '--confirm-preview',
        `0x${'11'.repeat(32)}`,
      ],
    }),
    /locked until deployment, funding, validation, and frontend switch/,
  );
});
