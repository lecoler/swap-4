import { main } from '../../shared/deploy.mjs';
import { DEPLOYMENT } from './deployment.mjs';
main(DEPLOYMENT).catch((error) => { console.error(error.shortMessage ?? error.message);process.exitCode = 1; });
