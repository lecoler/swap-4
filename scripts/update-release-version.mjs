import path from 'node:path';
import process from 'node:process';
import { updateReleaseVersionFile } from './lib/release-version.mjs';

const versionFilePath = path.join(process.cwd(), 'public', 'version.json');

try {
  const version = await updateReleaseVersionFile(versionFilePath);
  process.stdout.write(`${version}\n`);
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`Unable to update release version: ${message}\n`);
  process.exitCode = 1;
}
