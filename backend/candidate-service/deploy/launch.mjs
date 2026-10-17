import { readFile } from 'node:fs/promises';
try {
  const config=JSON.parse(await readFile('/etc/muskswap-candidate/runtime.json','utf8'));
  Object.assign(process.env,config);
  await import('../dist/server.mjs');
} catch {
  // Dependency/connection errors can contain URLs and credentials.
  console.error('CANDIDATE_STARTUP_FAILED');process.exit(1);
}
