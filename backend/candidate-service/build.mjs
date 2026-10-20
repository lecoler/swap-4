import { build } from 'esbuild';
import { copyFile } from 'node:fs/promises';
await build({ entryPoints: ['server.ts'], outfile: 'dist/server.mjs', bundle:true, platform:'node', format:'esm',
  target:'node22', packages:'external', define:{ '__DEV_EVENT_LOG__':'false', 'import.meta.env.PROD':'true', 'import.meta.env.DEV':'false', 'import.meta.env.BASE_URL':'"/"' } });
await build({entryPoints:['compute-worker.ts'],outfile:'dist/compute-worker.mjs',bundle:true,platform:'node',format:'esm',target:'node22',packages:'external',
  define:{'__DEV_EVENT_LOG__':'false','import.meta.env.PROD':'true','import.meta.env.DEV':'false','import.meta.env.BASE_URL':'"/"'}});
await copyFile('../proxy/subgraphs.conf','dist/subgraphs.conf');
await build({entryPoints:['verify-service.ts'],outfile:'dist/verify-service.mjs',bundle:true,platform:'node',format:'esm',target:'node22',packages:'external'});
