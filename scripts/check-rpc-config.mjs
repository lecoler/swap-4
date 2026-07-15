import { mergeRpcNodeData, readRpcNodeData } from './lib/rpc-node-config.mjs';

const publicData = await readRpcNodeData();
const internalData = await readRpcNodeData({ scope: 'internal', optional: true });
if (internalData) mergeRpcNodeData(publicData, internalData);
console.log(`RPC config validation passed${internalData ? ' (public + internal)' : ' (public)'}.`);
