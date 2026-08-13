import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { getHandlerMigrationChain } from '../../shared/handler-migration/chains.mjs';
import { readHandlerMigration } from '../../shared/handler-migration/migration-config.mjs';
import { handlerMigrationAction } from '../../shared/handler-migration/runtime.mjs';
import { BSC_CHEESE_HANDLER_MIGRATION_CONFIG } from './cheese-handler-migration-config.mjs';
import { withdrawCheeseOldHandlerBnb } from './withdraw-cheese-old-handler-bnb.mjs';

test('Cheese migration records the frontend switch and keeps withdrawal locked', () => {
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
  assert.deepEqual(migration.newHandler, {
    address: '0x1f9E015D95F8FE0162bB2e3eC722CA569CA21309',
    deploymentTxHash: '0xab7862bdce66ffc676ce0fde1d10340f9a0954d841a132393c9e421ea15bb4db',
    deploymentBlock: '115725662',
    owner: '0xAD9ed10Fac1926001FEc9F84bf39625f671bd4d1',
    creationHash: '0x424ce3ed3fc75133e3a0ebe71b954b9936f72b49cf41c0a2ce2002550b9e77b5',
    runtimeHash: '0x0eac32670997e473c890a9cf2fa51ccadf1b1a699dc38fbc480717ed9bca5411',
    runtimeBytes: 21751,
    sourceSha256: '26a2494476e8e1b3a8357f87fc418ba6db0a035d039131948c469c695c90a0d2',
    fundingTxHash: '0x3164f5a9ec0355b5de80c7f6609fc7f9c5cb1075ce66d408b5ecf781d391f58b',
    fundedAmountWei: '1000000000000000',
  });
  assert.deepEqual(migration.frontendSwitch, {
    status: 'completed',
    commit: 'a0bacc86ba9aeb3f79c4c2a305bddc93da24d4a0',
    schemaVersion: 'bsc-handler-v5-cheese',
    switchedAt: '2026-08-14T00:46:57+08:00',
  });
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
