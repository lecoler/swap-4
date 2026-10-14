import { pathToFileURL } from 'node:url';
import { main as deploy } from '../../shared/deploy.mjs';
import { DEPLOYMENT } from './deployment.mjs';
export { executeRow, validatePreview, verifyRecord } from '../../shared/deploy.mjs';
export const main = (args) => deploy(DEPLOYMENT, args);
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch((error) => { console.error(error.shortMessage ?? error.message);process.exitCode = 1; });
