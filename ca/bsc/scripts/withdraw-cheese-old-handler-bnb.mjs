import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { sanitizeMigrationError } from '../../shared/handler-migration/runtime.mjs';
import { withdrawOldHandlerNative } from '../../../scripts/tmp/withdraw-old-handler-native.mjs';
import { BSC_CHEESE_HANDLER_MIGRATION_CONFIG } from './cheese-handler-migration-config.mjs';

export function withdrawCheeseOldHandlerBnb(options = {}) {
  return withdrawOldHandlerNative({
    ...options,
    config: BSC_CHEESE_HANDLER_MIGRATION_CONFIG,
    args: options.args ?? [],
  });
}

async function main() {
  await withdrawCheeseOldHandlerBnb({ args: process.argv.slice(2) });
}

const isDirectRun = process.argv[1]
  && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isDirectRun) {
  try {
    await main();
  } catch (error) {
    console.error(`Cheese old Handler BNB withdrawal failed: ${sanitizeMigrationError(error)}`);
    process.exitCode = 1;
  }
}
