import { getHandlerMigrationChain } from '../../shared/handler-migration/chains.mjs';

const base = getHandlerMigrationChain('bsc');

export const BSC_CHEESE_HANDLER_MIGRATION_CONFIG = Object.freeze({
  ...base,
  requiresStabilityGate: true,
});
