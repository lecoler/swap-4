import path from 'node:path';

import { getHandlerMigrationChain } from '../../shared/handler-migration/chains.mjs';

const base = getHandlerMigrationChain('bsc');

export const BSC_CHEESE_HANDLER_MIGRATION_CONFIG = Object.freeze({
  ...base,
  migrationId: 'bsc-handler-cheese-v1',
  migrationFile: path.join(
    process.cwd(),
    'ca',
    'bsc',
    'migrations',
    'handler-cheese-mainnet.json',
  ),
  requiresStabilityGate: true,
});
