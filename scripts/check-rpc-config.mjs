import { readRpcNodeData } from './lib/rpc-node-config.mjs';

await readRpcNodeData();
console.log('RPC config validation passed.');
