import { fileURLToPath } from 'node:url';
import { runManagedE2e } from './lib/e2e-processes.mjs';

const cwd = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);
const skipBuild = args.includes('--skip-build');
const playwrightArgs = args.filter((argument) => argument !== '--skip-build');
const controller = new AbortController();
const abort = () => controller.abort();
process.once('SIGINT', abort);
process.once('SIGTERM', abort);

try {
  process.exitCode = await runManagedE2e({
    cwd,
    buildCommand: skipBuild ? undefined : [process.execPath, 'node_modules/vite/bin/vite.js', 'build', '--mode', 'e2e'],
    previewCommand: [process.execPath, 'node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', '4173', '--strictPort'],
    testCommand: [process.execPath, 'node_modules/@playwright/test/cli.js', 'test', '--workers=2', ...playwrightArgs],
    signal: controller.signal,
  });
} catch (error) {
  console.error(error instanceof Error ? error.message : 'E2E 执行失败。');
  process.exitCode = 1;
} finally {
  process.removeListener('SIGINT', abort);
  process.removeListener('SIGTERM', abort);
}
