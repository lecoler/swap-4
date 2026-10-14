import { previewDeployment } from '../../shared/preview.mjs';
import { DEPLOYMENT } from './deployment.mjs';
try { await previewDeployment(DEPLOYMENT); } catch (error) { console.error(error.shortMessage ?? error.message);process.exitCode = 1; }
